// 天与天气：渐变天空、星空、日月、远近的云、雾带、雨、雪、花瓣、落叶、萤火虫、蝴蝶、
// 池边蜻蜓、远鸟、炊烟、池塘涟漪、流星、白气，还有被摸时冒出的小火花。
//
// 全部是程序化的轻量物件（点、精灵、着色器），每帧只改 uniform 和位置。场景只告诉它
// 「现在是什么天气、什么时辰、什么颜色」，不关心细节。
import * as THREE from 'three'
import { createCloudSea } from './cloudSea'
import {
  birdTexture,
  butterflyTexture,
  cloudTexture,
  dragonflyTexture,
  dropTexture,
  leafTexture,
  moonTexture,
  petalTexture,
  radialTexture,
  rainbowTexture,
  rainTexture,
  shootingStarTexture,
  sparkleTexture,
  splashTexture,
} from './assets'

export interface Slice {
  time: number
  dt: number
  reduced: boolean
  skyTop: THREE.Color
  skyBottom: THREE.Color
  sunColor: THREE.Color
  cloudTint: THREE.Color
  mistTint: THREE.Color
  sunDir: THREE.Vector3
  moonDir: THREE.Vector3
  sunLevel: number
  moonLevel: number
  starLevel: number
  wind: number
  windX: number
  cloud: number
  fog: number
  rain: number
  snow: number
  /** 0..1：雨后转晴时天边淡彩虹的浓度。 */
  rainbow: number
  /** 0..1：鲲鹏全景的展开程度（0 首页收翼 → 1 全景展翼）。全景里身侧和尾后的云气逐渐显现。 */
  pano: number
  petals: number
  leaves: number
  firefly: number
  butterfly: number
  dragonfly: number
  birds: number
  smoke: number
  clearNight: boolean
  cold: boolean
  mouth: THREE.Vector3 | null
  chimney: THREE.Vector3
  pond: THREE.Vector3
  treeTop: THREE.Vector3
  pondY: number
}

/** 摇一摇小树时撒下来的东西：春天花瓣、秋天落叶、夏天绿叶、冬天枝头的雪。 */
export type TreeBurstKind = 'petal' | 'leaf' | 'green' | 'snow'

