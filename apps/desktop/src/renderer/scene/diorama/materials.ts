// 微缩岛与苔苔的材质库。
//
// GLB 只带顶点色（COLOR_0），真正的质感在这里决定：绒面苔藓的 sheen、亮面眼睛的清漆、
// 树叶在风里摇、屋顶和石头在雨里变深变亮、雪按朝上的程度一点点积起来。所有共享的
// uniform 由 scene 每帧写入。
import * as THREE from 'three'
import { knitTexture, mossTexture, radialTexture, strawTexture, waterNormalTexture, woodTexture } from './assets'

export interface SharedUniforms {
  time: { value: number }
  snow: { value: number }
  snowColor: { value: THREE.Color }
  wet: { value: number }
  wind: { value: number }
  /** 0..1：冬天把地面和草木的颜色往冷灰绿里收一点。 */
  frost: { value: number }
}

interface PatchOptions {
  key: string
  /** 0..1，雪能盖到多白。 */
  snow?: number
  snowLow?: number
  snowHigh?: number
  snowNoise?: number
  wet?: number
  wetRoughness?: number
  /** 风里摆动的幅度。 */
  wind?: number
  windHeight?: number
  /** 0..1，冬天去饱和的程度。 */
  frost?: number
  /** 0..1，岩体上的层理与暗斑。 */
  strata?: number
  /** 0..1，陡坡上的积雪顺着坡度往下滑：坡越陡雪越薄，留一道道顺坡的雪痕。 */
  slide?: number
}

function patch(material: THREE.Material, shared: SharedUniforms, options: PatchOptions): void {
  const snow = options.snow ?? 0
  const snowLow = options.snowLow ?? 0.12
  const snowHigh = options.snowHigh ?? 0.72
  const snowNoise = options.snowNoise ?? 0.55
  const wet = options.wet ?? 0
  const wetRoughness = options.wetRoughness ?? 0.32
  const wind = options.wind ?? 0
  const windHeight = options.windHeight ?? 0.35
  const frost = options.frost ?? 0
  const strata = options.strata ?? 0
  const slide = options.slide ?? 0
  if (snow <= 0 && wet <= 0 && wind <= 0 && frost <= 0 && strata <= 0) return
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = shared.time
    shader.uniforms.uSnow = shared.snow
    shader.uniforms.uSnowColor = shared.snowColor
    shader.uniforms.uWet = shared.wet
    shader.uniforms.uWind = shared.wind
    shader.uniforms.uFrost = shared.frost
    let vs = shader.vertexShader
    vs = 'varying vec3 vMWPos;\nvarying vec3 vMWNormal;\nuniform float uTime;\nuniform float uWind;\n' + vs
    if (wind > 0) {
      vs = vs.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float swayH = clamp(position.y * ${windHeight.toFixed(3)}, 0.0, 1.0);
          float ph = position.x * 0.85 + position.z * 0.65;
          transformed.x += (sin(uTime * 1.45 + ph) * 0.6 + sin(uTime * 2.35 + ph * 1.9) * 0.22) * uWind * ${wind.toFixed(3)} * swayH;
          transformed.z += cos(uTime * 1.15 + ph * 0.8) * uWind * ${wind.toFixed(3)} * 0.55 * swayH;
        }`,
      )
    }
    vs = vs.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vMWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vMWNormal = normalize(mat3(modelMatrix) * objectNormal);`,
    )
    shader.vertexShader = vs
    let fs = shader.fragmentShader
    fs =
      `uniform float uSnow;\nuniform vec3 uSnowColor;\nuniform float uWet;\nuniform float uFrost;\n${slide > 0 ? 'uniform float uTime;\n' : ''}varying vec3 vMWPos;\nvarying vec3 vMWNormal;\n` +
      `float mHash(vec2 p){return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);}\n` +
      `float mNoise(vec2 p){vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), f.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), f.x), f.y);}\n` +
      fs
    if (snow > 0 || wet > 0 || frost > 0 || strata > 0) {
      fs = fs.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float mWet = uWet * ${wet.toFixed(3)};
        diffuseColor.rgb *= 1.0 - mWet * 0.2;
        ${
          frost > 0
            ? `{
          float fLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(fLum) * vec3(0.94, 1.0, 0.97), uFrost * ${frost.toFixed(3)});
        }`
            : ''
        }
        ${
          strata > 0
            ? `{
          float sY = vMWPos.y;
          float sN = mNoise(vMWPos.xz * 1.3 + sY * 1.1);
          float sB = mNoise(vec2(sY * 3.1 + sN * 1.6, (vMWPos.x + vMWPos.z) * 0.4));
          diffuseColor.rgb *= 1.0 - ${strata.toFixed(3)} * (0.4 * (0.5 + 0.5 * sin(sY * 4.6 + sB * 4.0)) + 0.34 * sN);
        }`
            : ''
        }
        ${
          snow > 0
            ? `{
          vec3 wn = normalize(vMWNormal) * (gl_FrontFacing ? 1.0 : -1.0);
          float n = mNoise(vMWPos.xz * 0.65) * 0.62 + mNoise(vMWPos.xz * 2.4) * 0.38;
          float coverArg = wn.y + (n - 0.5) * ${snowNoise.toFixed(3)};
          ${
            slide > 0
              ? `{
            // 陡坡上的积雪挂不住：顺着坡向拉长的雪道一绺一绺慢慢往下滑（屋脊附近坡缓，雪还匀匀地盖着；
            // 越靠近檐口坡越陡，雪道越稀，露出底下的红瓦）。
            float slope = clamp((1.0 - wn.y) * 2.2, 0.0, 1.0);
            vec2 dh = -wn.xz;
            float dl = length(dh);
            dh = dl > 0.001 ? dh / dl : vec2(0.0, 1.0);
            float fall = dot(vMWPos.xz, dh);
            float across = dot(vMWPos.xz, vec2(-dh.y, dh.x));
            float slip = mNoise(vec2(across * 5.2, (fall - uTime * 0.075) * 0.9)) * 0.65 + mNoise(vec2(across * 13.0, (fall - uTime * 0.11) * 1.6)) * 0.35;
            float lane = smoothstep(0.3, 0.72, slip);
            coverArg += slope * ${slide.toFixed(3)} * (lane - 0.55);
          }`
              : ''
          }
          float cover = smoothstep(${snowLow.toFixed(3)}, ${snowHigh.toFixed(3)}, coverArg) * uSnow;
          // 雪面不是死白：低频的厚薄起伏（屋顶与草地上都有）让积雪有一点明暗层次
          float drift = mNoise(vMWPos.xz * 0.42 + vMWPos.y * 0.35 + 3.1);
          vec3 snowShade = uSnowColor * (0.87 + 0.13 * drift);
          diffuseColor.rgb = mix(diffuseColor.rgb, snowShade, clamp(cover * ${snow.toFixed(3)}, 0.0, 1.0));
        }`
            : ''
        }`,
      )
      if (wet > 0) {
        fs = fs.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, ${wetRoughness.toFixed(3)}, mWet);`,
        )
      }
    }
    shader.fragmentShader = fs
  }
  material.customProgramCacheKey = () => `mellow-${options.key}`
}

