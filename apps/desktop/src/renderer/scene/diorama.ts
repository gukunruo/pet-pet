// 慢慢的新大厅：一座悬在空中的苔藓小岛。
//
// 岛、小屋、池水、小桥、石灯和苔苔都来自 Blender 建模的 GLB（tools/blender/build_assets.py）；
// 这里负责打光、天空与环境反射、季节与天气、粒子和镜头。接口与旧的 lobby.ts 完全一样
// （LobbyScene），所以 App、设置、明信片、桌宠都不用改。
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { DEFAULT_PET_PROFILE, type PetProfile } from '../../shared/pet-profile'
import { DEFAULT_ISLAND_PROPORTIONS, sameIslandProportions, sanitizeIslandProportions, type IslandProportions } from '../../shared/island-proportions'
import type { SceneMode, Season, Strength } from '../../shared/types'
import { resolveDaylight, type Daylight, type SkySample } from './daylight'
import { inkFor, luminance, stageTheme, type StageTheme } from './palette'
import { themeFor } from './themeRegistry'
import type { GardenVisuals, Ink, LobbyOptions, LobbyScene, LobbyState, LobbyTheme, LobbyView, PanoramaFraming, TreeShakeFeedback } from './lobby'
import { createAtmosphere, type Atmosphere, type Slice, type TreeBurstKind } from './diorama/atmosphere'
import { loadGlb, radialTexture } from './diorama/assets'
import type { CharacterAction, CharacterRig } from './diorama/character'
import { sampleKunCruise } from './diorama/flight'
import { createInterior, type Interior } from './diorama/interior'
import { createPottingDisplay, POTTING_ANGLE } from './diorama/potting'
import { createTeaTerrace, TEA_LAYOUT } from './diorama/tea'
import type { TeaAction } from './lobby'
import { createMaterials, disposeMaterials, type DioramaMaterials, type SharedUniforms } from './diorama/materials'
import { createPetModels, loadPetModels } from './diorama/mossy'
import { createDoorRig, createFlourish, createMailBadge, createTree, type DoorRig, type FlourishHandle, type MailBadge, type TreeHandle } from './diorama/yard'
import { createVoxelWorld, type VoxelWorld } from './diorama/voxel'
import islandUrl from '../assets/island.glb?inline'

// ── 镜头 ───────────────────────────────────────────────────────────────────────
// 首页从庭院上方看屋顶、池面与步道，鲲鹏的背从岛底穿过。
const HOME = { distance: 23.0, height: 16.0, lookY: 0.35, fov: 29.5, zoomMax: 29 }
// 小岛比旧版收窄，两个物体各自绕背部附近的交接高度缩放，避免相互抬离。
const ISLAND_BASE_SCALE = 0.89
const ISLAND_PIVOT_Y = -0.55
const KUN_PIVOT_Y = -1.20
// 全景按这个横向取景下限留白，照顾侧转时伸出去的尾羽与展开的翼尖。
const KUNPENG_FRAME_ASPECT = 1.78
const CLOSE = { distance: 8.25, height: 1.38, fov: 27 }
const PET_WALK_X = 0.80
const PET_WALK_Z = -0.47
const CHAR_SCALE = 1.12
/** 镜头的姿态：看向哪里、离多远、高多少、视角多宽、绕 Y 转到哪、能转到哪、能推多远。 */
interface CamPose {
  target: THREE.Vector3
  distance: number
  offsetY: number
  fov: number
  panoramaFit?: number
  orbit: number
  orbitLimit: number
  zoomMin: number
  zoomMax: number
}
/** 小树的生长阶段与名字（和界面上的成长条一致）。 */
function growthStageName(growth: number): string {
  return growth < 25 ? '小树苗' : growth < 55 ? '小树' : growth < 85 ? '茂盛的小树' : growth < 93 ? '开花的大树' : '结果的大树'
}
// 小树种在房子的右方、右后侧的空草地上：前方没有桥栏或别的摆件挡住，靠近小树的视角也干净。
const TREE_SPOT = { x: 1.75, z: -2.55 }
/** 信箱在小岛左边；和 Blender 里的位置一致。 */
const MAILBOX_SPOT = { x: -3.25, z: 1.78 }
/** 「小树和石头」摆设的位置：院子右前方、池塘边上，不挡信箱；3D 与方块沙盒共用。 */
const GROVE_SPOT = { x: 3.25, z: 3.15 }
/** 院里野花丛的位置；3D 与方块沙盒两种模式共用。 */
const NATURE_SPOTS: [number, number][] = [
  [-3.85, 2.0],
  [-2.55, 3.15],
  [-0.5, 3.25],
  [1.15, 3.1],
  [3.7, 2.45],
  [4.05, 0.85],
  [-4.2, -0.25],
  [1.6, -3.3],
  [2.55, -1.7],
  [3.6, -1.95],
]

// 雨越大，地面湿得越快（秒数越短）；雪同理。
const WET_SECONDS: Record<Strength, number> = { light: 34, normal: 24, strong: 14 }
const SNOW_SECONDS: Record<Strength, number> = { light: 120, normal: 70, strong: 40 }
const MELT_SECONDS = 260
const MELT_SECONDS_IN_RAIN = 110

const SEASON_TINT: Record<Season, { pine: string; round: string; bush: string; grass: string; terrain: string }> = {
  spring: { pine: '#5e9f50', round: '#f6a8c0', bush: '#7ebc57', grass: '#8ec95c', terrain: '#ffffff' },
  summer: { pine: '#468c42', round: '#58a646', bush: '#61a944', grass: '#6eae58', terrain: '#f0f9ef' },
  autumn: { pine: '#578249', round: '#df7a2c', bush: '#c79237', grass: '#cfad4f', terrain: '#fdf7e8' },
  winter: { pine: '#4e7f62', round: '#9fb3a3', bush: '#729b6b', grass: '#83a86a', terrain: '#eef4ef' },
}

const DEFAULT_STATE: LobbyState = {
  sky: { minutes: 720, sunAltitude: 34, noonAltitude: 55, morning: false, noonHours: 0.2, sunProgress: 0.5, nadirProgress: 0.5, moonAltitude: -20, moonProgress: null },
  moon: { fraction: 0.5, phase: 0 },
  weather: 'sun',
  strength: 'normal',
  wind: 'breeze',
  windDirection: null,
  season: 'spring',
  cold: 0.5,
  temperature: null,
  nightLight: 'lantern',
  theme: 'clear',
  props: 'lantern',
  mode: 'diorama',
  petProfile: DEFAULT_PET_PROFILE,
  days: 0,
}

interface LookState {
  cloud: number
  rain: number
  snow: number
  fog: number
  wind: number
  sunKey: number
  petals: number
  leaves: number
  firefly: number
  butterfly: number
  dragonfly: number
  birds: number
  smoke: number
}

function lookFor(state: LobbyState): LookState {
  const weather = state.weather
  const strength = state.strength === 'light' ? 0.6 : state.strength === 'strong' ? 1.4 : 1
  const fine = weather === 'sun' || weather === 'partly' || weather === 'cloud'
  const daylight = resolveDaylight(state.sky)
  return {
    cloud: weather === 'sun' ? 0 : weather === 'partly' ? 0.42 : weather === 'cloud' ? 0.92 : weather === 'rain' ? 0.9 : weather === 'snow' ? 0.66 : 0.34,
    rain: weather === 'rain' ? Math.min(1.5, 0.75 * strength) : 0,
    snow: weather === 'snow' ? Math.min(1.6, 0.8 * strength) : 0,
    fog: weather === 'fog' ? 1 : weather === 'rain' ? 0.32 : weather === 'snow' ? 0.36 : weather === 'cloud' ? 0.12 : 0,
    wind: state.wind === 'calm' ? 0.35 : state.wind === 'windy' ? 1.75 : 1,
    sunKey: weather === 'sun' ? 1 : weather === 'partly' ? 0.84 : weather === 'cloud' ? 0.34 : weather === 'rain' ? 0.14 : weather === 'snow' ? 0.26 : 0.1,
    petals: state.season === 'spring' && fine ? 1 : 0,
    leaves: state.season === 'autumn' && fine ? 1 : 0,
    firefly: state.season === 'summer' && fine ? 1 : 0,
    butterfly: (state.season === 'spring' || state.season === 'summer') && fine ? 1 : 0,
    dragonfly: (state.season === 'summer' || state.season === 'autumn') && fine ? 1 : 0,
    birds: fine && daylight.dayK > 0.3 ? 1 : 0,
    smoke: 0.42 + (1 - daylight.dayK) * 0.35 + (weather === 'snow' || weather === 'cloud' ? 0.2 : 0),
  }
}

function withInk(theme: StageTheme): LobbyTheme {
  const top = inkFor(luminance(theme.skyTop))
  const topRight = inkFor(luminance(theme.skyTop))
  const bottom = inkFor(luminance(theme.ground))
  return { ...theme, top, topRight, bottom }
}

const smooth = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** 风的阵性：两段不同周期的慢波叠在一起，草、树、云、雾、炊烟和雨丝一起跟着一阵一阵地摆。 */
const windGust = (t: number): number => 0.84 + 0.11 * Math.sin(t * 0.37) + 0.07 * Math.sin(t * 0.93 + 1.7)

/**
 * 从花丛网格里采出一簇簇「花头」的位置给蝴蝶停落用：按 0.45 的小格归并，取每格最高的一点。
 * 窗台花箱（y>1.05）和岛外的浮叶不算，只要院子里够得着的花。
 */
function sampleFlowerSpots(mesh: THREE.Object3D | null): THREE.Vector3[] {
  const m = mesh as THREE.Mesh | null
  if (!m || !m.isMesh) return []
  const pos = m.geometry?.getAttribute('position')
  if (!pos) return []
  m.updateMatrixWorld(true)
  const cells = new Map<string, THREE.Vector3>()
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)
    if (v.y < 0.18 || v.y > 1.05) continue
    if (Math.hypot(v.x, v.z) > 6.2) continue
    const key = `${Math.round(v.x / 0.45)},${Math.round(v.z / 0.45)}`
    const cur = cells.get(key)
    if (!cur || v.y > cur.y) cells.set(key, v.clone())
  }
  return [...cells.values()]
}

/** 可见的日/月在天幕上的位置：从左后方升起，落到右后方。 */
function skyBodyDir(progress: number, altitude: number, out: THREE.Vector3): THREE.Vector3 {
  const az = (progress - 0.5) * 1.9
  const el = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(altitude, -10, 88))
  const h = Math.cos(el)
  return out.set(Math.sin(az) * h, Math.sin(el), -Math.cos(az) * h)
}

/** 真正打光的方向：为立体感做的美术选择——日光从画面左前上方斜照下来，影子落在右边草地上。
 *  方位随一天慢慢从左摆到右前，高度跟太阳高度走一点，但不会低到把影子藏到东西后面。 */
function keyLightDir(progress: number, altitude: number, out: THREE.Vector3): THREE.Vector3 {
  const az = -1.02 + 0.45 * progress
  const el = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(20 + 0.42 * Math.max(0, altitude), 24, 46))
  const h = Math.cos(el)
  return out.set(Math.sin(az) * h, Math.sin(el), Math.cos(az) * h)
}

const FinishShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.03 },
    uVignette: { value: 0.42 },
    uSaturation: { value: 1.12 },
    uContrast: { value: 1.06 },
    uClose: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uVignette;
    uniform float uClose;
    uniform float uSaturation;
    uniform float uContrast;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      vec2 q = vUv;
      vec4 color = texture2D(tDiffuse, q);
      // 镜头推近时四角稍微更暗，像镜头的光圈
      vec2 d = q - 0.5;
      float r = dot(d, d);
      float vig = smoothstep(0.62 - uClose * 0.1, 0.14, r);
      color.rgb *= mix(1.0, 0.55 + 0.45 * vig, uVignette * (0.55 + 0.45 * uClose));
      // 极轻的胶片颗粒
      float g = hash(floor(q * vec2(1280.0, 800.0)) + fract(uTime) * 91.7) - 0.5;
      color.rgb += g * uGrain * (1.0 - 0.55 * dot(color.rgb, vec3(0.333)));
      // 一点对比和饱和度，暗部带一点冷
      color.rgb = (color.rgb - 0.5) * uContrast + 0.5;
      float luma = dot(color.rgb, vec3(0.299, 0.587, 0.114));
      color.rgb = mix(vec3(luma), color.rgb, uSaturation);
      color.rgb += vec3(-0.012, 0.0, 0.02) * (1.0 - smoothstep(0.0, 0.35, luma));
      gl_FragColor = vec4(clamp(color.rgb, 0.0, 1.0), 1.0);
    }
  `,
}

export function createLobbyScene(container: HTMLElement, hitTarget: HTMLElement, options: LobbyOptions = {}): LobbyScene {
  const reducedQuery = matchMedia('(prefers-reduced-motion: reduce)')
  const isReduced = options.isReducedMotion ?? (() => reducedQuery.matches)

  const renderer = new THREE.WebGLRenderer({ alpha: false, antialias: false, stencil: false, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 0.98
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.domElement.className = 'lobby-canvas'
  container.appendChild(renderer.domElement)
  container.dataset.scene = 'loading'

  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0xdde8ef, 26, 74)
  // 整座「鲲鹏 + 小岛 + 院子里的一切」都挂在 worldRoot 下：它们在云海里游动时一起起伏、偏航、
  // 侧倾，小岛不会被留在原地——岛是从鲲鹏背上长出来的，永远跟着它走。
  const worldRoot = new THREE.Group()
  worldRoot.name = 'WorldRoot'
  scene.add(worldRoot)
  // 鲲鹏热区和模型使用同一套反向补偿，仍跟着整座庭院一起巡游。
  const kunHitRoot = new THREE.Group()
  worldRoot.add(kunHitRoot)
  let proportions = DEFAULT_ISLAND_PROPORTIONS
  let islandScale = ISLAND_BASE_SCALE
  let kunRatio = 1
  let islandY = ISLAND_PIVOT_Y * (1 - islandScale)
  const cruiseOffset = new THREE.Vector3()
  worldRoot.position.y = islandY
  const camera = new THREE.PerspectiveCamera(HOME.fov, 1, 0.1, 640)
  camera.position.set(0, HOME.height, HOME.distance)
  camera.lookAt(0, HOME.lookY, 0)

  // ── 共享 uniform 与材质 ──────────────────────────────────────────────────────
  const shared: SharedUniforms = {
    time: { value: 0 },
    snow: { value: 0 },
    snowColor: { value: new THREE.Color(0.9, 0.94, 0.98) },
    wet: { value: 0 },
    wind: { value: 1 },
    frost: { value: 0 },
  }
  const materials: DioramaMaterials = createMaterials(shared)
  const atmosphere: Atmosphere = createAtmosphere(scene)
  const tempColor = new THREE.Color()
  const tempColorB = new THREE.Color()
  // buildSlice 每帧复用这几只颜色，避免每帧新建对象让垃圾回收偶尔卡一下。
  const sliceSunColor = new THREE.Color()
  const sliceCloudTint = new THREE.Color()
  const sliceMistTint = new THREE.Color()
  const sliceWarmColor = new THREE.Color('#ffb073')
  const white = new THREE.Color('#ffffff')

  // ── 灯光 ────────────────────────────────────────────────────────────────────
  const hemi = new THREE.HemisphereLight(0xdfeeff, 0x8a9a86, 0.8)
  scene.add(hemi)
  const key = new THREE.DirectionalLight(0xfff2dc, 2.6)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.camera.left = -10
  key.shadow.camera.right = 10
  key.shadow.camera.top = 10
  key.shadow.camera.bottom = -10
  key.shadow.camera.near = 1
  key.shadow.camera.far = 70
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.045
  key.shadow.radius = 4
  scene.add(key)
  scene.add(key.target)
  const rim = new THREE.DirectionalLight(0xc6d8ff, 0.5)
  scene.add(rim)
  const windowLight = new THREE.PointLight(0xffb45a, 0, 9, 1.8)
  const lanternLight = new THREE.PointLight(0xffad55, 0, 9, 1.8)
  worldRoot.add(windowLight, lanternLight)
  const pathLights: THREE.PointLight[] = []

  // ── 后期 ────────────────────────────────────────────────────────────────────
  const composer = new EffectComposer(renderer)
  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.26, 0.55, 0.94)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  const finishPass = new ShaderPass(FinishShader)
  composer.addPass(finishPass)
  // RenderPass 和 Bloom 在 renderTarget2 画场景，保留 4× 抗锯齿。
  // OutputPass 只向 renderTarget1 做全屏颜色转换；Finish 输出到屏幕并把两缓冲的顺序换回。
  // 颜色转换不需要多重采样再做一次解析。增减后处理通道时须复核这两个缓冲的读写顺序。
  composer.renderTarget1.samples = 0
  composer.renderTarget2.samples = 4

  // ── 环境贴图（PMREM）─────────────────────────────────────────────────────────
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  const envUniforms = {
    uTop: { value: new THREE.Color() },
    uBottom: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uGlow: { value: 1 },
  }
  const envSkyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: envUniforms,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uTop; uniform vec3 uBottom; uniform vec3 uSunColor; uniform vec3 uSunDir; uniform float uGlow;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = mix(uBottom, uTop, smoothstep(-0.44, -0.02, d.y));
        col = mix(col, uTop, smoothstep(-0.02, 0.4, d.y));
        col = mix(col, uBottom * 0.7, smoothstep(-0.46, -0.92, d.y));
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sd, 4.0) * 0.25 + pow(sd, 64.0) * 0.9) * uGlow;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(80, 24, 16), envSkyMat)
  envScene.add(envSky)
  const envSunMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const envSun = new THREE.Mesh(new THREE.SphereGeometry(4.5, 16, 12), envSunMat)
  envScene.add(envSun)
  const envIntervalMs = 260
  let envTarget: THREE.WebGLRenderTarget | null = null
  let nextEnvAt = 0
  let envTimer = 0

  function nearEnvironmentColor(a: THREE.Color, b: THREE.Color): boolean {
    return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) < 0.001
  }

  function updateEnvironment(): void {
    if (!shown || document.hidden) return
    const { uTop, uBottom, uSunColor, uSunDir, uGlow } = envUniforms
    const level = envSunLevelNow
    // 与上次生成贴图时的输入比较，略过插值末尾的舍入误差。宠物和摆件不改变这些输入。
    if (envTarget && nearEnvironmentColor(uTop.value, curColors.skyTop) && nearEnvironmentColor(uBottom.value, curColors.skyBottom) &&
      nearEnvironmentColor(uSunColor.value, envSunColorNow) && uSunDir.value.distanceToSquared(envSunDirNow) < 0.000004 &&
      Math.abs(uGlow.value - level) < 0.002) return

    const now = performance.now()
    if (now < nextEnvAt) {
      // 减少动态时没有持续帧；限速期内只补一次重绘，使用最新天色。
      if (isReduced() && !envTimer) {
        envTimer = window.setTimeout(() => {
          envTimer = 0
          if (isReduced() && !document.hidden) redraw()
        }, Math.ceil(nextEnvAt - now))
      }
      return
    }
    uTop.value.copy(curColors.skyTop)
    uBottom.value.copy(curColors.skyBottom)
    uSunColor.value.copy(envSunColorNow)
    uSunDir.value.copy(envSunDirNow)
    uGlow.value = level
    envSun.position.copy(envSunDirNow).multiplyScalar(62)
    envSunMat.color.copy(envSunColorNow).multiplyScalar(1 + level * 9)
    window.clearTimeout(envTimer)
    envTimer = 0
    const next = pmrem.fromScene(envScene, 0, 0.1, 200)
    scene.environment = next.texture
    envTarget?.dispose()
    envTarget = next
    nextEnvAt = now + envIntervalMs
  }

  // ── 状态 ────────────────────────────────────────────────────────────────────
  let goal: LobbyState = DEFAULT_STATE
  let shown: LobbyState | null = null
  let curSky: SkySample = { ...DEFAULT_STATE.sky }
  const curColors = {
    skyTop: new THREE.Color(),
    skyBottom: new THREE.Color(),
    far: new THREE.Color(),
    mid: new THREE.Color(),
    ground: new THREE.Color(),
  }
  const curLook: LookState = { cloud: 0, rain: 0, snow: 0, fog: 0, wind: 1, sunKey: 1, petals: 0, leaves: 0, firefly: 0, butterfly: 0, dragonfly: 0, birds: 0, smoke: 0.42 }
  let daylightNow: Daylight = resolveDaylight(curSky)
  let wetness = 0
  let snowCover = 0
  let rainbowNow = 0
  let frostNow = 0
  let time = 0
  let nextPetWalkAt = 32
  let lastFrame = 0
  let lastDrawMs = 0
  let raf = 0
  let dirty = true
  let opening: { sample: (minutes: number) => SkySample; from: number; to: number; duration: number; elapsed: number } | null = null
  let currentTheme = withInk(stageTheme(DEFAULT_STATE.sky, DEFAULT_STATE.season, DEFAULT_STATE.weather, DEFAULT_STATE.cold, themeFor(DEFAULT_STATE.theme).palette))

  // 镜头：每一处看的地方是一种姿态；换视角时从当前姿态平滑落到目标姿态。
  let view: LobbyView = 'home'
  container.dataset.view = view
  let cam: CamPose = {
    target: new THREE.Vector3(0, HOME.lookY, 0),
    distance: HOME.distance,
    offsetY: HOME.height - HOME.lookY,
    fov: HOME.fov,
    orbit: 0,
    orbitLimit: 0.62,
    zoomMin: 11.0,
    zoomMax: HOME.zoomMax,
  }
  let camAnim: { from: CamPose; to: CamPose; elapsed: number; duration: number } | null = null
  let zoomGoal: number | null = null
  let lookX = 0
  let lookY = 0
  let dragging: { x: number; y: number; initial: number; lastX: number; lastT: number; vel: number; onPet: boolean; captured: boolean; moved: boolean } | null = null
  let swallowClick = false
  // 松手后的惯性。
  let orbitVel = 0

  // 加载完成的模型引用
  let islandReady = false
  let characterReady = false
  let rig: CharacterRig | null = null
  const markerChar = new THREE.Vector3(0.05, 0.12, -0.42)
  const markerWindow = new THREE.Vector3(-2.0, 1.4, -2.9)
  const markerChimney = new THREE.Vector3(-1.6, 3.2, -2.4)
  const markerLantern = new THREE.Vector3(-1.15, 1.0, 1.55)
  const markerWater = new THREE.Vector3(2.16, -0.13, 1.54)
  const markerLamp = new THREE.Vector3(3.1, 0.25, 3.05)
  const markerGrove = new THREE.Vector3(-2.0, 0.2, 3.6)
  const treeTop = new THREE.Vector3(3.55, 4.2, -0.72)
  let modeNow: SceneMode = 'diorama'
  let voxel: VoxelWorld | null = null
  let lanternGlowMesh: THREE.Object3D | null = null
  let lanternGlowDiorama: THREE.Object3D | null = null
  let lampGroup: THREE.Group | null = null
  let lampGroupDiorama: THREE.Group | null = null
  let lampLight: THREE.PointLight | null = null
  let lampBulbMat: THREE.MeshStandardMaterial | null = null
  // 灯火在雾里的柔光晕：窗、石灯笼、木杆园灯各一团暖色 sprite；只在雾/雨/雪天明显。
  let haloGroup: THREE.Group | null = null
  const lightHalos: { sprite: THREE.Sprite; base: number; source: 'lamp' | 'light' }[] = []
  let groveGroup: THREE.Group | null = null
  let groveGroupDiorama: THREE.Group | null = null
  let propKindNow: 'lantern' | 'lamp' | 'grove' = 'lantern'
  const propOwned: { dispose(): void }[] = []
  let pondY = -0.13
  let koiA: THREE.Object3D | null = null
  let koiB: THREE.Object3D | null = null
  // 云海鲲鹏：整只挂在 Kun 空物体下；尾巴、大翼、小鳍、背帆、头冠、长须各有枢轴。
  let kunRoot: THREE.Object3D | null = null
  let kunScale = 1
  let kunBody: THREE.Object3D | null = null
  let kunEye: THREE.Object3D | null = null
  let kunEyeLight: THREE.Object3D | null = null
  let kunTail: THREE.Object3D | null = null
  let kunTailGlow: THREE.Object3D | null = null
  let kunWingR: THREE.Object3D | null = null
  let kunWingL: THREE.Object3D | null = null
  let kunWingGlowR: THREE.Object3D | null = null
  let kunWingGlowL: THREE.Object3D | null = null
  let kunPelvicR: THREE.Object3D | null = null
  let kunPelvicL: THREE.Object3D | null = null
  let kunSail: THREE.Object3D | null = null
  let kunCrest: THREE.Object3D | null = null
  let kunWhiskers: THREE.Object3D | null = null
  let underRockMesh: THREE.Object3D | null = null
  let occluders: THREE.Object3D[] = []
  /** 0 收翼（首页只露出背与小岛）→ 1 展翼（鲲鹏全景里「怒而飞」）。 */
  let wingOpen = 0
  /** 鲲鹏眨眼：下一次眨眼的时间、这一下开始的时间、连眨第二下的时间（<0 表示没有）。 */
  let kunBlinkNext = 2.4
  let kunBlinkStart = -10
  let kunBlinkAgain = -1
  let flowersObject: THREE.Object3D | null = null
  let flowersDiorama: THREE.Object3D | null = null
  const lilyPads: { mesh: THREE.Object3D; phase: number; baseY: number; drift: number; base: number }[] = []
  let padMaterialA: THREE.MeshStandardMaterial | null = null
  let padMaterialB: THREE.MeshStandardMaterial | null = null
  let lotusGroup: THREE.Group | null = null
  let contactShadow: THREE.Mesh | null = null
  let petPresent = false
  let envSunDirNow = new THREE.Vector3(0.4, 0.5, -0.6)
  let envSunColorNow = new THREE.Color('#fff2d8')
  let envSunLevelNow = 1

  // 院子里可以点一点的交互：小树、房门、信箱、小屋里面、池塘与鱼。
  let islandGroupRef: THREE.Group | null = null
  let terrainMesh: THREE.Mesh | null = null
  let terrainProbe: THREE.Mesh | null = null
  let tree: TreeHandle | null = null
  let treeDiorama: TreeHandle | null = null
  let flourish: FlourishHandle | null = null
  let flourishDiorama: FlourishHandle | null = null
  let doorRig: DoorRig | null = null
  let mailBadge: MailBadge | null = null
  let interior: Interior | null = null
  let terrace: ReturnType<typeof createTeaTerrace> = null
  let hearthLit = true
  let exploring = false
  let entry = 1
  let walkFacing = Math.PI
  let walkSteps = 0
  const heldMovement = new Set<string>()
  const movementKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD'])
  const roomScale = 0.46
  const movingFoot = new THREE.Vector3()
  const motion = { facing: 0, scale: 1, steps: 0, walking: false, seated: 0, sip: 0, strideWeight: 1, lean: 0, inspect: 0, reach: 0, savor: 0 }
  let gardenFoot: THREE.Vector3 | null = null
  let mailboxBaseY = 0
  let petModels: ReturnType<typeof createPetModels> | null = null
  let lookProfileKey = ''
  let garden: GardenVisuals = {
    growth: 0,
    outfit: { scarf: false, hat: false, flower: false, gloves: false },
    lampMode: 'auto',
    doorOpen: false,
    fishFry: 0,
    unread: 0,
    nature: 0,
  }
  type Swimmer = {
    obj: THREE.Object3D
    radius: number
    speed: number
    phase: number
    wobble: number
    /** 路线上的小偏移，让绕圈不那么规整。 */
    drift: number
    /** 身子中心离水面的深度。 */
    depth: number
    /** 尾摆快慢倍率。 */
    wag: number
    /** 池底那团跟着走的软影。 */
    shadow?: THREE.Mesh | null
    /** 给摆尾着色器的当前摆幅（喂食加速时更大）。 */
    swimAmp?: number
    yaw?: number
    roll?: number
  }
  let swimmers: Swimmer[] = []
  let koiBoost = 0
  type PendingCatch = { active: boolean; t: number; x: number; z: number; caught: boolean; onCatch: (() => void) | null }
  let fishing: PendingCatch = { active: false, t: 0, x: 0, z: 0, caught: false, onCatch: null }
  let bobber: THREE.Group | null = null
  const pondRipples: { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; t: number; active: boolean; x: number; z: number; size: number }[] = []
  let fishTemplate: THREE.Mesh | null = null
  const fishExtra: Swimmer[] = []
  // 点一点的热区与悬停小标签。
  interface Hotspot {
    view: LobbyView
    label: () => string
    anchor: () => THREE.Vector3
    colliders: THREE.Object3D[]
    enabled: () => boolean
    action?: () => void
    deep?: boolean
  }
  const hotspots: Hotspot[] = []
  let treeCollider: THREE.Mesh | null = null
  let lampCollider: THREE.Mesh | null = null
  let houseCollider: THREE.Mesh | null = null
  // 旧资产没有房屋坐标系时，沿用原版小屋的位置、朝向和比例。
  const houseFrame = new THREE.Matrix4().makeRotationY(0.52).setPosition(-2.0, 0.53, -2.0)
  let houseScale = 1
  let teaFrame: THREE.Matrix4 | null = null
  let herbFrame: THREE.Matrix4 | null = null
  let potting: ReturnType<typeof createPottingDisplay> = null
  let pottingExpanded = false
  let pottingInteractive = false
  let pottingArrival: (() => void) | null = null
  const pottingPins: string[] = []
  let mailboxCollider: THREE.Mesh | null = null
  const raycaster = new THREE.Raycaster()
  const pointerNdc = new THREE.Vector2()
  let hovered: Hotspot | null = null
  const tip = document.createElement('div')
  tip.className = 'hotspot-tip'
  tip.hidden = true
  container.appendChild(tip)

  // 自适应画质：像素比 = 当前屏幕的 devicePixelRatio（封顶 1.5）× 画质档位倍率。
  const qualityFactors = [1, 0.86, 0.72, 0.6]
  /** 右侧薄片盖住的宽度：用相机视图偏移把主体挪到左边露出来的区域正中。 */
  let stageInset = 0
  let fitPetInStage = false
  let petPreview = false
  let quality = 0
  const frameTimes: number[] = []
  let lastQualityDrop = 0
  let dprQuery: MediaQueryList | null = null
  let screenRatio = 0
  let renderWidth = 0
  let renderHeight = 0
  let renderRatio = renderer.getPixelRatio()

  function syncRenderSize(w: number, h: number): void {
    const ratio = Math.max(0.6, Math.min(screenRatio, 1.5) * qualityFactors[quality])
    // Three.js 的像素比 setter 本身也会按现有宽高调整缓冲；没有变化就不要调用。
    if (ratio !== renderRatio) {
      renderer.setPixelRatio(ratio)
      composer.setPixelRatio(ratio)
      atmosphere.setPixelRatio(ratio)
      renderRatio = ratio
    }
    if (w !== renderWidth || h !== renderHeight) {
      renderer.setSize(w, h, false)
      composer.setSize(w, h)
      renderWidth = w
      renderHeight = h
    }
  }

  function updateCameraProjection(w: number, h: number): void {
    // 薄片打开时：相机按「整宽 + 遮挡」取景，只显示从遮挡处往右的那一块，主体就落在左边正中，视野和原来一样宽。
    const inset = Math.max(0, Math.min(stageInset, w - (petPreview ? 1 : 260)))
    if (inset > 0) {
      camera.aspect = (w + inset) / h
      camera.setViewOffset(w + inset, h, inset, 0, w, h)
    } else {
      camera.aspect = w / h
      camera.clearViewOffset()
    }
  }

  function onDprChange(): void {
    watchDpr()
    resize()
  }

  function watchDpr(): void {
    dprQuery?.removeEventListener('change', onDprChange)
    dprQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    dprQuery.addEventListener('change', onDprChange)
  }

  // ── 相机 ────────────────────────────────────────────────────────────────────
  function characterCenter(): THREE.Vector3 {
    const foot = rig?.ground ?? markerChar
    const scale = view === 'interior' ? roomScale : 1
    return new THREE.Vector3(foot.x, foot.y + 1.28 * CHAR_SCALE * scale, foot.z)
  }

  /** 每一处看的地方的机位。 */
  function basePoseFor(next: LobbyView): CamPose {
    switch (next) {
      case 'close':
        // 以短路线中点构图，留出芽尖、脚步和两边的挥手空间。
        return { target: new THREE.Vector3(markerChar.x + PET_WALK_X * 0.5, markerChar.y + 1.19 * CHAR_SCALE, markerChar.z + PET_WALK_Z * 0.5), distance: CLOSE.distance, offsetY: CLOSE.height, fov: CLOSE.fov, orbit: 0, orbitLimit: 0.62, zoomMin: 5.2, zoomMax: 9.0 }
      case 'tree': {
        if (!tree) return basePoseFor('home')
        const pos = tree.group.position
        const h = tree.height
        // 稍微退远一点，让整棵树冠（包括顶上的花）都留在画面里，不顶着上沿。
        const d = THREE.MathUtils.clamp(3.2 + h * 2.1, 3.6, 9.2)
        return { target: new THREE.Vector3(pos.x, pos.y + h * 0.8 + 0.2, pos.z), distance: d, offsetY: 0.66 + h * 0.18, fov: 28, orbit: 0.46, orbitLimit: 0.62, zoomMin: d * 0.7, zoomMax: d * 1.3 }
      }
      case 'house': {
        const target = new THREE.Vector3(0.29, 1.07, 0.28).applyMatrix4(houseFrame)
        const framing = 1 + (houseScale - 1) * 0.55
        return { target, distance: 9.6 * framing, offsetY: 2.25 * framing, fov: 30, orbit: -0.42, orbitLimit: 0.62, zoomMin: 7.2 * framing, zoomMax: 12.5 * framing }
      }
      case 'mailbox':
        return { target: new THREE.Vector3(MAILBOX_SPOT.x, mailboxBaseY + 0.84, MAILBOX_SPOT.z), distance: 4.3, offsetY: 0.85, fov: 26, orbit: 0.55, orbitLimit: 0.62, zoomMin: 3.2, zoomMax: 5.6 }
      case 'lamp':
        if (propKindNow === 'lamp') {
          return { target: new THREE.Vector3(markerLamp.x, markerLamp.y + 1.42, markerLamp.z), distance: 5.6, offsetY: 1.5, fov: 27, orbit: 0.18, orbitLimit: 0.62, zoomMin: 4.2, zoomMax: 7.2 }
        }
        return { target: new THREE.Vector3(markerLantern.x, markerLantern.y + 0.32, markerLantern.z), distance: 4.6, offsetY: 1.05, fov: 26, orbit: 0.42, orbitLimit: 0.62, zoomMin: 3.4, zoomMax: 6.0 }
      case 'pond':
        return { target: new THREE.Vector3(markerWater.x, 0.12, markerWater.z), distance: 6.9, offsetY: 3.05, fov: 28, orbit: 0.1, orbitLimit: 0.62, zoomMin: 4.8, zoomMax: 9.0 }
      case 'tea': {
        if (!terrace) return basePoseFor('home')
        // 给左下的操作卡让位，画面同时留出芽尖、石凳前沿和举壶空间。
        const target = terrace.deck(-0.83, 0.02)
        target.y += 1.13
        return { target, distance: 7.32, offsetY: 2.61, fov: 38, orbit: 0.18, orbitLimit: 0.60, zoomMin: 5.8, zoomMax: 9.0 }
      }
      case 'potting': {
        if (!potting) return basePoseFor('home')
        const target = potting.group.position.clone()
        // 给底部操作条留空间，两排盆仍留在镜头里。
        target.y -= .32
        const wide = potting.extended
        if (wide) {
          target.x += Math.cos(POTTING_ANGLE) * .51
          target.z -= Math.sin(POTTING_ANGLE) * .51
        }
        const horizontal = Math.max(4.18, (wide ? 6.52 : 5.95) * container.clientHeight / Math.max(1, container.clientWidth))
        return { target, distance: horizontal, offsetY: horizontal * (wide ? 1.36 : 1.19), fov: 31,
          orbit: POTTING_ANGLE + (wide ? .08 : .17), orbitLimit: .68, zoomMin: horizontal, zoomMax: horizontal }
      }
      case 'interior':
        if (!interior) return basePoseFor('home')
        return { target: interior.center.clone(), distance: 3.25, offsetY: 1.04, fov: 60, orbit: 0, orbitLimit: 0.35, zoomMin: 2.9, zoomMax: 3.35 }
      case 'kunpeng': {
        // 鲲鹏全景：退到云海远处，从斜前方俯看整只鲲鹏驮着小岛在云里游。
        const framing = 1 + (kunScale - 1) * 0.60
        return { target: new THREE.Vector3(-3.2, -3.0, 0).multiplyScalar(kunScale), distance: 72 * framing, offsetY: 21.2 * framing, fov: 30, panoramaFit: 1, orbit: 0.57, orbitLimit: 1.15, zoomMin: 52 * kunScale, zoomMax: 96 * framing }
      }
      default:
        return { target: new THREE.Vector3(0, HOME.lookY, 0), distance: HOME.distance, offsetY: HOME.height - HOME.lookY, fov: HOME.fov, orbit: 0.10, orbitLimit: 0.62, zoomMin: 11.0, zoomMax: HOME.zoomMax }
    }
  }

  function poseFor(next: LobbyView): CamPose {
    const pose = basePoseFor(next)
    if (next === 'home' || next === 'interior') return pose
    const kun = next === 'kunpeng'
    const scale = kun ? kunRatio : islandScale
    const dy = kun ? KUN_PIVOT_Y * (1 - kunRatio) : islandY
    pose.target.multiplyScalar(scale).y += dy
    // 全景只回退一小段保持边缘留白；若补偿全部距离，鲲鹏滑杆看起来就没有变化。
    const framing = kun ? 1 + (kunRatio - 1) * 0.25 : islandScale
    pose.distance *= framing
    pose.offsetY *= framing
    pose.zoomMin *= framing
    pose.zoomMax *= framing
    return pose
  }

  // 地面和鲲鹏都在巡游根下；对鲲鹏抵消庭院倍率，再施加独立倍率。
  function sizeKun(object: THREE.Object3D, base = 1): void {
    object.scale.setScalar(base * kunRatio / islandScale)
    object.position.y = (KUN_PIVOT_Y * (1 - kunRatio) - islandY) / islandScale
  }

  function applyProportions(): void {
    islandScale = ISLAND_BASE_SCALE * proportions.island / 100
    kunRatio = proportions.kunpeng / 100
    islandY = ISLAND_PIVOT_Y * (1 - islandScale)
    worldRoot.scale.setScalar(islandScale)
    // 保留巡游位移与坡度：偏移沿岛自身纵轴旋转，不额外改变小岛相对鱼背的位置。
    worldRoot.position.set(0, islandY, 0).applyQuaternion(worldRoot.quaternion).add(cruiseOffset)
    sizeKun(kunHitRoot)
    if (kunRoot) sizeKun(kunRoot, kunScale)
    if (voxel) sizeKun(voxel.kunRoot, kunScale)
    worldRoot.updateMatrixWorld(true)
  }

  function setProportions(input: IslandProportions): void {
    const next = sanitizeIslandProportions(input)
    if (sameIslandProportions(proportions, next)) return
    settleCamera()
    const before = poseFor(view)
    const islandChanged = proportions.island !== next.island
    proportions = next
    applyProportions()
    const after = poseFor(view)
    const ratio = after.distance / before.distance
    cam.target.add(after.target).sub(before.target)
    cam.distance = THREE.MathUtils.clamp(cam.distance * ratio, after.zoomMin, after.zoomMax)
    cam.offsetY *= ratio
    cam.zoomMin = after.zoomMin
    cam.zoomMax = after.zoomMax
    if (zoomGoal !== null) zoomGoal = THREE.MathUtils.clamp(zoomGoal * ratio, after.zoomMin, after.zoomMax)
    hideTip()
    if (islandChanged) atmosphere.setFlowerSpots(sampleFlowerSpots(flowersObject))
    applyCamera()
    if (isReduced()) redraw()
    else start()
  }

  const clonePose = (pose: CamPose): CamPose => ({ ...pose, target: pose.target.clone() })

  const cameraTarget = new THREE.Vector3()
  const studioElevation = 2.45
  function applyCamera(): void {
    const { target, distance, offsetY, fov, orbit } = cam
    cameraTarget.copy(target)
    const widePotting = view === 'potting' && Boolean(potting?.extended)
    const pottingInset = view === 'potting' && pottingExpanded
      ? widePotting ? THREE.MathUtils.clamp((760 - renderHeight) / 230, .48, 1)
        : THREE.MathUtils.clamp((640 - renderHeight) / 160, 0, 1) : 0
    // 六盆的前排更宽，打开工具架时在默认窗口也给盆脚留空，而不是只让编号露出。
    const shortPotting = THREE.MathUtils.clamp((560 - renderHeight) / 80, 0, 1)
    cameraTarget.y -= (widePotting ? .42 + .12 * shortPotting : .46) * pottingInset
    // 近看茶具时，镜头随木平台轻轻起伏，避免游动把端起来的壶和杯抛出画面。
    if ((view === 'tea' || view === 'potting') && !camAnim) {
      cameraTarget.y -= islandY
      cameraTarget.applyQuaternion(worldRoot.quaternion).add(worldRoot.position)
    }
    if (view === 'interior' && exploring && rig) cameraTarget.copy(rig.ground).y += 0.54
    const previewRig = petPreview && view === 'close' && petPresent ? rig : null
    if (previewRig) {
      // 以宠物为中心跟随岛的巡游；走两步时只跟一部分，仍能看出前后移动。
      cameraTarget.copy(markerChar).lerp(previewRig.ground, 0.78).y += 1.22 * CHAR_SCALE
      worldRoot.localToWorld(cameraTarget)
    } else if (view === 'close' && rig) {
      // 近景略跟随宠物，保留可见的横向位移，同时让窄窗内也能看到两只脚。
      const follow = 0.58 * (1 - smooth(CLOSE.distance, 15, distance / islandScale))
      cameraTarget.x += (rig.ground.x - markerChar.x - PET_WALK_X * 0.5) * follow * islandScale
    }
    // 工坊特写略向右上方取景，默认让开身前的石灯和桥栏。
    const angle = previewRig ? orbit + 0.10 : orbit
    const height = previewRig ? offsetY + studioElevation * islandScale : offsetY
    camera.position.set(cameraTarget.x + Math.sin(angle) * distance, cameraTarget.y + height, cameraTarget.z + Math.cos(angle) * distance)
    camera.lookAt(cameraTarget)
    if (view === 'interior') interior?.setCameraCutaway(camera.position, exploring)
    // 薄片越宽，近景越需要扩大视野。工坊用实际露出的宽度，也照顾左栏不足 260 像素的窄窗。
    let fit = 1 + (widePotting ? .18 : .075) * pottingInset
    if ((petPreview || fitPetInStage) && view === 'close') {
      const visibleWidth = Math.max(petPreview ? 1 : 260, container.clientWidth - stageInset)
      const aspect = container.clientHeight / visibleWidth
      fit = petPreview ? Math.max(1, aspect) : Math.max(1.18, 1.42 * aspect)
    }
    if (cam.panoramaFit) {
      // 用舞台实际宽高补横向视野，不根据转向或翅膀每帧改变构图，也不接管滚轮缩放。
      const wide = THREE.MathUtils.clamp(KUNPENG_FRAME_ASPECT * renderHeight / renderWidth, 1, 2)
      fit = THREE.MathUtils.lerp(fit, wide, cam.panoramaFit)
    }
    const framedFov = fit === 1 ? fov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * fit))
    if (Math.abs(camera.fov - framedFov) > 0.01) {
      camera.fov = framedFov
      camera.updateProjectionMatrix()
    }
    const t = view === 'home' || view === 'close' ? THREE.MathUtils.clamp((HOME.distance - distance) / (HOME.distance - CLOSE.distance * islandScale), 0, 1) : view === 'interior' ? 0.1 : view === 'kunpeng' ? 0.35 : 0.85
    container.style.setProperty('--camera-close', t.toFixed(3))
    finishPass.uniforms.uClose.value = t
    if (view === 'potting' && potting) {
      camera.updateMatrixWorld()
      for (let i = 0; i < potting.slots.length; i++) {
        const pin = potting.pin(i).project(camera)
        const x = Math.round((1 + pin.x) * .5 * renderWidth)
        const y = Math.round((1 - pin.y) * .5 * renderHeight)
        const coords = `${x},${y}`
        if (pottingPins[i] !== coords) {
          pottingPins[i] = coords
          container.style.setProperty(`--pot-x-${i}`, `${x}px`)
          container.style.setProperty(`--pot-y-${i}`, `${y}px`)
        }
      }
    }
    if (!petPresent || view === 'interior' || view === 'tea' || view === 'potting') {
      hitTarget.style.display = 'none'
    } else {
      hitTarget.style.display = ''
      rig?.placeHit(container, hitTarget, camera)
    }
    dirty = true
  }

  /** 正在换视角时，直接落到终点（拖拽、滚轮、方向键之前用）。 */
  function settleCamera(): void {
    if (!camAnim) return
    cam = clonePose(camAnim.to)
    camAnim = null
  }

  function stepCamera(dtMs: number): void {
    if (dtMs <= 0) return
    if (camAnim) {
      camAnim.elapsed += dtMs
      const p = Math.min(1, camAnim.elapsed / camAnim.duration)
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
      cam.target.lerpVectors(camAnim.from.target, camAnim.to.target, e)
      cam.distance = THREE.MathUtils.lerp(camAnim.from.distance, camAnim.to.distance, e)
      cam.offsetY = THREE.MathUtils.lerp(camAnim.from.offsetY, camAnim.to.offsetY, e)
      cam.fov = THREE.MathUtils.lerp(camAnim.from.fov, camAnim.to.fov, e)
      cam.panoramaFit = THREE.MathUtils.lerp(camAnim.from.panoramaFit ?? 0, camAnim.to.panoramaFit ?? 0, e)
      cam.orbit = THREE.MathUtils.lerp(camAnim.from.orbit, camAnim.to.orbit, e)
      if (p >= 1) {
        cam = clonePose(camAnim.to)
        camAnim = null
      }
      applyCamera()
      return
    }
    if (zoomGoal !== null) {
      cam.distance += (zoomGoal - cam.distance) * (1 - Math.exp(-dtMs / 110))
      if (Math.abs(zoomGoal - cam.distance) < 0.004) {
        cam.distance = zoomGoal
        zoomGoal = null
      }
      applyCamera()
    }
  }

  function setExploring(enabled: boolean): void {
    if (!rig || !interior || view !== 'interior' || exploring === enabled || (enabled && !petPresent)) return
    exploring = enabled
    heldMovement.clear()
    orbitVel = 0
    zoomGoal = null
    camAnim = null
    hideTip()
    if (exploring) {
      if (entry < 1) rig.ground.copy(interior.arrival)
      entry = 1
      interior.setDoor(0)
      cam = { ...poseFor('interior'), orbit: cam.orbit, distance: 2.9, offsetY: 2.80, fov: 61, orbitLimit: Infinity, zoomMin: 2.3, zoomMax: 3.6 }
    } else cam = poseFor('interior')
    options.onExploring?.(exploring)
    applyCamera()
    start()
  }

  function toggleHearth(): void {
    if (view !== 'interior' || !interior) return
    hearthLit = !hearthLit
    interior.setHearth(hearthLit)
    options.onHearth?.(hearthLit)
    ensureRunning()
  }

  function actAtTea(action: TeaAction): void {
    if (view !== 'tea' || (!petPresent && action !== 'pour') || !terrace?.act(action, isReduced())) return
    if (petPresent) rig?.play('idle')
    hideTip()
    start()
  }

  function isDirected(next: LobbyView): boolean {
    return next === 'tea' || next === 'interior'
  }

  function setPetLocation(next: LobbyView): void {
    if (!rig) return
    const parent = next === 'interior' ? scene : worldRoot
    petModels?.moveTo(parent)
    if (contactShadow) parent.add(contactShadow)
    rig.play('idle')
    if (next === 'tea' && terrace) rig.ground.copy(terrace.waiting())
    else if (next === 'interior' && interior) rig.ground.copy(entry < 1 ? interior.spawn : interior.arrival)
    else rig.ground.copy(gardenFoot ?? markerChar)
    rig.root.position.copy(rig.ground)
    if (!isDirected(next)) gardenFoot = null
  }

  function setView(next: LobbyView, force = false, panorama?: PanoramaFraming): void {
    if (next === 'close' && !petPresent) return
    if ((next === 'tea' && !terrace) || (next === 'interior' && !interior) || (next === 'potting' && !potting)) return
    const previous = view
    const wasInterior = view === 'interior'
    const wasClose = view === 'close'
    if (next === view && !camAnim && !force) {
      applyCamera()
      return
    }
    if (previous !== next) {
      if (exploring) setExploring(false)
      if (previous === 'tea') terrace?.reset()
      if (!isDirected(previous) && isDirected(next) && rig) gardenFoot = rig.ground.clone()
      if (next === 'interior') {
        entry = !petPresent || isReduced() ? 1 : 0
        walkFacing = entry === 1 ? 0.25 : Math.PI
        walkSteps = 0
        interior?.setDoor(1 - entry)
      }
      if (isDirected(previous) || isDirected(next)) setPetLocation(next)
    }
    view = next
    container.dataset.view = view
    if (voxel) voxel.sky.visible = modeNow === 'sandbox' && view === 'home'
    options.onView?.(view)
    orbitVel = 0
    zoomGoal = null
    hideTip()
    const pose = poseFor(next)
    if (next === 'kunpeng' && panorama) {
      // 用当前比例和窗口构图，只带回用户选的转向与缩放，不回放旧惯性。
      pose.orbit = THREE.MathUtils.clamp(panorama.orbit, -pose.orbitLimit, pose.orbitLimit)
      pose.distance = THREE.MathUtils.clamp(pose.distance * panorama.distanceRatio, pose.zoomMin, pose.zoomMax)
    }
    cam.orbitLimit = pose.orbitLimit
    cam.zoomMin = pose.zoomMin
    cam.zoomMax = pose.zoomMax
    setInteriorVisibility(next === 'interior')
    if (isReduced() || wasInterior || next === 'interior') {
      cam = clonePose(pose)
      camAnim = null
      applyCamera()
      start()
      return
    }
    const from = clonePose(cam)
    if (wasClose && next !== 'close') from.target.copy(cameraTarget)
    camAnim = { from, to: pose, elapsed: 0, duration: 680 }
    applyCamera()
    start()
  }

  function setPetPresent(present: boolean): void {
    if (present === petPresent) return
    petPresent = present
    if (!present) {
      if (exploring) setExploring(false)
      if (view === 'interior' && interior) {
        entry = 1
        interior.setDoor(0)
      }
      if (view === 'tea') terrace?.reset()
      if (view === 'close') setView('home')
      rig?.play('idle')
      hideTip()
    } else {
      if (isDirected(view)) setPetLocation(view)
      nextPetWalkAt = time + 32
    }
    if (rig) rig.root.visible = present
    if (contactShadow) contactShadow.visible = present
    applyCamera()
    start()
  }

  // ── 环境 / 颜色 / 灯光 ────────────────────────────────────────────────────────
  function resolveProp(state: LobbyState): 'lantern' | 'lamp' | 'grove' {
    const chosen = state.props === 'auto' ? themeFor(state.theme).props : state.props
    return chosen === 'lamp' || chosen === 'grove' ? chosen : 'lantern'
  }

  function paintGeometry(geometry: THREE.BufferGeometry, color: THREE.Color | ((x: number, y: number, z: number) => THREE.Color)): THREE.BufferGeometry {
    const position = geometry.attributes.position
    const colors = new Float32Array(position.count * 3)
    for (let i = 0; i < position.count; i++) {
      const c = typeof color === 'function' ? color(position.getX(i), position.getY(i), position.getZ(i)) : color
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
  }

  function targetColorsFor(state: LobbyState): StageTheme {
    return stageTheme(curSky, state.season, state.weather, state.cold, themeFor(state.theme).palette)
  }

  function applyLookValues(dt: number, snap: boolean): void {
    if (goal.mode !== modeNow) switchMode(goal.mode)
    applyProfileLook(goal.petProfile)
    const targetLook = lookFor(goal)
    const k = snap ? 1 : 1 - Math.exp(-dt * 2.6)
    for (const name of Object.keys(curLook) as (keyof LookState)[]) curLook[name] += (targetLook[name] - curLook[name]) * k
    daylightNow = resolveDaylight(curSky)

    const targetTheme = targetColorsFor(goal)
    const kc = snap ? 1 : 1 - Math.exp(-dt * 3.2)
    curColors.skyTop.lerp(tempColor.set(targetTheme.skyTop), kc)
    curColors.skyBottom.lerp(tempColor.set(targetTheme.skyBottom), kc)
    curColors.far.lerp(tempColor.set(targetTheme.far), kc)
    curColors.mid.lerp(tempColor.set(targetTheme.mid), kc)
    curColors.ground.lerp(tempColor.set(targetTheme.ground), kc)

    const theme = themeFor(goal.theme)
    const daylight = daylightNow
    const nightMix = daylight.nightMix
    const overcastMap = theme.light.overcast.byWeather[goal.weather]
    const overcast = overcastMap
    const cloudP = THREE.MathUtils.clamp(curLook.cloud, 0, 1.2)
    const fogP = THREE.MathUtils.clamp(Math.max(curLook.fog, curLook.rain * 0.24, curLook.snow * 0.32), 0, 1)

    // 可见的日月方向（天幕上）与打光方向（镜头这一侧）
    const progress = daylight.keyProgress
    const altitude = daylight.keyAltitude
    const sunlightShare = daylight.sunFade
    const moonShare = daylight.moonFade * (1 - daylight.sunFade)
    const bodyProgress = daylight.sunFade >= moonShare ? (curSky.sunProgress ?? curSky.nadirProgress) : daylight.moonProgress
    const bodyAltitude = daylight.sunFade >= moonShare ? curSky.sunAltitude : curSky.moonAltitude
    skyBodyDir(bodyProgress, bodyAltitude, envSunDirNow)
    keyLightDir(progress, altitude, key.position)
    key.position.multiplyScalar(26)
    key.target.position.set(0, 0.7, 0)

    // 颜色
    const sunBase = tempColor.set(theme.light.key.colour).lerp(tempColorB.set(theme.light.key.warm), Math.min(1, daylight.warmK * 1.1))
    const sunColorKey = sunBase.clone()
    const moonColor = new THREE.Color('#a9bcff')
    key.color.copy(sunColorKey).lerp(moonColor, 1 - Math.min(1, sunlightShare))
    const sunIntensity = sunlightShare * curLook.sunKey * 4.0
    const moonIntensity = moonShare * curLook.sunKey * 1.55
    key.intensity = sunIntensity + moonIntensity
    key.castShadow = key.intensity > 0.05

    // 环境光
    const fill = theme.light.fill
    const over = theme.light.overcast
    const fillSky = new THREE.Color(fill.sky).lerp(new THREE.Color(over.sky), overcast)
    const fillGround = new THREE.Color(fill.ground).lerp(new THREE.Color(over.ground), overcast)
    fillSky.lerp(tempColor.set('#7b93d8'), nightMix * 0.78)
    fillGround.lerp(tempColorB.set('#2f3b5a'), nightMix * 0.8)
    hemi.color.copy(fillSky)
    hemi.groundColor.copy(fillGround)
    hemi.intensity = (0.46 + 0.27 * daylight.dayK) * (1 - cloudP * 0.08)

    rim.color.copy(tempColor.set('#b9d3ff').lerp(tempColorB.set('#ffd0a0'), Math.min(1, daylight.warmK * 0.9)))
    rim.intensity = 0.48 + 0.42 * daylight.dayK + 0.17 * daylight.warmK
    rim.position.set(-key.position.x * 0.52 + 5, 8, -9)

    // 天空与雾：雾天也不能把整座岛吞掉。相机离岛心约 24，near/far 让岛心落在雾的
    // 前中段——近处草和小屋仍看得清，岛后、鲲鹏的尾巴与远处的云海才一层层隐进雾里。
    // 首页抬高机位后，雾从 17 开始进入。近处石灯、步道留清楚的轮廓，朦胧感交给岛后与云海。
    const fog = scene.fog as THREE.Fog
    fog.color.copy(curColors.skyBottom).lerp(white, 0.22 - 0.14 * fogP).multiplyScalar(1 - 0.04 * fogP)
    if (view === 'kunpeng') {
      // 全景机位退到五十开外：雾要跟着推远，不然整只鲲鹏会被洗白；雾天仍让远侧淡淡隐进云气。
      fog.near = THREE.MathUtils.lerp(96, 38, fogP)
      fog.far = THREE.MathUtils.lerp(235, 140, fogP)
    } else {
      fog.near = THREE.MathUtils.lerp(26, 17, fogP)
      fog.far = THREE.MathUtils.lerp(78, 50, fogP)
    }

    // 四季的颜色
    const tint = SEASON_TINT[goal.season]
    const kt = snap ? 1 : 1 - Math.exp(-dt * 2.2)
    materials.pine.color.lerp(tempColor.set(tint.pine), kt)
    materials.round.color.lerp(tempColor.set(tint.round), kt)
    materials.bush.color.lerp(tempColor.set(tint.bush), kt)
    materials.grass.color.lerp(tempColor.set(tint.grass), kt)
    materials.terrain.color.lerp(tempColor.set(tint.terrain), kt)
    frostNow += ((goal.season === 'winter' ? 1 : 0) - frostNow) * kt
    shared.frost.value = frostNow
    materials.water.color.copy(curColors.mid).lerp(tempColor.set('#2f95ac'), 0.7).multiplyScalar(1 - nightMix * 0.25)
    // 冬天池水结一层薄冰：颜色偏淡蓝、反光更糊一点，两种模式下都好看。
    const winterK = goal.season === 'winter' ? 1 : 0
    if (winterK) materials.water.color.lerp(tempColor.set('#8cc2d8'), 0.38 * kt)
    materials.water.roughness += ((winterK ? 0.24 : 0.06) - materials.water.roughness) * kt
    materials.water.opacity += ((winterK ? 0.92 : 0.86) - materials.water.opacity) * kt
    // 冬天结了薄冰，冰下的锦鲤也淡一点；春夏秋就清清楚楚地在水面下游。
    const koiNow = materials.island.Koi as THREE.MeshStandardMaterial | undefined
    if (koiNow) koiNow.opacity += ((winterK ? 0.4 : 1) - koiNow.opacity) * kt
    if (flowersObject) flowersObject.visible = goal.season === 'spring' || goal.season === 'summer'

    // 池塘里的睡莲叶：春夏铺开，秋天转黄，冬天沉下去；花只在春夏开。
    const padTint = goal.season === 'spring' ? '#6cae66' : goal.season === 'summer' ? '#5a9c5a' : goal.season === 'autumn' ? '#9a9557' : '#7c8f74'
    padMaterialA?.color.lerp(tempColor.set(padTint), kt)
    padMaterialB?.color.lerp(tempColorB.set(padTint).offsetHSL(0, -0.03, 0.06), kt)
    for (const pad of lilyPads) pad.mesh.visible = view !== 'interior' && modeNow === 'diorama' && goal.season !== 'winter'
    if (lotusGroup) lotusGroup.visible = view !== 'interior' && modeNow === 'diorama' && (goal.season === 'spring' || goal.season === 'summer')
    if (voxel) {
      voxel.pads.visible = view !== 'interior' && modeNow === 'sandbox' && goal.season !== 'winter'
      voxel.lotus.visible = view !== 'interior' && modeNow === 'sandbox' && (goal.season === 'spring' || goal.season === 'summer')
      voxel.pads.scale.setScalar(0.78 + 0.34 * Math.min(1, Math.max(0, garden.nature)))
      voxel.lotus.scale.setScalar(1.12 * (0.8 + 0.3 * Math.min(1, Math.max(0, garden.nature))))
      voxel.tintClouds(nightMix, curColors.skyBottom as THREE.Color, cloudP)
    }

    // 雪与湿
    shared.snow.value = smooth(0, 1, snowCover)
    shared.wet.value = THREE.MathUtils.clamp(wetness, 0, 1)
    shared.wind.value = curLook.wind * windGust(time)
    shared.snowColor.value.setRGB(theme.light.snow[0], theme.light.snow[1], theme.light.snow[2]).lerp(white, 0.25)

    // 院中摆设：石灯笼 / 木杆园灯 / 小树和石头
    const kind = resolveProp(goal)
    if (kind !== propKindNow) {
      propKindNow = kind
      if (lampCollider) {
        if (kind === 'lamp') {
          lampCollider.position.set(markerLamp.x, markerLamp.y + 1.32, markerLamp.z)
          lampCollider.scale.setScalar(1.4)
        } else {
          // 石灯笼一直在岛上：没选园灯时，点到的是它。
          lampCollider.position.set(markerLantern.x, markerLantern.y + 0.1, markerLantern.z)
          lampCollider.scale.setScalar(0.95)
        }
      }
      if (view === 'lamp') setView('lamp', true)
    }
    refreshProps()

    // 门窗的灯：手动点亮 > 跟随天色 > 手动熄灭
    const lamp = garden.lampMode === 'on' ? 1 : garden.lampMode === 'off' || goal.nightLight === 'natural' ? 0 : Math.max(daylight.lampLevel, daylight.warmK * 0.62)
    const lampFade = 1 - THREE.MathUtils.clamp(curLook.fog * 0.3 + curLook.rain * 0.15, 0, 0.5)
    // 岛上的石灯笼是场景本身的一部分，不管院里另选了哪套摆设，夜里都会亮；
    // 「园灯」摆设再额外点亮木杆上的那盏灯。
    const gardenLamp = kind === 'lamp' ? lamp : 0
    materials.window.emissiveIntensity = 0.12 + lamp * 3.0 * lampFade
    materials.lantern.emissiveIntensity = 0.12 + lamp * 3.6 * lampFade
    windowLight.intensity = lamp * 4.6 * lampFade
    lanternLight.intensity = lamp * 5.2 * lampFade
    for (const light of pathLights) {
      light.intensity = goal.mode === 'sandbox' || view === 'interior' ? 0 : lamp * lampFade * 0.94
    }
    potting?.setLamp(view === 'potting' ? lamp * lampFade : 0)
    if (lampBulbMat) lampBulbMat.emissiveIntensity = 0.25 + gardenLamp * 5.0 * lampFade
    if (lampLight) lampLight.intensity = gardenLamp * 7.5 * lampFade
    if (voxel) voxel.lampLight.intensity = gardenLamp * 7.5 * lampFade
    // 雾天灯火的光晕：晴夜只留一点底光，雾/雨/雪里水汽把灯光晕开，光晕也略微变大。
    if (haloGroup) {
      const haze = THREE.MathUtils.clamp(curLook.fog + curLook.snow * 0.34 + curLook.rain * 0.3, 0, 1)
      const haloK = 0.08 + 0.52 * haze
      haloGroup.visible = view !== 'interior' && lamp > 0.004
      for (const halo of lightHalos) {
        const level = (halo.source === 'lamp' ? gardenLamp : lamp) * haloK
        const mat = halo.sprite.material as THREE.SpriteMaterial
        mat.opacity = level
        halo.sprite.visible = level > 0.004
        const size = halo.base * (1 + 0.32 * haze)
        halo.sprite.scale.set(size, size, 1)
      }
    }

    // 曝光：夜里略抬一点，雪天略收一点；方块世界再亮一点、饱和一点。
    renderer.toneMappingExposure = 1.0 + nightMix * 0.12 - cloudP * 0.03
    finishPass.uniforms.uGrain.value = goal.mode === 'sandbox' ? 0.03 : 0.008
    finishPass.uniforms.uSaturation.value = goal.mode === 'sandbox' ? 1.26 : 1.04
    // 雾天整体会被雾色抬亮变平，补一点点对比把近景轮廓压回来（仍保持灰蒙蒙的观感）。
    finishPass.uniforms.uContrast.value = (goal.mode === 'sandbox' ? 1.07 : 1.025) + (view === 'interior' ? 0 : Math.min(1, curLook.fog) * 0.04)

    // 后期
    bloom.strength = 0.24 + lamp * 0.28 + daylight.warmK * 0.1 + (goal.mode === 'sandbox' ? 0.04 : 0)
    finishPass.uniforms.uVignette.value = (goal.mode === 'sandbox' ? 0.4 : 0.21) + cloudP * 0.06
    finishPass.uniforms.uTime.value = time

    // 环境贴图（节流重建）
    scene.environmentIntensity = 0.22 + 0.16 * daylight.dayK
    envSunColorNow.copy(sunColorKey).lerp(white, 0.25)
    envSunLevelNow = Math.max(0.25, daylight.sunFade * (1 - cloudP * 0.75) + daylight.moonFade * 0.25)

    // 小屋里面：太阳、天光和院里的灯都收起来，只留屋里的壁炉和吊灯。
    if (view === 'interior') {
      key.intensity = 0
      key.castShadow = false
      rim.intensity = 0
      hemi.intensity = 0.12
      windowLight.intensity = 0
      lanternLight.intensity = 0
      if (lampLight) lampLight.intensity = 0
      renderer.toneMappingExposure = 1.02
      bloom.strength = 0.3
      fog.near = 180
      fog.far = 420
      finishPass.uniforms.uVignette.value = 0.28
    }
  }

  function updateWeatherAccumulation(dt: number): void {
    if (dt <= 0) return
    if (goal.weather === 'rain') wetness = Math.min(1, wetness + dt / WET_SECONDS[goal.strength])
    else wetness = Math.max(0, wetness - dt / (goal.weather === 'snow' ? 200 : 120))
    if (goal.weather === 'snow') snowCover = Math.min(1, snowCover + dt / SNOW_SECONDS[goal.strength])
    else if (goal.weather === 'rain') snowCover = Math.max(0, snowCover - dt / MELT_SECONDS_IN_RAIN)
    else snowCover = Math.max(0, snowCover - dt / MELT_SECONDS)
  }

  function buildSlice(): Slice {
    const daylight = daylightNow
    const fine = goal.weather === 'sun' || goal.weather === 'partly' || goal.weather === 'cloud'
    const nightMix = daylight.nightMix
    const warmK = daylight.warmK
    const sunColor = sliceSunColor.set(daylightNightKey()).lerp(sliceWarmColor, Math.min(1, warmK * 1.15))
    const cloudTint = sliceCloudTint.set('#ffffff').lerp(curColors.skyBottom, 0.3 + 0.35 * nightMix).lerp(sunColor, 0.16 * warmK)
    // 雾天的雾带少混一点白、更贴近天光本色，别把岛面糊成一片亮灰。
    const mistTint = sliceMistTint.copy(curColors.skyBottom).lerp(white, 0.4 - 0.18 * Math.min(1, curLook.fog))
    const windDir = goal.windDirection
    const windX = windDir === null ? 1 : Math.max(0.3, Math.cos((windDir * Math.PI) / 180))

    const firefly = curLook.firefly * smooth(0.42, 0.72, nightMix)
    const butterfly = curLook.butterfly * smooth(0.25, 0.6, daylight.dayK)
    // 花瓣和落叶是从树冠上飘下来的：小树苗和小树还没有花、叶子也少，等茂盛了才慢慢多起来。
    const treeShed = tree ? (tree.stage >= 3 ? 1 : tree.stage === 2 ? 0.4 : 0) : 1
    const petals = curLook.petals * treeShed * (1 - THREE.MathUtils.clamp(curLook.rain * 0.6 + curLook.snow, 0, 1))
    const leaves = curLook.leaves * treeShed * (1 - THREE.MathUtils.clamp(curLook.rain * 0.6 + curLook.snow, 0, 1))
    const birds = curLook.birds * (1 - THREE.MathUtils.clamp(curLook.fog + curLook.rain + curLook.snow, 0, 1))
    const dragonfly = curLook.dragonfly * smooth(0.3, 0.65, daylight.dayK) * (1 - THREE.MathUtils.clamp(curLook.rain * 0.8 + curLook.snow + curLook.fog * 0.6, 0, 1))

    const cold = (goal.temperature !== null ? goal.temperature <= 2 : snowCover > 0.4) && goal.weather !== 'rain'
    const weatherClear = goal.weather === 'sun' || goal.weather === 'partly'
    // 雾里看不见日月星：雾天把日辉、月光和星星都压下去，只留一片柔和的天光。
    const fogVeil = 1 - Math.min(1, curLook.fog) * 0.88
    const sunLevel = daylight.sunFade * (1 - Math.min(1, curLook.cloud) * 0.82) * fogVeil
    const moonLevel = daylight.moonFade * (1 - Math.min(1, curLook.cloud) * 0.72) * fogVeil
    const starLevel = daylight.starLevel * (1 - Math.min(1, curLook.cloud) * 1.05) * (fine ? 1 : 0.2) * (1 - Math.min(1, curLook.fog))
    // 雨后转晴、太阳还在地平线上时，天边才挂一道淡彩虹；雨越大、湿得越透，彩虹越明显，然后随地面变干慢慢淡去。
    const rainbow = weatherClear && daylight.dayK > 0.35 ? smooth(0.3, 0.75, wetness) * smooth(0.35, 0.65, daylight.dayK) : 0
    rainbowNow = rainbow
    const mouth = petPresent && rig ? rig.mouth() : null
    void tempColor

    return {
      time,
      dt: 0,
      reduced: isReduced(),
      skyTop: curColors.skyTop,
      skyBottom: curColors.skyBottom,
      sunColor,
      cloudTint,
      mistTint,
      sunDir: envSunDirNow,
      moonDir: keyLightDirMoon(dirMoon),
      sunLevel: Math.max(0, sunLevel),
      moonLevel: Math.max(0, moonLevel),
      starLevel: Math.max(0, starLevel),
      wind: curLook.wind * windGust(time),
      windX,
      cloud: curLook.cloud,
      fog: curLook.fog,
      rain: curLook.rain,
      snow: curLook.snow,
      rainbow,
      pano: wingOpen,
      petals,
      leaves,
      firefly,
      butterfly,
      dragonfly,
      birds,
      smoke: curLook.smoke,
      clearNight: weatherClear && daylight.starLevel > 0.5 && curLook.cloud < 0.25,
      cold,
      mouth,
      chimney: markerChimney,
      pond: markerWater,
      pondY,
      treeTop,
    }
  }

  const dirMoon = new THREE.Vector3(0.3, 0.4, -0.8)
  const chimneyWorld = new THREE.Vector3()
  const pondWorld = new THREE.Vector3()
  const treeWorld = new THREE.Vector3()
  const slice: Slice = {
    time: 0,
    dt: 0,
    reduced: false,
    skyTop: new THREE.Color(),
    skyBottom: new THREE.Color(),
    sunColor: new THREE.Color(),
    cloudTint: new THREE.Color(),
    mistTint: new THREE.Color(),
    sunDir: new THREE.Vector3(),
    moonDir: new THREE.Vector3(),
    sunLevel: 0,
    moonLevel: 0,
    starLevel: 0,
    wind: 1,
    windX: 1,
    cloud: 0,
    fog: 0,
    rain: 0,
    snow: 0,
    rainbow: 0,
    pano: 0,
    petals: 0,
    leaves: 0,
    firefly: 0,
    butterfly: 0,
    dragonfly: 0,
    birds: 0,
    smoke: 0.4,
    clearNight: false,
    cold: false,
    mouth: null,
    chimney: markerChimney,
    pond: markerWater,
    pondY,
    treeTop,
  }

  function daylightNightKey(): THREE.Color {
    // 天体颜色：白天用主题的 key 色，黄昏偏暖；夜里换成月光。
    const theme = themeFor(goal.theme)
    const sun = new THREE.Color(theme.light.key.colour)
    const moon = new THREE.Color('#c3d2ff')
    return sunlightWeight() > 0.5 ? sun : moon
  }
  function sunlightWeight(): number {
    return daylightNow.sunFade
  }

  function keyLightDirMoon(out: THREE.Vector3): THREE.Vector3 {
    return skyBodyDir(curSky.moonProgress ?? (curSky.nadirProgress + 0.5) % 1, curSky.moonAltitude, out)
  }

  // ── 渲染循环 ─────────────────────────────────────────────────────────────────
  function renderFrame(): void {
    updateEnvironment()
    const t0 = performance.now()
    atmosphere.renderCloudSea(renderer, camera)
    composer.render()
    lastDrawMs = performance.now() - t0
  }

  function redraw(): void {
    renderFrame()
  }

  // 宠物和家具共用室内的地板坐标，视角裁切墙面不改变碰撞。
  function directPet(dt: number, rawDt: number, reduced: boolean) {
    if (!rig) return undefined
    if (view === 'tea' && terrace) {
      const pose = terrace.tick(dt, reduced)
      rig.ground.copy(pose.foot)
      motion.facing = pose.facing
      motion.scale = 1
      motion.steps = pose.steps
      motion.walking = pose.strideWeight > 0
      motion.strideWeight = pose.strideWeight
      motion.seated = pose.sit
      motion.sip = pose.sip
      motion.lean = pose.lean
      motion.inspect = pose.inspect
      motion.reach = pose.reach
      motion.savor = pose.savor
      return motion
    }
    if (view !== 'interior' || !interior) return undefined
    const room = interior
    motion.scale = roomScale
    motion.strideWeight = 1
    motion.walking = false
    motion.seated = motion.sip = 0
    motion.lean = motion.inspect = motion.reach = motion.savor = 0
    if (entry < 1) {
      entry = reduced ? 1 : Math.min(1, entry + rawDt / 1.6)
      rig.ground.lerpVectors(interior.spawn, interior.arrival, entry)
      interior.setDoor(1 - smooth(0.35, 0.95, entry))
      walkFacing = THREE.MathUtils.lerp(Math.PI, 0.25, smooth(0.72, 1, entry))
      walkSteps = entry * 4.5
      motion.walking = entry < 0.89
    }
    if (exploring && heldMovement.size && rawDt > 0) {
      const side = Number(heldMovement.has('KeyD')) - Number(heldMovement.has('KeyA'))
      const front = Number(heldMovement.has('KeyW')) - Number(heldMovement.has('KeyS'))
      if (side || front) {
        const length = Math.hypot(side, front)
        const speed = 1.62 * rawDt / length
        const orbit = cam.orbit
        const dx = (Math.cos(orbit) * side - Math.sin(orbit) * front) * speed
        const dz = (-Math.cos(orbit) * front - Math.sin(orbit) * side) * speed
        const from = rig.ground
        movingFoot.copy(from)
        const radius = 0.35 * (goal.petProfile.size ?? 1)
        const walkAxis = (x: number, z: number): void => {
          if (room.isWalkable(x, z, radius)) movingFoot.set(x, from.y, z)
        }
        if (dx) walkAxis(from.x + dx, from.z)
        if (dz) walkAxis(movingFoot.x, from.z + dz)
        const moved = Math.hypot(movingFoot.x - from.x, movingFoot.z - from.z)
        if (moved > 0.00001) {
          from.copy(movingFoot)
          walkSteps += moved / 0.66
          motion.walking = true
          applyCamera()
        }
        const facing = Math.atan2(dx, dz)
        const turn = facing - walkFacing
        walkFacing += Math.atan2(Math.sin(turn), Math.cos(turn)) * (reduced ? 1 : 1 - Math.exp(-rawDt * 18))
      }
    }
    motion.facing = walkFacing
    motion.steps = walkSteps
    return motion
  }

  function frame(now: number): void {
    raf = 0
    const rawDt = lastFrame === 0 ? 0 : Math.min(0.06, (now - lastFrame) / 1000)
    const dtMs = lastFrame === 0 ? 0 : Math.min(60, now - lastFrame)
    lastFrame = now
    const reduced = isReduced()
    const studioFraming = petPreview && view === 'close' && petPresent && rig !== null
    const dt = reduced ? 0 : rawDt
    time += dt

    // 开场：把天色从早些时候走到现在
    if (opening) {
      opening.elapsed += dtMs
      const p = Math.min(1, opening.elapsed / opening.duration)
      const eased = p * p * (3 - 2 * p)
      const sample = opening.sample(opening.from + (opening.to - opening.from) * eased)
      const k = reduced ? 1 : 1 - Math.exp(-dtMs / 90)
      const target = sample as unknown as Record<string, number | boolean>
      const current = curSky as unknown as Record<string, number | boolean>
      for (const name of Object.keys(sample)) {
        if (typeof target[name] === 'number') current[name] = (current[name] as number) + ((target[name] as number) - (current[name] as number)) * k
      }
      curSky.morning = sample.morning
      if (p >= 1) opening = null
    } else if (goal) {
      // 天色向目标状态靠拢
      const k = reduced ? 1 : 1 - Math.exp(-dtMs / 320)
      const target = goal.sky as unknown as Record<string, number | boolean>
      const current = curSky as unknown as Record<string, number | boolean>
      for (const name of Object.keys(goal.sky)) {
        if (typeof target[name] === 'number') current[name] = (current[name] as number) + ((target[name] as number) - (current[name] as number)) * k
      }
      curSky.morning = goal.sky.morning
    }

    stepCamera(dtMs)
    if (!dragging && !reduced && orbitVel !== 0) {
      cam.orbit += orbitVel * dtMs
      if (cam.orbit > cam.orbitLimit || cam.orbit < -cam.orbitLimit) {
        cam.orbit = THREE.MathUtils.clamp(cam.orbit, -cam.orbitLimit, cam.orbitLimit)
        orbitVel = 0
      } else {
        orbitVel *= Math.exp(-dtMs / 200)
        if (Math.abs(orbitVel) < 0.00008) orbitVel = 0
      }
      applyCamera()
    }
    updateWeatherAccumulation(dt)
    applyLookValues(dt, reduced)

    // 灯光朝向随天空走
    const d = daylightNow
    const sunShare = d.sunFade
    const useMoon = sunShare < 0.35
    const kp = useMoon ? d.moonProgress : (curSky.sunProgress ?? curSky.nadirProgress)
    const ka = useMoon ? curSky.moonAltitude : curSky.sunAltitude
    keyLightDir(kp, ka, key.position)
    key.position.multiplyScalar(26)
    key.target.position.set(0, 0.7, 0)
    skyBodyDir(kp, ka, envSunDirNow)
    skyBodyDir(curSky.moonProgress ?? (curSky.nadirProgress + 0.5) % 1, curSky.moonAltitude, dirMoon)

    // 季节配饰 & 角色
    if (rig && petPresent) {
      if (!reduced && view === 'home' && time >= nextPetWalkAt) {
        const canWalk = !dragging && !opening && rig.getMood() === 'idle' && !hitTarget.matches(':hover')
        nextPetWalkAt = time + (canWalk ? 42 + Math.random() * 22 : 8)
        if (canWalk) rig.play('walk')
      }
      const walking = rig.getMood() === 'walk'
      rig.setLook(lookX, lookY)
      const directed = directPet(dt, rawDt, reduced)
      rig.update(dt, time, {
        reduced,
        season: goal.season,
        cold: (goal.temperature !== null ? goal.temperature <= 2 : snowCover > 0.4) && goal.weather !== 'rain',
        temperature: goal.temperature,
        snowCover,
        period: d.period,
        outfit: outfitSet ? garden.outfit : seasonalOutfit(goal.season),
        directed,
      })
      if (walking && view === 'close') {
        if (!studioFraming) applyCamera()
      } else if (walking && view !== 'interior') rig.placeHit(container, hitTarget, camera)
    }
    if (view === 'tea' && terrace) {
      if (!petPresent) terrace.tick(dt, reduced)
      terrace.updateProps(petPresent ? rig ?? undefined : undefined)
    }
    if (contactShadow?.visible) {
      const s = CHAR_SCALE * (view === 'interior' ? 0.83 : view === 'tea' ? 1.65 * goal.petProfile.size : 1.85)
      const foot = rig?.ground ?? markerChar
      contactShadow.position.set(foot.x, foot.y + (rig ? 0.007 : 0.022), foot.z)
      contactShadow.rotation.z = 0
      contactShadow.scale.set(s, s, 1)
      let opacity = (0.18 + 0.22 * d.dayK) * (1 - curLook.fog * 0.2)
      if (view === 'tea' && terrace) {
        // 接触影只贴到真实支撑面；移重心时淡出，不随角色一起抬到空中。
        if (motion.seated > 0.5) {
          contactShadow.position.copy(terrace.seat()).y += 0.008
          contactShadow.rotation.z = terrace.frameYaw
          contactShadow.scale.set(0.98, 0.57, 1)
          opacity *= smooth(0.58, 0.98, motion.seated)
        } else {
          contactShadow.position.y = terrace.deckHeight + 0.007
          opacity *= 1 - smooth(0.03, 0.44, motion.seated)
        }
      }
      ;(contactShadow.material as THREE.MeshBasicMaterial).opacity = opacity
    }

    // 池塘里的锦鲤（加上后来放进去的鱼苗）：慢慢巡游、偶尔摆尾加速，转弯时身子向弯内微微侧倾，
    // 尾巴交给摆尾着色器，池底还有一团跟着走的软影，鱼才像真的悬在水里。
    const t = time
    const boost = 1 + koiBoost * 1.7
    const shadowY = pondY - 0.135
    const showShadows = view !== 'interior' && modeNow === 'diorama'
    for (const fish of swimmers) {
      const drift = fish.drift
      // 泳速时快时慢：一个周期里轻轻加速、再滑行，解析求导保证朝向始终沿路线的切线。
      const wobA = 0.26 * Math.sin(t * 0.23 + fish.phase * 1.7) + 0.1 * Math.sin(t * 0.61 + fish.phase)
      const a = fish.phase + t * fish.speed * boost + wobA
      const da = fish.speed * boost + 0.26 * 0.23 * Math.cos(t * 0.23 + fish.phase * 1.7) + 0.1 * 0.61 * Math.cos(t * 0.61 + fish.phase)
      const x = markerWater.x + Math.cos(a) * fish.radius + Math.sin(a * 2.3 + fish.phase) * drift
      const z = markerWater.z + Math.sin(a) * fish.radius * 0.78 - Math.cos(a * 2.1 + fish.phase * 0.7) * drift * 0.6
      const gx = (-Math.sin(a) * fish.radius + Math.cos(a * 2.3 + fish.phase) * drift * 2.3) * da
      const gz = (Math.cos(a) * fish.radius * 0.78 + Math.sin(a * 2.1 + fish.phase * 0.7) * drift * 0.6 * 2.1) * da
      const y = markerWater.y - fish.depth + Math.sin(t * 1.4 + fish.phase) * fish.wobble
      const vy = Math.cos(t * 1.4 + fish.phase) * fish.wobble * 1.4
      const yaw = Math.atan2(-gz, gx)
      let dy = yaw - (fish.yaw ?? yaw)
      while (dy > Math.PI) dy -= Math.PI * 2
      while (dy < -Math.PI) dy += Math.PI * 2
      const yawNow = (fish.yaw ?? yaw) + dy * (1 - Math.exp(-dt * 7))
      fish.yaw = yawNow
      // 转弯时向弯内微微侧倾，像真的鱼一样。
      const rollGoal = THREE.MathUtils.clamp((dy / Math.max(1e-4, dt)) * 0.7, -0.4, 0.4)
      fish.roll = (fish.roll ?? 0) + (rollGoal - (fish.roll ?? 0)) * (1 - Math.exp(-dt * 4.5))
      const pitch = THREE.MathUtils.clamp(vy * 1.6, -0.12, 0.12)
      fish.obj.position.set(x, y, z)
      fish.obj.rotation.set(fish.roll, yawNow, pitch, 'YZX')
      fish.swimAmp = (0.85 + koiBoost * 0.55) * fish.wag
      if (fish.shadow) {
        const size = fish.obj.scale.x
        fish.shadow.visible = showShadows && fish.obj.visible
        fish.shadow.position.set(x, shadowY, z)
        fish.shadow.rotation.y = yawNow
        fish.shadow.scale.set(1.25 * size, 1, 0.64 * size)
      }
    }
    if (koiBoost > 0) koiBoost = Math.max(0, koiBoost - dt * 0.55)
    for (const pad of lilyPads) {
      if (!pad.mesh.visible) continue
      pad.mesh.position.y = pad.baseY + Math.sin(time * 0.9 + pad.phase) * 0.006
      pad.mesh.rotation.y = pad.drift + Math.sin(time * 0.32 + pad.phase) * 0.07
    }

    // 池塘的涟漪
    for (const ripple of pondRipples) {
      if (!ripple.active) continue
      ripple.t += dt
      const p = ripple.t / 1.1
      if (p >= 1) {
        ripple.active = false
        ripple.mesh.visible = false
        continue
      }
      const s = (0.35 + p * 2.2) * ripple.size
      ripple.mesh.scale.set(s, 1, s)
      ripple.material.opacity = Math.sin(Math.PI * p) * 0.5 * (1 - p * 0.35)
    }
    // 钓鱼的浮标
    if (fishing.active && bobber) {
      fishing.t += dt
      bobber.visible = true
      bobber.position.set(fishing.x, pondY + 0.045 + Math.sin(fishing.t * 4.2) * 0.012, fishing.z)
      if (!fishing.caught && fishing.t >= 1.2) {
        fishing.caught = true
        spawnRipple(fishing.x, fishing.z, 1.2)
        spawnRipple(markerWater.x, markerWater.z, 1.6)
        atmosphere.spawnSparkles(worldRoot.localToWorld(new THREE.Vector3(fishing.x, pondY + 0.55, fishing.z)))
        koiBoost = 1
      }
      if (fishing.t >= 1.55) {
        bobber.visible = false
        fishing.active = false
        const cb = fishing.onCatch
        fishing.onCatch = null
        cb?.()
      }
    } else if (bobber && !fishing.active) {
      bobber.visible = false
    }

    // 云海鲲鹏：整座「鲲鹏 + 小岛」在云海里慢慢游——整体轻轻起伏、偏航与侧倾（岛、草木、苔苔
    // 都在 worldRoot 里跟着一起走）。尾鳍比划翼稍晚发力，背上的庭院随躯干缓缓升沉。
    const wantOpen = view === 'kunpeng' ? 1 : 0
    wingOpen += (wantOpen - wingOpen) * (reduced ? 1 : 1 - Math.exp(-dt * 1.9))
    const cruise = sampleKunCruise(reduced ? 0 : time, wingOpen)
    worldRoot.rotation.set(cruise.bank, cruise.yaw, cruise.pitch)
    cruiseOffset.set(cruise.surge, cruise.heave, cruise.sway)
    worldRoot.position.set(0, islandY, 0).applyQuaternion(worldRoot.quaternion).add(cruiseOffset)
    if (view === 'potting') {
      potting?.step(dt, reduced, () => pottingArrival?.(), (point, fertilizer) => {
        if (fertilizer) atmosphere.spawnFertilize(point, .13 * islandScale)
        else atmosphere.spawnWater(point.clone().add(new THREE.Vector3(0, .31, 0)), .17 * islandScale, point.y, .38)
      })
    }
    if (!reduced && (view === 'tea' || view === 'potting' || studioFraming) && !camAnim) applyCamera()
    if (kunRoot) {
      const fold = 1 - wingOpen
      for (const tail of [kunTail, kunTailGlow]) {
        tail?.rotation.set(cruise.tailRoll, cruise.tailYaw, fold * 0.42 + cruise.tailPitch)
      }
      const flapBase = -0.88 * fold + wingOpen * 0.66
      for (const wing of [kunWingR, kunWingGlowR]) {
        wing?.rotation.set(flapBase + cruise.rightStroke, cruise.sweep, 0)
      }
      for (const wing of [kunWingL, kunWingGlowL]) {
        wing?.rotation.set(-flapBase - cruise.leftStroke, -cruise.sweep, 0)
      }
      if (kunPelvicR) kunPelvicR.rotation.x = cruise.pelvicStroke
      if (kunPelvicL) kunPelvicL.rotation.x = -cruise.pelvicStroke
      if (kunSail) {
        // 首页收翼时背后的羽帆整个收起来（藏在岛后，不在画面左缘露出翼角）；进全景展翼时随镜头拉远慢慢立起来。
        kunSail.scale.setScalar(Math.max(0.001, wingOpen))
        kunSail.rotation.x = Math.sin(time * 0.7 + 0.4) * 0.035
        kunSail.rotation.z = Math.sin(time * 0.47) * 0.025 + fold * 0.88
      }
      if (kunCrest) {
        // 首页收翼时龙角与鬃羽收在背脊后面（缩到很小、藏在岛后），全景展翼时再慢慢扬起来。
        kunCrest.scale.setScalar(0.22 + 0.78 * wingOpen)
        kunCrest.rotation.z = Math.sin(time * 0.6 + 0.8) * 0.03
        kunCrest.rotation.y = Math.sin(time * 0.5) * 0.025
      }
      // 眨眼：3.2–6.8 秒眨一下，偶尔连眨两下；睁眼时眼睛完整，合上时压成一道细缝。
      if (time >= kunBlinkNext) {
        kunBlinkStart = time
        kunBlinkNext = time + 3.2 + Math.random() * 3.6
        if (Math.random() < 0.22) kunBlinkAgain = time + 0.36
      }
      const blinkShape = (t: number): number => {
        const close = 0.075
        const hold = 0.045
        const open = 0.14
        if (t < 0 || t > close + hold + open) return 0
        if (t < close) return t / close
        if (t < close + hold) return 1
        return 1 - (t - close - hold) / open
      }
      const blink = Math.min(1, Math.max(blinkShape(time - kunBlinkStart), kunBlinkAgain >= 0 ? blinkShape(time - kunBlinkAgain) : 0))
      if (kunBlinkAgain >= 0 && time > kunBlinkAgain + 0.3) kunBlinkAgain = -1
      const eyeScaleY = 1 - 0.93 * blink
      if (kunEye) kunEye.scale.y = eyeScaleY
      if (kunEyeLight) kunEyeLight.scale.y = eyeScaleY
      // 呼吸：身体极轻地起伏——背脊与两胁慢慢鼓一点，频率和云海的整体起伏错开。
      if (kunBody) {
        const breath = Math.sin(time * 0.62 - 0.6)
        kunBody.scale.set(1, 1 + breath * 0.006, 1 + breath * 0.004)
      }
      if (kunWhiskers) {
        kunWhiskers.rotation.y = Math.sin(time * 0.65) * 0.035
        kunWhiskers.rotation.z = Math.sin(time * 0.5 + 1.2) * 0.03
        kunWhiskers.rotation.x = Math.sin(time * 0.43) * 0.02
      }
      materials.kunGlow.opacity = smooth(0.2, 0.8, daylightNow.nightMix) * 0.92
    }

    // 院子里会动的小东西（小树也吃风，和草木用同一阵风）
    tree?.update(dtMs, time, curLook.wind * windGust(time))
    if (tree) treeTop.copy(tree.anchor)
    if (voxel && modeNow === 'sandbox') {
      voxel.sky.visible = goal.mode === 'sandbox' && view === 'home'
      voxel.update(dt, time, curLook.wind * windGust(time), garden.fishFry, koiBoost, daylightNow.nightMix, cruise)
    }
    doorRig?.update(dtMs)
    mailBadge?.update(time)
    if (mailBadge) mailBadge.sprite.visible = garden.unread > 0 && view === 'home'
    if (interior && view === 'interior') interior.update(time, dtMs, curColors.skyTop, curColors.skyBottom)

    // 粒子与天空
    const s = buildSlice()
    Object.assign(slice, s)
    slice.dt = dt
    slice.reduced = reduced
    // 全景里鲲鹏展翼时，云海多出几缕贴着身侧与尾后拖出的云雾。
    slice.pano = wingOpen
    slice.skyTop = curColors.skyTop
    slice.skyBottom = curColors.skyBottom
    slice.sunDir = envSunDirNow
    slice.moonDir = dirMoon
    slice.chimney = worldRoot.localToWorld(chimneyWorld.copy(markerChimney))
    slice.pond = worldRoot.localToWorld(pondWorld.copy(markerWater))
    slice.pondY = slice.pond.y
    slice.treeTop = worldRoot.localToWorld(treeWorld.copy(treeTop))
    atmosphere.update(slice, studioFraming ? camera.position.distanceTo(cameraTarget) : 0)

    // 水面波纹慢慢流
    materials.waterNormal.offset.x = (time * 0.012) % 1
    materials.waterNormal.offset.y = (time * 0.008) % 1
    shared.time.value = time

    renderFrame()

    // 自适应画质：一小段时间的平均帧时偏高，就降一档分辨率（只降不升，避免来回跳）。
    if (!reduced && lastDrawMs > 0) {
      frameTimes.push(dtMs)
      if (frameTimes.length >= 45) {
        const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length
        frameTimes.length = 0
        if (avg > 24 && quality < qualityFactors.length - 1 && now - lastQualityDrop > 1200) {
          quality++
          lastQualityDrop = now
          syncRenderSize(renderWidth, renderHeight)
        }
      }
    }

    const shouldContinue = !reduced || (exploring && heldMovement.size > 0) || camAnim !== null || zoomGoal !== null || opening !== null || dirty
    dirty = false
    if (shouldContinue && !document.hidden) raf = requestAnimationFrame(frame)
    else lastFrame = 0
  }

  function start(): void {
    if (!raf && !document.hidden) {
      lastFrame = 0
      raf = requestAnimationFrame(frame)
    }
  }

  function ensureRunning(): void {
    if (isReduced()) {
      // 减少动态：只在需要时画一帧
      redraw()
      dirty = false
    } else start()
  }

  // ── 加载模型 ─────────────────────────────────────────────────────────────────
  function buildProps(group: THREE.Group): void {
    lanternGlowDiorama = group.getObjectByName('LanternGlow') ?? null
    lanternGlowMesh = lanternGlowDiorama

    // 木杆园灯：一根弯臂上挂着一盏暖灯，比石灯笼高，夜里照亮更大一片草地。
    const lamp = new THREE.Group()
    lamp.position.copy(markerLamp)
    const postMat = new THREE.MeshStandardMaterial({ color: '#4d3d31', roughness: 0.82 })
    propOwned.push(postMat)
    const wood = (radiusTop: number, radiusBottom: number, height: number, segments: number): THREE.Mesh => {
      const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments)
      propOwned.push(geometry)
      const mesh = new THREE.Mesh(geometry, postMat as THREE.Material)
      mesh.castShadow = true
      mesh.receiveShadow = true
      return mesh
    }
    const post = wood(0.07, 0.115, 2.4, 10)
    post.position.y = 1.2
    const arm = wood(0.045, 0.05, 0.68, 8)
    arm.rotation.z = -Math.PI / 2 + 0.22
    arm.position.set(0.3, 2.28, 0)
    const capGeo = new THREE.ConeGeometry(0.25, 0.18, 12)
    propOwned.push(capGeo)
    const capMesh = new THREE.Mesh(capGeo, postMat)
    capMesh.position.set(0.56, 2.24, 0)
    capMesh.castShadow = true
    const bulbGeo = new THREE.SphereGeometry(0.13, 18, 12)
    propOwned.push(bulbGeo)
    lampBulbMat = new THREE.MeshStandardMaterial({ color: '#ffe6b8', emissive: new THREE.Color('#ffb257'), emissiveIntensity: 0.25, roughness: 0.4 })
    propOwned.push(lampBulbMat)
    const bulb = new THREE.Mesh(bulbGeo, lampBulbMat)
    bulb.position.set(0.56, 2.05, 0)
    const ringGeo = new THREE.TorusGeometry(0.15, 0.018, 6, 20)
    propOwned.push(ringGeo)
    const ringMesh = new THREE.Mesh(ringGeo, postMat)
    ringMesh.rotation.x = Math.PI / 2
    ringMesh.position.copy(bulb.position)
    lampLight = new THREE.PointLight(0xffb45a, 0, 11, 1.8)
    lampLight.position.set(0.56, 1.98, 0)
    lamp.add(post, arm, capMesh, bulb, ringMesh, lampLight)
    lamp.visible = false
    lampGroup = lamp
    lampGroupDiorama = lamp
    worldRoot.add(lamp)

    // 小树和三块石头：用岛上同一套材质（同样的季节颜色、风、雪），所以它和岛是一体的。
    // 摆在院子右前方、池塘边上，和右边小桥后头那棵要养大的树一前一后呼应，也不挡住左边的信箱。
    const grove = new THREE.Group()
    const ox = GROVE_SPOT.x
    const oz = GROVE_SPOT.z
    const oy = groundAt(ox, oz) + 0.01
    const barkColor = (x: number, y: number, z: number): THREE.Color => {
      const angle = Math.atan2(z - oz, x - ox)
      const streak = 0.5 + 0.5 * Math.sin(angle * 6 + y * 1.7)
      return new THREE.Color('#5e4636').multiplyScalar(0.78 + 0.32 * streak + 0.1 * ((y - oy) / 1.4))
    }
    const trunkGeo = paintGeometry(new THREE.CylinderGeometry(0.075, 0.14, 1.0, 10).translate(ox, oy + 0.5, oz), barkColor)
    propOwned.push(trunkGeo)
    const trunk = new THREE.Mesh(trunkGeo, materials.bark)
    trunk.castShadow = true
    trunk.receiveShadow = true
    grove.add(trunk)
    const flareGeo = paintGeometry(new THREE.CylinderGeometry(0.11, 0.21, 0.16, 10).translate(ox, oy + 0.075, oz), barkColor)
    propOwned.push(flareGeo)
    const flare = new THREE.Mesh(flareGeo, materials.bark)
    flare.castShadow = true
    flare.receiveShadow = true
    grove.add(flare)
    for (const side of [-1, 1] as const) {
      const branchGeo = paintGeometry(new THREE.CylinderGeometry(0.03, 0.055, 0.5, 7).translate(0, 0.25, 0), barkColor)
      propOwned.push(branchGeo)
      const branch = new THREE.Mesh(branchGeo, materials.bark)
      branch.rotation.set(side * 0.16, side * 0.4, -side * 0.68)
      branch.position.set(ox + side * 0.05, oy + (side < 0 ? 0.86 : 0.94), oz + side * 0.02)
      branch.castShadow = true
      grove.add(branch)
    }
    // 叶团和可交互小树一样，用平滑法线的球体揉出几道起伏，不再是一颗颗光溜溜的球。
    for (const [index, [dx, dy, dz, radius, shade]] of (
      [
        [-0.24, 1.42, 0.04, 0.46, 0.82],
        [0.3, 1.56, -0.06, 0.42, 0.94],
        [0.02, 1.82, 0.06, 0.38, 1.02],
        [-0.02, 1.28, -0.22, 0.32, 0.78],
        [0.18, 1.34, 0.22, 0.3, 0.86],
      ] as [number, number, number, number, number][]
    ).entries()) {
      const raw = new THREE.SphereGeometry(radius, 14, 10)
      const rp = raw.attributes.position
      for (let v = 0; v < rp.count; v++) {
        const ux = rp.getX(v) / radius
        const uy = rp.getY(v) / radius
        const uz = rp.getZ(v) / radius
        const lump = Math.sin(ux * 3.3 + index * 1.9 + uy * 2.1) * Math.cos(uz * 2.9 - uy * 1.3 + 0.5)
        const fine = Math.sin(ux * 6.1 + uz * 5.3 + index * 2.3) * Math.sin(uy * 5.9 + ux * 2.4)
        const f = 1 + 0.15 * lump + 0.06 * fine
        rp.setXYZ(v, ux * radius * f, uy * radius * f * 0.92, uz * radius * f)
      }
      raw.translate(ox + dx, oy + dy, oz + dz)
      raw.computeVertexNormals()
      const leafGeo = paintGeometry(raw, (x, y, z) => {
        const n = 0.9 + 0.2 * ((Math.sin(x * 7.3 + y * 6.1 + z * 5.7) + 1) * 0.5)
        const top = 0.86 + 0.2 * ((y - (oy + 1.3)) / 0.8)
        const v = THREE.MathUtils.clamp(shade * n * top, 0.5, 1.25)
        return new THREE.Color(v, v, v)
      })
      propOwned.push(leafGeo)
      const leaf = new THREE.Mesh(leafGeo, materials.bush)
      leaf.castShadow = true
      leaf.receiveShadow = true
      grove.add(leaf)
    }
    for (const [dx, dz, radius, tone] of [
      [0.62, 0.3, 0.25, 0.62],
      [0.96, 0.02, 0.16, 0.56],
      [0.5, -0.32, 0.13, 0.68],
    ] as [number, number, number, number][]) {
      const stoneGeo = paintGeometry(new THREE.IcosahedronGeometry(radius, 2).scale(1, 0.72, 1).translate(ox + dx, oy + radius * 0.36, oz + dz), new THREE.Color(tone, tone * 0.97, tone * 0.9))
      propOwned.push(stoneGeo)
      const rock = new THREE.Mesh(stoneGeo, materials.stone)
      rock.castShadow = true
      rock.receiveShadow = true
      grove.add(rock)
    }
    grove.visible = false
    groveGroup = grove
    groveGroupDiorama = grove
    worldRoot.add(grove)
  }

  /** 池塘里的睡莲叶与一朵小莲花：给水面一点活的层次，锦鲤从叶下穿过。 */
  function buildPond(): void {
    const matA = new THREE.MeshStandardMaterial({ color: '#5a9c5a', roughness: 0.66, side: THREE.DoubleSide })
    const matB = new THREE.MeshStandardMaterial({ color: '#67a862', roughness: 0.62, side: THREE.DoubleSide })
    padMaterialA = matA
    padMaterialB = matB
    propOwned.push(matA, matB)
    const padGeoBase = new THREE.CircleGeometry(1, 24, 0.36, Math.PI * 2 - 0.52).rotateX(-Math.PI / 2)
    propOwned.push(padGeoBase)
    const pads: [number, number, number, number, number][] = [
      // 偏移 x、偏移 z、半径、朝向、明暗（0 深 1 浅）
      [-0.56, 0.42, 0.235, 0.4, 0],
      [0.54, 0.52, 0.18, 2.1, 1],
      [0.72, -0.34, 0.215, 4.2, 0],
      [-0.3, -0.62, 0.17, 1.2, 1],
      [0.06, 0.06, 0.135, 3.3, 0],
      [0.26, -0.7, 0.12, 5.4, 0],
    ]
    pads.forEach(([ox, oz, radius, angle, shade], index) => {
      const mesh = new THREE.Mesh(padGeoBase, shade > 0 ? matB : matA)
      const baseY = pondY + 0.018 + index * 0.0008
      mesh.position.set(markerWater.x + ox, baseY, markerWater.z + oz)
      mesh.rotation.y = angle
      mesh.scale.set(radius, radius, radius)
      mesh.receiveShadow = true
      mesh.renderOrder = 3
      worldRoot.add(mesh)
      lilyPads.push({ mesh, phase: index * 1.37 + 0.4, baseY, drift: angle, base: radius })
    })

    // 小莲花：两圈花瓣加一个黄蕊，开在最大的一片叶子上。
    const lotus = new THREE.Group()
    const petalMat = new THREE.MeshStandardMaterial({ color: '#f7b6c8', roughness: 0.52, side: THREE.DoubleSide })
    const coreMat = new THREE.MeshStandardMaterial({ color: '#f0cd6c', roughness: 0.55 })
    const petalGeo = new THREE.SphereGeometry(1, 10, 8)
    propOwned.push(petalMat, coreMat, petalGeo)
    const ring = (count: number, offset: number, reach: number, lift: number, tilt: number, scale: number): void => {
      for (let i = 0; i < count; i++) {
        const pivot = new THREE.Group()
        pivot.rotation.y = offset + (i / count) * Math.PI * 2
        const petal = new THREE.Mesh(petalGeo, petalMat)
        petal.scale.set(0.042 * scale, 0.092 * scale, 0.022 * scale)
        petal.position.set(reach, lift, 0)
        petal.rotation.z = -tilt
        petal.castShadow = false
        pivot.add(petal)
        lotus.add(pivot)
      }
    }
    ring(7, 0.1, 0.062, 0.052, 0.72, 1)
    ring(5, 0.5, 0.036, 0.07, 0.38, 0.72)
    const core = new THREE.Mesh(petalGeo, coreMat)
    core.scale.set(0.03, 0.024, 0.03)
    core.position.y = 0.056
    lotus.add(core)
    lotus.position.set(markerWater.x - 0.56, pondY + 0.03, markerWater.z + 0.42)
    lotus.scale.setScalar(1.12)
    worldRoot.add(lotus)
    lotusGroup = lotus
  }

  // ── 院子里的小东西：小树、房门、信箱、池塘、热区 ───────────────────────────

  let baseSwimmers: Swimmer[] = []
  let outfitSet = false
  const seasonalOutfit = (season: Season): GardenVisuals['outfit'] => ({
    scarf: season === 'winter',
    hat: season === 'summer',
    flower: season === 'spring',
    gloves: season === 'winter',
  })

  function sampleTerrain(mesh: THREE.Mesh | null, x: number, z: number): number | null {
    if (!mesh) return null
    raycaster.set(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0))
    const hits = raycaster.intersectObject(mesh, false)
    return hits.length > 0 ? hits[0].point.y : null
  }

  function terrainAt(x: number, z: number): number | null {
    return sampleTerrain(terrainProbe, x, z)
  }

  function groundAt(x: number, z: number): number {
    return terrainAt(x, z) ?? 0.1
  }

  function makeCollider(geometry: THREE.BufferGeometry, parent: THREE.Object3D = worldRoot): THREE.Mesh {
    const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false })
    propOwned.push(material, geometry)
    const mesh = new THREE.Mesh(geometry, material)
    parent.add(mesh)
    return mesh
  }

  function updateTreeCollider(): void {
    if (!tree || !treeCollider) return
    const a = tree.anchor
    treeCollider.position.set(a.x, a.y - 0.3, a.z)
    treeCollider.scale.setScalar(Math.max(0.75, tree.radius + 0.4))
  }

  function spawnRipple(x: number, z: number, size = 1): void {
    const slot = pondRipples.find((r) => !r.active)
    if (!slot) return
    slot.active = true
    slot.t = 0
    slot.x = x
    slot.z = z
    slot.size = size
    slot.material.opacity = 0.42
    slot.mesh.position.set(x, pondY + 0.022, z)
    slot.mesh.scale.set(0.35, 1, 0.35)
    slot.mesh.visible = true
  }

  function buildPondExtras(): void {
    const ringGeo = new THREE.RingGeometry(0.42, 0.5, 36).rotateX(-Math.PI / 2)
    propOwned.push(ringGeo)
    for (let i = 0; i < 7; i++) {
      const material = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false })
      const mesh = new THREE.Mesh(ringGeo, material)
      mesh.visible = false
      mesh.renderOrder = 3
      worldRoot.add(mesh)
      propOwned.push(material)
      pondRipples.push({ mesh, material, t: 0, active: false, x: 0, z: 0, size: 1 })
    }
    // 钓鱼的小浮标：红白两截的小圆球加一根小杆。
    const group = new THREE.Group()
    const redMat = new THREE.MeshStandardMaterial({ color: '#e5484d', roughness: 0.45 })
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f7f3ea', roughness: 0.5 })
    const redGeo = new THREE.SphereGeometry(0.075, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2)
    const whiteGeo = new THREE.SphereGeometry(0.075, 14, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)
    const stickGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.14, 6)
    const red = new THREE.Mesh(redGeo, redMat)
    const white = new THREE.Mesh(whiteGeo, whiteMat)
    const stick = new THREE.Mesh(stickGeo, whiteMat)
    stick.position.y = 0.1
    group.add(white, red, stick)
    group.visible = false
    worldRoot.add(group)
    propOwned.push(redMat, whiteMat, redGeo, whiteGeo, stickGeo)
    bobber = group
  }

  // 锦鲤脚下的软影：贴在池底、压在水色下面，让鱼看起来真的悬在水里。
  let koiShadowGeo: THREE.BufferGeometry | null = null
  let koiShadowMat: THREE.MeshBasicMaterial | null = null
  function makeFishShadow(): THREE.Mesh {
    if (!koiShadowGeo) {
      koiShadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
      const tex = radialTexture(
        [
          [0, 'rgba(8, 32, 40, 0.66)'],
          [0.5, 'rgba(8, 32, 40, 0.34)'],
          [1, 'rgba(8, 32, 40, 0)'],
        ],
        64,
      )
      koiShadowMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.74, depthWrite: false })
      propOwned.push(koiShadowGeo, koiShadowMat, tex)
    }
    const mesh = new THREE.Mesh(koiShadowGeo, koiShadowMat as THREE.Material)
    // 水面 renderOrder 2、鱼 3：软影也排在 3，和鱼一起按远近排序，先画影子再画鱼。
    mesh.renderOrder = 3
    mesh.visible = false
    worldRoot.add(mesh)
    return mesh
  }

  // 每条鱼在画之前把自己的相位与摆幅交给摆尾着色器（材质是共享的，但每个网格依次画）。
  function bindKoiSwim(fish: Swimmer): void {
    fish.swimAmp = 0.85 * fish.wag
    fish.obj.onBeforeRender = () => {
      materials.koiSwim.phase.value = fish.phase * 1.31
      materials.koiSwim.amp.value = fish.swimAmp ?? 1
    }
  }

  function syncFishFry(count: number): void {
    const want = Math.max(0, Math.min(3, count))
    if (koiA) {
      if (!fishTemplate) fishTemplate = koiA as THREE.Mesh
      while (fishExtra.length < want) {
        const i = fishExtra.length
        const mesh = new THREE.Mesh(fishTemplate.geometry, materials.island.Koi as THREE.Material)
        mesh.scale.setScalar(0.8 + i * 0.08)
        mesh.renderOrder = 3
        worldRoot.add(mesh)
        const fish: Swimmer = {
          obj: mesh,
          radius: 0.26 + i * 0.15,
          speed: (i % 2 === 0 ? 1 : -1) * (0.52 + i * 0.07),
          phase: 1.3 + i * 1.9,
          wobble: 0.02,
          drift: 0.06,
          depth: 0.085 + i * 0.008,
          wag: 1.35 + i * 0.08,
        }
        fish.shadow = makeFishShadow()
        bindKoiSwim(fish)
        fishExtra.push(fish)
      }
      for (const [i, fish] of fishExtra.entries()) {
        const show = i < want && view !== 'interior' && modeNow === 'diorama'
        ;(fish.obj as THREE.Mesh).visible = show
        if (fish.shadow) fish.shadow.visible = show
      }
      swimmers = [...baseSwimmers, ...fishExtra.slice(0, want)]
    }
  }

  function refreshProps(): void {
    const interiorOn = view === 'interior'
    // 石灯笼的灯窗一直在岛上（不论摆设选了什么），只在进屋时收起来。
    if (lanternGlowMesh) lanternGlowMesh.visible = !interiorOn
    if (lampGroup) lampGroup.visible = !interiorOn && propKindNow === 'lamp'
    if (groveGroup) groveGroup.visible = !interiorOn && propKindNow === 'grove'
  }

  /** 方块沙盒按需搭建：第一次切到沙盒（或启动时就是沙盒）才搭整座体素小岛，3D 模式首屏省下这段开销与内存。 */
  function ensureVoxel(): void {
    if (voxel || !terrainProbe) return
    const geometry = terrainProbe.geometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    if (!geometry.boundingBox) return
    const world = createVoxelWorld({
      materials,
      terrainAt,
      terrainBounds: geometry.boundingBox,
      houseFrame,
      teaFrame,
      herbFrame,
      kunScale,
      markerChar,
      markerWater,
      markerLantern,
      markerLamp,
      lampBulbMat: lampBulbMat as THREE.Material | null,
      natureSpots: NATURE_SPOTS,
    })
    world.tree.setGrowth(garden.growth)
    world.flourish.setNature(garden.nature)
    worldRoot.add(world.group)
    sizeKun(world.kunRoot, kunScale)
    voxel = world
  }

  /** 在 3D 微缩院子与方块沙盒之间切换，共用镜头和庭院交互。 */
  function switchMode(next: SceneMode): void {
    if (next === 'sandbox') ensureVoxel()
    modeNow = next
    container.dataset.mode = next
    const sandbox = next === 'sandbox'
    potting?.setMode(sandbox)
    if (view === 'potting') setView('potting', true)
    const interiorOn = view === 'interior'
    if (terrace) {
      if (view === 'tea') terrace.reset()
      terrace.setDeck(sandbox ? voxel?.teaDeck ?? terrace.deckBase : terrace.deckBase)
      if (view === 'tea') setView('tea', true)
    }
    tree = sandbox ? (voxel?.tree ?? treeDiorama) : treeDiorama
    flourish = sandbox ? (voxel?.flourish ?? flourishDiorama) : flourishDiorama
    flowersObject = sandbox ? (voxel?.flowersMesh ?? null) : flowersDiorama
    // 蝴蝶会停在当前模式真实的花上（3D 花丛或方块野花）
    atmosphere.setFlowerSpots(sampleFlowerSpots(flowersObject))
    lanternGlowMesh = sandbox ? (voxel?.lanternGlow ?? null) : lanternGlowDiorama
    lampGroup = sandbox ? (voxel?.lampGroup ?? null) : lampGroupDiorama
    groveGroup = sandbox ? (voxel?.groveGroup ?? null) : groveGroupDiorama
    if (islandGroupRef) islandGroupRef.visible = !sandbox && !interiorOn
    if (voxel) {
      voxel.group.visible = sandbox && !interiorOn
      voxel.tree.group.visible = sandbox && !interiorOn
      voxel.flourish.group.visible = sandbox && !interiorOn
      voxel.sky.visible = sandbox && !interiorOn && view === 'home'
    }
    if (treeDiorama) treeDiorama.group.visible = !sandbox && !interiorOn
    if (flourishDiorama) flourishDiorama.group.visible = !sandbox && !interiorOn
    updateTreeCollider()
    applyNature(garden.nature)
    syncFishFry(garden.fishFry)
    refreshProps()
    dirty = true
  }

  function setInteriorVisibility(on: boolean): void {
    if (interior) interior.group.visible = on
    if (tree) tree.group.visible = !on
    if (doorRig) doorRig.group.visible = !on
    terrace?.setVisible(!on)
    if (potting) potting.group.visible = !on
    if (islandGroupRef) islandGroupRef.visible = !on && modeNow === 'diorama'
    if (voxel) {
      voxel.group.visible = !on && modeNow === 'sandbox'
      voxel.tree.group.visible = !on && modeNow === 'sandbox'
      voxel.flourish.group.visible = !on && modeNow === 'sandbox'
      voxel.sky.visible = !on && modeNow === 'sandbox' && view === 'home'
    }
    refreshProps()
    for (const pad of lilyPads) pad.mesh.visible = !on && modeNow === 'diorama' && goal.season !== 'winter'
    if (lotusGroup) lotusGroup.visible = !on && modeNow === 'diorama' && (goal.season === 'spring' || goal.season === 'summer')
    if (voxel) {
      voxel.pads.visible = !on && modeNow === 'sandbox' && goal.season !== 'winter'
      voxel.lotus.visible = !on && modeNow === 'sandbox' && (goal.season === 'spring' || goal.season === 'summer')
    }
    for (const [i, fish] of fishExtra.entries()) {
      const show = !on && modeNow === 'diorama' && i < garden.fishFry
      ;(fish.obj as THREE.Mesh).visible = show
      if (fish.shadow) fish.shadow.visible = show
    }
    if (mailBadge) mailBadge.sprite.visible = !on && garden.unread > 0
    if (bobber && on) bobber.visible = false
    if (on && interior) interior.update(time, 0, curColors.skyTop, curColors.skyBottom)
    dirty = true
  }

  function hideTip(): void {
    hovered = null
    tip.hidden = true
    delete container.dataset.hotspot
  }

  function showTip(h: Hotspot | null): void {
    hovered = h
    if (!h) {
      tip.hidden = true
      delete container.dataset.hotspot
      return
    }
    const anchor = h.anchor().clone()
    if (h.view !== 'interior') (h.view === 'kunpeng' ? kunHitRoot : worldRoot).localToWorld(anchor)
    const v = anchor.project(camera)
    if (v.z > 1 || v.z < -1) {
      tip.hidden = true
      delete container.dataset.hotspot
      return
    }
    tip.textContent = h.label()
    tip.style.left = `${Math.round((v.x + 1) * 0.5 * container.clientWidth)}px`
    tip.style.top = `${Math.round((1 - v.y) * 0.5 * container.clientHeight)}px`
    tip.hidden = false
    container.dataset.hotspot = 'true'
  }

  function pickHotspot(clientX: number, clientY: number): Hotspot | null {
    if (petPreview) return null
    const rect = container.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    pointerNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1))
    raycaster.setFromCamera(pointerNdc, camera)
    // 岛面与岛底岩是遮挡物：点在它们上面的射线不该穿过去点中躲在背后的鲲鹏。
    let blocked = Infinity
    for (const occ of view === 'interior' ? [] : occluders) {
      const hits = raycaster.intersectObject(occ, false)
      if (hits.length > 0 && hits[0].distance < blocked) blocked = hits[0].distance
    }
    let best: { hotspot: Hotspot; distance: number } | null = null
    for (const h of hotspots) {
      if ((h.view === 'interior') !== (view === 'interior') || (view === 'potting' && h.view !== 'potting') || !h.enabled()) continue
      const hits = raycaster.intersectObjects(h.colliders, h.deep ?? false)
      if (hits.length > 0 && hits[0].distance < blocked && (!best || hits[0].distance < best.distance)) best = { hotspot: h, distance: hits[0].distance }
    }
    return best?.hotspot ?? null
  }

  function handleCanvasClick(clientX: number, clientY: number): void {
    if (petPreview) return
    const hit = pickHotspot(clientX, clientY)
    if (hit) {
      if (hit.action) hit.action()
      else if (hit.view !== view) setView(hit.view)
      return
    }
    if (view !== 'home' && view !== 'interior' && view !== 'tea' && view !== 'potting') setView('home')
  }

  const treeAnchorForTip = (): THREE.Vector3 => {
    if (!tree) return new THREE.Vector3()
    const a = tree.anchor
    a.y += 0.15
    return a
  }

  function applyGarden(next: GardenVisuals): void {
    const prev = garden
    outfitSet = true
    garden = { ...next, outfit: { ...next.outfit } }
    if (Math.abs(garden.growth - prev.growth) > 0.01) {
      const oldStage = tree?.stage ?? 0
      treeDiorama?.setGrowth(garden.growth)
      voxel?.tree.setGrowth(garden.growth)
      updateTreeCollider()
      if (view === 'tree') setView('tree', true)
      // 小树真的长到了下一个阶段（不是读档时直接跳到某个阶段）：抖一抖、冒一小阵光点。
      // 阶段门槛和 FocusCard 的「下一阶段」一致：25 小树 / 55 茂盛 / 85 开花 / 93 结果。
      const crossed = (at: number): boolean => prev.growth < at && next.growth >= at
      const nextStage = (modeNow === 'sandbox' ? voxel?.tree.stage : treeDiorama?.stage) ?? oldStage
      const stageUp = nextStage > oldStage || crossed(93)
      if (prev.growth > 0.5 && stageUp && tree) {
        const a = tree.anchor
        a.y += 0.2
        tree.shake(0.5)
        voxel?.tree.shake(0.5)
        atmosphere.spawnSparkles(worldRoot.localToWorld(a.clone()))
        if (nextStage >= 3 || crossed(93)) {
          const base = tree.group.position.y
          atmosphere.spawnTreeBurst(worldRoot.localToWorld(a.clone()), goal.season === 'autumn' ? 'leaf' : 'petal', tree.radius * 0.9 * islandScale, worldRoot.localToWorld(new THREE.Vector3(a.x, base, a.z)).y)
        }
      }
    }
    if (doorRig) doorRig.setOpen(garden.doorOpen)
    if (mailBadge) mailBadge.setUnread(garden.unread)
    if (garden.fishFry !== prev.fishFry) syncFishFry(garden.fishFry)
    if (Math.abs(garden.nature - prev.nature) > 0.0005) applyNature(garden.nature)
    const lampChanged = garden.lampMode !== prev.lampMode
    dirty = true
    if (isReduced()) {
      doorRig?.update(900)
      // 减少动态时重绘不会走帧循环，换灯光模式得先更新发光材质和灯光。
      if (lampChanged) applyLookValues(0, true)
      redraw()
    } else start()
  }

  /** 院里的花草按日子慢慢长：野花丛、池塘的荷叶与莲花都跟着这个 0..1 的值变大一点。 */
  function applyNature(value: number): void {
    const n = Math.min(1, Math.max(0, value))
    flourishDiorama?.setNature(n)
    voxel?.flourish.setNature(n)
    const padScale = 0.78 + 0.34 * n
    for (const pad of lilyPads) pad.mesh.scale.setScalar(pad.base * padScale)
    if (lotusGroup) lotusGroup.scale.setScalar(1.12 * (0.8 + 0.3 * n))
  }

  function setupYard(group: THREE.Group): void {
    islandGroupRef = group

    // 小树
    const treeY = groundAt(TREE_SPOT.x, TREE_SPOT.z)
    tree = createTree(materials, TREE_SPOT.x, treeY, TREE_SPOT.z)
    treeDiorama = tree
    tree.setGrowth(garden.growth)
    worldRoot.add(tree.group)

    // 几丛野花：刚种下时是小苗，往后几周慢慢长开
    flourish = createFlourish(
      materials,
      NATURE_SPOTS.map(([x, z]) => ({ x, y: groundAt(x, z), z })),
    )
    flourishDiorama = flourish
    flourish.setNature(garden.nature)
    worldRoot.add(flourish.group)
    applyNature(garden.nature)

    // 房门
    doorRig = createDoorRig(houseFrame)
    doorRig.setOpen(garden.doorOpen)
    worldRoot.add(doorRig.group)

    // 信箱（地上的高度现量）
    mailboxBaseY = groundAt(MAILBOX_SPOT.x, MAILBOX_SPOT.z)
    mailBadge = createMailBadge(worldRoot, new THREE.Vector3(MAILBOX_SPOT.x - 0.04, mailboxBaseY + 1.42, MAILBOX_SPOT.z + 0.03))
    mailBadge.setUnread(garden.unread)

    // 小屋里面
    interior = createInterior(group.getObjectByName('CottageRoomDoor'))
    interior.group.visible = false
    scene.add(interior.group)
    const hearth = makeCollider(new THREE.BoxGeometry(1.80, 1.46, 0.62), interior.group)
    hearth.position.set(-1.74, 0.74, -2.17)
    hotspots.push({
      view: 'interior', label: () => hearthLit ? '熄灭壁炉' : '点亮壁炉',
      anchor: () => hearth.getWorldPosition(new THREE.Vector3()), colliders: [hearth],
      enabled: () => true, action: toggleHearth,
    })
    const roomDoor = interior.door
    if (roomDoor) hotspots.push({
      view: 'interior', label: () => '走出小屋',
      anchor: () => roomDoor.localToWorld(new THREE.Vector3(-0.6, 0.99, 0)),
      colliders: [roomDoor], deep: true, enabled: () => Boolean(roomDoor.parent?.visible), action: () => setView('house'),
    })

    const localTeaFrame = teaFrame
    if (herbFrame) {
      const bench = createPottingDisplay(group, herbFrame, groundAt)
      if (bench) {
        potting = bench
        worldRoot.add(bench.group)
        const entry = makeCollider(new THREE.BoxGeometry(2.47, .56, 1.95), bench.group)
        entry.position.y = .18
        const sideEntry = makeCollider(new THREE.BoxGeometry(.89, .56, 1.95), bench.group)
        sideEntry.position.set(1.675, .18, 0)
        hotspots.push({
          view: 'home', label: () => '盆栽小园', colliders: [entry],
          anchor: () => bench.group.position.clone().add(new THREE.Vector3(0, .65, 0)),
          enabled: () => view === 'home' && (options.canOpenPotting?.() ?? true),
          action: () => { hideTip(); options.onPotting?.() },
        })
        hotspots.push({
          view: 'home', label: () => '盆栽小园', colliders: [sideEntry],
          anchor: () => worldRoot.worldToLocal(sideEntry.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(0, .47, 0)),
          enabled: () => bench.extended && view === 'home' && (options.canOpenPotting?.() ?? true),
          action: () => { hideTip(); options.onPotting?.() },
        })
        const careProp = makeCollider(new THREE.BoxGeometry(.45, .29, .29), bench.group)
        careProp.name = 'PottingToolHotspot'
        careProp.position.set(.025, .15, .66)
        hotspots.push({
          view: 'potting', label: () => bench.toolKind() === 'feed' ? '查看肥料' : '查看水壶', colliders: [careProp],
          anchor: () => worldRoot.worldToLocal(careProp.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(0, .24, 0)),
          enabled: () => view === 'potting' && pottingInteractive && bench.toolKind() !== null,
          action: () => {
            const kind = bench.toolKind()
            if (kind) { hideTip(); options.onPottingTool?.(kind) }
          },
        })
        for (const [i, slot] of bench.slots.entries()) {
          const collider = makeCollider(new THREE.BoxGeometry(.64, .86, .64), slot.root)
          collider.position.y = .42
          hotspots.push({
            view: 'potting', label: () => `盆 ${i + 1}`, colliders: [collider],
            anchor: () => worldRoot.worldToLocal(bench.pin(i)).add(new THREE.Vector3(0, .33, 0)),
            enabled: () => view === 'potting' && pottingInteractive && slot.root.visible,
            action: () => { hideTip(); options.onPottingPick?.(i) },
          })
        }
      }
    }
    if (localTeaFrame) {
      const tea = createTeaTerrace(group, worldRoot, localTeaFrame, (status) => options.onTea?.(status))
      if (tea) {
        terrace = tea
        const { deck, seat } = TEA_LAYOUT
        const deckHits = deck.map(({ x0, x1, z0, z1 }) => {
          const collider = makeCollider(new THREE.BoxGeometry(x1 - x0, 1.5, z1 - z0))
          collider.quaternion.setFromRotationMatrix(localTeaFrame)
          return { collider, x: (x0 + x1) / 2, z: (z0 + z1) / 2 }
        })
        const seatHit = makeCollider(new THREE.BoxGeometry(seat.width, seat.height + 0.05, seat.depth))
        seatHit.quaternion.copy(deckHits[0].collider.quaternion)
        // 每种庭院的木平台高度不同，用热区启用时的当前平台高度定位。
        hotspots.push(
          { view: 'tea', label: () => '茶座', anchor: () => tea.deck(0.12, -0.1).add(new THREE.Vector3(0, 0.8, 0)), colliders: deckHits.map(({ collider }) => collider),
            enabled: () => {
              if (view === 'tea' || view === 'interior') return false
              for (const { collider, x, z } of deckHits) {
                collider.position.copy(tea.deck(x, z)).y += 0.65
                collider.updateMatrixWorld(true)
              }
              return true
            },
          },
          { view: 'tea', label: () => tea.status.cup === 'full' ? '杯里已经有茶' : '倒茶', anchor: () => tea.pot.position.clone().add(new THREE.Vector3(0, 0.35, 0)), colliders: [tea.pot],
            deep: true, enabled: () => view === 'tea' && !tea.status.action, action: () => actAtTea('pour') },
          { view: 'tea', label: () => tea.status.cup !== 'full' ? '先倒一杯茶' : tea.status.seated ? '邀请喝茶' : '请宠物先坐下', anchor: () => tea.cup.position.clone().add(new THREE.Vector3(0, 0.16, 0)), colliders: [tea.cup],
            deep: true, enabled: () => petPresent && view === 'tea' && !tea.status.action, action: () => actAtTea('drink') },
          { view: 'tea', label: () => tea.status.seated ? '起身' : '坐到石凳上', anchor: () => tea.seat(), colliders: [seatHit],
            enabled: () => {
              if (!petPresent || view !== 'tea' || tea.status.action) return false
              seatHit.position.copy(tea.seat()).y -= seat.height / 2
              seatHit.updateMatrixWorld(true)
              return true
            }, action: () => actAtTea(tea.status.seated ? 'stand' : 'sit') },
        )
      }
    }

    // 池塘的鱼与涟漪
    baseSwimmers = []
    if (koiA) {
      const fish: Swimmer = { obj: koiA, radius: 0.64, speed: 0.34, phase: 0.3, wobble: 0.028, drift: 0.1, depth: 0.118, wag: 1 }
      fish.shadow = makeFishShadow()
      bindKoiSwim(fish)
      baseSwimmers.push(fish)
    }
    if (koiB) {
      const fish: Swimmer = { obj: koiB, radius: 0.38, speed: -0.42, phase: 2.1, wobble: 0.024, drift: 0.08, depth: 0.15, wag: 1.12 }
      fish.shadow = makeFishShadow()
      bindKoiSwim(fish)
      baseSwimmers.push(fish)
    }
    syncFishFry(garden.fishFry)
    buildPondExtras()

    // 点击热区（看不见的碰撞体，只用来接指针）
    treeCollider = makeCollider(new THREE.SphereGeometry(1, 10, 8))
    updateTreeCollider()
    houseCollider = makeCollider(new THREE.BoxGeometry(2.75, 3.13, 2.28).translate(0, 1.51, 0))
    houseCollider.applyMatrix4(houseFrame)
    mailboxCollider = makeCollider(new THREE.BoxGeometry(0.62, 1.05, 0.6))
    mailboxCollider.position.set(MAILBOX_SPOT.x, mailboxBaseY + 0.62, MAILBOX_SPOT.z)
    lampCollider = makeCollider(new THREE.SphereGeometry(1, 10, 8))
    lampCollider.position.set(markerLantern.x, markerLantern.y + 0.1, markerLantern.z)
    lampCollider.scale.setScalar(0.95)
    const waterSurface = group.getObjectByName('Water')

    // 鲲鹏的热区：身体、头颈、左右大翼、尾巴各一个看不见的椭球；点中它就把镜头拉到全景。
    const makeKunHit = (x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh => {
      const hit = makeCollider(new THREE.SphereGeometry(1, 12, 8), kunHitRoot)
      hit.position.set(x, y, z).multiplyScalar(kunScale)
      hit.scale.set(sx, sy, sz).multiplyScalar(kunScale)
      return hit
    }
    const kunColliders = [
      makeKunHit(0, -4.7, 0, 14.4, 2.9, 6.2),
      makeKunHit(12.8, -3.9, 0, 5.9, 3.2, 5.2),
      makeKunHit(0.6, -4.9, -11.8, 11.2, 2.4, 7.2),
      makeKunHit(0.6, -4.9, 11.8, 11.2, 2.4, 7.2),
      makeKunHit(-20.2, -3.2, 0, 6.4, 2.8, 7.6),
    ]

    hotspots.push(
      { view: 'tree', label: () => growthStageName(garden.growth), anchor: treeAnchorForTip, colliders: treeCollider ? [treeCollider] : [], enabled: () => true },
      { view: 'house', label: () => '小屋', anchor: () => new THREE.Vector3(0, 2.3, 0.34).applyMatrix4(houseFrame), colliders: houseCollider ? [houseCollider] : [], enabled: () => true },
      {
        view: 'mailbox',
        label: () => (garden.unread > 0 ? `信箱 · ${garden.unread} 封未读` : '信箱'),
        anchor: () => new THREE.Vector3(MAILBOX_SPOT.x, mailboxBaseY + 1.38, MAILBOX_SPOT.z),
        colliders: mailboxCollider ? [mailboxCollider] : [],
        enabled: () => true,
      },
      {
        view: 'lamp',
        label: () => (propKindNow === 'lamp' ? '木杆园灯' : '石灯笼'),
        anchor: () => (propKindNow === 'lamp' ? new THREE.Vector3(markerLamp.x, markerLamp.y + 2.7, markerLamp.z) : new THREE.Vector3(markerLantern.x, markerLantern.y + 0.86, markerLantern.z)),
        colliders: lampCollider ? [lampCollider] : [],
        enabled: () => true,
      },
      {
        view: 'pond',
        label: () => '池塘',
        anchor: () => new THREE.Vector3(markerWater.x, pondY + 0.55, markerWater.z),
        get colliders() {
          const surface = modeNow === 'sandbox' ? voxel?.waterMesh : waterSurface
          return surface ? [surface] : []
        },
        enabled: () => true,
      },
      { view: 'kunpeng', label: () => '鲲鹏', anchor: () => new THREE.Vector3(2.6, -2.6, 5.6).multiplyScalar(kunScale), colliders: kunColliders, enabled: () => true },
    )
  }

  function setupIsland(group: THREE.Group): void {
    terrainMesh = (group.getObjectByName('Terrain') as THREE.Mesh | null) ?? null
    // 用未挂到场景树上的同一网格取岛上地形，沙盒在任意巡游姿态下都能对齐院子。
    terrainProbe = terrainMesh ? new THREE.Mesh(terrainMesh.geometry, terrainMesh.material) : null
    underRockMesh = group.getObjectByName('UnderRock') ?? null
    // 岛面和岛底岩是「遮挡物」：点在它们上面的射线不该穿过去点中背后的鲲鹏。
    occluders = [terrainMesh, underRockMesh].filter(Boolean) as THREE.Object3D[]
    // 雨滴落地的小水花按真实地形高度铺点（水面有自己的雨圈）
    atmosphere.setGroundSampler((x, z) => sampleTerrain(terrainMesh, x, z))
    const cast = new Set(['TeaCeramic', 'Bark', 'FoliagePine', 'FoliageRound', 'FoliageBush', 'Stone', 'Wood', 'Roof', 'Plaster', 'Metal', 'Mushroom'])
    const receive = new Set(['TeaCeramic', 'Terrain', 'Bark', 'FoliagePine', 'FoliageRound', 'FoliageBush', 'Stone', 'Wood', 'Roof', 'Plaster', 'Grass', 'Flowers', 'Mushroom', 'Water', 'KunRock', 'KunMoss', 'KunGrass', 'KunRoots'])
    group.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      const original = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
      const name = original?.name ?? ''
      const replacement = materials.island[name]
      if (replacement) mesh.material = replacement
      mesh.castShadow = cast.has(name)
      mesh.receiveShadow = receive.has(name)
      if (name === 'Terrain') mesh.receiveShadow = true
      if (name === 'Water') {
        mesh.renderOrder = 2
        mesh.castShadow = false
      }
    })
    const marker = (name: string, fallback: THREE.Vector3): THREE.Vector3 => {
      const node = group.getObjectByName(name)
      if (!node) return fallback
      node.updateMatrixWorld(true)
      return node.getWorldPosition(new THREE.Vector3())
    }
    markerChar.copy(marker('MarkerCharacter', markerChar))
    markerWindow.copy(marker('MarkerWindow', markerWindow))
    markerChimney.copy(marker('MarkerChimney', markerChimney))
    const frameMarker = (name: string): THREE.Matrix4 | null => {
      const node = group.getObjectByName(name)
      if (!node) return null
      node.updateMatrixWorld(true)
      return node.matrixWorld.clone()
    }
    const houseFrameMarker = frameMarker('MarkerHouseFrame')
    if (houseFrameMarker) {
      houseFrame.copy(houseFrameMarker)
      // 房屋等比缩放，取其局部 X 轴长度。
      const e = houseFrame.elements
      houseScale = Math.hypot(e[0], e[1], e[2])
    }
    teaFrame = frameMarker('MarkerTeaTerrace')
    herbFrame = frameMarker('MarkerHerbGarden')
    markerLantern.copy(marker('MarkerLantern', markerLantern))
    markerWater.copy(marker('MarkerWater', markerWater))
    markerLamp.copy(marker('MarkerLamp', markerLamp))
    markerGrove.copy(marker('MarkerGrove', markerGrove))
    for (let i = 1; i <= 3; i++) {
      const name = `MarkerPathLamp${i}`
      if (!group.getObjectByName(name)) continue
      const light = new THREE.PointLight(0xffc278, 0, 2.3, 1.8)
      light.position.copy(marker(name, light.position))
      pathLights.push(light)
      worldRoot.add(light)
    }
    pondY = markerWater.y
    buildProps(group)
    treeTop.set(3.55, 4.3, -0.72)

    kunRoot = group.getObjectByName('Kun') ?? null
    if (kunRoot) {
      // 保留导出资产的生物比例，近景巡游、沙盒和热区都使用同一比例。
      kunScale = kunRoot.scale.x
      // 岩甲是岛底的基座：池底缺口、贴边的根须必须一直对准岛，
      // 不能随鲲鹏独立放大后挤过茶座下的草坪或露进水面。
      const islandCollar = new THREE.Group()
      islandCollar.name = 'IslandCollar'
      islandCollar.scale.setScalar(kunScale)
      group.add(islandCollar)
      for (const name of ['KunRock', 'KunMoss', 'KunGrass', 'KunRoots']) {
        const part = kunRoot.getObjectByName(name)
        if (part) islandCollar.add(part)
      }
      kunRoot.rotation.order = 'YXZ'
      kunBody = kunRoot.getObjectByName('KunBody') ?? null
      kunEye = kunRoot.getObjectByName('KunEye') ?? null
      kunEyeLight = kunRoot.getObjectByName('KunEyeLight') ?? null
      // 眼睛网格（眼眶/竖瞳与虹膜/高光）建在岛坐标里；把几何的纵向中心挪到原点、
      // 再用网格的 position 放回去，眨眼时只要压扁 scale.y 就能绕眼睛中心合上。
      for (const eye of [kunEye, kunEyeLight]) {
        const mesh = eye as THREE.Mesh | null
        if (!mesh || !mesh.geometry) continue
        mesh.geometry.translate(0, 2.5, 0)
        mesh.position.y = -2.5
      }
      kunTail = kunRoot.getObjectByName('KunTail') ?? null
      kunTailGlow = kunRoot.getObjectByName('KunTailGlow') ?? null
      kunWingR = kunRoot.getObjectByName('KunWingR') ?? null
      kunWingL = kunRoot.getObjectByName('KunWingL') ?? null
      kunWingGlowR = kunRoot.getObjectByName('KunWingGlowR') ?? null
      kunWingGlowL = kunRoot.getObjectByName('KunWingGlowL') ?? null
      kunPelvicR = kunRoot.getObjectByName('KunPelvicR') ?? null
      kunPelvicL = kunRoot.getObjectByName('KunPelvicL') ?? null
      kunSail = kunRoot.getObjectByName('KunSail') ?? null
      kunCrest = kunRoot.getObjectByName('KunCrest') ?? null
      kunWhiskers = kunRoot.getObjectByName('KunWhiskers') ?? null
    }
    koiA = group.getObjectByName('KoiA') ?? null
    koiB = group.getObjectByName('KoiB') ?? null
    for (const fish of [koiA, koiB]) {
      if (!fish) continue
      fish.scale.setScalar(1.32)
      fish.renderOrder = 3
    }
    buildPond()
    flowersDiorama = group.getObjectByName('Flowers') ?? null
    flowersObject = flowersDiorama
    windowLight.position.copy(markerWindow).add(new THREE.Vector3(0.35, 0.18, 0.6))
    lanternLight.position.copy(markerLantern).add(new THREE.Vector3(0, 0.05, 0))

    // 灯火的光晕：一团暖色柔光贴在窗、石灯笼和园灯的灯头位置。晴天只留一点点，
    // 雾天和雨雪里随水汽晕开——灯光有了「空气感」，而不是只亮一颗灯泡。
    {
      const group = new THREE.Group()
      const haloMap = radialTexture(
        [
          [0, 'rgba(255,234,196,0.92)'],
          [0.26, 'rgba(255,204,134,0.44)'],
          [0.6, 'rgba(255,178,96,0.14)'],
          [1, 'rgba(255,166,80,0)'],
        ],
        128,
      )
      propOwned.push(haloMap)
      const makeHalo = (size: number, source: 'lamp' | 'light'): THREE.Sprite => {
        const mat = new THREE.SpriteMaterial({
          map: haloMap,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          opacity: 0,
          color: new THREE.Color('#ffcf8a'),
          fog: false,
          toneMapped: false,
        })
        propOwned.push(mat)
        const sprite = new THREE.Sprite(mat)
        sprite.scale.set(size, size, 1)
        sprite.renderOrder = 6
        sprite.visible = false
        group.add(sprite)
        lightHalos.push({ sprite, base: size, source })
        return sprite
      }
      // 发光面用 GLB 里真正的发光网格中心（窗玻璃、灯笼芯），再往镜头方向挪一点，
      // 免得光晕中心被窗框或灯帽自己的深度挡住，只露出一圈细边。
      const glowAt = (name: string, fallback: THREE.Vector3, lift: number): THREE.Vector3 => {
        const node = group.getObjectByName(name)
        if (!node) return fallback.clone().add(new THREE.Vector3(0, 0.05, lift))
        node.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(node)
        return box.getCenter(new THREE.Vector3()).add(new THREE.Vector3(0, 0.05, lift))
      }
      makeHalo(2.25, 'light').position.copy(glowAt('WindowGlow', markerWindow, 0.5))
      makeHalo(2.6, 'light').position.copy(glowAt('LanternGlow', markerLantern, 0.5))
      makeHalo(2.2, 'lamp').position.copy(markerLamp).add(new THREE.Vector3(0.56, 2.05, 0.35))
      haloGroup = group
      worldRoot.add(group)
    }

    // 苔苔脚下的一团接触阴影
    const shadowTex = radialTexture(
      [
        [0, 'rgba(0,0,0,0.55)'],
        [0.45, 'rgba(0,0,0,0.3)'],
        [1, 'rgba(0,0,0,0)'],
      ],
      64,
    )
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.3, color: 0x000000 })
    contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat)
    contactShadow.rotation.x = -Math.PI / 2
    contactShadow.renderOrder = 1
    contactShadow.visible = petPresent
    worldRoot.add(contactShadow)

    setupYard(group)
    worldRoot.add(group)
    applyProportions()

    // 方块沙盒按需搭建（见 ensureVoxel）：默认 3D 模式下不占首屏时间与内存；启动时若已是沙盒会在 switchMode 里建好。
    modeNow = goal.mode === 'sandbox' ? 'diorama' : 'sandbox'
    switchMode(goal.mode)
    container.dataset.mode = modeNow
    islandReady = true
  }

  function applyProfileLook(profile: PetProfile): void {
    if (!petModels) return
    const key = `${profile.model}|${profile.signature}|${profile.bodyColor}|${profile.capColor}|${profile.accentColor}|${profile.horns}|${profile.tail}|${profile.wings}|${profile.size}|${profile.eyes}|${profile.bell}|${profile.bow}`
    if (key === lookProfileKey) return
    lookProfileKey = key
    const previousRig = rig
    const foot = previousRig?.ground.clone()
    rig = petModels.apply(profile, petPresent)
    if (rig !== previousRig) {
      if (view === 'tea' && petPresent) terrace?.reset()
      if (view === 'interior' && foot) {
        rig.ground.copy(foot)
        rig.root.position.copy(foot)
      } else if (view === 'tea' && terrace) rig.ground.copy(terrace.waiting())
    }
    applyCamera()
    start()
  }

  void Promise.all([loadPetModels(), loadGlb(islandUrl)])
    .then(([models, islandGroup]) => {
      setupIsland(islandGroup)
      // 短路线在池塘后方的草地上，给近景留出灯和桥之外的视线。
      const walk = new THREE.Vector3(PET_WALK_X, 0, PET_WALK_Z)
      walk.y = groundAt(markerChar.x + walk.x, markerChar.z + walk.z) - markerChar.y
      petModels = createPetModels(models, materials, worldRoot, new THREE.Vector3(markerChar.x, markerChar.y + 0.015, markerChar.z), CHAR_SCALE, walk)
      applyProfileLook(goal.petProfile)
      characterReady = true
      container.dataset.scene = 'ready'
      applyCamera()
      start()
      if (isReduced()) redraw()
      options.onLoad?.('ready')
    })
    .catch((error: unknown) => {
      console.error('[mellow] 3D scene failed to load', error)
      container.dataset.scene = 'failed'
      options.onLoad?.('failed')
    })

  // ── 交互 ────────────────────────────────────────────────────────────────────
  const setOrbit = (value: number): void => {
    cam.orbit = THREE.MathUtils.clamp(value, -cam.orbitLimit, cam.orbitLimit)
    applyCamera()
    ensureRunning()
  }
  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return
    const ui = (e.target as HTMLElement).closest('button,select,input,a,dialog,[data-no-orbit],.focus-card,.settings')
    // 苔苔身上的点击热区也是按钮，但在它身上按下同样可以拖动院子：只有真的拖动了才算拖动。
    if (ui && !ui.classList.contains('pet-hit')) return
    if (exploring) container.focus({ preventScroll: true })
    settleCamera()
    zoomGoal = null
    const onPet = Boolean(ui && ui.classList.contains('pet-hit'))
    dragging = { x: e.clientX, y: e.clientY, initial: cam.orbit, lastX: e.clientX, lastT: performance.now(), vel: 0, onPet, captured: !onPet, moved: false }
    orbitVel = 0
    if (!onPet) {
      container.setPointerCapture(e.pointerId)
      container.dataset.dragging = 'true'
    }
  }
  const onPointerMove = (e: PointerEvent): void => {
    if (dragging) {
      const dx = e.clientX - dragging.x
      if (!dragging.moved) {
        // 按下后先等几像素：没超过算一次点击，超过才开始拖视角；在苔苔身上也一样。
        if (Math.hypot(dx, e.clientY - dragging.y) <= 4) return
        dragging.moved = true
        if (!dragging.captured) {
          container.setPointerCapture(e.pointerId)
          dragging.captured = true
        }
        container.dataset.dragging = 'true'
        hideTip()
      }
      const now = performance.now()
      const dtm = Math.max(1, now - dragging.lastT)
      // 记录一个平滑过的角速度（弧度/毫秒），松手时交给惯性接着转。
      const step = ((e.clientX - dragging.lastX) * 0.0022) / dtm
      dragging.vel = dragging.vel * 0.55 + step * 0.45
      dragging.lastX = e.clientX
      dragging.lastT = now
      if (view !== 'potting') setOrbit(dragging.initial + dx * (exploring ? 0.009 : 0.0022))
      return
    }
    const rect = container.getBoundingClientRect()
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1
    lookX = THREE.MathUtils.clamp(nx * 1.15, -1, 1)
    lookY = THREE.MathUtils.clamp(ny * 1.1, -1, 1)
    // 悬停在院子里能点一点的东西上：换成小手，冒出一个玻璃小标签。
    const overUi = (e.target as HTMLElement).closest('button,select,input,a,dialog,[data-no-orbit],.focus-card,.settings')
    showTip(!overUi ? pickHotspot(e.clientX, e.clientY) : null)
    if (!isReduced()) dirty = true
  }
  const onPointerUp = (e: PointerEvent): void => {
    let click: { x: number; y: number } | null = null
    if (dragging) {
      const idle = performance.now() - dragging.lastT
      if (dragging.moved) {
        // 拖动结束松手时浏览器仍可能补发一次 click：吞掉它，别把拖动当成摸了一下。
        swallowClick = true
        window.setTimeout(() => {
          swallowClick = false
        }, 0)
        // 停住片刻再松手不该继续滑；还在甩动时把速度交给惯性。
        if (view !== 'potting' && !exploring && !isReduced() && idle < 90 && Math.abs(dragging.vel) > 0.00016) {
          orbitVel = THREE.MathUtils.clamp(dragging.vel * 0.6, -0.003, 0.003)
          start()
        }
      } else if (!dragging.onPet && e.type !== 'pointercancel') {
        click = { x: e.clientX, y: e.clientY }
      }
    }
    dragging = null
    delete container.dataset.dragging
    if (click) handleCanvasClick(click.x, click.y)
  }
  const onPointerLeave = (): void => {
    if (!dragging) hideTip()
  }
  const onClickCapture = (e: MouseEvent): void => {
    if (!swallowClick) return
    e.stopPropagation()
    e.preventDefault()
  }
  const onWheel = (e: WheelEvent): void => {
    if (view === 'potting') return
    const target = e.target as HTMLElement
    const ui = target.closest('button,select,input,a,dialog,[data-no-orbit],.weather,.actions,.preview-pill,.bubble,.focus-card,.settings')
    // 苔苔身上的点击热区也是按钮，但在它身上滚轮应该照常缩放。
    if (ui && !ui.classList.contains('pet-hit')) return
    e.preventDefault()
    settleCamera()
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
    const base = zoomGoal ?? cam.distance
    const next = THREE.MathUtils.clamp(base + delta * 0.0045, cam.zoomMin, cam.zoomMax)
    if (isReduced()) {
      cam.distance = next
      zoomGoal = null
      applyCamera()
      redraw()
      return
    }
    if (Math.abs(next - cam.distance) < 0.001 && zoomGoal === null) return
    zoomGoal = next
    start()
  }
  const onDoubleClick = (e: MouseEvent): void => {
    if ((e.target as HTMLElement).closest('button,select,input,a,dialog,[data-no-orbit],.focus-card,.settings')) return
    if (view === 'interior' || view === 'tea' || view === 'potting') return
    if (petPreview) setView('close', true)
    else setView(view === 'home' ? 'close' : 'home')
  }
  const onKeyDown = (e: KeyboardEvent): void => {
    const inRoomCard = (e.target as HTMLElement | null)?.closest('.focus-card[data-view="interior"]')
    if (view === 'interior' && exploring && (e.target === container || inRoomCard) && movementKeys.has(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      heldMovement.add(e.code)
      e.preventDefault()
      start()
      return
    }
    if (e.target !== container) return
    if (view === 'potting') {
      if (e.key === 'Home') options.onPottingExit?.()
      return
    }
    if (e.key === 'ArrowLeft') {
      settleCamera()
      orbitVel = 0
      zoomGoal = null
      setOrbit(cam.orbit - 0.09)
      e.preventDefault()
    } else if (e.key === 'ArrowRight') {
      settleCamera()
      orbitVel = 0
      zoomGoal = null
      setOrbit(cam.orbit + 0.09)
      e.preventDefault()
    } else if (e.key === 'Home') {
      settleCamera()
      setView(petPreview ? 'close' : 'home', true)
      e.preventDefault()
    }
  }
  const onWindowKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented || view === 'home') return
    if (document.querySelector('dialog[open], .settings[data-open="true"], .studio[data-open="true"], .shortcuts-card[data-open="true"], .pet-chat:not([hidden])')) return
    if (view === 'potting') options.onPottingExit?.()
    else if (exploring) setExploring(false)
    else setView(view === 'interior' ? 'house' : 'home')
    e.preventDefault()
  }
  const onReleaseMovement = (e: KeyboardEvent): void => { heldMovement.delete(e.code) }
  const clearRoomKeys = (): void => { heldMovement.clear() }
  window.addEventListener('keydown', onWindowKey)
  window.addEventListener('keyup', onReleaseMovement)
  window.addEventListener('blur', clearRoomKeys)
  container.addEventListener('focusout', clearRoomKeys)
  const onVisibility = (): void => {
    if (document.hidden) {
      clearRoomKeys()
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    } else start()
  }
  function finishReducedPottingTrip(): void {
    const arrive = pottingArrival
    potting?.step(0, true, () => queueMicrotask(() => { if (pottingArrival === arrive) arrive?.() }))
  }
  const onMotionChange = (): void => {
    dirty = true
    if (isReduced()) {
      if (camAnim) settleCamera()
      zoomGoal = null
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      applyCamera()
      if (view === 'potting') finishReducedPottingTrip()
      if (isDirected(view)) start()
      else redraw()
    } else start()
  }
  container.addEventListener('click', onClickCapture, true)
  container.addEventListener('dblclick', onClickCapture, true)
  container.addEventListener('pointerdown', onPointerDown)
  container.addEventListener('pointermove', onPointerMove)
  container.addEventListener('pointerup', onPointerUp)
  container.addEventListener('pointercancel', onPointerUp)
  container.addEventListener('pointerleave', onPointerLeave)
  container.addEventListener('wheel', onWheel, { passive: false })
  container.addEventListener('dblclick', onDoubleClick)
  container.addEventListener('keydown', onKeyDown)
  document.addEventListener('visibilitychange', onVisibility)
  reducedQuery.addEventListener('change', onMotionChange)

  function syncViewport(): boolean {
    const w = container.clientWidth || 1
    const h = container.clientHeight || 1
    const dpr = window.devicePixelRatio || 1
    if (w === renderWidth && h === renderHeight && dpr === screenRatio) return false
    screenRatio = dpr
    // 窗口换了大小（或换了显示器）：画面像素数变了，之前因为卡顿降下来的画质给一次重新评估的机会。
    if (quality > 0) {
      quality = 0
      frameTimes.length = 0
      lastQualityDrop = performance.now() + 1500
    }
    syncRenderSize(w, h)
    updateCameraProjection(w, h)
    return true
  }
  function resize(): void {
    if (!syncViewport()) return
    if (view === 'potting') {
      cam = poseFor('potting')
      camAnim = null
    }
    applyCamera()
    ensureRunning()
  }
  const observer = new ResizeObserver(() => resize())
  observer.observe(container)
  syncViewport()
  watchDpr()
  applyCamera()
  // 首帧先把天空画出来
  applyLookValues(0, true)
  redraw()

  const sceneApi: LobbyScene = {
    setStageInset(inset, options) {
      const next = Math.max(0, Math.round(Number.isFinite(inset) ? inset : 0))
      const fitPet = options?.fitPet === true
      const preview = options?.petPreview === true
      if (next === stageInset && fitPet === fitPetInStage && preview === petPreview) return
      stageInset = next
      fitPetInStage = fitPet
      petPreview = preview
      // 工坊、聊天只改变构图，没有改变画布或后处理的分辨率。
      updateCameraProjection(container.clientWidth || 1, container.clientHeight || 1)
      applyCamera()
      ensureRunning()
    },
    setState(state, setOptions) {
      goal = state
      const direct = !shown || isReduced() || document.hidden || setOptions?.transition === false
      shown = state
      if (opening && !direct) {
        // 开场进行时由开场接管天色，其余立即跟上
        curLook.wind = lookFor(state).wind
      }
      if (direct) {
        opening = null
        curSky = { ...state.sky }
        applyLookValues(0, true)
        if (isReduced() || document.hidden) redraw()
        else start()
      } else {
        start()
      }
      const palette = themeFor(state.theme).palette
      currentTheme = withInk(stageTheme(state.sky, state.season, state.weather, state.cold, palette))
      if (setOptions?.transition === false) redraw()
      return currentTheme
    },
    play(mood: CharacterAction, playOptions) {
      if (!petPresent || isReduced() || !rig) return
      nextPetWalkAt = time + 32
      rig.play(mood, playOptions)
      if (mood === 'pat' || mood === 'jump' || mood === 'wave' || mood === 'stretch') {
        atmosphere.spawnSparkles(rig.head())
      }
      dirty = true
      start()
    },
    playOpening(input) {
      if (!shown || isReduced() || document.hidden || input.duration <= 0) return
      opening = { sample: input.sample, from: input.fromMinutes, to: input.toMinutes, duration: input.duration, elapsed: 0 }
      start()
    },
    setPotting(appearance) {
      if (!potting) return
      pottingInteractive = appearance.active
      const reframed = pottingExpanded !== appearance.expanded
      pottingExpanded = appearance.expanded
      const hadExtension = potting.extended
      pottingArrival = appearance.trip?.arrive ?? null
      const changed = potting.setLook(appearance, (point) => {
        if (!isReduced()) atmosphere.spawnWater(point.clone().add(new THREE.Vector3(0, .31, 0)), .17 * islandScale, point.y, .38)
      })
      if (view === 'potting') {
        if (hadExtension !== potting.extended) setView('potting', true)
        else if (reframed) applyCamera()
      }
      if (changed || reframed) {
        if (isReduced() && view === 'potting') finishReducedPottingTrip()
        ensureRunning()
      }
    },
    setView, setPetPresent, setProportions, actAtTea, setExploring, toggleHearth,
    getPanoramaFraming() {
      if (view !== 'kunpeng') return null
      // 入场未结束时记全景终点；滚轮还在缓动时记用户选的目标距离。
      const pose = camAnim?.to ?? cam
      return { orbit: pose.orbit, distanceRatio: (zoomGoal ?? pose.distance) / poseFor('kunpeng').distance }
    },
    resumePanorama(framing) {
      // 苔苔在桌面时，聊天可能没有切走镜头，此时不重复转场。
      if (view !== 'kunpeng') setView('kunpeng', false, framing)
    },
    setGarden(next) {
      applyGarden(next)
    },
    pulseTree() {
      if (!tree) return
      const a = tree.anchor
      a.y += 0.25
      atmosphere.spawnSparkles(worldRoot.localToWorld(a.clone()))
      tree.shake(0.35)
      dirty = true
      if (isReduced()) {
        tree.update(0, time, curLook.wind)
        redraw()
      } else start()
    },
    waterTree() {
      if (!tree) return
      const pos = tree.group.position
      const groundY = pos.y
      const top = new THREE.Vector3(pos.x, groundY + tree.height + 0.75, pos.z)
      // 从树冠上方洒下一阵水珠，落在树根周围；叶子轻轻抖一下。
      atmosphere.spawnWater(worldRoot.localToWorld(top), Math.max(0.55, tree.radius) * islandScale, tree.group.getWorldPosition(new THREE.Vector3()).y)
      tree.shake(0.22)
      voxel?.tree.shake(0.22)
      dirty = true
      if (isReduced()) {
        tree.update(0, time, curLook.wind)
        redraw()
      } else start()
    },
    fertilizeTree() {
      if (!tree) return
      const pos = tree.group.position
      const groundY = pos.y
      const base = new THREE.Vector3(pos.x, groundY + 0.02, pos.z)
      // 树根周围升起一圈暖金色的小光点，慢慢往上飘。
      atmosphere.spawnFertilize(worldRoot.localToWorld(base.clone()), Math.max(0.5, tree.radius) * islandScale)
      const a = tree.anchor
      a.y += 0.15
      atmosphere.spawnSparkles(worldRoot.localToWorld(a.clone()))
      tree.shake(0.18)
      voxel?.tree.shake(0.18)
      dirty = true
      if (isReduced()) {
        tree.update(0, time, curLook.wind)
        redraw()
      } else start()
    },
    shakeTree() {
      if (!tree) return null
      const reduced = isReduced()
      let feedback: TreeShakeFeedback = tree.stage < 1 ? 'sapling' : 'shake'
      tree.shake(1)
      voxel?.tree.shake(1)
      if (!reduced) {
        const a = tree.anchor
        a.y += 0.2
        atmosphere.spawnSparkles(worldRoot.localToWorld(a.clone()))
        // 只报告这一次真的抖落的东西，不从季节反推；刚放晴但还有残雪时仍能摇下雪。
        if (tree.stage >= 1) {
          let kind: TreeBurstKind = 'green'
          if (goal.season === 'spring' && tree.stage >= 2) kind = 'petal'
          else if (goal.season === 'autumn') kind = 'leaf'
          else if (goal.season === 'winter' && (snowCover > 0.1 || goal.weather === 'snow')) kind = 'snow'
          if (atmosphere.spawnTreeBurst(worldRoot.localToWorld(a), kind, Math.max(0.5, tree.radius) * islandScale, tree.group.getWorldPosition(new THREE.Vector3()).y)) feedback = kind
        }
      }
      dirty = true
      if (reduced) {
        tree.update(0, time, curLook.wind)
        redraw()
      } else start()
      return feedback
    },
    feedPond() {
      koiBoost = 1
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + 0.4
        spawnRipple(markerWater.x + Math.cos(a) * 0.55, markerWater.z + Math.sin(a) * 0.45, 0.9 + i * 0.15)
      }
      atmosphere.spawnSparkles(worldRoot.localToWorld(new THREE.Vector3(markerWater.x, pondY + 0.45, markerWater.z)))
      dirty = true
      if (isReduced()) redraw()
      else start()
    },
    splashPond() {
      spawnRipple(markerWater.x + (Math.random() - 0.5) * 0.8, markerWater.z + (Math.random() - 0.5) * 0.6, 1.25)
      spawnRipple(markerWater.x, markerWater.z, 0.8)
      atmosphere.spawnSparkles(worldRoot.localToWorld(new THREE.Vector3(markerWater.x, pondY + 0.5, markerWater.z)))
      dirty = true
      if (isReduced()) redraw()
      else start()
    },
    fishPond(onCatch) {
      if (fishing.active) return
      const a = Math.random() * Math.PI * 2
      const r = 0.35 + Math.random() * 0.5
      fishing = { active: true, t: 0, x: markerWater.x + Math.cos(a) * r * 1.15, z: markerWater.z + Math.sin(a) * r * 0.95, caught: false, onCatch }
      if (bobber) {
        bobber.position.set(fishing.x, pondY + 0.05, fishing.z)
        bobber.visible = !isReduced()
      }
      spawnRipple(fishing.x, fishing.z, 0.6)
      dirty = true
      if (isReduced()) {
        // 减少动态：不演抛竿与等待，稍等片刻直接算钓到。
        redraw()
        window.setTimeout(() => {
          fishing.active = false
          fishing.onCatch = null
          if (bobber) bobber.visible = false
          onCatch()
          dirty = true
          redraw()
        }, 450)
        return
      }
      start()
    },
    capture() {
      if (!islandReady || !characterReady) return null
      try {
        if (renderer.getContext().isContextLost()) return null
        composer.render()
        const photo = renderer.domElement.toDataURL('image/png')
        return photo.startsWith('data:image/png;base64,') ? photo : null
      } catch {
        return null
      }
    },
    resize,
    refresh() {
      onMotionChange()
    },
    debug() {
      const charCenter = characterCenter()
      return {
        loaded: islandReady && characterReady,
        mode: modeNow,
        proportions: { ...proportions, islandScale, kunScale: kunScale * kunRatio, islandY },
        quality,
        lastDrawMs: Math.round(lastDrawMs * 10) / 10,
        presence: { ...curLook, snowCover, wetness, rainbow: rainbowNow, daylight: daylightNow.period, nightMix: daylightNow.nightMix, starLevel: daylightNow.starLevel },
        camera: { view, animating: camAnim !== null, distance: Math.round(cam.distance * 100) / 100,
          orbit: Math.round(cam.orbit * 1000) / 1000, fov: Math.round(camera.fov * 10) / 10 },
        mood: rig?.getMood() ?? 'idle',
        tea: terrace?.status ?? null,
        potting: potting?.debug() ?? null,
        room: { exploring: exploring && view === 'interior', entry, hearthLit, ground: view === 'interior' ? rig?.ground.toArray() : null },
        character: { visible: rig?.root.visible ?? false, shadowVisible: contactShadow?.visible ?? false, x: Math.round(charCenter.x * 100) / 100, y: Math.round(charCenter.y * 100) / 100, z: Math.round(charCenter.z * 100) / 100 },
        garden: { growth: garden.growth, lampMode: garden.lampMode, doorOpen: garden.doorOpen, fishFry: garden.fishFry, unread: garden.unread, outfit: garden.outfit, treeStage: tree?.stage ?? null },
        fog: { near: (scene.fog as THREE.Fog).near, far: (scene.fog as THREE.Fog).far },
        env: Boolean(scene.environment),
        environment: { pixelRatio: renderer.getPixelRatio(), width: renderer.domElement.width, height: renderer.domElement.height },
        gpu: {
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          voxelBuilt: Boolean(voxel),
        },
      }
    },
    dispose() {
      observer.disconnect()
      dprQuery?.removeEventListener('change', onDprChange)
      window.clearTimeout(envTimer)
      if (raf) cancelAnimationFrame(raf)
      container.removeEventListener('click', onClickCapture, true)
      container.removeEventListener('dblclick', onClickCapture, true)
      container.removeEventListener('pointerdown', onPointerDown)
      container.removeEventListener('pointermove', onPointerMove)
      container.removeEventListener('pointerup', onPointerUp)
      container.removeEventListener('pointercancel', onPointerUp)
      container.removeEventListener('pointerleave', onPointerLeave)
      container.removeEventListener('wheel', onWheel)
      container.removeEventListener('dblclick', onDoubleClick)
      container.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('keydown', onWindowKey)
      window.removeEventListener('keyup', onReleaseMovement)
      window.removeEventListener('blur', clearRoomKeys)
      container.removeEventListener('focusout', clearRoomKeys)
      reducedQuery.removeEventListener('change', onMotionChange)
      tip.remove()
      treeDiorama?.dispose()
      flourishDiorama?.dispose()
      voxel?.dispose()
      doorRig?.dispose()
      mailBadge?.dispose()
      interior?.dispose()
      terrace?.dispose()
      potting?.dispose()
      for (const fish of fishExtra) {
        fish.obj.onBeforeRender = () => undefined
        worldRoot.remove(fish.obj)
      }
      for (const fish of baseSwimmers) {
        fish.obj.onBeforeRender = () => undefined
        if (fish.shadow) worldRoot.remove(fish.shadow)
      }
      for (const fish of fishExtra) if (fish.shadow) worldRoot.remove(fish.shadow)
      if (bobber) worldRoot.remove(bobber)
      for (const ripple of pondRipples) worldRoot.remove(ripple.mesh)
      if (haloGroup) worldRoot.remove(haloGroup)
      for (const item of propOwned) item.dispose()
      atmosphere.dispose()
      petModels?.dispose()
      disposeMaterials(materials)
      envTarget?.dispose()
      pmrem.dispose()
      composer.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      delete container.dataset.scene
    },
  }

  if (import.meta.env.DEV) {
    ;(window as unknown as { __mellowDiorama?: unknown }).__mellowDiorama = {
      debug: () => sceneApi.debug(),
      setSnowCover: (value: number) => {
        snowCover = THREE.MathUtils.clamp(value, 0, 1)
        shared.snow.value = snowCover
        dirty = true
        if (isReduced()) redraw()
        else start()
      },
      setWetness: (value: number) => {
        wetness = THREE.MathUtils.clamp(value, 0, 1)
        dirty = true
        if (isReduced()) redraw()
        else start()
      },
      renderer,
      scene,
      camera,
    }
  }

  return sceneApi
}