export interface Atmosphere {
  update(slice: Slice, snowClearDepth?: number): void
  renderCloudSea(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void
  spawnSparkles(at: THREE.Vector3): void
  /** 浇水：从树冠上方落下一阵水珠，落在树根周围。 */
  spawnWater(top: THREE.Vector3, radius: number, groundY: number, scale?: number): void
  /** 施肥：树根周围慢慢升起一圈暖金色的小光点。 */
  spawnFertilize(at: THREE.Vector3, radius: number): void
  /** 摇树：有空闲粒子可用于抖落花瓣、叶子或雪时返回 true。 */
  spawnTreeBurst(at: THREE.Vector3, kind: TreeBurstKind, radius: number, groundY: number): boolean
  /** 给雨滴落地水花用的地形高度采样：返回地面高度，岛外返回 null。 */
  setGroundSampler(sampler: ((x: number, z: number) => number | null) | null): void
  /** 给蝴蝶用的花头位置（院里花朵的顶点采样）：蝴蝶会挑其中几朵停落、绕飞。 */
  setFlowerSpots(spots: THREE.Vector3[]): void
  dispose(): void
  setPixelRatio(ratio: number): void
}

interface Cloud {
  sprite: THREE.Sprite
  x: number
  y: number
  z: number
  speed: number
  scale: number
  baseOpacity: number
  front: boolean
}

interface Floater {
  sprite: THREE.Sprite
  material: THREE.SpriteMaterial
  x0: number
  y0: number
  z0: number
  phase: number
  speed: number
  fall: number
  driftX: number
  driftZ: number
  sway: number
  size: number
  spin: number
  /** 落地后停留多久（占一个周期的比例，1 是下落、rest 是停留）。 */
  rest: number
  /** 落点相对树根的归一化偏移（0..1），落地后花瓣/落叶就在这一带攒起来。 */
  landX: number
  landZ: number
  /** 落点的地面高度，第一次落地时采样一次并记住。 */
  landedY: number | null
  /** 落地后躺平的随机朝向。 */
  restAngle: number
}

export function createAtmosphere(scene: THREE.Scene): Atmosphere {
  const disposables: { dispose(): void }[] = []
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  // ── 天空 ────────────────────────────────────────────────────────────────
  const skyUniforms = {
    uTop: { value: new THREE.Color('#9ec9e8') },
    uBottom: { value: new THREE.Color('#e8f0ee') },
    uSunColor: { value: new THREE.Color('#fff0d0') },
    uSunDir: { value: new THREE.Vector3(0.3, 0.5, -0.8) },
    uSunGlow: { value: 1 },
  }
  const skyMaterial = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uBottom;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uSunGlow;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          // 小岛是从斜上方看的，画面里的天其实全是地平线附近那一条：把渐变铺在这一段上，
          // 屏幕上方是更深的天色，往下到远山后面慢慢变浅。
          float t = smoothstep(-0.44, -0.02, d.y);
          vec3 col = mix(uBottom, uTop, t);
          col = mix(col, uTop, smoothstep(-0.02, 0.4, d.y));
          col = mix(col, uBottom * 0.7, smoothstep(-0.46, -0.92, d.y));
          float sd = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * (pow(sd, 6.0) * 0.16 + pow(sd, 48.0) * 0.26 + pow(sd, 400.0) * 1.6) * uSunGlow;
          // 太阳在画框外的时候，天边仍朝它的方向暖一层：阳光落到远处云上的那种亮。
          vec3 sh = normalize(vec3(uSunDir.x, 0.0001, uSunDir.z));
          vec3 dh = normalize(vec3(d.x, 0.0001, d.z));
          float hd = max(dot(dh, sh), 0.0);
          float band = smoothstep(-0.46, -0.06, d.y) * (1.0 - smoothstep(-0.04, 0.3, d.y));
          col += uSunColor * (pow(hd, 3.0) * 0.2 + pow(hd, 9.0) * 0.14) * band * uSunGlow;
          col += (hash(gl_FragCoord.xy) - 0.5) * 0.012;
          gl_FragColor = vec4(max(col, 0.0), 1.0);
          #include <colorspace_fragment>
        }
      `,
    }),
  )
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(280, 40, 24), skyMaterial)
  skyMesh.renderOrder = -10
  skyMesh.frustumCulled = false
  scene.add(skyMesh)
  track(skyMesh.geometry)

  // ── 星星 ────────────────────────────────────────────────────────────────
  const STAR_COUNT = 520
  const starGeometry = track(new THREE.BufferGeometry())
  const starPos = new Float32Array(STAR_COUNT * 3)
  const starSize = new Float32Array(STAR_COUNT)
  const starPhase = new Float32Array(STAR_COUNT)
  let seed = 7331
  const rand = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < STAR_COUNT; i++) {
    const theta = rand() * Math.PI * 2
    const y = 0.04 + rand() * 0.96
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    starPos[i * 3] = Math.cos(theta) * r * 250
    starPos[i * 3 + 1] = y * 250
    starPos[i * 3 + 2] = Math.sin(theta) * r * 250
    starSize[i] = 0.9 + rand() * rand() * 2.4
    starPhase[i] = rand()
  }
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
  starGeometry.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1))
  starGeometry.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1))
  const starMaterial = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uPixel: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixel;
        varying float vTwinkle;
        void main() {
          vTwinkle = 0.55 + 0.45 * sin(uTime * (0.9 + aPhase * 1.6) + aPhase * 6.283);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPixel * (0.8 + 0.25 * vTwinkle);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.05, d) * vTwinkle * uOpacity;
          gl_FragColor = vec4(vec3(0.94, 0.96, 1.0) * a * 1.4, a);
        }
      `,
    }),
  )
  const stars = new THREE.Points(starGeometry, starMaterial)
  stars.frustumCulled = false
  stars.renderOrder = -9
  scene.add(stars)

  // ── 太阳、月亮 ────────────────────────────────────────────────────────────
  const sunGlowMap = track(
    radialTexture(
      [
        [0, 'rgba(255,252,240,1)'],
        [0.14, 'rgba(255,242,204,0.92)'],
        [0.42, 'rgba(255,220,150,0.32)'],
        [1, 'rgba(255,205,130,0)'],
      ],
      128,
    ),
  )
  const sunCoreMap = track(
    radialTexture(
      [
        [0, 'rgba(255,255,252,1)'],
        [0.55, 'rgba(255,246,222,1)'],
        [0.85, 'rgba(255,230,180,0.55)'],
        [1, 'rgba(255,220,160,0)'],
      ],
      128,
    ),
  )
  const sunGlowMat = track(new THREE.SpriteMaterial({ map: sunGlowMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 }))
  const sunCoreMat = track(new THREE.SpriteMaterial({ map: sunCoreMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0 }))
  const sunGlowSprite = new THREE.Sprite(sunGlowMat)
  const sunCoreSprite = new THREE.Sprite(sunCoreMat)
  sunGlowSprite.scale.setScalar(44)
  sunCoreSprite.scale.setScalar(9)
  sunGlowSprite.renderOrder = sunCoreSprite.renderOrder = -6
  scene.add(sunGlowSprite, sunCoreSprite)

  const moonMap = track(moonTexture())
  const moonMat = track(new THREE.SpriteMaterial({ map: moonMap, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
  const moonSprite = new THREE.Sprite(moonMat)
  moonSprite.scale.setScalar(13)
  moonSprite.renderOrder = -6
  scene.add(moonSprite)

  // ── 云 ──────────────────────────────────────────────────────────────────
  const cloudMapA = track(cloudTexture(3))
  const cloudMapB = track(cloudTexture(11))
  const clouds: Cloud[] = []
  const cloudRandom = ((): (() => number) => {
    let s = 918273
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
  })()
  for (let i = 0; i < 11; i++) {
    const front = i >= 7
    const map = cloudRandom() > 0.5 ? cloudMapA : cloudMapB
    const material = track(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    const scale = front ? 12 + cloudRandom() * 12 : 20 + cloudRandom() * 18
    sprite.scale.set(scale, scale * (0.42 + cloudRandom() * 0.12), 1)
    const x = (cloudRandom() * 2 - 1) * 62
    const y = front ? -7 + cloudRandom() * 4 : 9 + cloudRandom() * 20
    const z = front ? -30 - cloudRandom() * 16 : -52 - cloudRandom() * 32
    sprite.renderOrder = front ? -4 : -5
    scene.add(sprite)
    clouds.push({ sprite, x, y, z, speed: 0.25 + cloudRandom() * 0.7, scale, baseOpacity: front ? 0.22 + cloudRandom() * 0.16 : 0.32 + cloudRandom() * 0.22, front })
  }
  const cloudSea = track(createCloudSea(scene))

  // 身侧与尾后的云雾拖尾：鲲鹏在云海里往前游时，被身体带起来的一缕缕薄云从两胁和尾后
  // 慢慢往后飘散、变宽变淡；同样只在全景展翼时出现，用循环的进度 t 控制位置与浓淡。
  interface WakeWisp {
    sprite: THREE.Sprite
    x: number
    y: number
    z: number
    size: number
    drift: number
    rise: number
    phase: number
    period: number
    opacity: number
  }
  const wakeWisps: WakeWisp[] = []
  const wakeSpecs: [number, number, number, number, number, number, number][] = [
    // x, y, z, size, drift(向后漂移), rise(上飘), opacity
    // 贴着两胁往后流的一缕缕（压在深色鱼身上，才看得出雾的形状）
    [9, -4.4, 8.7, 9, 11, 0.5, 0.46],
    [5, -5.0, 9.1, 10, 12, 0.5, 0.42],
    [-3, -5.2, 8.9, 10, 12, 0.6, 0.4],
    [-12, -5.0, 8.5, 11, 13, 0.6, 0.42],
    [10, -4.2, -8.7, 9, 11, 0.5, 0.4],
    [-12, -5.2, -8.7, 11, 13, 0.6, 0.4],
    // 尾后拖出去的一串（叠在白云海上，颜色略偏冷才分得出来）
    [-20, -4.6, 2.6, 13, 14, 0.7, 0.46],
    [-24, -5.4, -3.2, 15, 16, 0.5, 0.42],
    [-28, -4.4, 5.4, 13, 14, 0.9, 0.4],
    [-32, -6.0, -6.0, 17, 18, 0.4, 0.38],
  ]
  // 拖尾用更软的径向雾团（不用成团的云贴图），像一缕缕被带起来的薄雾，而不是粘在身上的白云。
  const wispMap = track(
    radialTexture(
      [
        [0, 'rgba(255,255,255,0.6)'],
        [0.45, 'rgba(255,255,255,0.26)'],
        [1, 'rgba(255,255,255,0)'],
      ],
      128,
    ),
  )
  wakeSpecs.forEach(([x, y, z, size, drift, rise, opacity], i) => {
    const material = track(new THREE.SpriteMaterial({ map: wispMap, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    sprite.renderOrder = 4
    scene.add(sprite)
    wakeWisps.push({ sprite, x, y, z, size, drift, rise, phase: (i * 0.37) % 1, period: 6.4 + (i % 4) * 1.3, opacity: opacity * 1.15 })
  })

  // ── 雾带 ────────────────────────────────────────────────────────────────
  const mistMap = track(
    radialTexture(
      [
        [0, 'rgba(255,255,255,0.55)'],
        [0.5, 'rgba(255,255,255,0.22)'],
        [1, 'rgba(255,255,255,0)'],
      ],
      128,
    ),
  )
  // 雾分三层：岛后的大片远雾幕、绕着岛腰的中雾带、镜头前一小缕一小缕的薄雾。
  // 远层最浓最慢，近层最淡最快——雾天才有远近层次，而不是整屏一片白。
  interface Mist {
    sprite: THREE.Sprite
    x: number
    y: number
    z: number
    speed: number
    span: number
    opacity: number
    layer: number
  }
  const mists: Mist[] = []
  const mistSpecs: [number, number, number, number, number, number][] = [
    // x, y, z, scale, opacity, layer（0 远 / 1 中 / 2 近）
    [-16, 2.4, -20, 34, 0.6, 0],
    [-2, 0.4, -17, 30, 0.54, 0],
    [15, 3.0, -22, 36, 0.58, 0],
    [26, 0.2, -15, 26, 0.48, 0],
    [-28, 0.8, -14, 28, 0.5, 0],
    [-9, 0.5, -7, 17, 0.46, 1],
    [8, 1.5, -5, 15, 0.4, 1],
    [-2, -1.6, 2.2, 13, 0.34, 1],
    [12, -2.2, 4.4, 12, 0.32, 1],
    [-14, -1.4, 5.2, 12, 0.3, 1],
    [-6, 2.6, 8.6, 7.5, 0.22, 2],
    [4.5, 1.8, 9.6, 6.4, 0.2, 2],
    [11, 3.2, 7.8, 6.8, 0.18, 2],
  ]
  for (const [x, y, z, scale, opacity, layer] of mistSpecs) {
    const material = track(new THREE.SpriteMaterial({ map: mistMap, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    sprite.scale.set(scale, scale * (layer === 0 ? 0.3 : 0.38), 1)
    sprite.position.set(x, y, z)
    sprite.renderOrder = layer === 0 ? 3 : layer === 1 ? 4 : 5
    scene.add(sprite)
    mists.push({ sprite, x, y, z, speed: 0.08 + layer * 0.07, span: layer === 0 ? 44 : layer === 1 ? 28 : 16, opacity, layer })
  }

  // ── 雨 ──────────────────────────────────────────────────────────────────
  const RAIN_COUNT = 1500
  const rainGeometry = track(new THREE.BufferGeometry())
  rainGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RAIN_COUNT * 3), 3))
  rainGeometry.setAttribute('aBase', new THREE.BufferAttribute(new Float32Array(RAIN_COUNT * 3), 3))
  rainGeometry.setAttribute('aFloor', new THREE.BufferAttribute(new Float32Array(RAIN_COUNT), 1))
  rainGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(new Float32Array(RAIN_COUNT), 1))
  let rainBuilt = false
  const rainMap = track(rainTexture())
  const rainMaterial = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uWind: { value: 0 },
        uPixel: { value: 1 },
        uMap: { value: rainMap },
        uColor: { value: new THREE.Color('#e9f2fb') },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aBase;
        attribute float aFloor;
        attribute float aSpeed;
        uniform float uTime;
        uniform float uWind;
        uniform float uPixel;
        varying float vFade;
        void main() {
          float range = 16.0;
          float fy = mod(aBase.y - uTime * (8.0 + aSpeed * 4.5), range);
          // 每条雨丝的起点是它正下方岛面的高度：雨只落在岛的上方，不会穿到岛底和鲲鹏身侧
          vec3 p = vec3(aBase.x + (range * 0.5 - fy) * uWind * 0.14, aFloor + fy, aBase.z + (range * 0.5 - fy) * uWind * 0.05);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = 2.3 * uPixel * (120.0 / max(-mv.z, 4.0));
          vFade = smoothstep(0.0, 0.55, fy) * smoothstep(range, range - 2.5, fy);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vFade;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * uOpacity * vFade * 0.72;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    }),
  )
  const rain = new THREE.Points(rainGeometry, rainMaterial)
  rain.frustumCulled = false
  rain.renderOrder = 7
  scene.add(rain)

  // ── 雪 ──────────────────────────────────────────────────────────────────
  const SNOW_COUNT = 1600
  const snowGeometry = track(new THREE.BufferGeometry())
  {
    const base = new Float32Array(SNOW_COUNT * 3)
    const speed = new Float32Array(SNOW_COUNT)
    const phase = new Float32Array(SNOW_COUNT)
    let s = 8080
    const r = (): number => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < SNOW_COUNT; i++) {
      const a = r() * Math.PI * 2
      const rad = Math.sqrt(r()) * 12.5
      base[i * 3] = Math.cos(a) * rad
      base[i * 3 + 1] = r() * 15
      base[i * 3 + 2] = Math.sin(a) * rad
      speed[i] = 0.6 + r() * 0.9
      phase[i] = r() * Math.PI * 2
    }
    snowGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SNOW_COUNT * 3), 3))
    snowGeometry.setAttribute('aBase', new THREE.BufferAttribute(base, 3))
    snowGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1))
    snowGeometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
  }
  const snowMap = track(
    radialTexture(
      [
        [0, 'rgba(255,255,255,1)'],
        [0.45, 'rgba(255,255,255,0.8)'],
        [1, 'rgba(255,255,255,0)'],
      ],
      32,
    ),
  )
  const snowMaterial = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uWind: { value: 0 }, uPixel: { value: 1 }, uClearNear: { value: 0 }, uMap: { value: snowMap } },
      vertexShader: /* glsl */ `
        attribute vec3 aBase;
        attribute float aSpeed;
        attribute float aPhase;
        uniform float uTime;
        uniform float uWind;
        uniform float uPixel;
        uniform float uClearNear;
        varying float vFade;
        void main() {
          float range = 16.0;
          float y = mod(aBase.y - uTime * aSpeed, range);
          vec3 p = vec3(
            aBase.x + sin(uTime * 0.55 + aPhase) * 0.9 + uWind * 0.9 * (range * 0.5 - y) * 0.08,
            y - 1.5,
            aBase.z + cos(uTime * 0.42 + aPhase * 1.3) * 0.9
          );
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (0.56 + 0.46 * fract(aPhase * 3.3)) * uPixel * (120.0 / max(-mv.z, 4.0));
          vFade = smoothstep(0.0, 1.2, y) * smoothstep(range, range - 2.5, y);
          if (uClearNear > 0.0) vFade *= smoothstep(uClearNear, uClearNear + 2.0, -mv.z);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying float vFade;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * uOpacity * vFade;
          if (a < 0.01) discard;
          gl_FragColor = vec4(1.0, 1.0, 1.0, a);
        }
      `,
    }),
  )
  const snowPoints = new THREE.Points(snowGeometry, snowMaterial)
  snowPoints.frustumCulled = false
  snowPoints.renderOrder = 7
  scene.add(snowPoints)

  // ── 池塘的雨圈 ────────────────────────────────────────────────────────────
  const rippleGeometry = track(new THREE.RingGeometry(0.1, 0.14, 28))
  rippleGeometry.rotateX(-Math.PI / 2)
  const ripples: { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; ox: number; oz: number; phase: number }[] = []
  for (let i = 0; i < 10; i++) {
    const material = track(new THREE.MeshBasicMaterial({ color: new THREE.Color('#eaf6ff'), transparent: true, opacity: 0, depthWrite: false, fog: false }))
    const mesh = new THREE.Mesh(rippleGeometry, material)
    mesh.renderOrder = 2
    scene.add(mesh)
    const a = cloudRandom() * Math.PI * 2
    const rad = Math.sqrt(cloudRandom()) * 1.05
    ripples.push({ mesh, material, ox: Math.cos(a) * rad, oz: Math.sin(a) * rad, phase: cloudRandom() })
  }

  // ── 雨滴落地的小水花 ────────────────────────────────────────────────────────
  // 落点在第一次下雨时按地形高度铺好（池塘水面有自己的雨圈，这里排除池塘）。
  // 每个落点隔一会儿被一滴雨打中一次：一圈压扁的小水环 + 几粒跳起来的小水珠，很快散掉。
  let groundSampler: ((x: number, z: number) => number | null) | null = null
  const SPLASH_MAX = 130
  const splashGeometry = track(new THREE.BufferGeometry())
  let splashBuilt = false
  const splashMap = track(splashTexture())
  const splashMaterial = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uPixel: { value: 1 },
        uMap: { value: splashMap },
        uColor: { value: new THREE.Color('#eef6ff') },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixel;
        varying float vFade;
        void main() {
          // 每个落点有自己的节拍：大约一秒一次，水花只占周期的前三成
          float cycle = 1.0 + fract(aPhase * 7.31) * 0.7;
          float p = fract(uTime / cycle + aPhase * 3.7);
          float life = clamp(p / 0.3, 0.0, 1.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * (0.7 + 0.55 * life) * uPixel * (200.0 / max(-mv.z, 4.0));
          vFade = p < 0.3 ? pow(1.0 - life, 1.4) : 0.0;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vFade;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * uOpacity * vFade * 0.92;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
    }),
  )
  const splashes = new THREE.Points(splashGeometry, splashMaterial)
  splashes.frustumCulled = false
  splashes.renderOrder = 7
  splashes.visible = false
  scene.add(splashes)

  const buildSplashes = (pond: THREE.Vector3): void => {
    if (!groundSampler || splashBuilt) return
    let s = 515151
    const r = (): number => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
    const pos: number[] = []
    const phase: number[] = []
    const size: number[] = []
    let tries = 0
    while (phase.length < SPLASH_MAX && tries < 900) {
      tries++
      const a = r() * Math.PI * 2
      const rad = Math.sqrt(r()) * 6.6
      const x = Math.cos(a) * rad
      const z = Math.sin(a) * rad
      if (Math.hypot(x - pond.x, z - pond.z) < 1.55) continue
      const y = groundSampler(x, z)
      if (y === null || y < -0.6 || y > 2.4) continue
      pos.push(x, y + 0.045, z)
      phase.push(r())
      size.push(1.0 + r() * 0.85)
    }
    if (phase.length === 0) return
    splashGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
    splashGeometry.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(phase), 1))
    splashGeometry.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(size), 1))
    splashBuilt = true
  }

  // 雨丝的落点：第一次下雨时按岛面范围（半径 6.55）撒 1500 条雨丝，先用 17×17 的地形高度网格粗采样，
  // 每个落点再双线性插值出自己正下方的地面高度。雨丝从地面往上落，只出现在岛的上方，
  // 不再穿过岛底、也不落在鲲鹏身侧。
  const buildRain = (): void => {
    const base = rainGeometry.getAttribute('aBase') as THREE.BufferAttribute
    const floor = rainGeometry.getAttribute('aFloor') as THREE.BufferAttribute
    const speed = rainGeometry.getAttribute('aSpeed') as THREE.BufferAttribute
    const GRID = 17
    const SPAN = 6.8
    const step = (SPAN * 2) / (GRID - 1)
    const heights = new Float32Array(GRID * GRID)
    for (let gz = 0; gz < GRID; gz++) {
      for (let gx = 0; gx < GRID; gx++) {
        const x = -SPAN + gx * step
        const z = -SPAN + gz * step
        const y = groundSampler ? groundSampler(x, z) : null
        heights[gz * GRID + gx] = y === null || y < -0.4 ? 0.05 : y
      }
    }
    const sample = (x: number, z: number): number => {
      const fx = THREE.MathUtils.clamp((x + SPAN) / step, 0, GRID - 1.001)
      const fz = THREE.MathUtils.clamp((z + SPAN) / step, 0, GRID - 1.001)
      const ix = Math.floor(fx)
      const iz = Math.floor(fz)
      const tx = fx - ix
      const tz = fz - iz
      const a = heights[iz * GRID + ix]
      const b = heights[iz * GRID + ix + 1]
      const c = heights[(iz + 1) * GRID + ix]
      const d = heights[(iz + 1) * GRID + ix + 1]
      return THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, tx), THREE.MathUtils.lerp(c, d, tx), tz)
    }
    let s = 4242
    const r = (): number => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < RAIN_COUNT; i++) {
      const a = r() * Math.PI * 2
      const rad = Math.sqrt(r()) * 6.55
      const x = Math.cos(a) * rad
      const z = Math.sin(a) * rad
      base.setXYZ(i, x, r() * 16, z)
      floor.setX(i, sample(x, z))
      speed.setX(i, r())
    }
    base.needsUpdate = true
    floor.needsUpdate = true
    speed.needsUpdate = true
    rainBuilt = true
  }

  // ── 花瓣与落叶 ────────────────────────────────────────────────────────────
  // 每片都有自己的材质，这样能各自旋转、压扁、淡出：飘落时翻滚着转，落地后压平停在树根附近，
  // 攒一小会儿再淡掉，然后重新从树冠上落下来。
  const makeFloaters = (
    count: number,
    map: THREE.Texture,
    color: string,
    fall: number,
    sizeMin: number,
    sizeMax: number,
    seedValue: number,
    rest: number,
  ): Floater[] => {
    let s = seedValue
    const r = (): number => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
    const list: Floater[] = []
    for (let i = 0; i < count; i++) {
      const material = track(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, opacity: 0, color: new THREE.Color(color) }))
      const sprite = new THREE.Sprite(material)
      sprite.visible = false
      sprite.renderOrder = 5
      scene.add(sprite)
      list.push({
        sprite,
        material,
        x0: r(),
        y0: r(),
        z0: r(),
        phase: r(),
        speed: 0.12 + r() * 0.1,
        fall,
        driftX: -3.2 - r() * 2.2,
        driftZ: 0.6 + r() * 1.8,
        sway: 0.4 + r() * 0.5,
        size: sizeMin + r() * (sizeMax - sizeMin),
        spin: 3 + r() * 4,
        rest,
        landX: r(),
        landZ: r(),
        landedY: null,
        restAngle: (r() - 0.5) * 1.6,
      })
    }
    return list
  }
  const petalMap = track(petalTexture())
  const leafMapA = track(leafTexture('#e88a34', '#c54a28'))
  const leafMapB = track(leafTexture('#f0b148', '#d2702c'))
  const petals = makeFloaters(34, petalMap, '#ffffff', 4.6, 0.14, 0.24, 5151, 0.46)
  const leavesA = makeFloaters(16, leafMapA, '#ffffff', 3.8, 0.16, 0.26, 6262, 0.56)
  const leavesB = makeFloaters(14, leafMapB, '#ffffff', 3.8, 0.16, 0.26, 7373, 0.56)

  // ── 萤火虫 ────────────────────────────────────────────────────────────────
  // 一部分绕着池塘水边低飞，一部分在草地上慢慢游荡；闪光是「停一会儿、闪一下（有的连闪两下）」
  // 的节奏，而不是一直亮着。
  const FIREFLY_COUNT = 40
  const FIREFLY_POND = 16
  const fireflyGeometry = track(new THREE.BufferGeometry())
  {
    const base = new Float32Array(FIREFLY_COUNT * 3)
    const phase = new Float32Array(FIREFLY_COUNT)
    const speed = new Float32Array(FIREFLY_COUNT)
    const zone = new Float32Array(FIREFLY_COUNT)
    let s = 2468
    const r = (): number => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < FIREFLY_COUNT; i++) {
      phase[i] = r() * Math.PI * 2
      speed[i] = 0.5 + r() * 0.7
      if (i < FIREFLY_POND) {
        // 池边：aBase = (绕池塘的半径, 水面上方的高度, 起始方位)
        zone[i] = 1
        base[i * 3] = 1.1 + r() * 1.25
        base[i * 3 + 1] = 0.3 + r() * 0.62
        base[i * 3 + 2] = r() * Math.PI * 2
      } else {
        zone[i] = 0
        const a = r() * Math.PI * 2
        const rad = 1.2 + Math.sqrt(r()) * 4.4
        base[i * 3] = Math.cos(a) * rad
        base[i * 3 + 1] = 0.35 + r() * 1.7
        base[i * 3 + 2] = Math.sin(a) * rad
      }
    }
    fireflyGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FIREFLY_COUNT * 3), 3))
    fireflyGeometry.setAttribute('aBase', new THREE.BufferAttribute(base, 3))
    fireflyGeometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
    fireflyGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1))
    fireflyGeometry.setAttribute('aZone', new THREE.BufferAttribute(zone, 1))
  }
  const fireflyMap = track(
    radialTexture(
      [
        [0, 'rgba(255,250,214,1)'],
        [0.25, 'rgba(255,236,150,.85)'],
        [0.6, 'rgba(255,214,96,.28)'],
        [1, 'rgba(255,200,80,0)'],
      ],
      64,
    ),
  )
  const fireflyMaterial = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uSize: { value: 0.9 },
        uPixel: { value: 1 },
        uMap: { value: fireflyMap },
        uColor: { value: new THREE.Color('#ffe996') },
        uPond: { value: new THREE.Vector3(2.1, -0.13, 1.25) },
        uWind: { value: 1 },
        uWindX: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aBase;
        attribute float aPhase;
        attribute float aSpeed;
        attribute float aZone;
        uniform float uTime;
        uniform float uSize;
        uniform float uPixel;
        uniform vec3 uPond;
        uniform float uWind;
        uniform float uWindX;
        varying float vGlow;
        void main() {
          float t = uTime * aSpeed + aPhase;
          vec3 p;
          if (aZone > 0.5) {
            // 池边：绕着水面慢慢转圈，一高一低
            float ang = aBase.z + uTime * (0.1 + aSpeed * 0.08);
            float rad = aBase.x + sin(t * 0.7) * 0.16;
            p = uPond + vec3(cos(ang) * rad, aBase.y + sin(t * 1.1) * 0.13, sin(ang) * rad * 0.82);
          } else {
            p = aBase;
            p.x += sin(t * 0.9) * 0.6 + sin(t * 2.3 + 1.4) * 0.14 + uWindX * uWind * 0.32 * sin(uTime * 0.23 + aPhase);
            p.y += sin(t * 1.3 + 1.1) * 0.22 + sin(t * 3.1) * 0.05;
            p.z += cos(t * 0.72) * 0.48;
          }
          // 闪灯：停一会儿闪一下，大约一半的萤火虫会连闪两下
          float beat = fract(uTime * (0.22 + aSpeed * 0.16) + aPhase * 0.37);
          float f1 = smoothstep(0.0, 0.06, beat) * (1.0 - smoothstep(0.12, 0.27, beat));
          float f2 = smoothstep(0.32, 0.38, beat) * (1.0 - smoothstep(0.44, 0.58, beat));
          float doubleBlink = step(0.5, fract(aPhase * 1.7));
          float pulse = max(f1, f2 * doubleBlink);
          vGlow = 0.2 + 0.8 * pulse;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uSize * uPixel * (150.0 / max(-mv.z, 4.0)) * (0.68 + 0.32 * pulse);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vGlow;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * vGlow * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor * (0.82 + 0.34 * vGlow), a);
        }
      `,
    }),
  )
  const fireflies = new THREE.Points(fireflyGeometry, fireflyMaterial)
  fireflies.frustumCulled = false
  fireflies.renderOrder = 8
  fireflies.visible = false
  scene.add(fireflies)

  // ── 蝴蝶 ────────────────────────────────────────────────────────────────
  // 每只蝴蝶有自己的小剧本：绕着花丛飞一会儿 → 挑一朵花落下 → 停在花上轻轻开合翅膀 →
  // 起飞回到花丛。花头位置由场景从花丛网格采样后交进来（setFlowerSpots）。
  interface Butterfly {
    sprite: THREE.Sprite
    material: THREE.SpriteMaterial
    home: THREE.Vector3
    spots: THREE.Vector3[]
    target: THREE.Vector3
    from: THREE.Vector3
    pos: THREE.Vector3
    state: 'flutter' | 'approach' | 'rest' | 'leave'
    stateTime: number
    duration: number
    phase: number
    flap: number
    size: number
    orbit: number
  }
  const butterflyMap = track(butterflyTexture())
  const butterflyTints = ['#fff6e2', '#ffe7b0', '#ffd9e2']
  const butterflyHomes: [number, number, number][] = [
    [2.4, 1.35, 1.3],
    [-2.6, 1.15, 0.8],
    [0.3, 1.6, -2.2],
  ]
  const butterflies: Butterfly[] = butterflyHomes.map(([cx, cy, cz], i) => {
    const material = track(
      new THREE.SpriteMaterial({ map: butterflyMap, transparent: true, depthWrite: false, fog: false, opacity: 0, color: new THREE.Color(butterflyTints[i % butterflyTints.length]) }),
    )
    const sprite = new THREE.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 6
    scene.add(sprite)
    const home = new THREE.Vector3(cx, cy, cz)
    return {
      sprite,
      material,
      home,
      spots: [],
      target: home.clone(),
      from: home.clone(),
      pos: home.clone(),
      state: 'flutter' as const,
      stateTime: 0,
      duration: 1.6 + i * 0.9,
      phase: cloudRandom() * Math.PI * 2,
      flap: 11 + cloudRandom() * 5,
      size: 0.36 + cloudRandom() * 0.06,
      orbit: 0.72 + cloudRandom() * 0.34,
    }
  })
  let flowerSpots: THREE.Vector3[] = []
  const setFlowerSpots = (spots: THREE.Vector3[]): void => {
    flowerSpots = spots.filter((s) => s.y > 0.18 && s.y < 1.05 && Math.hypot(s.x, s.z) < 6.2)
    if (flowerSpots.length < 3) return
    // 最远点采样挑三处相隔最远的花丛当蝴蝶的家
    const homes: THREE.Vector3[] = [flowerSpots[0]]
    while (homes.length < butterflies.length) {
      let best = flowerSpots[0]
      let bestD = -1
      for (const s of flowerSpots) {
        let d = Infinity
        for (const h of homes) d = Math.min(d, Math.hypot(h.x - s.x, h.z - s.z))
        if (d > bestD) {
          bestD = d
          best = s
        }
      }
      homes.push(best)
    }
    butterflies.forEach((b, i) => {
      b.home.copy(homes[i % homes.length])
      b.spots = flowerSpots
        .map((s) => ({ s, d: Math.hypot(s.x - b.home.x, s.z - b.home.z) }))
        .filter((o) => o.d < 2.1)
        .sort((a, c) => a.d - c.d)
        .slice(0, 6)
        .map((o) => o.s)
      b.pos.copy(b.home)
      b.state = 'flutter'
      b.stateTime = 0
      b.duration = 1.2 + i * 0.8
    })
  }

  // ── 蜻蜓 ────────────────────────────────────────────────────────────────
  // 在池塘上方忽停忽冲：悬停一小会儿，翅膀高频轻颤，然后猛地冲向下一个点。
  interface Dragonfly {
    sprite: THREE.Sprite
    material: THREE.SpriteMaterial
    from: THREE.Vector3
    to: THREE.Vector3
    pos: THREE.Vector3
    dart: number
    hover: number
    phase: number
    size: number
    rot: number
    ready: boolean
  }
  const dragonflyMap = track(dragonflyTexture())
  const dragonflies: Dragonfly[] = []
  for (let i = 0; i < 3; i++) {
    const material = track(
      new THREE.SpriteMaterial({ map: dragonflyMap, transparent: true, depthWrite: false, fog: false, opacity: 0, color: new THREE.Color(i === 1 ? '#d9efe2' : '#ffffff') }),
    )
    const sprite = new THREE.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 6
    scene.add(sprite)
    dragonflies.push({
      sprite,
      material,
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      pos: new THREE.Vector3(),
      dart: 1,
      hover: 0,
      phase: cloudRandom() * Math.PI * 2,
      size: 0.32 + cloudRandom() * 0.08,
      rot: 0,
      ready: false,
    })
  }

  // ── 远鸟 ────────────────────────────────────────────────────────────────
  // 一小群鸟一起绕着岛飞，隔一阵换一次队形（V 字、斜线、弧线、松散），换的时候平滑地挪过去；
  // 每只鸟扇翅的快慢不同，偶尔滑翔一小段。
  interface Bird {
    sprite: THREE.Sprite
    phase: number
    size: number
    flapRate: number
    offset: THREE.Vector3
    target: THREE.Vector3
    placed: boolean
  }
  const birdMap = track(birdTexture())
  const birdMat = track(new THREE.SpriteMaterial({ map: birdMap, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
  const BIRD_COUNT = 6
  const birds: Bird[] = []
  for (let i = 0; i < BIRD_COUNT; i++) {
    const sprite = new THREE.Sprite(birdMat)
    sprite.visible = false
    sprite.renderOrder = -2
    scene.add(sprite)
    birds.push({ sprite, phase: cloudRandom() * 6, size: 0.5 + cloudRandom() * 0.16, flapRate: 4.8 + cloudRandom() * 1.6, offset: new THREE.Vector3(), target: new THREE.Vector3(), placed: false })
  }
  // 队形坐标：x = 侧向，z = 前后（负数是跟在后面），y = 高低
  const birdFormations: ((i: number, out: THREE.Vector3) => void)[] = [
    (i, out) => {
      const side = i === 0 ? 0 : i % 2 === 0 ? 1 : -1
      const rank = i === 0 ? 0 : Math.ceil(i / 2)
      out.set(side * rank * 1.05, 0, -rank * 0.95)
    },
    (i, out) => {
      const k = i - (BIRD_COUNT - 1) / 2
      out.set(k * 1.15, Math.sin(i * 1.7) * 0.15, -k * 0.35)
    },
    (i, out) => {
      const a = (i / (BIRD_COUNT - 1) - 0.5) * 2.1
      out.set(Math.sin(a) * 2.9, 0, 1.1 - Math.cos(a) * 1.25)
    },
    (i, out) => {
      out.set(Math.sin(i * 2.3 + 0.6) * 1.8, Math.sin(i * 1.3) * 0.4, Math.cos(i * 1.9 + 1.2) * 1.3)
    },
  ]
  let birdFormation = 0
  let birdFormationT = 0
  let birdFormationDur = 15 + cloudRandom() * 6
  const flockPos = new THREE.Vector3()
  const flockFwd = new THREE.Vector3()
  const flockSide = new THREE.Vector3()

  // ── 炊烟、白气 ────────────────────────────────────────────────────────────
  const puffMap = track(
    radialTexture(
      [
        [0, 'rgba(255,255,255,.85)'],
        [0.45, 'rgba(255,255,255,.35)'],
        [1, 'rgba(255,255,255,0)'],
      ],
      64,
    ),
  )
  const smokePuffs: THREE.Sprite[] = []
  for (let i = 0; i < 10; i++) {
    const material = track(new THREE.SpriteMaterial({ map: puffMap, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 5
    scene.add(sprite)
    smokePuffs.push(sprite)
  }
  const breathPuffs: THREE.Sprite[] = []
  for (let i = 0; i < 3; i++) {
    const material = track(new THREE.SpriteMaterial({ map: puffMap, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 8
    scene.add(sprite)
    breathPuffs.push(sprite)
  }

  // ── 流星 ────────────────────────────────────────────────────────────────
  const shootingMap = track(shootingStarTexture())
  const shootingMat = track(new THREE.MeshBasicMaterial({ map: shootingMap, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }))
  const shootingStar = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shootingMat)
  shootingStar.renderOrder = -1
  shootingStar.visible = false
  scene.add(shootingStar)
  track(shootingStar.geometry)
  let starActive = false
  let starElapsed = 0
  let starWait = 7 + rand() * 8
  const star = { x: 0, y: 0, dx: -1, dy: -1, travel: 44, length: 12 }
  let time = 0

  // ── 雨后彩虹 ────────────────────────────────────────────────────────────
  // 只在雨停转晴、地面还湿着的时候淡淡地挂在小岛后面的低空，夜里不出现。
  const rainbowMap = track(rainbowTexture())
  const rainbowMat = track(new THREE.SpriteMaterial({ map: rainbowMap, transparent: true, depthWrite: false, fog: false, opacity: 0, toneMapped: false }))
  const rainbowSprite = new THREE.Sprite(rainbowMat)
  rainbowSprite.scale.set(112, 56, 1)
  rainbowSprite.renderOrder = -3
  rainbowSprite.visible = false
  scene.add(rainbowSprite)

  // ── 抚摸的小火花 ────────────────────────────────────────────────────────────
  interface Spark {
    sprite: THREE.Sprite
    material: THREE.SpriteMaterial
    life: number
    duration: number
    vx: number
    vy: number
    vz: number
    size: number
    x: number
    y: number
    z: number
  }
  const sparkleMap = track(sparkleTexture())
  const sparks: Spark[] = []
  for (let i = 0; i < 10; i++) {
    const material = track(new THREE.SpriteMaterial({ map: sparkleMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 9
    scene.add(sprite)
    sparks.push({ sprite, material, life: 999, duration: 1, vx: 0, vy: 0, vz: 0, size: 0.3, x: 0, y: 0, z: 0 })
  }

  const spawnSparkles = (at: THREE.Vector3): void => {
    let used = 0
    for (const spark of sparks) {
      if (spark.life < spark.duration) continue
      const a = Math.random() * Math.PI * 2
      const up = 1.1 + Math.random() * 1.1
      const out = 0.3 + Math.random() * 0.9
      spark.x = at.x + Math.cos(a) * 0.35
      spark.y = at.y + (Math.random() - 0.5) * 0.4
      spark.z = at.z + Math.sin(a) * 0.35
      spark.vx = Math.cos(a) * out
      spark.vy = up
      spark.vz = Math.sin(a) * out
      spark.size = 0.22 + Math.random() * 0.22
      spark.duration = 0.75 + Math.random() * 0.45
      spark.life = 0
      used++
      if (used >= 8) break
    }
  }

  // ── 浇水的水珠 ──────────────────────────────────────────────────────────────
  interface WaterDrop {
    sprite: THREE.Sprite
    material: THREE.SpriteMaterial
    active: boolean
    delay: number
    x: number
    y: number
    z: number
    vy: number
    groundY: number
    size: number
  }
  const dropMap = track(dropTexture())
  const waterDrops: WaterDrop[] = []
  for (let i = 0; i < 30; i++) {
    const material = track(new THREE.SpriteMaterial({ map: dropMap, transparent: true, depthWrite: false, fog: false, opacity: 0, toneMapped: false }))
    const sprite = new THREE.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 8
    scene.add(sprite)
    waterDrops.push({ sprite, material, active: false, delay: 0, x: 0, y: 0, z: 0, vy: 0, groundY: 0, size: 0.2 })
  }
  const spawnWater = (top: THREE.Vector3, radius: number, groundY: number, scale = 1): void => {
    for (let i = 0; i < waterDrops.length; i++) {
      const d = waterDrops[i]
      if (i >= waterDrops.length * Math.sqrt(scale)) break
      const a = Math.random() * Math.PI * 2
      const r = Math.sqrt(Math.random()) * radius * 1.05
      d.active = true
      // 错开一点出发时间，看起来像一阵洒下来的水，而不是齐刷刷一排
      d.delay = (i / waterDrops.length) * 0.55 + Math.random() * 0.18
      d.x = top.x + Math.cos(a) * r
      d.z = top.z + Math.sin(a) * r
      d.y = top.y + (0.3 + Math.random() * 0.9) * scale
      d.vy = 1.1 + Math.random() * 0.7
      d.groundY = groundY + 0.04
      d.size = (0.14 + Math.random() * 0.1) * scale
      d.sprite.position.set(d.x, d.y, d.z)
      d.sprite.visible = false
      d.material.opacity = 0
    }
  }

  // ── 施肥的小光点 ────────────────────────────────────────────────────────────
  interface Mote {
    sprite: THREE.Sprite
    material: THREE.SpriteMaterial
    active: boolean
    life: number
    duration: number
    x: number
    y: number
    z: number
    vy: number
    phase: number
    size: number
  }
  const moteMap = track(sparkleTexture())
  const motes: Mote[] = []
  for (let i = 0; i < 18; i++) {
    const material = track(new THREE.SpriteMaterial({ map: moteMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 9
    scene.add(sprite)
    motes.push({ sprite, material, active: false, life: 0, duration: 1, x: 0, y: 0, z: 0, vy: 0.5, phase: 0, size: 0.18 })
  }
  const spawnFertilize = (at: THREE.Vector3, radius: number): void => {
    const tints = ['#ffd27a', '#cfe58c', '#ffe6a6']
    let used = 0
    for (const m of motes) {
      if (m.active) continue
      const a = Math.random() * Math.PI * 2
      const r = Math.sqrt(Math.random()) * Math.min(radius, 1.0) * 0.9
      m.active = true
      m.life = 0
      m.duration = 1.2 + Math.random() * 0.7
      m.x = at.x + Math.cos(a) * r
      m.y = at.y + 0.06 + Math.random() * 0.1
      m.z = at.z + Math.sin(a) * r
      m.vy = 0.55 + Math.random() * 0.55
      m.phase = Math.random() * Math.PI * 2
      m.size = 0.16 + Math.random() * 0.16
      m.material.color.set(tints[used % tints.length])
      used++
      if (used >= 16) break
    }
  }

  // ── 摇树抖落的花瓣、落叶、绿叶、雪 ──────────────────────────────────────────
  interface BurstBit {
    sprite: THREE.Sprite
    material: THREE.SpriteMaterial
    active: boolean
    life: number
    duration: number
    x: number
    y: number
    z: number
    vx: number
    vy: number
    vz: number
    size: number
    spin: number
    phase: number
    groundY: number
    kind: TreeBurstKind
  }
  const burstMaps: Record<TreeBurstKind, THREE.Texture> = {
    petal: track(petalTexture()),
    leaf: track(leafTexture('#e88a34', '#c54a28')),
    green: track(leafTexture('#86c56a', '#5f9e4b')),
    snow: track(radialTexture([[0, 'rgba(255,255,255,0.96)'], [0.55, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']], 32)),
  }
  const burstBits: BurstBit[] = []
  for (let i = 0; i < 18; i++) {
    const material = track(new THREE.SpriteMaterial({ map: burstMaps.petal, transparent: true, depthWrite: false, fog: false, opacity: 0 }))
    const sprite = new THREE.Sprite(material)
    sprite.visible = false
    sprite.renderOrder = 6
    scene.add(sprite)
    burstBits.push({ sprite, material, active: false, life: 0, duration: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0.2, spin: 3, phase: 0, groundY: 0, kind: 'petal' })
  }
  const spawnTreeBurst = (at: THREE.Vector3, kind: TreeBurstKind, radius: number, groundY: number): boolean => {
    let used = 0
    for (const b of burstBits) {
      if (b.active) continue
      const a = Math.random() * Math.PI * 2
      const r = Math.sqrt(Math.random()) * radius * 0.85
      b.active = true
      b.kind = kind
      b.life = 0
      b.duration = kind === 'snow' ? 1.8 + Math.random() * 1.0 : 1.5 + Math.random() * 0.9
      b.x = at.x + Math.cos(a) * r
      b.y = at.y + (Math.random() - 0.5) * radius * 0.9
      b.z = at.z + Math.sin(a) * r
      const out = 0.35 + Math.random() * 0.85
      b.vx = Math.cos(a) * out
      b.vz = Math.sin(a) * out * 0.8
      b.vy = kind === 'snow' ? 0.05 + Math.random() * 0.25 : 0.35 + Math.random() * 0.75
      b.size = kind === 'snow' ? 0.2 + Math.random() * 0.16 : 0.14 + Math.random() * 0.1
      b.spin = 3 + Math.random() * 4
      b.phase = Math.random() * Math.PI * 2
      b.groundY = groundY + 0.03
      b.material.map = burstMaps[kind]
      b.material.needsUpdate = true
      b.material.rotation = 0
      b.material.opacity = 0
      b.sprite.visible = false
      used++
      if (used >= 14) break
    }
    return used > 0
  }

  const tempColor = new THREE.Color()
  const whiteColor = new THREE.Color('#ffffff')

  const update = (slice: Slice, snowClearDepth = 0): void => {
    time = slice.time
    const wind = slice.wind
    const windX = slice.windX

    // 天空
    skyUniforms.uTop.value.copy(slice.skyTop)
    skyUniforms.uBottom.value.copy(slice.skyBottom)
    skyUniforms.uSunColor.value.copy(slice.sunColor)
    skyUniforms.uSunDir.value.copy(slice.sunDir)
    skyUniforms.uSunGlow.value = slice.sunLevel

    // 日月
    sunGlowSprite.position.copy(slice.sunDir).multiplyScalar(150)
    sunCoreSprite.position.copy(sunGlowSprite.position)
    sunGlowMat.opacity = Math.min(1, slice.sunLevel) * 0.9
    sunCoreMat.opacity = Math.min(1, slice.sunLevel)
    sunGlowMat.color.copy(slice.sunColor)
    sunCoreMat.color.copy(slice.sunColor).lerp(new THREE.Color('#ffffff'), 0.55)
    moonSprite.position.copy(slice.moonDir).multiplyScalar(150)
    moonMat.opacity = Math.max(0, Math.min(1, slice.moonLevel))

    // 星星
    starMaterial.uniforms.uTime.value = time
    starMaterial.uniforms.uOpacity.value = slice.starLevel
    starMaterial.uniforms.uPixel.value = pixelRatioHolder

    // 云
    const cloudOpacity = 0.18 + slice.cloud * 0.7
    for (const cloud of clouds) {
      const x = ((cloud.x + time * cloud.speed * (0.6 + wind * 0.4) * (windX >= 0 ? 1 : -1) + 90) % 180 + 180) % 180 - 90
      cloud.sprite.position.set(x, cloud.y + Math.sin(time * 0.06 + cloud.x) * 0.6, cloud.z)
      const material = cloud.sprite.material as THREE.SpriteMaterial
      material.color.copy(slice.cloudTint)
      material.opacity = cloud.baseOpacity * cloudOpacity * (1 - slice.fog * 0.25) * 1.35
      cloud.sprite.visible = material.opacity > 0.01
    }
    // 风把云、雾、云海一起往一个方向推：无风时慢慢挪，起风时明显走得快
    const windDrift = (0.55 + wind * 0.45) * (windX >= 0 ? 1 : -1)
    cloudSea.update(slice)
    if (slice.pano > 0.01) {
      const lumTop = slice.skyTop.r * 0.2126 + slice.skyTop.g * 0.7152 + slice.skyTop.b * 0.0722
      const bright = Math.max(0, Math.min(1, (lumTop - 0.08) / 0.45))
      for (const wisp of wakeWisps) {
        const t = (((time / wisp.period + wisp.phase) % 1) + 1) % 1
        const x = wisp.x - wisp.drift * t
        const y = wisp.y + wisp.rise * t + Math.sin(time * 0.5 + wisp.phase * 6.3) * 0.22
        const z = wisp.z + Math.sin(time * 0.35 + wisp.phase * 4.1) * 0.5
        wisp.sprite.position.set(x, y, z)
        const s = wisp.size * (0.68 + 0.72 * t)
        wisp.sprite.scale.set(s * 1.25, s * 0.42, 1)
        const material = wisp.sprite.material as THREE.SpriteMaterial
        // 拖尾带一点天色与冷调：压在深色鱼身上是亮雾，叠在白云海上是一缕带冷调的薄影，两种底都分得出来。
        tempColor.copy(slice.skyTop).lerp(slice.cloudTint, 0.25).lerp(slice.skyBottom, 0.3).lerp(whiteColor, 0.18 + 0.22 * bright)
        material.color.copy(tempColor)
        material.opacity = wisp.opacity * slice.pano * Math.pow(Math.sin(Math.PI * t), 0.85) * (1 - slice.fog * 0.3)
        wisp.sprite.visible = material.opacity > 0.01
      }
    } else {
      for (const wisp of wakeWisps) wisp.sprite.visible = false
    }

    // 雾带：三层各走各的速度与浓淡
    const mistLevel = slice.fog * 0.7 + slice.rain * 0.2 + slice.snow * 0.24 + slice.cloud * 0.06 + 0.012
    for (const mist of mists) {
      const span = mist.span
      const period = span * 2
      const x = (((mist.x + time * mist.speed * windDrift + span) % period) + period) % period - span
      mist.sprite.position.set(x, mist.y + Math.sin(time * 0.13 + mist.x * 0.3) * 0.3, mist.z)
      const material = mist.sprite.material as THREE.SpriteMaterial
      material.color.copy(slice.mistTint)
      // 远层最浓，近层最淡：近处的薄雾只轻轻扫过镜头，不盖住院子本身的颜色
      const layerFade = mist.layer === 0 ? 1 : mist.layer === 1 ? 0.74 : 0.42
      material.opacity = Math.min(1, mistLevel) * mist.opacity * layerFade
      mist.sprite.visible = material.opacity > 0.01
    }

    // 雨、雪
    rainMaterial.uniforms.uTime.value = time
    rainMaterial.uniforms.uOpacity.value = slice.rain
    rainMaterial.uniforms.uWind.value = windX * wind
    rainMaterial.uniforms.uPixel.value = pixelRatioHolder
    if (!rainBuilt && slice.rain > 0.02) buildRain()
    rain.visible = rainBuilt && slice.rain > 0.01
    snowMaterial.uniforms.uTime.value = time
    snowMaterial.uniforms.uOpacity.value = slice.snow
    // 工坊只淡出镜头至宠物之间的雪花，不动积雪、远景或实际天气状态。
    snowMaterial.uniforms.uClearNear.value = snowClearDepth
    snowMaterial.uniforms.uWind.value = windX * wind
    snowMaterial.uniforms.uPixel.value = pixelRatioHolder
    snowPoints.visible = slice.snow > 0.01

    // 雨滴落地的小水花
    if (!splashBuilt && slice.rain > 0.02) buildSplashes(slice.pond)
    splashMaterial.uniforms.uTime.value = time
    splashMaterial.uniforms.uOpacity.value = Math.min(1, slice.rain)
    splashMaterial.uniforms.uPixel.value = pixelRatioHolder
    splashes.visible = splashBuilt && slice.rain > 0.02

    // 雨圈
    for (const ripple of ripples) {
      const p = ((time * 0.55 + ripple.phase) % 1 + 1) % 1
      ripple.mesh.position.set(slice.pond.x + ripple.ox, slice.pondY + 0.012, slice.pond.z + ripple.oz)
      const s = 0.6 + p * 5.2
      ripple.mesh.scale.set(s, 1, s)
      ripple.material.opacity = Math.sin(Math.PI * p) * 0.36 * slice.rain
      ripple.mesh.visible = slice.rain > 0.02
    }

    // 花瓣、落叶：飘落时翻滚旋转，落到树根附近压平停一会儿、慢慢淡掉，再重新从树冠落下
    const floaters = (list: Floater[], level: number, origin: THREE.Vector3, fallScale: number, landSpread: number): void => {
      const drift = (0.55 + wind * 0.55) * (windX >= 0 ? 1 : -1)
      const swayK = 0.75 + wind * 0.35
      for (const f of list) {
        f.sprite.visible = level > 0.02
        if (level <= 0.02) continue
        const cycle = 1 + f.rest
        const raw = ((time * f.speed + f.phase) % cycle + cycle) % cycle
        // 落点固定（只带一点顺风偏移），这样落地后不会随阵风滑动
        const landX = origin.x + (f.landX - 0.5) * landSpread * 2 + f.driftX * 0.07
        const landZ = origin.z + (f.landZ - 0.5) * landSpread * 1.6
        if (f.landedY === null) f.landedY = groundSampler ? (groundSampler(landX, landZ) ?? 0.08) : 0.08
        const landY = Math.max(f.landedY, -0.05) + 0.03
        if (raw < 1) {
          const p = raw
          const spawnX = origin.x + (f.x0 - 0.5) * 3.8
          const spawnZ = origin.z + (f.z0 - 0.5) * 2.6
          const topY = origin.y + 0.1 + f.y0 * 0.9
          // 水平方向从树冠缓缓飘向落点，摆幅越靠近地面越小
          const e = p * p * (3 - 2 * p)
          const x = spawnX + (landX - spawnX) * e + Math.sin(p * 7 + f.phase * 6) * f.sway * swayK * (1 - p * 0.7) + p * f.driftX * 0.14 * drift * fallScale
          const z = spawnZ + (landZ - spawnZ) * e + Math.cos(p * 5 + f.phase * 4) * f.sway * 0.6 * swayK * (1 - p * 0.7)
          const y = topY + (landY - topY) * p + Math.sin(p * 9 + f.phase * 5) * 0.07 * (1 - p)
          f.sprite.position.set(x, Math.max(y, landY), z)
          // 真正的旋转 + 横向压扁模拟翻面，像一片叶子打着转飘下来
          const tumble = time * f.spin * (0.85 + wind * 0.3) + f.phase * 9
          f.material.rotation = tumble * 0.9
          const flip = 0.32 + 0.68 * Math.abs(Math.cos(tumble))
          const lift = 0.78 + 0.22 * Math.abs(Math.sin(tumble * 0.5 + f.phase * 3))
          f.sprite.scale.set(f.size * flip, f.size * lift, 1)
          f.material.opacity = level * 0.95
        } else {
          // 落地：压平躺在草地上，慢慢转正，快结束时淡掉
          const r = (raw - 1) / f.rest
          const settle = Math.min(1, r / 0.1)
          const s = settle * settle * (3 - 2 * settle)
          f.sprite.position.set(landX, landY, landZ)
          f.material.rotation = f.phase * 6 + f.restAngle * s
          f.sprite.scale.set(f.size * (0.76 + 0.14 * s), f.size * (0.32 + 0.3 * (1 - s)), 1)
          const fade = 1 - THREE.MathUtils.smoothstep(r, 0.62, 1)
          f.material.opacity = level * 0.95 * fade
        }
      }
    }
    floaters(petals, slice.petals, slice.treeTop, 1, 1.1)
    floaters(leavesA, slice.leaves, slice.treeTop, 1.1, 1.45)
    floaters(leavesB, slice.leaves, slice.treeTop, 1.1, 1.45)

    // 萤火虫
    fireflyMaterial.uniforms.uTime.value = time
    fireflyMaterial.uniforms.uOpacity.value = slice.firefly
    fireflyMaterial.uniforms.uPixel.value = pixelRatioHolder
    fireflyMaterial.uniforms.uPond.value.copy(slice.pond)
    fireflyMaterial.uniforms.uWind.value = wind
    fireflyMaterial.uniforms.uWindX.value = windX
    fireflies.visible = slice.firefly > 0.01

    // 蝴蝶：绕花 → 停落 → 停一会儿 → 起飞
    const bdt = Math.min(slice.dt, 0.05)
    for (const b of butterflies) {
      b.material.opacity = slice.butterfly * 0.95
      b.sprite.visible = slice.butterfly > 0.01
      if (slice.butterfly <= 0.01) continue
      b.stateTime += bdt
      if (b.state === 'flutter') {
        // 绕着花丛打转，等一会儿再挑一朵花落下去；指数平滑让起飞后能自然接回轨道
        const t = time * 0.9 + b.phase
        const cx = b.home.x + Math.sin(t * 0.55) * b.orbit + Math.sin(t * 1.7 + 1) * 0.16
        const cz = b.home.z + Math.cos(t * 0.47) * b.orbit * 0.8
        const gy = groundSampler ? (groundSampler(cx, cz) ?? 0.05) : 0.05
        const cy = Math.max(gy + 0.52, b.home.y - 0.35) + Math.sin(t * 1.3 + 1) * 0.16 + Math.sin(t * 3.7) * 0.05
        const k = 1 - Math.exp(-bdt * 2.4)
        b.pos.x += (cx - b.pos.x) * k
        b.pos.y += (cy - b.pos.y) * k
        b.pos.z += (cz - b.pos.z) * k
        if (b.stateTime >= b.duration) {
          const pick = b.spots.length > 0 ? b.spots[Math.floor((((time * 0.37 + b.phase * 0.61) % 1) + 1) % 1 * b.spots.length)] : b.home
          b.from.copy(b.pos)
          b.target.set(pick.x, pick.y + 0.06, pick.z)
          b.state = 'approach'
          b.stateTime = 0
          b.duration = Math.max(0.75, b.from.distanceTo(b.target) / 0.8)
        }
      } else if (b.state === 'approach') {
        const p = Math.min(1, b.stateTime / b.duration)
        const e = p * p * (3 - 2 * p)
        b.pos.set(
          THREE.MathUtils.lerp(b.from.x, b.target.x, e),
          THREE.MathUtils.lerp(b.from.y, b.target.y, e) + Math.sin(Math.PI * p) * 0.3,
          THREE.MathUtils.lerp(b.from.z, b.target.z, e),
        )
        if (p >= 1) {
          b.pos.copy(b.target)
          b.state = 'rest'
          b.stateTime = 0
          b.duration = 2.6 + ((b.phase * 1.7) % 1) * 2.6
        }
      } else if (b.state === 'rest') {
        // 停在花上：轻轻合拢又张开翅膀，身子跟着花枝微微起伏
        b.pos.set(b.target.x + Math.sin(time * 0.9 + b.phase) * 0.014, b.target.y + Math.sin(time * 1.4 + b.phase) * 0.012, b.target.z)
        if (b.stateTime >= b.duration) {
          b.from.copy(b.pos)
          const t = time + b.phase
          b.target.set(b.home.x + Math.sin(t * 0.7) * b.orbit * 0.7, b.home.y + 0.32 + Math.cos(t * 1.1) * 0.12, b.home.z + Math.cos(t * 0.5) * b.orbit * 0.6)
          b.state = 'leave'
          b.stateTime = 0
          b.duration = 0.95
        }
      } else {
        const p = Math.min(1, b.stateTime / b.duration)
        const e = 1 - (1 - p) * (1 - p)
        b.pos.set(
          THREE.MathUtils.lerp(b.from.x, b.target.x, e),
          THREE.MathUtils.lerp(b.from.y, b.target.y, e) + Math.sin(Math.PI * p) * 0.12,
          THREE.MathUtils.lerp(b.from.z, b.target.z, e),
        )
        if (p >= 1) {
          b.state = 'flutter'
          b.stateTime = 0
          b.duration = 2.8 + ((b.phase * 2.3) % 1) * 2.8
        }
      }
      b.sprite.position.copy(b.pos)
      if (b.state === 'rest') {
        const breathe = 0.5 + 0.5 * Math.sin(time * 1.5 + b.phase)
        b.sprite.scale.set(b.size * (0.62 + 0.3 * breathe), b.size * 0.8, 1)
      } else {
        const flap = 0.3 + 0.7 * Math.abs(Math.cos(time * b.flap + b.phase))
        b.sprite.scale.set(b.size * flap, b.size * 0.8, 1)
      }
    }

    // 蜻蜓：池塘上方忽停忽冲
    const ddt = Math.min(slice.dt, 0.05)
    const pond = slice.pond
    for (const d of dragonflies) {
      d.material.opacity = slice.dragonfly * 0.92
      d.sprite.visible = slice.dragonfly > 0.01
      if (slice.dragonfly <= 0.01) continue
      if (!d.ready) {
        const a = d.phase
        const r = 1.0 + (d.phase * 0.37) % 0.9
        d.pos.set(pond.x + Math.cos(a) * r, pond.y + 0.44 + (d.phase * 0.21) % 0.34, pond.z + Math.sin(a) * r * 0.8)
        d.to.copy(d.pos)
        d.from.copy(d.pos)
        d.dart = 1
        d.hover = 0.6 + (d.phase * 0.53) % 1.2
        d.ready = true
      }
      let darting = false
      if (d.hover > 0) {
        d.hover -= ddt
        if (d.hover <= 0) {
          d.from.copy(d.pos)
          const a = Math.random() * Math.PI * 2
          const r = 0.9 + Math.random() * 1.15
          d.to.set(pond.x + Math.cos(a) * r, pond.y + 0.4 + Math.random() * 0.46, pond.z + Math.sin(a) * r * 0.8)
          d.dart = 0
        }
      } else {
        darting = true
        d.dart = Math.min(1, d.dart + ddt / 0.34)
        if (d.dart >= 1) {
          d.pos.copy(d.to)
          darting = false
          d.hover = 0.7 + Math.random() * 1.7
        } else {
          const e = d.dart * d.dart * (3 - 2 * d.dart)
          d.pos.lerpVectors(d.from, d.to, e)
        }
      }
      const bob = Math.sin(time * 3.1 + d.phase) * 0.018 + Math.sin(time * 7.3 + d.phase * 2) * 0.007
      d.sprite.position.set(d.pos.x, d.pos.y + bob, d.pos.z)
      // 冲刺时顺着方向微微歪一下身子，悬停时回正
      const targetRot = darting ? THREE.MathUtils.clamp((d.to.x - d.from.x) * 1.4, -0.45, 0.45) : 0
      d.rot += (targetRot - d.rot) * Math.min(1, ddt * 10)
      d.material.rotation = d.rot
      const shimmer = 0.86 + 0.14 * Math.abs(Math.cos(time * 24 + d.phase))
      d.sprite.scale.set(d.size * shimmer, d.size * 0.92, 1)
    }

    // 远鸟：一小群鸟绕岛飞，隔一阵换一次队形
    birdMat.opacity = slice.birds * 0.72
    const birdsOn = slice.birds > 0.02
    for (const bird of birds) bird.sprite.visible = birdsOn
    if (birdsOn) {
      birdFormationT += slice.dt
      if (birdFormationT > birdFormationDur) {
        birdFormationT = 0
        birdFormation = (birdFormation + 1 + Math.floor(cloudRandom() * (birdFormations.length - 1))) % birdFormations.length
        birdFormationDur = 15 + cloudRandom() * 8
      }
      // 飞在首页画面里真正能看到的那条天空带（岛与松树上方、画面顶边下方）
      const a = 0.4 + time * 0.075
      const RX = 9.2
      const RZ = 2.6
      flockPos.set(Math.cos(a) * RX, 3.9 + Math.sin(a * 2 + 0.4) * 0.22, Math.sin(a) * RZ - 6.0)
      flockFwd.set(-Math.sin(a) * RX, 0, Math.cos(a) * RZ).normalize()
      flockSide.set(-flockFwd.z, 0, flockFwd.x)
      const k = 1 - Math.exp(-Math.min(slice.dt, 0.05) * 1.1)
      for (let i = 0; i < birds.length; i++) {
        const bird = birds[i]
        birdFormations[birdFormation](i, bird.target)
        if (!bird.placed) {
          bird.offset.copy(bird.target)
          bird.placed = true
        } else {
          bird.offset.lerp(bird.target, k)
        }
        const x = flockPos.x + flockSide.x * bird.offset.x + flockFwd.x * bird.offset.z
        const y = flockPos.y + bird.offset.y * 0.6 + Math.sin(time * 0.6 + bird.phase) * 0.12
        const z = flockPos.z + flockSide.z * bird.offset.x + flockFwd.z * bird.offset.z
        bird.sprite.position.set(x, y, z)
        // 扇翅，偶尔滑翔一小段
        const glide = Math.max(0, Math.sin(time * 0.21 + bird.phase * 1.7) - 0.55) / 0.45
        const beat = Math.abs(Math.cos(time * bird.flapRate + bird.phase))
        const flap = THREE.MathUtils.lerp(0.55 + 0.45 * beat, 0.92 + 0.08 * beat, glide)
        bird.sprite.scale.set(bird.size, bird.size * flap, 1)
      }
    }

    // 炊烟
    tempColor.copy(slice.mistTint).lerp(slice.cloudTint, 0.5)
    for (let i = 0; i < smokePuffs.length; i++) {
      const sprite = smokePuffs[i]
      const p = ((time * 0.14 + i / smokePuffs.length) % 1 + 1) % 1
      const x = slice.chimney.x + Math.sin(p * 5 + i * 1.7) * 0.3 + windX * wind * p * 1.7
      const y = slice.chimney.y + p * 2.7
      const z = slice.chimney.z + Math.cos(p * 4 + i) * 0.25 + 0.3 * p
      sprite.position.set(x, y, z)
      const s = 0.38 + p * 1.8
      sprite.scale.set(s, s, 1)
      const material = sprite.material as THREE.SpriteMaterial
      material.color.copy(tempColor)
      material.opacity = Math.pow(Math.sin(Math.PI * Math.min(1, p * 1.08)), 0.8) * 0.34 * slice.smoke
      sprite.visible = slice.smoke > 0.02 && material.opacity > 0.01
    }

    // 白气
    const breathTint = new THREE.Color().copy(slice.mistTint).lerp(new THREE.Color('#ffffff'), 0.75)
    const mouth = slice.cold && !slice.reduced ? slice.mouth : null
    for (let i = 0; i < breathPuffs.length; i++) {
      const sprite = breathPuffs[i]
      const CYCLE = 4.8
      const LIFE = 2.0
      const p = (((time + i * 0.17) % CYCLE) + CYCLE) % CYCLE / LIFE
      const material = sprite.material as THREE.SpriteMaterial
      material.color.copy(breathTint)
      if (!mouth || p >= 1) {
        sprite.visible = false
        material.opacity = 0
        continue
      }
      sprite.visible = true
      const e = p * p * (3 - 2 * p)
      sprite.position.set(mouth.x + Math.sin(p * 5 + i) * 0.04 + p * 0.32, mouth.y + p * 0.42, mouth.z + 0.08 + p * 0.2)
      const s = 0.16 + e * 0.42
      sprite.scale.set(s, s, 1)
      material.opacity = Math.sin(Math.PI * p) * 0.5
    }

    // 流星：只有晴夜才出现，减少动态时不放。
    const allowStar = slice.clearNight && slice.starLevel > 0.5 && !slice.reduced
    if (!allowStar) {
      starActive = false
      shootingStar.visible = false
      starElapsed = 0
    } else if (starActive) {
      starElapsed += slice.dt
      const p = starElapsed / 1.05
      if (p >= 1) {
        starActive = false
        shootingStar.visible = false
        starWait = 20 + Math.random() * 26
      } else {
        const x = star.x + star.dx * star.travel * p
        const y = star.y + star.dy * star.travel * p
        shootingStar.position.set(x - star.dx * star.length * 0.5, y - star.dy * star.length * 0.5, -150)
        shootingMat.opacity = Math.pow(Math.sin(Math.PI * p), 1.4) * 0.95 * slice.starLevel
      }
    } else {
      starWait -= slice.dt
      if (starWait <= 0) {
        starActive = true
        starElapsed = 0
        star.x = -26 + Math.random() * 52
        star.y = 34 + Math.random() * 16
        const angle = Math.PI - (0.3 + Math.random() * 0.22)
        star.dx = Math.cos(angle)
        star.dy = -Math.abs(Math.sin(angle))
        star.travel = 38 + Math.random() * 12
        star.length = 11 + Math.random() * 5
        shootingStar.rotation.z = Math.atan2(star.dy, star.dx)
        shootingStar.scale.set(star.length, star.length * 0.1, 1)
        shootingStar.visible = true
        shootingMat.opacity = 0
      }
    }

    // 雨后彩虹：挂在太阳对面的低空（岛后），随太阳水平方向微微偏一点
    const rb = THREE.MathUtils.clamp(slice.rainbow, 0, 1)
    rainbowMat.opacity = rb * 0.62
    rainbowSprite.visible = rb > 0.01
    if (rb > 0.01) {
      const hlen = Math.hypot(slice.sunDir.x, slice.sunDir.z) || 1
      const rx = -(slice.sunDir.x / hlen) * 70
      rainbowSprite.position.set(rx, -32, -150)
      rainbowMat.color.copy(slice.sunColor).lerp(whiteColor, 0.55)
    }

    // 浇水的水珠：从树冠上方斜斜落下，快落到树根时淡掉
    const wdt = Math.min(slice.dt, 0.05)
    for (const d of waterDrops) {
      if (!d.active) continue
      if (d.delay > 0) {
        d.delay -= wdt
        d.sprite.visible = false
        continue
      }
      d.vy += 7.5 * wdt
      d.y -= d.vy * wdt
      d.x += windX * wind * 0.25 * wdt
      const remain = (d.y - d.groundY) / 0.35
      if (remain <= 0) {
        d.active = false
        d.sprite.visible = false
        d.material.opacity = 0
        continue
      }
      d.sprite.visible = true
      d.sprite.position.set(d.x, d.y, d.z)
      d.sprite.scale.set(d.size * 0.78, d.size * 1.35, 1)
      d.material.opacity = 0.92 * Math.min(1, remain)
    }

    // 施肥的小光点：从树根周围慢慢升起来，轻轻绕着圈，渐渐淡掉
    for (const m of motes) {
      if (!m.active) continue
      m.life += slice.dt
      const p = m.life / m.duration
      if (p >= 1) {
        m.active = false
        m.sprite.visible = false
        m.material.opacity = 0
        continue
      }
      m.y += m.vy * slice.dt
      m.x += Math.sin(time * 2.2 + m.phase) * 0.16 * slice.dt
      m.z += Math.cos(time * 1.9 + m.phase) * 0.16 * slice.dt
      m.sprite.position.set(m.x, m.y, m.z)
      const s = m.size * (0.55 + 0.65 * Math.sin(Math.PI * Math.min(1, p * 1.15)))
      m.sprite.scale.set(s, s, 1)
      m.material.opacity = Math.pow(Math.sin(Math.PI * Math.min(1, p * 1.05)), 0.8) * 0.9
      m.sprite.visible = true
    }

    // 摇树抖落的花瓣、落叶、绿叶、雪：先被晃出来，再随风打着转飘落到地上
    for (const b of burstBits) {
      if (!b.active) continue
      b.life += slice.dt
      const p = b.life / b.duration
      if (p >= 1) {
        b.active = false
        b.sprite.visible = false
        b.material.opacity = 0
        continue
      }
      if (b.kind === 'snow') {
        b.vy -= 0.9 * wdt
        b.vx += windX * wind * 0.35 * wdt
        b.vx *= 1 - 1.2 * wdt
        b.vz *= 1 - 1.2 * wdt
      } else {
        b.vy -= 1.6 * wdt
        b.vx += (windX * wind * 0.45 - b.vx) * Math.min(1, wdt * 1.6)
        b.vz *= 1 - 1.1 * wdt
      }
      b.x += b.vx * wdt
      b.y += b.vy * wdt
      b.z += b.vz * wdt
      if (b.y <= b.groundY) {
        b.y = b.groundY
        b.vy = 0
        b.vx *= 0.7
        b.vz *= 0.7
      }
      b.sprite.visible = true
      b.sprite.position.set(b.x, b.y, b.z)
      const fade = 1 - THREE.MathUtils.smoothstep(p, 0.68, 1)
      if (b.kind === 'snow') {
        b.sprite.scale.set(b.size, b.size, 1)
        b.material.opacity = fade * 0.8
      } else {
        const tumble = b.life * b.spin + b.phase
        b.material.rotation = tumble
        const flip = 0.32 + 0.68 * Math.abs(Math.cos(tumble))
        b.sprite.scale.set(b.size * flip, b.size, 1)
        b.material.opacity = fade * 0.95
      }
    }

    // 小火花
    for (const spark of sparks) {
      if (spark.life >= spark.duration) {
        spark.sprite.visible = false
        continue
      }
      spark.life += slice.dt
      const p = Math.min(1, spark.life / spark.duration)
      spark.vy -= 1.1 * slice.dt
      spark.x += spark.vx * slice.dt
      spark.y += spark.vy * slice.dt
      spark.z += spark.vz * slice.dt
      spark.sprite.position.set(spark.x, spark.y, spark.z)
      const s = spark.size * (0.5 + 0.7 * Math.sin(Math.PI * Math.min(1, p * 1.2)))
      spark.sprite.scale.set(s, s, 1)
      spark.material.opacity = Math.pow(1 - p, 1.4)
      spark.sprite.visible = true
    }

    starMaterial.uniforms.uPixel.value = pixelRatioHolder
  }

  let pixelRatioHolder = 1
  const setPixelRatio = (ratio: number): void => {
    pixelRatioHolder = ratio
  }

  const dispose = (): void => {
    for (const item of disposables) item.dispose()
    scene.remove(skyMesh, stars, sunGlowSprite, sunCoreSprite, moonSprite, rain, snowPoints, splashes, fireflies, shootingStar, rainbowSprite)
  }

  const setGroundSampler = (sampler: ((x: number, z: number) => number | null) | null): void => {
    groundSampler = sampler
  }

  return { update, renderCloudSea: cloudSea.render, spawnSparkles, spawnWater, spawnFertilize, spawnTreeBurst, setGroundSampler, setFlowerSpots, dispose, setPixelRatio }
}