export interface DioramaMaterials {
  mossy: Record<string, THREE.Material>
  island: Record<string, THREE.Material>
  body: THREE.MeshPhysicalMaterial
  cap: THREE.MeshPhysicalMaterial
  scarf: THREE.MeshStandardMaterial
  window: THREE.MeshStandardMaterial
  lantern: THREE.MeshStandardMaterial
  water: THREE.MeshStandardMaterial
  terrain: THREE.MeshStandardMaterial
  pine: THREE.MeshStandardMaterial
  round: THREE.MeshStandardMaterial
  bush: THREE.MeshStandardMaterial
  grass: THREE.MeshStandardMaterial
  flowers: THREE.MeshStandardMaterial
  stone: THREE.MeshStandardMaterial
  wood: THREE.MeshStandardMaterial
  roof: THREE.MeshStandardMaterial
  plaster: THREE.MeshStandardMaterial
  bark: THREE.MeshStandardMaterial
  leaf: THREE.MeshPhysicalMaterial
  /** 苔苔的毛线手套：没有在 GLB 里，是运行时挂在胳膊上的。 */
  waterNormal: THREE.Texture
  /** 锦鲤游动的摆尾着色器：相位与摆幅每帧、每条鱼各写一次（时间用 shared.time）。 */
  koiSwim: { phase: { value: number }; amp: { value: number } }
  /** 云海鲲鹏：带鳞片纹的鱼身、翼与鳍、夜里发光的星点。 */
  kun: THREE.MeshStandardMaterial
  kunFin: THREE.MeshStandardMaterial
  kunGlow: THREE.MeshBasicMaterial
}

export function createMaterials(shared: SharedUniforms): DioramaMaterials {
  const waterNormal = waterNormalTexture(256)
  // 大面的明暗来自网格和灯光，纹理集中在木纹和服饰。
  const woodDetail = woodTexture()
  const strawDetail = strawTexture()
  // alphaMap 读的是绿色通道：中心白、边缘黑，脸颊才是一团晕开的粉。
  const blushFade = radialTexture(
    [
      [0, 'rgb(255,255,255)'],
      [0.5, 'rgb(170,170,170)'],
      [0.82, 'rgb(60,60,60)'],
      [1, 'rgb(0,0,0)'],
    ],
    64,
  )

  // ── 苔苔 ──
  const body = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.52,
    sheen: 0.42,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#ffe9d2'),
    clearcoat: 0.06,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.9,
  })
  const cap = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.78,
    sheen: 0.64,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color('#d9f0b0'),
    envMapIntensity: 0.85,
    bumpMap: mossTexture(128),
    bumpScale: 0.055,
  })
  const eye = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.19, clearcoat: 0.65, clearcoatRoughness: 0.12, envMapIntensity: 1.3 })
  const eyeLight = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  const blush = new THREE.MeshStandardMaterial({
    color: '#f39b8f',
    roughness: 1,
    transparent: true,
    opacity: 0.78,
    alphaMap: blushFade,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const smile = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })
  const leaf = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.48,
    sheen: 0.5,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#d7efb0'),
    clearcoat: 0.18,
    clearcoatRoughness: 0.4,
    side: THREE.DoubleSide,
  })
  const scarf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, bumpMap: knitTexture(), bumpScale: 0.037 })
  const flower = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide })
  const flowerCore = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 })
  const straw = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, map: strawDetail, bumpMap: strawDetail, bumpScale: 0.42 })
  const autumnLeaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, side: THREE.DoubleSide })
  const naiwaBody = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.56,
    clearcoat: 0.10,
    clearcoatRoughness: 0.48,
    envMapIntensity: 0.8,
  })
  // 让软胶暗面保留奶黄色。补光按顶点底色贡献，趾尖和手掌仍然较深。
  naiwaBody.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.18;')
  }

  const mossy: Record<string, THREE.Material> = {
    MossyBody: body,
    NaiwaBody: naiwaBody,
    MossCap: cap,
    Eye: eye,
    EyeLight: eyeLight,
    Blush: blush,
    Smile: smile,
    Sprout: leaf,
    Leaf: leaf,
    Scarf: scarf,
    Glove: scarf,
    Flower: flower,
    FlowerCore: flowerCore,
    StrawHat: straw,
    AutumnLeaf: autumnLeaf,
  }

  // ── 岛上的东西 ──
  const terrain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.89 })
  patch(terrain, shared, { key: 'terrain', snow: 0.9, snowLow: 0.05, snowHigh: 0.6, snowNoise: 0.75, wet: 0.85, wetRoughness: 0.3, frost: 0.42 })
  const under = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 })
  patch(under, shared, { key: 'under', snow: 0.5, snowLow: 0.2, snowHigh: 0.8, snowNoise: 0.6, wet: 0.35, wetRoughness: 0.45, frost: 0.2, strata: 0.065 })
  const bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, bumpMap: woodDetail, bumpScale: 0.075 })
  patch(bark, shared, { key: 'bark', snow: 0.55, snowLow: 0.25, snowHigh: 0.82, snowNoise: 0.5, wet: 0.55, wetRoughness: 0.4, frost: 0.12 })
  const pine = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide })
  patch(pine, shared, { key: 'pine', snow: 0.96, snowLow: 0.02, snowHigh: 0.55, snowNoise: 0.85, wind: 0.05, windHeight: 0.35, frost: 0.16 })
  const round = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })
  patch(round, shared, { key: 'round', snow: 0.96, snowLow: 0.0, snowHigh: 0.5, snowNoise: 0.9, wind: 0.07, windHeight: 0.32, frost: 0.26 })
  const bush = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide })
  patch(bush, shared, { key: 'bush', snow: 0.92, snowLow: 0.02, snowHigh: 0.58, snowNoise: 0.8, wind: 0.045, windHeight: 0.7, frost: 0.26 })
  const grass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })
  patch(grass, shared, { key: 'grass', snow: 0.75, snowLow: 0.05, snowHigh: 0.62, snowNoise: 0.7, wind: 0.075, windHeight: 1.8, frost: 0.4 })
  const flowers = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })
  patch(flowers, shared, { key: 'flowers', wind: 0.07, windHeight: 1.4 })
  const mushroom = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 })
  patch(mushroom, shared, { key: 'mushroom', snow: 0.6, snowLow: 0.3, snowHigh: 0.85, snowNoise: 0.4, wet: 0.25, wetRoughness: 0.45 })
  const stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })
  patch(stone, shared, { key: 'stone', snow: 0.95, snowLow: 0.1, snowHigh: 0.68, snowNoise: 0.55, wet: 0.8, wetRoughness: 0.32 })
  const wood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, bumpMap: woodDetail, bumpScale: 0.08, envMapIntensity: 0.85 })
  patch(wood, shared, { key: 'wood', snow: 0.85, snowLow: 0.15, snowHigh: 0.72, snowNoise: 0.5, wet: 0.75, wetRoughness: 0.38 })
  const roof = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, envMapIntensity: 0.82 })
  patch(roof, shared, { key: 'roof', snow: 0.95, snowLow: 0.14, snowHigh: 0.68, snowNoise: 0.62, wet: 0.85, wetRoughness: 0.3, slide: 0.5 })
  const plaster = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.87 })
  patch(plaster, shared, { key: 'plaster', snow: 0.55, snowLow: 0.3, snowHigh: 0.85, snowNoise: 0.4, wet: 0.4, wetRoughness: 0.5 })
  const teaCeramic = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 0.30, clearcoatRoughness: 0.27 })
  const teaLiquor = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24 })
  const roomWood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, bumpMap: woodDetail, bumpScale: 0.05 })
  const roomMetal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.35 })
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 })
  patch(metal, shared, { key: 'metal', snow: 0.7, snowLow: 0.25, snowHigh: 0.8, snowNoise: 0.4, wet: 0.5, wetRoughness: 0.3 })
  // 锦鲤：画在水面之后（renderOrder 3），颜色不被水色洗白；不写深度，免得互相遮挡出硬边。
  // 游动靠顶点着色器：尾巴和身子后半段左右摆，越靠尾端摆幅越大，胸鳍轻轻扇动。
  const koiSwim = { phase: { value: 0 }, amp: { value: 1 } }
  const koi = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide })
  koi.onBeforeCompile = (shader) => {
    shader.uniforms.uKoiTime = shared.time
    shader.uniforms.uKoiPhase = koiSwim.phase
    shader.uniforms.uKoiAmp = koiSwim.amp
    let vs = 'uniform float uKoiTime;\nuniform float uKoiPhase;\nuniform float uKoiAmp;\n' + shader.vertexShader
    vs = vs.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        float tailT = clamp((0.13 - position.x) / 0.56, 0.0, 1.0);
        tailT *= tailT;
        float sw = uKoiPhase - position.x * 9.0 + uKoiTime * 8.4;
        transformed.z += sin(sw) * (0.012 + 0.128 * tailT) * uKoiAmp;
        transformed.x -= (1.0 - cos(sw)) * 0.03 * tailT * uKoiAmp;
        float finMask = smoothstep(0.06, 0.13, abs(position.z)) * smoothstep(0.14, 0.10, position.x) * step(-0.03, position.x);
        transformed.y += sin(uKoiTime * 10.5 + uKoiPhase * 1.7) * 0.016 * finMask;
      }`,
    )
    shader.vertexShader = vs
  }
  koi.customProgramCacheKey = () => 'mellow-koi'
  // 云海鲲鹏：墨蓝、深青与灰青的鱼身来自顶点色；肩侧略带错行弧鳞（片元里按
  // 绕身体轴的圆柱坐标算：three 坐标 x 是身长方向、y 是上下、z 是左右，轴心大约在 y = -4.05）。
  // 背上的岩甲/青苔/草芽/根须直接复用岛底的 under / terrain / grass / bark 材质，所以小岛和
  // 鲲鹏在材质上也是同一具身体。
  const kun = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.025, side: THREE.DoubleSide, envMapIntensity: 0.77 })
  kun.onBeforeCompile = (shader) => {
    shader.vertexShader = 'varying vec3 vKunPos;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvKunPos = position;')
    shader.fragmentShader =
      'varying vec3 vKunPos;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          // 鳞片：绕身体轴（three 坐标里轴心约在 y = -4.05、z = 0）的错行弧鳞
          vec2 q = vec2(vKunPos.z, vKunPos.y + 4.05);
          float ang = atan(q.x, q.y);
          vec2 sc = vec2(vKunPos.x * 1.55, ang * 5.4 + vKunPos.x * 0.55);
          sc.x += mod(floor(sc.y), 2.0) * 0.5;
          vec2 cell = fract(sc) - vec2(0.5, 0.4);
          float arc = length(cell * vec2(1.0, 1.28));
          float rim = smoothstep(0.35, 0.5, arc);
          float shine = smoothstep(0.32, 0.08, arc);
          // 鳞片只留在肩侧，按屏幕像素宽度渐隐，远景保留鱼身的大色块。
          float footprint = max(length(fwidth(sc)), 0.001);
          float shoulder = smoothstep(-1.6, -0.8, q.y) * (1.0 - smoothstep(0.45, 1.8, q.y));
          float detail = shoulder * (1.0 - smoothstep(0.22, 0.53, footprint));
          diffuseColor.rgb *= 1.0 + (0.036 * shine - 0.046 * rim) * detail;
        }`,
      )
  }
  kun.customProgramCacheKey = () => 'mellow-kun'
  // 翼和鳍：更光滑一点、反射更强一点，羽轴与鳍条的明暗在顶点色里
  const kunFin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.61, side: THREE.DoubleSide, envMapIntensity: 0.6 })
  const kunGlow = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
  const windowGlow = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.4,
    side: THREE.DoubleSide,
    emissive: new THREE.Color('#ffae55'),
    emissiveIntensity: 0.25,
  })
  const lanternGlow = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.45,
    side: THREE.DoubleSide,
    emissive: new THREE.Color('#ffa94a'),
    emissiveIntensity: 0.25,
  })
  const water = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5b9fa8'),
    roughness: 0.06,
    metalness: 0.12,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    envMapIntensity: 1.8,
    transparent: true,
    opacity: 0.86,
    // 水面不写深度：锦鲤排在水之后画，仍然参与深度测试，荷叶和池沿照常挡住它们。
    depthWrite: false,
  })

  const island: Record<string, THREE.Material> = {
    Terrain: terrain,
    UnderRock: under,
    Bark: bark,
    FoliagePine: pine,
    FoliageRound: round,
    FoliageBush: bush,
    Grass: grass,
    Flowers: flowers,
    Mushroom: mushroom,
    Stone: stone,
    Wood: wood,
    Roof: roof,
    Plaster: plaster,
    TeaCeramic: teaCeramic,
    TeaLiquor: teaLiquor,
    RoomWood: roomWood,
    RoomMetal: roomMetal,
    Metal: metal,
    WindowGlow: windowGlow,
    LanternGlow: lanternGlow,
    Water: water,
    Koi: koi,
    Kun: kun,
    KunFin: kunFin,
    KunEye: eye,
    KunEyeLight: eyeLight,
    KunGlow: kunGlow,
    KunRock: under,
    KunMoss: terrain,
    KunGrass: grass,
    KunRoots: bark,
  }

  return { mossy, island, body, cap, scarf, window: windowGlow, lantern: lanternGlow, water, terrain, pine, round, bush, grass, flowers, stone, wood, roof, plaster, bark, leaf, waterNormal, koiSwim, kun, kunFin, kunGlow }
}

/** 把 GLB 里的材质换成我们自己的，并按名字决定阴影。 */
export function dressMesh(mesh: THREE.Mesh, material: THREE.Material): void {
  mesh.material = material
  mesh.castShadow = false
  mesh.receiveShadow = false
}

export function disposeMaterials(materials: DioramaMaterials): void {
  const seen = new Set<THREE.Material>()
  for (const material of [...Object.values(materials.mossy), ...Object.values(materials.island)]) {
    if (seen.has(material)) continue
    seen.add(material)
    material.dispose()
  }
  materials.waterNormal.dispose()
  const capMap = (materials.cap as THREE.MeshPhysicalMaterial).bumpMap
  capMap?.dispose()
  const scarfMap = (materials.scarf as THREE.MeshStandardMaterial).bumpMap
  scarfMap?.dispose()
  // 程序化细节贴图
  const detailMaps = new Set<THREE.Texture>()
  for (const material of [...Object.values(materials.island), ...Object.values(materials.mossy)]) {
    const standard = material as THREE.MeshStandardMaterial
    if (standard === (materials.cap as unknown as THREE.MeshStandardMaterial) || standard === materials.scarf) continue
    if (standard.map) detailMaps.add(standard.map)
    if (standard.bumpMap) detailMaps.add(standard.bumpMap)
  }
  for (const texture of detailMaps) texture.dispose()
}
