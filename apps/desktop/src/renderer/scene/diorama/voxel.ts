// 方块沙盒：把同一座院子用体素方块重新搭一遍。
//
// 位置仍然照着 3D 院子来：小屋、池塘、小桥、石门灯、信箱、小树都在原来的坐标上，
// 这样镜头、热区、门板、信箱红点、季节与天气材质都能原样复用。地形高度是先从原来的
// 地面采出来，再按 0.3 的方块网格量化成一级一级的方块台阶。
import * as THREE from 'three'
import type { KunCruise } from './flight'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { radialTexture } from './assets'
import { TEA_LAYOUT } from './tea'
import type { DioramaMaterials } from './materials'
import type { FlourishHandle, TreeHandle } from './yard'

const S = 0.3
const TREE_SPOT = { x: 1.75, z: -2.55 }
const MAILBOX_SPOT = { x: -3.25, z: 1.78 }
/** 「小树和石头」摆设：院子右前方、池塘边上，和 3D 院子同一个位置，不挡信箱。 */
const GROVE_SPOT = { x: 3.25, z: 3.15 }

export interface VoxelContext {
  materials: DioramaMaterials
  terrainAt: (x: number, z: number) => number | null
  terrainBounds: THREE.Box3
  houseFrame: THREE.Matrix4
  teaFrame: THREE.Matrix4 | null
  herbFrame: THREE.Matrix4 | null
  kunScale: number
  markerChar: THREE.Vector3
  markerWater: THREE.Vector3
  markerLantern: THREE.Vector3
  markerLamp: THREE.Vector3
  lampBulbMat: THREE.Material | null
  natureSpots: [number, number][]
}

export interface VoxelWorld {
  group: THREE.Group
  kunRoot: THREE.Group
  /** 方块云和远处的小浮岛：只在首页远景里露出来，推近看某一处时收起来，免得挡镜头。 */
  sky: THREE.Group
  lanternGlow: THREE.Object3D | null
  lampGroup: THREE.Group
  lampLight: THREE.PointLight
  groveGroup: THREE.Group
  flowersMesh: THREE.Object3D | null
  waterMesh: THREE.Mesh | null
  teaDeck: number | null
  pads: THREE.Group
  lotus: THREE.Group
  tree: TreeHandle
  flourish: FlourishHandle
  /** 让方块云的颜色跟着天色走：白天是暖白，夜里收成天色一样的暗蓝，黄昏带一点霞光。 */
  tintClouds(night: number, glow: THREE.Color, overcast: number): void
  update(dt: number, time: number, wind: number, fry: number, koiBoost: number, night: number, cruise: KunCruise): void
  dispose(): void
}

// ── 小工具 ────────────────────────────────────────────────────────────────────

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function hash(x: number, y: number, z: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return v - Math.floor(v)
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v))
}

function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

const C = (hex: string): THREE.Color => new THREE.Color(hex)
const mixC = (a: string, b: string, t: number): THREE.Color => C(a).lerp(C(b), clamp01(t))

function paint(geo: THREE.BufferGeometry, color: THREE.Color | ((x: number, y: number, z: number) => THREE.Color)): THREE.BufferGeometry {
  const pos = geo.attributes.position
  const arr = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const c = typeof color === 'function' ? color(pos.getX(i), pos.getY(i), pos.getZ(i)) : color
    arr[i * 3] = c.r
    arr[i * 3 + 1] = c.g
    arr[i * 3 + 2] = c.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3))
  return geo
}

function paintWhite(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const white = new THREE.Color(1, 1, 1)
  return paint(geo, white)
}

function boxGeo(sx: number, sy: number, sz: number, x: number, y: number, z: number, color: THREE.Color, rx = 0, ry = 0, rz = 0, parent?: THREE.Matrix4): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(sx, sy, sz)
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  )
  if (parent) m.premultiply(parent)
  geo.applyMatrix4(m)
  return paint(geo, color)
}

function merge(parts: THREE.BufferGeometry[], material: THREE.Material, cast = true, receive = true): THREE.Mesh | null {
  if (parts.length === 0) return null
  const geo = mergeGeometries(parts, false)
  for (const p of parts) p.dispose()
  if (!geo) return null
  const mesh = new THREE.Mesh(geo, material)
  mesh.castShadow = cast
  mesh.receiveShadow = receive
  return mesh
}

function gray(v: number): THREE.Color {
  const c = Math.min(1.15, Math.max(0.45, v))
  return new THREE.Color(c, c, c)
}

// ── 方块桶：把很多小方块按材质合并成几个网格 ──────────────────────────────────

type BucketName = 'terrain' | 'grass' | 'pine' | 'bush' | 'flowers' | 'stone' | 'wood' | 'bark' | 'roof' | 'plaster' | 'window' | 'lantern' | 'water' | 'cloud' | 'mushroom' | 'metal'

class Builder {
  private lists = new Map<BucketName, THREE.BufferGeometry[]>()

  add(bucket: BucketName, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: THREE.Color, rx = 0, ry = 0, rz = 0, parent?: THREE.Matrix4): void {
    const geo = boxGeo(sx, sy, sz, x, y, z, color, rx, ry, rz, parent)
    let list = this.lists.get(bucket)
    if (!list) {
      list = []
      this.lists.set(bucket, list)
    }
    list.push(geo)
  }

  /** 直接塞进一个已经摆好位置、涂好颜色的方块。 */
  addRaw(bucket: BucketName, geo: THREE.BufferGeometry): void {
    let list = this.lists.get(bucket)
    if (!list) {
      list = []
      this.lists.set(bucket, list)
    }
    list.push(geo)
  }

  build(materials: DioramaMaterials, cloudMat: THREE.Material, group: THREE.Group): Record<string, THREE.Mesh> {
    const island = materials.island
    const defs: Record<BucketName, { mat: THREE.Material; cast: boolean; receive: boolean; order?: number }> = {
      terrain: { mat: materials.terrain, cast: true, receive: true },
      grass: { mat: materials.grass, cast: true, receive: true },
      pine: { mat: materials.pine, cast: true, receive: true },
      bush: { mat: materials.bush, cast: true, receive: true },
      flowers: { mat: materials.flowers, cast: false, receive: false },
      stone: { mat: materials.stone, cast: true, receive: true },
      wood: { mat: materials.wood, cast: true, receive: true },
      bark: { mat: materials.bark, cast: true, receive: true },
      roof: { mat: materials.roof, cast: true, receive: true },
      plaster: { mat: materials.plaster, cast: true, receive: true },
      window: { mat: materials.window, cast: false, receive: false },
      lantern: { mat: materials.lantern, cast: false, receive: false },
      water: { mat: materials.water, cast: false, receive: true, order: 2 },
      cloud: { mat: cloudMat, cast: false, receive: false },
      mushroom: { mat: island.Mushroom ?? materials.bush, cast: true, receive: true },
      metal: { mat: island.Metal ?? materials.stone, cast: true, receive: true },
    }
    const out: Record<string, THREE.Mesh> = {}
    for (const [bucket, parts] of this.lists) {
      const def = defs[bucket]
      const mesh = merge(parts, def.mat, def.cast, def.receive)
      if (!mesh) continue
      if (def.order !== undefined) mesh.renderOrder = def.order
      group.add(mesh)
      out[bucket] = mesh
    }
    this.lists.clear()
    return out
  }

  dispose(): void {
    for (const list of this.lists.values()) for (const g of list) g.dispose()
    this.lists.clear()
  }
}

// ── 可以养大的方块小树 ────────────────────────────────────────────────────────

export function createVoxelTree(materials: DioramaMaterials, x: number, groundY: number, z: number): TreeHandle {
  const group = new THREE.Group()
  group.name = 'VoxelTree'
  group.position.set(x, groundY, z)
  const tree = new THREE.Group()
  group.add(tree)
  const soilMat = new THREE.MeshStandardMaterial({ color: '#5e4a38', roughness: 1 })
  const blossomMat = new THREE.MeshStandardMaterial({ color: '#f8b9cb', roughness: 0.55, emissive: new THREE.Color('#f39aae'), emissiveIntensity: 0.1 })
  const fruitMat = new THREE.MeshStandardMaterial({ color: '#e25c3c', roughness: 0.45, emissive: new THREE.Color('#b8381c'), emissiveIntensity: 0.06 })
  const fruitGoldMat = new THREE.MeshStandardMaterial({ color: '#f0a13e', roughness: 0.48, emissive: new THREE.Color('#c9721c'), emissiveIntensity: 0.06 })
  const disposables: { dispose(): void }[] = [soilMat, blossomMat, fruitMat, fruitGoldMat]

  // 树根边一小圈松土：由几块深色小方块围成。
  const soilParts: THREE.BufferGeometry[] = []
  soilParts.push(boxGeo(0.42, 0.055, 0.42, 0, 0.026, 0, C('#5e4a38')))
  for (const [dx, dz] of [
    [0.24, 0.1],
    [-0.22, 0.14],
    [0.06, -0.26],
  ] as [number, number][]) {
    soilParts.push(boxGeo(0.18, 0.045, 0.16, dx, 0.02, dz, C('#66513d')))
  }
  const soil = merge(soilParts, soilMat, false, true)
  if (soil) group.add(soil)

  let anchor = new THREE.Vector3(x, groundY + 0.8, z)
  let radius = 0.5
  let height = 0.6
  let stage = 0
  let shownGrowth = -1
  let shake = 0

  const clear = (): void => {
    for (const child of [...tree.children]) {
      const mesh = child as THREE.Mesh
      if (mesh.isMesh) mesh.geometry.dispose()
      tree.remove(child)
    }
  }

  const barkColor = (vx: number, vy: number, vz: number): THREE.Color => {
    const n = hash(Math.round(vx * 14), Math.round(vy * 5), Math.round(vz * 14))
    return mixC('#5c4331', '#8a6848', 0.35 + 0.5 * n).multiplyScalar(0.92 + 0.14 * (vy / Math.max(0.3, height)))
  }

  const rebuild = (growth: number): void => {
    clear()
    const t = clamp01(growth / 100)
    stage = t < 0.25 ? 0 : t < 0.55 ? 1 : t < 0.85 ? 2 : 3
    height = 0.62 + 1.95 * smoothstep(0, 0.95, t)
    const trunkW = 0.1 + 0.14 * Math.pow(t, 0.9)
    const canopyR = 0.34 + 0.72 * Math.pow(t, 0.82)
    radius = Math.max(0.55, canopyR * 1.05 + 0.25)

    const barkParts: THREE.BufferGeometry[] = []
    const leafParts: THREE.BufferGeometry[] = []
    const blossomParts: THREE.BufferGeometry[] = []
    const fruitParts: THREE.BufferGeometry[] = []
    const fruitGoldParts: THREE.BufferGeometry[] = []
    const sproutParts: THREE.BufferGeometry[] = []

    if (stage === 0) {
      // 小树苗：一根细方茎，顶两片斜斜张开的小方块叶。
      const h = height
      barkParts.push(paint(boxGeo(0.07, h, 0.07, 0, h / 2, 0, C('#6b4e38')), barkColor))
      const g = 0.8 + 0.2 * (t / 0.25)
      for (const side of [-1, 1] as const) {
        const geo = new THREE.BoxGeometry(0.17 * g, 0.27 * g, 0.07 * g)
        geo.rotateZ(side * 0.82)
        geo.translate(side * 0.13 * g, h + 0.1 * g, side * 0.02)
        sproutParts.push(
          paint(geo, (vx, vy, vz) => {
            const rel = clamp01((vy - (h - 0.08)) / (0.32 * g))
            const n = hash(Math.round(vx * 20), Math.round(vy * 20), Math.round(vz * 20))
            return mixC('#68b157', '#a6de7c', clamp01(0.2 + rel * 0.65 + (n - 0.5) * 0.2))
          }),
        )
      }
    } else {
      // 树干：一节一节的方木，下粗上细，根部散开几块小树根。
      const segs = Math.max(3, Math.round(height / 0.3))
      const segH = height / segs
      for (let k = 0; k < segs; k++) {
        const w = trunkW * (1 - 0.28 * (k / segs))
        const geo = boxGeo(w, segH * 1.02, w, 0, (k + 0.5) * segH, 0, C('#6b4e38'))
        barkParts.push(paint(geo, barkColor))
      }
      if (t >= 0.3) {
        const rootSize = trunkW * 0.5
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as [number, number][]) {
          const geo = boxGeo(rootSize, 0.14, rootSize, dx * trunkW * 0.78, 0.07, dz * trunkW * 0.78, C('#634632'))
          barkParts.push(paint(geo, barkColor))
        }
      }
      // 大一点伸出两根斜方枝，一头扎进树干、一头探进树冠。
      if (stage >= 2) {
        const len = canopyR * 0.62
        for (const side of [-1, 1] as const) {
          const angle = side > 0 ? 0.78 : Math.PI - 0.78
          const dx = Math.cos(angle)
          const dy = Math.sin(angle)
          const sx = side * trunkW * 0.35
          const sy = height * 0.68
          const thick = trunkW * 0.34
          const geo = new THREE.BoxGeometry(len, thick, thick)
          geo.applyMatrix4(
            new THREE.Matrix4().compose(
              new THREE.Vector3(sx + dx * len * 0.5, sy + dy * len * 0.5, 0),
              new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, angle)),
              new THREE.Vector3(1, 1, 1),
            ),
          )
          barkParts.push(paint(geo, barkColor))
        }
      }

      // 树冠：一团团方块叶簇，围成圆润的冠。叶子染成灰度，颜色交给岛上的灌木材质随季节变化。
      const blobs: { x: number; y: number; z: number; r: number }[] = []
      const centerR = canopyR * (stage === 1 ? 0.68 : 0.76)
      blobs.push({ x: 0, y: height + canopyR * 0.42, z: 0, r: centerR })
      const ring = stage === 1 ? 1 : stage === 2 ? 4 : 6
      for (let i = 0; i < ring; i++) {
        const a = i * 2.399 + 0.5
        const rr = canopyR * (0.42 + 0.1 * Math.sin(i * 1.7 + 0.4))
        blobs.push({
          x: Math.cos(a) * rr,
          y: height + canopyR * (0.16 + 0.24 * Math.abs(Math.sin(i * 1.9 + 0.7))),
          z: Math.sin(a) * rr * 0.86,
          r: canopyR * (0.48 + 0.1 * Math.cos(i * 1.3 + 0.2)),
        })
      }
      const cell = Math.max(0.17, canopyR * 0.4)
      const seen = new Set<string>()
      const placed: { x: number; y: number; z: number; size: number }[] = []
      for (const [bi, b] of blobs.entries()) {
        const reach = Math.ceil((b.r * 1.15) / cell)
        for (let gx = -reach; gx <= reach; gx++) {
          for (let gy = -reach; gy <= reach; gy++) {
            for (let gz = -reach; gz <= reach; gz++) {
              const px = b.x + gx * cell
              const py = b.y + gy * cell
              const pz = b.z + gz * cell
              const d = Math.hypot((px - b.x) / (b.r * 1.06), (py - b.y) / (b.r * 0.92), (pz - b.z) / (b.r * 1.06))
              if (d > 1) continue
              // 表面偶尔缺一块、内里实心：只留看得见的外壳方块，省下里面的。
              if (d < 0.62 && bi > 0) continue
              if (hash(gx + bi * 3.1, gy, gz) < 0.12) continue
              const key = `${Math.round(px / (cell * 0.6))},${Math.round(py / (cell * 0.6))},${Math.round(pz / (cell * 0.6))}`
              if (seen.has(key)) continue
              seen.add(key)
              const jx = px + (hash(px, py, pz) - 0.5) * cell * 0.1
              const jy = py + (hash(py, pz, px) - 0.5) * cell * 0.08
              const jz = pz + (hash(pz, px, py) - 0.5) * cell * 0.1
              const size = cell * (0.94 + 0.1 * hash(px + 1, py, pz))
              const top = 0.84 + 0.22 * clamp01((py - (height - canopyR * 0.2)) / (canopyR * 1.5))
              const n = hash(Math.round(px * 9), Math.round(py * 9), Math.round(pz * 9))
              const shade = clamp01((0.78 + 0.26 * n) * top)
              // 小树（阶段 1）的叶子偏嫩黄绿一点，和茂盛以后的树冠区分开。
              const leafColor = stage === 1 ? new THREE.Color(Math.min(1.15, shade * 1.06), Math.min(1.15, shade * 1.14), shade * 0.84) : gray(shade)
              leafParts.push(boxGeo(size, size, size, jx, jy, jz, leafColor))
              placed.push({ x: jx, y: jy, z: jz, size })
            }
          }
        }
      }
      // 长成大树以后，叶簇上点着几块小小的粉花方块。
      if (t >= 0.84) {
        for (const [i, p] of placed.entries()) {
          if (i % 2 === 1 && hash(p.x * 3.3, p.y, p.z) < 0.55) continue
          if (hash(p.x, p.y * 2.1, p.z) < 0.34) continue
          const dir = i % 4
          const off = p.size * 0.47
          const dx = dir === 0 ? off : dir === 1 ? -off : 0
          const dy = dir === 2 ? off : dir === 3 ? off * 0.4 : 0
          const dz = dir === 3 ? off : 0
          const bs = (0.085 + 0.045 * hash(p.x + 2, p.z, p.y)) * (0.8 + 0.35 * t)
          blossomParts.push(boxGeo(bs, bs, bs, p.x + dx, p.y + dy, p.z + dz, mixC('#f6a9c0', '#fbcbd8', hash(p.x, p.z, p.y))))
        }
      }
      // 长到快满时结出小果子：挂在叶簇外侧的小方块，越接近长成越多。
      const fruitK = smoothstep(0.92, 0.99, t)
      if (fruitK > 0.01) {
        const ccy = height + canopyR * 0.42
        const occ = new Set<string>()
        for (const p of placed) occ.add(`${Math.round(p.x / cell)},${Math.round(p.y / cell)},${Math.round(p.z / cell)}`)
        let fruitUsed = 0
        for (const [i, p] of placed.entries()) {
          if (fruitUsed >= 26) break
          if (i % 2 === 1) continue
          if (hash(p.x * 2.1, p.y * 1.3, p.z) > fruitK * 0.78) continue
          // 沿着「树冠中心 → 这块叶子」的方向挂在外侧；朝外那一格还有叶子挡着的就跳过。
          const ox = p.x
          const oy = p.y - ccy
          const oz = p.z
          const len = Math.hypot(ox, oy, oz) || 1
          const nx = ox / len
          const ny = oy / len
          const nz = oz / len
          const gx = Math.round(p.x / cell)
          const gy = Math.round(p.y / cell)
          const gz = Math.round(p.z / cell)
          const ax = Math.abs(nx)
          const ay = Math.abs(ny)
          const az = Math.abs(nz)
          const neighbor = ax >= ay && ax >= az ? `${gx + Math.sign(nx)},${gy},${gz}` : ay >= az ? `${gx},${gy + Math.sign(ny)},${gz}` : `${gx},${gy},${gz + Math.sign(nz)}`
          if (occ.has(neighbor)) continue
          const fs = (0.11 + 0.04 * hash(p.z, p.x, p.y)) * (0.55 + 0.45 * fruitK)
          const push = p.size * 0.72 + fs * 0.45
          const geo = boxGeo(fs, fs, fs, p.x + nx * push, p.y + ny * push - fs * 0.15, p.z + nz * push, C(fruitUsed % 5 === 4 ? '#f0a13e' : '#e25c3c'))
          if (fruitUsed % 5 === 4) fruitGoldParts.push(geo)
          else fruitParts.push(geo)
          fruitUsed++
        }
      }
    }

    const bark = merge(barkParts, materials.bark)
    if (bark) tree.add(bark)
    const sprout = merge(sproutParts, materials.leaf)
    if (sprout) tree.add(sprout)
    const leaves = merge(leafParts, materials.bush)
    if (leaves) tree.add(leaves)
    const blossoms = merge(blossomParts, blossomMat, false, false)
    if (blossoms) tree.add(blossoms)
    const fruits = merge(fruitParts, fruitMat, false, false)
    if (fruits) tree.add(fruits)
    const goldFruits = merge(fruitGoldParts, fruitGoldMat, false, false)
    if (goldFruits) tree.add(goldFruits)

    anchor.set(x, groundY + height + canopyR * 0.35, z)
    shownGrowth = growth
  }

  rebuild(0)

  const self: TreeHandle = {
    group,
    get anchor() {
      return anchor.clone()
    },
    get radius() {
      return radius
    },
    get height() {
      return height
    },
    get stage() {
      return stage
    },
    setGrowth(growth: number) {
      const next = Math.min(100, Math.max(0, growth))
      if (Math.abs(next - shownGrowth) < 0.2) return
      rebuild(next)
    },
    shake(power = 1) {
      shake = Math.max(shake, power)
    },
    update(dtMs: number, time: number, wind: number) {
      if (shake > 0) shake = Math.max(0, shake - dtMs / 900)
      const k = Math.min(1, wind)
      tree.rotation.z = Math.sin(time * 0.9) * 0.008 * k + Math.sin(time * 27) * 0.052 * shake
      tree.rotation.x = Math.cos(time * 0.7) * 0.005 * k + Math.cos(time * 22) * 0.03 * shake
    },
    dispose() {
      clear()
      for (const item of disposables) item.dispose()
    },
  }
  return self
}

// ── 方块野花 ──────────────────────────────────────────────────────────────────

export function createVoxelFlourish(materials: DioramaMaterials, spots: { x: number; y: number; z: number }[]): FlourishHandle {
  const group = new THREE.Group()
  group.name = 'VoxelFlourish'
  const palette = ['#f5a6c2', '#fff2da', '#f4cd5e', '#c5b0e8', '#f08f7a']
  const clusters: THREE.Mesh[] = []
  const geometries: THREE.BufferGeometry[] = []
  const rand = rng(7331)
  spots.forEach((spot, index) => {
    const parts: THREE.BufferGeometry[] = []
    const flowers = 2 + Math.floor(rand() * 3)
    for (let i = 0; i < flowers; i++) {
      const a = rand() * Math.PI * 2
      const spread = 0.05 + rand() * 0.09
      const h = 0.15 + rand() * 0.13
      const fx = Math.cos(a) * spread
      const fz = Math.sin(a) * spread
      parts.push(boxGeo(0.026, h, 0.026, fx, h / 2, fz, C('#6d9b52')))
      const colour = C(palette[(index + i * 2) % palette.length])
      const y = h + 0.02
      for (let k = 0; k < 4; k++) {
        const pa = (k / 4) * Math.PI * 2 + rand()
        parts.push(boxGeo(0.055, 0.026, 0.055, fx + Math.cos(pa) * 0.046, y, fz + Math.sin(pa) * 0.046, colour))
      }
      parts.push(boxGeo(0.04, 0.036, 0.04, fx, y + 0.014, fz, C('#f7d065')))
      for (const side of [-1, 1] as const) {
        if (side === 1 && rand() < 0.4) continue
        const la = a + side * 1.2
        parts.push(boxGeo(0.09, 0.022, 0.05, fx + Math.cos(la) * 0.06, 0.03, fz + Math.sin(la) * 0.06, C('#7caf5d'), 0, -la, 0))
      }
    }
    const mesh = merge(parts, materials.flowers, false, false)
    if (!mesh) return
    mesh.position.set(spot.x, spot.y, spot.z)
    mesh.rotation.y = index * 1.37
    group.add(mesh)
    clusters.push(mesh)
    geometries.push(mesh.geometry)
  })
  return {
    group,
    setNature(value: number) {
      const scale = 0.42 + 0.68 * Math.min(1, Math.max(0, value))
      for (const mesh of clusters) mesh.scale.setScalar(scale)
    },
    dispose() {
      for (const geo of geometries) geo.dispose()
    },
  }
}

// ── 整个世界 ──────────────────────────────────────────────────────────────────

export function createVoxelWorld(ctx: VoxelContext): VoxelWorld {
  const { materials } = ctx
  const group = new THREE.Group()
  group.name = 'VoxelSandbox'
  group.visible = false

  const cloudMat = new THREE.MeshStandardMaterial({ color: '#fffdf7', roughness: 1, emissive: new THREE.Color('#fff3df'), emissiveIntensity: 0.42, transparent: true, opacity: 0.97 })
  const whiteCloud = new THREE.Color('#fffdf7')
  const warmCloud = new THREE.Color('#fff3df')
  const coolCloud = new THREE.Color('#aebcf0')
  const lotusMat = new THREE.MeshStandardMaterial({ color: '#f6a9bf', roughness: 0.55 })
  const padMat = new THREE.MeshStandardMaterial({ color: '#4f9f4b', roughness: 0.72 })
  const extraMats: { dispose(): void }[] = [cloudMat, lotusMat, padMat]

  // 1) 地形采样：原院子地形的高度，按方块台阶量化。
  const y0 = ctx.markerChar.y
  const snapY = (h: number): number => y0 + Math.round((h - y0) / S) * S
  const { min, max } = ctx.terrainBounds
  const radialBound = Math.hypot(Math.max(-min.x, max.x), Math.max(-min.z, max.z))
  const boundaryCache = new Map<number, number>()
  const boundaryR = (theta: number): number => {
    const key = Math.round(theta * 24)
    const cached = boundaryCache.get(key)
    if (cached !== undefined) return cached
    let lo = 0
    let hi = radialBound
    for (let i = 0; i < 15; i++) {
      const mid = (lo + hi) / 2
      if (ctx.terrainAt(mid * Math.cos(theta), mid * Math.sin(theta)) !== null) lo = mid
      else hi = mid
    }
    boundaryCache.set(key, lo)
    return lo
  }

  const cells = new Map<string, { x: number; z: number; h: number; top: number; pond: boolean }>()
  const pond = ctx.markerWater
  const pondSearchRadius = 2.35
  for (let ix = Math.ceil(min.x / S); ix <= Math.floor(max.x / S); ix++) {
    for (let iz = Math.ceil(min.z / S); iz <= Math.floor(max.z / S); iz++) {
      const x = ix * S
      const z = iz * S
      const h = ctx.terrainAt(x, z)
      if (h === null) continue
      const top = snapY(h)
      const pondCell = Math.hypot(x - pond.x, z - pond.z) < pondSearchRadius && h < pond.y - 0.015
      cells.set(`${ix},${iz}`, { x, z, h, top, pond: pondCell })
    }
  }
  const surfaceAt = (x: number, z: number): number => {
    const cell = cells.get(`${Math.round(x / S)},${Math.round(z / S)}`)
    if (cell) return cell.pond ? cell.h : cell.top
    const exact = ctx.terrainAt(x, z)
    return exact ?? y0
  }
  const cellAt = (x: number, z: number): { x: number; z: number; h: number; top: number; pond: boolean } | undefined =>
    cells.get(`${Math.round(x / S)},${Math.round(z / S)}`)

  const houseM = ctx.houseFrame
  const houseInv = houseM.clone().invert()
  const toHouse = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyMatrix4(houseInv)
  const insideHouse = (x: number, z: number): boolean => {
    const l = toHouse(x, 0, z)
    return Math.abs(l.x) < 1.22 && Math.abs(l.z) < 1.06
  }

  const B = new Builder()
  const rand = rng(20261219)

  // 2) 浮空岛屿：草方块地表 + 泥土 + 石头，越靠中心岛底越深，像倒悬的方山。
  for (const cell of cells.values()) {
    const { x, z, h, top, pond: isPond } = cell
    const r = Math.hypot(x, z)
    const theta = Math.atan2(z, x)
    const R = Math.max(0.5, boundaryR(theta))
    const edge = clamp01(1 - r / R)
    const underHouse = insideHouse(x, z)
    const grassTop = underHouse ? Math.min(top, y0 + Math.round((0.22 - y0) / S) * S) : top
    const n = hash(x * 3.1, z * 2.7, 1.3)

    if (isPond) {
      // 池底铺沙，水只画顶面。每格共享同一套波纹坐标，避免透明侧面在池中画出方格缝。
      const solidTop = cell.top
      B.add('terrain', x, solidTop - S / 2, z, S, S, S, mixC('#b9a47c', '#9d8a66', n * 0.5))
      B.add('terrain', x, solidTop - S * 1.5, z, S, S, S, mixC('#7c5c40', '#614632', n))
      const water = new THREE.PlaneGeometry(S, S).rotateX(-Math.PI / 2).translate(x, pond.y, z)
      const { position, uv } = water.attributes
      for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i), -position.getZ(i))
      B.addRaw('water', paintWhite(water))
      const depth = 1 + Math.round(pow(edge, 0.9) * 4 + n * 1.4)
      for (let k = 0; k < depth; k++) {
        const y = solidTop - S * (2 + k) - S / 2
        B.add('terrain', x, y, z, S, S, S, stoneTone(n + k * 0.37, k))
      }
      continue
    }

    // 草方块顶层：上面是一层薄的草皮（灰度色，随季节染色），下面用泥土填满，
    // 这样台阶的侧面是「草皮绿边 + 泥土」，像真正的草方块，而不是一整面发暗的绿墙。
    // 再叠一层低频的明暗斑块，远处看是一片片深浅不同的草坡。
    const patch = 0.5 + 0.5 * Math.sin(x * 0.55 + 1.3) * Math.cos(z * 0.5 - 0.4)
    const grassShade = gray(0.84 + 0.2 * n + 0.09 * patch)
    const capH = 0.09
    B.add('grass', x, grassTop - capH / 2, z, S, capH, S, grassShade)
    B.add('terrain', x, grassTop - capH - (S - capH) / 2, z, S, S - capH, S, mixC('#9c6a42', '#b07a4d', n))
    // 泥土层
    const dirtLayers = 2 + (n > 0.82 ? 1 : 0)
    for (let k = 0; k < dirtLayers; k++) {
      const y = grassTop - S * (1 + k) - S / 2
      const c = k === 0 ? mixC('#9c6a42', '#b07a4d', n) : mixC('#7b5235', '#8d5f3c', n * 0.7 + k * 0.2)
      B.add('terrain', x, y, z, S, S, S, c)
    }
    // 石头层：越靠岛心越深、越靠岛沿越薄，底部收成倒悬的锥形，让鲸背能从岛沿下面露出来。
    const stoneDepth = 1 + Math.round(Math.pow(edge, 1.55) * 4.6 + n * 1.0)
    for (let k = 0; k < stoneDepth; k++) {
      const y = grassTop - S * (1 + dirtLayers + k) - S / 2
      B.add('terrain', x, y, z, S, S, S, stoneTone(n + k * 0.41, dirtLayers + k))
    }
    // 岛沿垂下来的小藤蔓方块，以及岛底挂着的细树根：给浮空岛边缘添一点生气。
    const vineSeed = hash(x * 7.1, z * 4.3, 9.2)
    if (edge < 0.34 && vineSeed < 0.58 && !underHouse) {
      const out = S * 0.42
      const vx = x + Math.cos(theta) * out
      const vz = z + Math.sin(theta) * out
      const len = 1 + Math.floor(vineSeed * 100) % 3
      for (let k = 0; k < len; k++) {
        const vs = 0.13 - k * 0.018
        B.add('bush', vx + Math.sin(k * 1.7 + vineSeed * 9) * 0.03, grassTop - 0.07 - k * 0.18, vz + Math.cos(k * 1.3 + vineSeed * 7) * 0.03, vs, 0.17, vs, gray(0.66 + 0.12 * hash(vx, k, vz)))
      }
    }
    const bottomY = grassTop - S * (1 + dirtLayers + stoneDepth)
    const rootSeed = hash(x * 3.7, z * 5.9, 2.4)
    if (rootSeed < 0.2) {
      const rlen = 1 + Math.floor(rootSeed * 1000) % 2
      for (let k = 0; k < rlen; k++) {
        B.add('bark', x + (rootSeed - 0.1) * 0.6, bottomY - 0.12 - k * 0.22, z + (hash(z, x, 1.1) - 0.5) * 0.18, 0.065 - k * 0.02, 0.25, 0.065 - k * 0.02, mixC('#4f3a2b', '#7a5a3f', rootSeed * 3))
      }
    }
  }

  function pow(v: number, e: number): number {
    return Math.pow(Math.max(0, v), e)
  }
  function stoneTone(seed: number, layer: number): THREE.Color {
    const a = hash(seed * 5.1, layer * 1.7, 2.2)
    if (a < 0.16 && layer < 5) return mixC('#6f8a6d', '#88a07d', hash(seed, layer, 4.1))
    if (a > 0.84) return mixC('#a48a72', '#b69b80', hash(seed, layer, 7.3))
    return mixC('#7c8088', '#a3a6aa', hash(seed * 2.3, layer, 1.1))
  }

  // 3) 小屋：和 3D 小屋同一位置、同一朝向，门板由原来的门板叠在正面。
  buildHouse()
  // 4) 池塘、小桥、石板路、篱笆、信箱、石灯笼、灌木、松树、睡莲、蘑菇、野花、草芽、石头。
  buildBridge()
  buildPathAndFence()
  let teaDeck: number | null = null
  buildGardenCorners()
  buildMailbox()
  buildStoneLantern()
  buildTreesAndBushes()
  buildPondDetails()
  buildWildflowers()

  function buildHouse(): void {
    const hu = 0.1875 // 10 × 8 格：宽 1.875、进深 1.5，与原来墙外沿 0.95 / 0.75 对齐
    const nx = 10
    const nz = 8
    const cx = (i: number): number => -0.9375 + (i + 0.5) * hu
    const cz = (k: number): number => -0.75 + (k + 0.5) * hu

    // 地基：石头方块，两层，一直压到地面以下，免得露出草坡。
    for (let i = 0; i < nx; i++) {
      for (let k = 0; k < nz; k++) {
        const n = hash(i * 2.1, k * 1.7, 3.3)
        for (const [y, hh] of [
          [-0.13, 0.32],
          [0.12, 0.24],
        ] as [number, number][]) {
          B.add('stone', cx(i), y, cz(k), hu * 1.03, hh, hu * 1.03, mixC('#85888c', '#acaeb0', n + y * 0.4), 0, 0, 0, houseM)
        }
      }
    }

    // 墙：7 层；四周一圈奶油色方块，角柱与顶梁是深木色。
    const rows = 7
    const wallTop = 0.24 + rows * hu
    for (let r = 0; r < rows; r++) {
      const y = 0.24 + (r + 0.5) * hu
      for (let i = 0; i < nx; i++) {
        for (let k = 0; k < nz; k++) {
          const border = i === 0 || i === nx - 1 || k === 0 || k === nz - 1
          if (!border) continue
          const x = cx(i)
          const z = cz(k)
          const corner = (i === 0 || i === nx - 1) && (k === 0 || k === nz - 1)
          const n = hash(i * 1.3, k * 2.3, r * 0.7 + 0.4)
          if (corner || r === rows - 1) {
            B.add('wood', x, y, z, hu * 1.02, hu * 1.02, hu * 1.02, mixC('#6d4a2f', '#8c603c', n), 0, 0, 0, houseM)
            continue
          }
          // 正面窗（k = nz-1）与左墙窗（i = 0）
          const frontWindow = k === nz - 1 && (i === 6 || i === 7) && (r === 3 || r === 4)
          const leftWindow = i === 0 && (k === 3 || k === 4) && (r === 3 || r === 4)
          if (frontWindow || leftWindow) {
            B.add('window', x, y, z, hu * 0.96, hu * 0.96, hu * 0.96, C('#fff0bd'), 0, 0, 0, houseM)
            continue
          }
          B.add('plaster', x, y, z, hu * 1.02, hu * 1.02, hu * 1.02, mixC('#f4e7cf', '#e6d3b0', 0.3 + 0.5 * n), 0, 0, 0, houseM)
        }
      }
    }
    // 窗框与窗棂：正窗、左窗各压上深木色的十字与四边，白天也看得出来是窗。
    const winY = 0.24 + 3.5 * hu
    const winX = (cx(6) + cx(7)) / 2
    const frameWood = C('#5f4028')
    B.add('wood', winX, winY, 0.757, 0.03, hu * 2.0, 0.035, frameWood, 0, 0, 0, houseM)
    B.add('wood', winX, winY, 0.757, hu * 2.0, 0.03, 0.035, frameWood, 0, 0, 0, houseM)
    for (const s of [-1, 1] as const) {
      B.add('wood', winX + s * hu, winY, 0.757, 0.05, hu * 2.15, 0.04, frameWood, 0, 0, 0, houseM)
      B.add('wood', winX, winY + s * hu, 0.757, hu * 2.15, 0.05, 0.04, frameWood, 0, 0, 0, houseM)
    }
    const winZ = (cz(3) + cz(4)) / 2
    B.add('wood', -0.943, winY, winZ, 0.035, hu * 2.0, 0.03, frameWood, 0, 0, 0, houseM)
    B.add('wood', -0.943, winY, winZ, 0.035, 0.03, hu * 2.0, frameWood, 0, 0, 0, houseM)
    for (const s of [-1, 1] as const) {
      B.add('wood', -0.943, winY + s * hu, winZ, 0.04, 0.05, hu * 2.15, frameWood, 0, 0, 0, houseM)
      B.add('wood', -0.943, winY, winZ + s * hu, 0.04, hu * 2.15, 0.05, frameWood, 0, 0, 0, houseM)
    }

    // 山墙：沿屋顶斜坡收成的阶梯三角，前后两面各一层；正面中间嵌一扇小方窗。
    const x0 = -0.84375
    const gableRows = 4
    for (let g = 0; g < gableRows; g++) {
      const y = wallTop + (g + 0.5) * hu
      const limit = 0.95 * Math.max(0, (2.66 - y) / 1.04) + 0.02
      for (let i = 0; i < nx; i++) {
        const x = x0 + i * hu
        if (Math.abs(x) > limit) continue
        for (const k of [0, nz - 1]) {
          const n = hash(i * 2.7, k * 1.1, g * 1.9 + 5)
          const isWindow = k === nz - 1 && g >= 1 && g <= 2 && (i === 4 || i === 5)
          if (isWindow) {
            B.add('window', x, y, cz(k), hu * 0.96, hu * 0.96, hu * 0.96, C('#fff0bd'), 0, 0, 0, houseM)
          } else {
            B.add('plaster', x, y, cz(k), hu * 1.02, hu * 1.02, hu * 1.02, mixC('#f4e7cf', '#e6d3b0', 0.25 + 0.5 * n), 0, 0, 0, houseM)
          }
        }
      }
    }
    // 山墙小窗的木框：一圈深木色框加十字窗棂。
    const gy = wallTop + 2 * hu
    for (const s of [-1, 1] as const) {
      B.add('wood', s * hu, gy, 0.757, 0.045, hu * 2.15, 0.04, C('#5f4028'), 0, 0, 0, houseM)
      B.add('wood', 0, gy + s * hu, 0.757, hu * 2.15, 0.045, 0.04, C('#5f4028'), 0, 0, 0, houseM)
    }
    B.add('wood', 0, gy, 0.758, 0.028, hu * 2.0, 0.035, C('#5f4028'), 0, 0, 0, houseM)
    B.add('wood', 0, gy, 0.758, hu * 2.0, 0.028, 0.035, C('#5f4028'), 0, 0, 0, houseM)

    // 屋顶：两片阶梯红瓦，从檐口往屋脊一阶一阶收上去，中间留出山墙。
    const roofRows = 6
    for (let l = 0; l < roofRows; l++) {
      const x = 1.2 - l * 0.2
      const y = 1.6 + l * 0.17 + 0.085
      for (const s of [-1, 1] as const) {
        for (let j = 0; j < 8; j++) {
          const z = -0.91 + j * 0.26
          const n = hash(l * 1.9 + s, j * 2.3, 0.7)
          const col = mixC('#a83e2b', '#cf5b3d', 0.25 + 0.55 * n + 0.12 * Math.sin(j * 1.3 + l) + 0.06 * (l / (roofRows - 1)))
          B.add('roof', s * x, y, z, 0.24, 0.17, 0.28, col, 0, 0, 0, houseM)
        }
      }
    }
    // 檐口封檐板与山墙博风板：深木色压边，把屋顶的轮廓勾清楚。
    for (let j = 0; j < 8; j++) {
      const z = -0.91 + j * 0.26
      for (const s of [-1, 1] as const) {
        B.add('wood', s * 1.34, 1.66, z, 0.08, 0.2, 0.3, C('#7a4630'), 0, 0, 0, houseM)
      }
    }
    for (let l = 0; l < roofRows; l++) {
      const x = 1.2 - l * 0.2
      const y = 1.6 + l * 0.17 + 0.085
      for (const s of [-1, 1] as const) {
        for (const zs of [-1, 1] as const) {
          B.add('wood', s * x, y - 0.01, zs * 1.06, 0.26, 0.2, 0.07, C('#6d3f29'), 0, 0, 0, houseM)
        }
      }
    }
    // 瓦面上零星的几小块青苔：只在少数瓦片上压一层薄薄的绿。
    for (let l = 0; l < roofRows; l++) {
      const x = 1.2 - l * 0.2
      const y = 1.6 + l * 0.17 + 0.085
      for (const s of [-1, 1] as const) {
        for (let j = 0; j < 8; j++) {
          if (hash(l * 3.7 + s * 1.1, j * 1.9, 6.4) > 0.11) continue
          const z = -0.91 + j * 0.26
          B.add('bush', s * x, y + 0.095, z, 0.17, 0.03, 0.19, gray(0.72 + 0.12 * hash(j, l, s)), 0, 0, 0, houseM)
        }
      }
    }
    // 屋脊瓦与两端的脊饰
    for (let j = 0; j < 8; j++) {
      const z = -0.91 + j * 0.26
      B.add('roof', 0, 1.6 + roofRows * 0.17 + 0.07, z, 0.28, 0.2, 0.28, mixC('#8d3527', '#a84430', hash(j, 2.1, 0.4)), 0, 0, 0, houseM)
    }
    for (const zs of [-1, 1] as const) {
      B.add('roof', 0, 1.6 + roofRows * 0.17 + 0.12, zs * 1.14, 0.3, 0.26, 0.16, C('#8a3527'), 0, 0, 0, houseM)
    }

    // 烟囱：石头方块叠起来，从屋顶后面探出头；中段箍一圈宽石。
    for (let k = 0; k < 4; k++) {
      B.add('stone', 0.56, 2.08 + k * 0.23, -0.36, 0.25, 0.24, 0.25, mixC('#7c7670', '#9f958b', hash(k, 1.2, 3.3)), 0, 0, 0, houseM)
    }
    B.add('stone', 0.56, 2.08 + 2 * 0.23, -0.36, 0.29, 0.08, 0.29, C('#8b837a'), 0, 0, 0, houseM)
    B.add('stone', 0.56, 2.98, -0.36, 0.35, 0.08, 0.35, C('#6d6862'), 0, 0, 0, houseM)
    B.add('stone', 0.56, 3.035, -0.36, 0.22, 0.035, 0.22, C('#2c2b29'), 0, 0, 0, houseM)

    // 门前石阶与窗下花箱。
    B.add('stone', -0.32, 0.0, 1.0, 0.64, 0.14, 0.34, C('#a7a59e'), 0, 0, 0, houseM)
    B.add('stone', -0.32, -0.09, 1.34, 0.52, 0.11, 0.28, C('#97958e'), 0, 0, 0, houseM)
    // 门边挂着一盏小方块灯：木托、吊绳和一块会随夜色发光的灯芯。
    B.add('wood', 0.07, 1.2, 0.78, 0.09, 0.085, 0.14, C('#4f3723'), 0, 0, 0, houseM)
    B.add('wood', 0.07, 1.11, 0.86, 0.028, 0.13, 0.028, C('#4f3723'), 0, 0, 0, houseM)
    B.add('window', 0.07, 0.99, 0.86, 0.125, 0.155, 0.125, C('#ffe9ad'), 0, 0, 0, houseM)
    B.add('wood', winX, 0.655, 0.8, 0.56, 0.13, 0.15, C('#7a5435'), 0, 0, 0, houseM)
    for (let i = 0; i < 6; i++) {
      const fx = winX - 0.22 + i * 0.088
      B.add('bush', fx, 0.77, 0.8, 0.07, 0.1, 0.09, gray(0.95 + 0.1 * hash(i, 1.2, 0.3)), 0, 0, 0, houseM)
      const cols = ['#f4a9c0', '#fff0d2', '#f2ca58', '#e98784']
      B.add('flowers', fx, 0.84, 0.8, 0.06, 0.055, 0.06, C(cols[i % 4]), 0, 0, 0, houseM)
    }
  }

  function buildBridge(): void {
    // 小桥沿微缩庭院的两岸铺阶梯木板，拱高 0.46。
    const planks = 11
    for (let i = 0; i < planks; i++) {
      const t = (i + 0.5) / planks
      const x = 0.25 + (3.94 - 0.25) * t
      const z = 0.70 + 0.08 * t
      const stepY = 0.14 + Math.round(0.46 * Math.sin(Math.PI * t) / 0.14) * 0.14
      const col = mixC('#9c6b3e', '#c08a52', 0.3 + 0.45 * rand())
      B.add('wood', x, stepY, z, 0.30, 0.085, 0.88, col)
      // 桥面下两根纵梁
      for (const s of [-1, 1] as const) {
        B.add('wood', x, stepY - 0.09, z + s * 0.36, 0.24, 0.09, 0.1, C('#67452b'))
      }
      // 两侧扶手方块
      if (i % 1 === 0) {
        for (const s of [-1, 1] as const) {
          B.add('wood', x, stepY + 0.5, z + s * 0.42, 0.25, 0.07, 0.08, C('#7f5634'))
        }
      }
    }
    for (const s of [-1, 1] as const) {
      for (const t of [0.1, 0.36, 0.64, 0.9]) {
        const x = 0.25 + 3.69 * t
        const z = 0.74 + (t - 0.5) * 0.08 + s * 0.42
        const deck = 0.14 + Math.round((0.46 * Math.sin(Math.PI * t)) / 0.14) * 0.14
        B.add('wood', x, deck + 0.27, z, 0.11, 0.56, 0.11, C('#664429'))
        B.add('wood', x, deck + 0.58, z, 0.13, 0.06, 0.13, C('#8b5f3a'))
      }
    }
  }

  function buildPathAndFence(): void {
    // 石板路：原来的几串垫脚石，换成一格格扁平的方石。
    const paths: [number, number][][] = [
      [
        [-5.43, 1.55],
        [-4.98, 2.28],
        [-4.35, 2.55],
        [-3.45, 2.1],
        [-2.55, 1.85],
        [-1.75, 1.35],
        [-1.0, 0.85],
        [-0.35, 0.32],
      ],
      [
        [0.39, 0.30],
        [0.29, 0.63],
      ],
      [
        [-0.51, -0.64],
        [-1.12, -0.99],
        [-1.96, -0.87],
      ],
      [
        [3.92, 0.69],
        [4.20, 0.21],
        [4.35, -0.08],
        [4.52, -0.43],
      ],
    ]
    for (const path of paths) {
      for (const [x, z] of path) {
        if (insideHouse(x, z)) continue
        const y = surfaceAt(x, z)
        const n = hash(x * 2.7, z * 1.9, 0.9)
        B.add('stone', x, y + 0.035, z, 0.34, 0.07, 0.29 + 0.05 * n, mixC('#a9a8a2', '#cfcdc4', 0.3 + 0.5 * n), 0, n * 0.9, 0)
      }
    }
    // 篱笆：沿左后岛沿的九根方木桩和两道横杆。
    const posts: THREE.Vector3[] = []
    for (let i = 0; i < 9; i++) {
      const a = 2.72 + (i * 0.94) / 8
      const theta = -a
      const R = boundaryR(theta)
      const r = Math.max(1.2, R - 0.78)
      const x = r * Math.cos(theta)
      const z = r * Math.sin(theta)
      const y = surfaceAt(x, z)
      posts.push(new THREE.Vector3(x, y, z))
      const leanX = 0.06 * Math.sin(i * 2)
      const leanZ = 0.06 * Math.cos(i * 1.7)
      B.add('wood', x, y + 0.29, z, 0.12, 0.62, 0.12, i % 2 ? C('#b28350') : C('#986a3f'), leanX, a, leanZ)
    }
    for (const h of [0.24, 0.46]) {
      for (let i = 0; i < posts.length - 1; i++) {
        const a = posts[i]
        const b = posts[i + 1]
        const dx = b.x - a.x
        const dz = b.z - a.z
        const len = Math.hypot(dx, dz) + 0.1
        const mx = (a.x + b.x) / 2
        const mz = (a.z + b.z) / 2
        const my = (a.y + b.y) / 2 + h
        B.add('wood', mx, my, mz, len, 0.065, 0.065, C('#9d7045'), 0, -Math.atan2(dz, dx), 0)
      }
    }
  }

  function buildMailbox(): void {
    // 信箱：深木桩 + 红色方盒 + 黄色小旗，和 3D 版一个位置。
    const x = MAILBOX_SPOT.x
    const z = MAILBOX_SPOT.z
    const y = surfaceAt(x, z)
    B.add('wood', x, y + 0.36, z, 0.11, 0.72, 0.11, C('#8d603a'))
    B.add('metal', x + 0.01, y + 0.82, z, 0.44, 0.25, 0.28, C('#c64b37'), 0, Math.PI / 2 - 0.25, 0)
    B.add('metal', x + 0.01, y + 0.96, z, 0.34, 0.08, 0.22, C('#a43b2c'), 0, Math.PI / 2 - 0.25, 0)
    B.add('metal', x + 0.07, y + 1.03, z + 0.02, 0.035, 0.2, 0.14, C('#e8c25a'))
  }

  function buildStoneLantern(): void {
    // 石灯笼：方的基座、灯室、四片发光窗、三层石檐和小顶珠。
    const x = ctx.markerLantern.x
    const z = ctx.markerLantern.z
    const b = contextBase(x, z, ctx.markerLantern.y - 0.95)
    const stone = (v: number): THREE.Color => mixC('#74716c', '#a6a299', v)
    B.add('stone', x, b + 0.07, z, 0.54, 0.14, 0.54, stone(0.25))
    B.add('stone', x, b + 0.2, z, 0.4, 0.12, 0.4, stone(0.45))
    B.add('stone', x, b + 0.47, z, 0.2, 0.42, 0.2, stone(0.4))
    B.add('stone', x, b + 0.73, z, 0.48, 0.1, 0.48, stone(0.5))
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        B.add('stone', x + sx * 0.17, b + 0.95, z + sz * 0.17, 0.075, 0.34, 0.075, stone(0.35))
      }
    }
    // 发光窗：单独合并成 lantern 网格，好跟 3D 版一样按「石灯笼」摆设开关。
    for (const sx of [-1, 1] as const) {
      B.addRaw('lantern', paintWhite(boxGeo(0.03, 0.27, 0.27, x + sx * 0.165, b + 0.95, z, C('#ffffff'))))
      B.addRaw('lantern', paintWhite(boxGeo(0.27, 0.27, 0.03, x, b + 0.95, z + sx * 0.165, C('#ffffff'))))
    }
    const roofCols = ['#6e6b66', '#7d7a73', '#87897c', '#6f7d6c']
    let ry = b + 1.15
    for (const [w, h] of [
      [0.68, 0.1],
      [0.54, 0.1],
      [0.4, 0.1],
      [0.26, 0.1],
    ] as [number, number][]) {
      B.add('stone', x, ry, z, w, h, w, C(roofCols[Math.round(ry * 10) % roofCols.length]))
      ry += h
    }
    B.add('stone', x, ry + 0.06, z, 0.11, 0.14, 0.11, C('#9c988f'))
  }

  function contextBase(x: number, z: number, hint: number): number {
    const s = surfaceAt(x, z)
    // 石灯笼原坐标的底座高度与量化后的地面很接近，取更稳的那个。
    return Math.abs(s - hint) < 0.3 ? s : Math.min(s, hint)
  }

  function buildTreesAndBushes(): void {
    // 两棵方块松树：一层层收上去的方形树冠。
    const pines: [number, number, number, number][] = [
      [-4.5, -3.35, 3.5, 1.0],
      [2.75, -3.55, 3.0, 0.84],
    ]
    for (const [x, z, height, radius] of pines) {
      const base = surfaceAt(x, z)
      const trunkW = 0.24
      for (let k = 0; k < 4; k++) {
        B.add('bark', x, base + 0.15 + k * 0.28, z, trunkW * (1 - k * 0.08), 0.29, trunkW * (1 - k * 0.08), C('#5c4331'))
      }
      const tiers = 4
      for (let t = 0; t < tiers; t++) {
        const f = t / (tiers - 1)
        const span = radius * (0.95 - 0.62 * f)
        const y = base + height * (0.26 + 0.64 * f)
        const layers = t === 0 ? 2 : 1
        for (let ly = 0; ly < layers; ly++) {
          const w = span * (1 - ly * 0.24)
          const step = 0.24
          const count = Math.max(1, Math.round(w / step))
          for (let ix = -count; ix <= count; ix++) {
            for (let iz = -count; iz <= count; iz++) {
              const d = Math.hypot(ix, iz)
              if (d > count * 0.92 + 0.35) continue
              const n = hash(x + ix * 2.1, iz * 1.7 + t, f * 3.1)
              const bx = x + ix * step * (w / (count * step || 1))
              const bz = z + iz * step * (w / (count * step || 1))
              B.add('pine', bx, y + ly * 0.24, bz, 0.27, 0.25, 0.27, gray(0.74 + 0.26 * n + 0.1 * f))
            }
          }
        }
      }
      B.add('pine', x, base + height * 1.0, z, 0.22, 0.26, 0.22, gray(0.95))
    }

    // 灌木：几团错落的方叶块。
    const bushes: [number, number, number][] = [
      [-3.25, -0.95, 0.46],
      [-4.1, -0.15, 0.38],
      [4.35, -1.75, 0.38],
      [1.15, 3.25, 0.4],
      [-0.55, -3.2, 0.46],
      [4.68, 2.22, 0.36],
    ]
    for (const [x, z, r] of bushes) {
      const base = surfaceAt(x, z)
      const lumps: [number, number, number][] = [
        [0, 0, r * 0.82],
        [r * 0.55, r * 0.2, r * 0.58],
        [-r * 0.5, r * 0.28, r * 0.56],
        [r * 0.05, -r * 0.5, r * 0.55],
        [r * 0.08, r * 0.42, r * 0.5],
      ]
      for (const [ox, oz, rr] of lumps) {
        const s = Math.max(0.2, rr * 0.9)
        const n = hash(x + ox, z + oz, 2.4)
        B.add('bush', x + ox, base + rr * 0.66, z + oz, s, s * 0.88, s, gray(0.72 + 0.3 * n))
      }
    }

    // 几块方石头（原来岛上的大石头，现在是一簇簇灰方块）。
    const rocks: [number, number, number][] = [
      [-3.94, -1.20, 0.34],
      [4.27, 2.03, 0.3],
      [0.3, 3.55, 0.26],
      [-1.15, 1.55, 0.32],
    ]
    for (const [x, z, r] of rocks) {
      const y = surfaceAt(x, z)
      B.add('stone', x, y + r * 0.42, z, r * 1.5, r * 0.85, r * 1.2, mixC('#8e8e8a', '#b3b1a8', hash(x, z, 1.0)), 0, hash(x, z, 2.0) * 1.2, 0)
      B.add('stone', x + r * 0.7, y + r * 0.26, z + r * 0.2, r * 0.9, r * 0.55, r * 0.8, mixC('#8a8b8a', '#a9aaa4', hash(z, x, 1.0)))
    }

    // 红色小蘑菇
    const mushrooms: [number, number, number][] = [
      [-4.22, -2.98, 1.0],
      [-4.0, -3.12, 0.72],
      [-3.95, -2.88, 0.56],
      [3.3, -0.28, 0.82],
      [3.55, -0.2, 0.56],
      [-3.12, 1.98, 0.68],
    ]
    for (const [x, z, s] of mushrooms) {
      const y = surfaceAt(x, z)
      B.add('mushroom', x, y + 0.07 * s, z, 0.075 * s, 0.15 * s, 0.075 * s, C('#f1e8d3'))
      B.add('mushroom', x, y + 0.17 * s, z, 0.21 * s, 0.12 * s, 0.21 * s, C('#c8473b'))
      B.add('mushroom', x + 0.04 * s, y + 0.235 * s, z, 0.045 * s, 0.02 * s, 0.045 * s, C('#fff8e8'))
    }
  }

  function buildGardenCorners(): void {
    // 按标记的朝向与方块地表对齐，保留茶座、杯壶和两畦植物的主要轮廓。
    const ground = (frame: THREE.Matrix4, x: number, z: number): number => {
      const p = new THREE.Vector3(x, 0, z).applyMatrix4(frame)
      return surfaceAt(p.x, p.z)
    }
    const box = (frame: THREE.Matrix4, kind: BucketName, x: number, y: number, z: number, w: number, h: number, d: number, col: THREE.Color): void =>
      B.add(kind, x, y, z, w, h, d, col, 0, 0, 0, frame)

    const deck = ctx.teaFrame
    if (deck) {
      const { deck: sections, seat, table, saucers } = TEA_LAYOUT
      const top = Math.max(...[-1.99, 0, 1.99].flatMap(x => [-1.4, 0, 1.4].map(z => ground(deck, x, z)))) + 0.112
      teaDeck = top
      for (const { x0, x1, z0, z1, boards } of sections) {
        const board = (x1 - x0) / boards
        for (let i = 0; i < boards; i++) {
          const x = x0 + (i + 0.5) * board
          box(deck, 'wood', x, top - 0.055, (z0 + z1) * 0.5, board - 0.007, 0.11, z1 - z0,
            mixC('#8b6544', '#b48d61', 0.38 + hash(i, x0, 0.7) * 0.42))
        }
        for (const x of [x0 + 0.25, x1 - 0.25]) {
          for (const z of [z0 + 0.28, z1 - 0.28]) {
            const bottom = ground(deck, x, z) - 0.08
            box(deck, 'stone', x, (top + bottom - 0.08) * 0.5, z, 0.25, top - bottom - 0.08, 0.25, C('#9a968a'))
          }
        }
      }
      const step = Math.min(top - 0.04, ground(deck, -0.62, 1.52) + 0.10)
      box(deck, 'wood', -0.62, step - 0.075, 1.52, 1.03, 0.15, 0.44, C('#a7825a'))
      box(deck, 'wood', table.x, top + (table.height - 0.1) / 2, table.z, 0.28, table.height - 0.1, 0.28, C('#745032'))
      box(deck, 'wood', table.x, top + table.height - 0.05, table.z, 1.40, 0.10, 1.25, C('#ad8358'))
      const support = seat.height - seat.slab
      for (const dx of [-seat.supportX, seat.supportX]) {
        box(deck, 'stone', seat.x + dx, top + support / 2, seat.z, 0.235, support, 0.49, C('#858077'))
      }
      box(deck, 'stone', seat.x, top + seat.height - seat.slab / 2, seat.z, seat.width, seat.slab, seat.depth, C('#b1aca0'))
      for (const [i, [x, z]] of saucers.entries()) {
        const width = i === 0 ? 0.25 : 0.20
        box(deck, 'plaster', x, top + table.height + 0.014, z, width, 0.02, width, C('#d3dfd7'))
      }
      box(deck, 'plaster', saucers[1][0], top + table.height + 0.067, saucers[1][1], 0.12, 0.086, 0.12, C('#a6c0ae'))
    }


  }

  function buildPondDetails(): void {
    // 沿径向用地形与水线的交点定位岸石和香蒲，跟随微缩庭院的池岸。
    const shoreAt = (angle: number, setback: number): [number, number] => {
      const dx = Math.cos(angle)
      const dz = Math.sin(angle)
      let wet = 0
      let dry = pondSearchRadius
      for (let i = 0; i < 8; i++) {
        const r = (wet + dry) * 0.5
        const h = ctx.terrainAt(pond.x + dx * r, pond.z + dz * r)
        if (h !== null && h < pond.y) wet = r
        else dry = r
      }
      return [pond.x + dx * (dry + setback), pond.z + dz * (dry + setback)]
    }
    // 池塘边一圈小方石与暖沙，避开小桥那一段，像从水里冒出来的岸石。
    const rim = 18
    for (let i = 0; i < rim; i++) {
      const a = (i / rim) * Math.PI * 2 + 0.25
      const [x, z] = shoreAt(a, 0.05)
      const nearBridge = z < pond.z - 0.72 && x > 0.3 && x < 4.0
      if (nearBridge) continue
      const y = surfaceAt(x, z)
      if (!cells.has(`${Math.round(x / S)},${Math.round(z / S)}`)) continue
      const n = hash(i, 1.3, 0.7)
      const size = 0.16 + 0.12 * n
      const col = i % 3 === 0 ? mixC('#c3ae84', '#d6c39a', n) : mixC('#8b8b86', '#b2b0a6', hash(i, 3.1, 0.2))
      B.add('terrain', x, Math.max(y, pond.y) + size * 0.2, z, size * 1.3, size * 0.72, size, col, 0, a, 0)
      // 岸石旁边偶尔压一块更小的湿石子
      if (n > 0.55) {
        const a2 = a + 0.14
        const [px, pz] = shoreAt(a2, 0.16)
        B.add(
          'terrain',
          px,
          Math.max(surfaceAt(px, pz), pond.y) + 0.03,
          pz,
          0.1,
          0.07,
          0.12,
          mixC('#77766f', '#96948b', n),
          0,
          a2 * 2,
          0,
        )
      }
    }
    // 水岸边的香蒲：细茎、长叶和棕色蒲棒，三小丛，不挡池塘中间的鱼。
    const reeds: [number, number][] = [
      [2.93, 1.0],
      [2.07, 0.86],
      [0.41, 0.94],
    ]
    reeds.forEach(([angle, sc], ri) => {
      const [rx, rz] = shoreAt(angle, 0.08)
      const base = Math.max(surfaceAt(rx, rz), pond.y) - 0.02
      for (let k = 0; k < 3; k++) {
        const ox = (hash(ri, k, 1.1) - 0.5) * 0.16
        const oz = (hash(ri, k, 2.3) - 0.5) * 0.16
        const h = (0.34 + 0.16 * hash(ri, k, 3.7)) * sc
        const lean = (hash(ri, k, 4.9) - 0.5) * 0.12
        B.add('bush', rx + ox, base + h / 2, rz + oz, 0.032, h, 0.032, gray(0.84 + 0.1 * k), lean, 0, lean * 0.6)
        if (k !== 1) {
          B.add(
            'bark',
            rx + ox + lean * h * 0.5,
            base + h + 0.05 * sc,
            rz + oz,
            0.07,
            0.15 * sc,
            0.07,
            mixC('#5e4028', '#7a5435', hash(ri, k, 6.1)),
          )
        }
      }
      // 两片细长的叶
      for (const side of [-1, 1] as const) {
        B.add('bush', rx + side * 0.07, base + 0.14 * sc, rz + side * 0.03, 0.028, 0.3 * sc, 0.05, gray(0.78 + 0.1 * side), 0, 0, side * 0.22)
      }
    })
  }

  function buildWildflowers(): void {
    // 固定种子的零散野花和草芽：给草地铺一点细节。
    const flowerCols = ['#f5a6c2', '#fff2da', '#f4cd5e', '#c5b0e8', '#f08f7a']
    const teaInverse = ctx.teaFrame?.clone().invert()
    const herbInverse = ctx.herbFrame?.clone().invert()
    const local = new THREE.Vector3()
    const clearForPlanting = (x: number, z: number, shore: number): boolean => {
      if (insideHouse(x, z) || Math.hypot(x - pond.x, z - pond.z) < shore) return false
      if (herbInverse) {
        local.set(x, 0, z).applyMatrix4(herbInverse)
        if (Math.abs(local.x) < 1.41 && Math.abs(local.z) < 0.54) return false
      }
      if (!teaInverse) return true
      local.set(x, 0, z).applyMatrix4(teaInverse)
      return TEA_LAYOUT.deck.every(({ x0, x1, z0, z1 }) =>
        local.x < x0 - 0.1 || local.x > x1 + 0.1 || local.z < z0 - 0.1 || local.z > z1 + 0.1)
    }
    let flowers = 0
    let tries = 0
    while (flowers < 54 && tries < 500) {
      tries++
      const a = rand() * Math.PI * 2
      const R = boundaryR(a) - 0.55
      const rr = 0.6 + rand() * Math.max(0.2, R - 0.6)
      const x = Math.round((rr * Math.cos(a)) / S) * S
      const z = Math.round((rr * Math.sin(a)) / S) * S
      const cell = cellAt(x, z)
      if (!cell || cell.pond || !clearForPlanting(x, z, 1.55)) continue
      if (Math.hypot(x - MAILBOX_SPOT.x, z - MAILBOX_SPOT.z) < 0.45) continue
      if (Math.hypot(x - TREE_SPOT.x, z - TREE_SPOT.z) < 0.45) continue
      const y = cell.top
      const col = C(flowerCols[flowers % flowerCols.length])
      const h = 0.16 + rand() * 0.1
      B.add('flowers', x, y + h / 2, z, 0.026, h, 0.026, C('#6f9c53'))
      // 花茎底下两片斜斜的小叶
      for (const side of [-1, 1] as const) {
        const la = a + side * 1.25 + rand() * 0.4
        B.add('flowers', x + Math.cos(la) * 0.06, y + 0.035, z + Math.sin(la) * 0.06, 0.085, 0.02, 0.045, C('#6f9c53'), 0, -la, 0)
      }
      for (let k = 0; k < 4; k++) {
        const pa = (k / 4) * Math.PI * 2 + rand()
        B.add('flowers', x + Math.cos(pa) * 0.05, y + h + 0.02, z + Math.sin(pa) * 0.05, 0.06, 0.028, 0.06, col)
      }
      B.add('flowers', x, y + h + 0.036, z, 0.044, 0.034, 0.044, C('#f7d065'))
      flowers++
    }
    // 草芽：一小丛两三片细叶，高矮错开、略微歪斜，散在没被占用的草地上。
    let tufts = 0
    tries = 0
    while (tufts < 150 && tries < 1400) {
      tries++
      const a = rand() * Math.PI * 2
      const R = boundaryR(a) - 0.35
      const rr = 0.8 + rand() * Math.max(0.2, R - 0.8)
      const x = Math.round((rr * Math.cos(a)) / S) * S
      const z = Math.round((rr * Math.sin(a)) / S) * S
      const cell = cellAt(x, z)
      if (!cell || cell.pond || !clearForPlanting(x, z, 1.45)) continue
      const blades = 2 + Math.floor(rand() * 2)
      for (let b = 0; b < blades; b++) {
        const ox = (rand() - 0.5) * 0.14
        const oz = (rand() - 0.5) * 0.14
        const h = 0.08 + rand() * 0.13
        const lean = (rand() - 0.5) * 0.3
        B.add('grass', x + ox, cell.top + 0.04 + h / 2, z + oz, 0.04, h, 0.04, gray(0.86 + 0.28 * rand()), lean, 0, lean * 0.5)
      }
      tufts++
    }
    // 贴地的小三叶草花点：近景里给草地再添一层细碎的颜色。
    let dots = 0
    tries = 0
    while (dots < 26 && tries < 500) {
      tries++
      const a = rand() * Math.PI * 2
      const R = boundaryR(a) - 0.5
      const rr = 0.7 + rand() * Math.max(0.2, R - 0.7)
      const x = Math.round((rr * Math.cos(a)) / S) * S
      const z = Math.round((rr * Math.sin(a)) / S) * S
      const cell = cellAt(x, z)
      if (!cell || cell.pond || !clearForPlanting(x, z, 1.55)) continue
      const col = dots % 4 === 0 ? '#f2cd74' : dots % 3 === 0 ? '#f0b8c8' : '#f4eedf'
      B.add('flowers', x + (rand() - 0.5) * 0.2, cell.top + 0.012, z + (rand() - 0.5) * 0.2, 0.036, 0.018, 0.036, C(col))
      dots++
    }
    // 几粒散落的碎石
    let pebbles = 0
    tries = 0
    while (pebbles < 12 && tries < 400) {
      tries++
      const a = rand() * Math.PI * 2
      const R = boundaryR(a) - 0.45
      const rr = 0.9 + rand() * Math.max(0.2, R - 0.9)
      const x = Math.round((rr * Math.cos(a)) / S) * S
      const z = Math.round((rr * Math.sin(a)) / S) * S
      const cell = cellAt(x, z)
      if (!cell || cell.pond || !clearForPlanting(x, z, 1.5)) continue
      const s = 0.07 + rand() * 0.07
      B.add('stone', x + (rand() - 0.5) * 0.2, cell.top + s * 0.35, z + (rand() - 0.5) * 0.2, s * 1.4, s * 0.7, s, mixC('#8f8e88', '#b8b5aa', rand()), 0, rand() * 2, 0)
      pebbles++
    }
  }

  // 5) 把桶里的方块合并成网格
  const meshes = B.build(materials, cloudMat, group)

  // 6) 睡莲、水里的方块锦鲤（和池塘互动一起用）
  const pads = new THREE.Group()
  const lotus = new THREE.Group()
  const padSpots: [number, number, number][] = [
    [-0.5, 0.36, 0.24],
    [0.48, 0.44, 0.2],
    [0.64, -0.3, 0.22],
    [-0.26, -0.56, 0.18],
  ]
  for (const [ox, oz, size] of padSpots) {
    const geo = boxGeo(size, 0.045, size, pond.x + ox, pond.y + 0.035, pond.z + oz, C('#3f9449'))
    const mesh = new THREE.Mesh(geo, padMat)
    mesh.receiveShadow = true
    pads.add(mesh)
  }
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.06), lotusMat)
    mesh.position.set(pond.x - 0.5 + Math.cos(a) * 0.075, pond.y + 0.11, pond.z + 0.36 + Math.sin(a) * 0.075)
    mesh.rotation.y = -a
    lotus.add(mesh)
  }
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), new THREE.MeshStandardMaterial({ color: '#f3cf68', roughness: 0.55 }))
  core.position.set(pond.x - 0.5, pond.y + 0.13, pond.z + 0.36)
  extraMats.push(core.material as THREE.Material)
  lotus.add(core)
  group.add(pads, lotus)

  // 方块锦鲤：奶白方头、彩色身子、背上一块花斑、白肚皮和立起来的小背鳍，两侧是胸鳍和黑眼睛；
  // 尾巴单独一截挂在身后，游起来会左右摆。鱼身用单独的材质，不跟 3D 池塘的摆尾着色器混在一起。
  const fishMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide })
  extraMats.push(fishMat)
  const fishShadowTex = radialTexture(
    [
      [0, 'rgba(8, 32, 40, 0.6)'],
      [0.5, 'rgba(8, 32, 40, 0.3)'],
      [1, 'rgba(8, 32, 40, 0)'],
    ],
    64,
  )
  const fishShadowMat = new THREE.MeshBasicMaterial({ map: fishShadowTex, transparent: true, opacity: 0.72, depthWrite: false })
  const fishShadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  extraMats.push(fishShadowTex, fishShadowMat, fishShadowGeo)
  const makeFish = (scale: number, main: string, spot: string, head: string, white: string): { group: THREE.Group; tail: THREE.Group; shadow: THREE.Mesh } => {
    const g = new THREE.Group()
    const cm = C(main)
    const cs = C(spot)
    const ch = C(head)
    const cw = C(white)
    const body = merge(
      [
        boxGeo(0.23, 0.09, 0.105, -0.005, 0, 0, cm),
        boxGeo(0.1, 0.085, 0.098, 0.155, 0.002, 0, ch),
        boxGeo(0.085, 0.022, 0.088, -0.03, 0.05, 0, cs),
        boxGeo(0.045, 0.026, 0.03, 0.175, 0.045, 0, cs),
        boxGeo(0.2, 0.022, 0.092, 0.0, -0.048, 0, cw),
        boxGeo(0.085, 0.05, 0.02, -0.015, 0.078, 0, cs),
        boxGeo(0.06, 0.018, 0.06, 0.075, -0.02, 0.072, ch, 0, -0.55, 0),
        boxGeo(0.06, 0.018, 0.06, 0.075, -0.02, -0.072, ch, 0, 0.55, 0),
        boxGeo(0.02, 0.022, 0.012, 0.185, 0.018, 0.05, C('#241f1c')),
        boxGeo(0.02, 0.022, 0.012, 0.185, 0.018, -0.05, C('#241f1c')),
      ],
      fishMat,
      false,
      false,
    ) as THREE.Mesh
    body.renderOrder = 3
    g.add(body)
    const tail = new THREE.Group()
    tail.position.set(-0.115, 0.0, 0)
    const tailMesh = merge(
      [
        boxGeo(0.13, 0.022, 0.07, -0.06, 0.004, 0.032, cs, 0, 0.42, 0),
        boxGeo(0.13, 0.022, 0.07, -0.06, 0.004, -0.032, cs, 0, -0.42, 0),
        boxGeo(0.06, 0.02, 0.045, -0.035, 0.002, 0, cm),
      ],
      fishMat,
      false,
      false,
    ) as THREE.Mesh
    tailMesh.renderOrder = 3
    tail.add(tailMesh)
    g.add(tail)
    g.scale.setScalar(scale)
    const shadow = new THREE.Mesh(fishShadowGeo, fishShadowMat)
    // 水面 renderOrder 2、鱼 3：软影也在 3，按远近先画影子再画鱼。
    shadow.renderOrder = 3
    shadow.visible = false
    shadow.scale.set(0.95 * scale, 1, 0.5 * scale)
    group.add(shadow)
    return { group: g, tail, shadow }
  }
  type VoxelFish = {
    group: THREE.Group
    tail: THREE.Group
    shadow: THREE.Mesh
    radius: number
    speed: number
    phase: number
    wobble: number
    drift: number
    depth: number
    wag: number
    extra: boolean
    yaw?: number
    roll?: number
  }
  const fishList: VoxelFish[] = []
  const addFish = (scale: number, main: string, spot: string, head: string, white: string, stat: Omit<VoxelFish, 'group' | 'tail' | 'shadow' | 'yaw' | 'roll'>): void => {
    const built = makeFish(scale, main, spot, head, white)
    group.add(built.group)
    fishList.push({ ...built, ...stat })
  }
  addFish(1.25, '#ef7b3d', '#fff3e0', '#fff3e0', '#fff8ee', { radius: 0.64, speed: 0.34, phase: 0.3, wobble: 0.028, drift: 0.09, depth: 0.07, wag: 1, extra: false })
  addFish(1.0, '#fff4e4', '#ee6a35', '#f08a3a', '#ffffff', { radius: 0.38, speed: -0.42, phase: 2.1, wobble: 0.024, drift: 0.07, depth: 0.085, wag: 1.12, extra: false })
  for (let i = 0; i < 3; i++) {
    const built = makeFish(0.78 + i * 0.08, i % 2 ? '#f6b45b' : '#ec6c3c', '#fff6e8', '#fff1dc', '#ffffff')
    built.group.visible = false
    group.add(built.group)
    fishList.push({
      ...built,
      radius: 0.26 + i * 0.15,
      speed: (i % 2 === 0 ? 1 : -1) * (0.52 + i * 0.07),
      phase: 1.3 + i * 1.9,
      wobble: 0.02,
      drift: 0.05,
      depth: 0.06 + i * 0.006,
      wag: 1.35 + i * 0.08,
      extra: true,
    })
  }

  // 7) 方块云和两座远处的小浮岛
  const sky = new THREE.Group()
  group.add(sky)
  const cloudSpecs: { x: number; y: number; z: number; s: number; speed: number }[] = [
    { x: -6.6, y: 3.5, z: -3.4, s: 1.0, speed: 0.12 },
    { x: 6.9, y: 4.0, z: -3.2, s: 1.15, speed: 0.09 },
    { x: -7.4, y: 2.6, z: 1.4, s: 0.78, speed: 0.14 },
    { x: 7.6, y: 2.2, z: 1.8, s: 0.7, speed: 0.11 },
    { x: 0.8, y: 4.9, z: -7.2, s: 1.25, speed: 0.08 },
    // 云海：托在鲸鱼脚下的低云——压在鲸腹以下、错落在前后，不遮住鲸的轮廓
    { x: -11.2, y: -5.4, z: -2.8, s: 1.8, speed: 0.12 },
    { x: 10.6, y: -5.6, z: -3.4, s: 1.85, speed: 0.1 },
    { x: 8.8, y: -6.8, z: 3.2, s: 1.6, speed: 0.13 },
    { x: -8.8, y: -6.9, z: 3.6, s: 1.7, speed: 0.14 },
    { x: 0.4, y: -7.8, z: 3.0, s: 1.9, speed: 0.16 },
    { x: -2.4, y: -7.4, z: -5.6, s: 1.85, speed: 0.12 },
    { x: 2.2, y: -8.0, z: 5.6, s: 1.5, speed: 0.15 },
  ]
  const clouds: { group: THREE.Group; baseX: number; baseY: number; speed: number; phase: number }[] = []
  cloudSpecs.forEach((spec, index) => {
    const cb = new Builder()
    const blocks: [number, number, number, number, number, number][] = [
      [0, 0, 0, 1.5, 0.55, 0.95],
      [0.9, 0.16, 0.1, 0.85, 0.55, 0.8],
      [-0.85, 0.08, -0.05, 0.75, 0.5, 0.75],
      [0.25, 0.42, 0.05, 0.85, 0.5, 0.72],
      [-0.35, 0.36, -0.1, 0.62, 0.45, 0.62],
      [0.55, 0.62, -0.05, 0.5, 0.42, 0.5],
    ]
    for (const [bx, by, bz, sx, sy, sz] of blocks) {
      const shade = 0.9 + 0.13 * hash(bx + index, by, bz)
      // 云底压一层淡蓝，云顶保持暖白，叠出一点体积感
      const low = by < 0.05 ? 0.88 : 1
      cb.add('cloud', bx, by, bz, sx, sy, sz, new THREE.Color(shade * low, shade * (low + 0.03), shade * Math.min(1.04, low + 0.07)))
    }
    const cg = new THREE.Group()
    cb.build(materials, cloudMat, cg)
    cg.scale.setScalar(spec.s)
    cg.position.set(spec.x, spec.y, spec.z)
    sky.add(cg)
    clouds.push({ group: cg, baseX: spec.x, baseY: spec.y, speed: spec.speed, phase: index * 1.7 })
  })
  // 两座小浮岛：几块草方块加一棵迷你方块树。
  const isletSpecs: { x: number; y: number; z: number; s: number }[] = [
    { x: -5.9, y: 1.25, z: -1.9, s: 0.55 },
    { x: 5.8, y: 0.7, z: 2.4, s: 0.5 },
  ]
  const islets: { group: THREE.Group; baseY: number; phase: number }[] = []
  isletSpecs.forEach((spec, index) => {
    const ib = new Builder()
    const g = gray(0.94)
    ib.add('grass', 0, 0, 0, 0.33, 0.3, 0.33, g)
    ib.add('grass', 0.3, -0.02, 0.05, 0.3, 0.28, 0.3, gray(0.86))
    ib.add('grass', -0.03, -0.02, -0.3, 0.3, 0.28, 0.3, gray(0.9))
    ib.add('terrain', 0, -0.28, 0, 0.32, 0.26, 0.32, C('#8a5e3d'))
    ib.add('terrain', 0.25, -0.22, 0.02, 0.28, 0.24, 0.28, C('#7d5537'))
    ib.add('terrain', -0.04, -0.22, -0.26, 0.28, 0.24, 0.28, C('#7a5336'))
    ib.add('terrain', 0.05, -0.5, -0.05, 0.28, 0.28, 0.28, C('#7b7f84'))
    ib.add('terrain', -0.14, -0.52, 0.08, 0.2, 0.24, 0.2, C('#8e8b80'))
    // 迷你方块树
    ib.add('bark', 0.08, 0.34, 0.04, 0.09, 0.4, 0.09, C('#6a4a32'))
    ib.add('bush', 0.08, 0.64, 0.04, 0.32, 0.28, 0.32, gray(0.92))
    ib.add('bush', 0.08, 0.86, 0.04, 0.22, 0.2, 0.22, gray(1.0))
    const ig = new THREE.Group()
    ib.build(materials, cloudMat, ig)
    ig.scale.setScalar(spec.s * 1.9)
    ig.position.set(spec.x, spec.y, spec.z)
    sky.add(ig)
    islets.push({ group: ig, baseY: spec.y, phase: index * 2.3 })
  })

  // 7.5) 方块世界里慢慢飘的金色光点：像参考图里绕着浮空岛的光屑，只在首页远景出现。
  const moteMat = new THREE.MeshBasicMaterial({ color: '#ffe7ad', transparent: true, opacity: 0.82, fog: false, toneMapped: false, depthWrite: false })
  extraMats.push(moteMat)
  const motes: { mesh: THREE.Mesh; bx: number; by: number; bz: number; phase: number; amp: number; speed: number }[] = []
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2
    const r = 2.6 + rand() * 3.4
    const size = 0.032 + rand() * 0.042
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), moteMat)
    const bx = Math.cos(a) * r
    const by = 0.8 + rand() * 3.1
    const bz = Math.sin(a) * r * 0.8
    mesh.position.set(bx, by, bz)
    sky.add(mesh)
    motes.push({ mesh, bx, by, bz, phase: rand() * Math.PI * 2, amp: 0.12 + rand() * 0.2, speed: 0.35 + rand() * 0.45 })
  }

  // 8) 石灯笼发光窗、木杆园灯、小树和石头摆设
  const lanternGlow = meshes.lantern ?? null

  const lampGroup = new THREE.Group()
  lampGroup.position.copy(ctx.markerLamp)
  const lampBase = surfaceAt(ctx.markerLamp.x, ctx.markerLamp.z)
  lampGroup.position.y = lampBase
  const lb = new Builder()
  const wood = (v: number): THREE.Color => mixC('#4c3b2e', '#6e5641', v)
  lb.add('wood', 0, 0.09, 0, 0.32, 0.18, 0.32, C('#7c7a74'))
  for (let k = 0; k < 8; k++) {
    lb.add('wood', 0, 0.28 + k * 0.27, 0, 0.15 - k * 0.007, 0.28, 0.15 - k * 0.007, wood(hash(k, 1.2, 0.6)))
  }
  for (let k = 0; k < 3; k++) {
    lb.add('wood', 0.1 + k * 0.19, 2.48 - k * 0.02, 0, 0.22, 0.1, 0.1, wood(0.5 + k * 0.1))
  }
  lb.add('wood', 0.56, 2.36, 0, 0.24, 0.08, 0.22, C('#4a392c'))
  const lampMeshGroup = new THREE.Group()
  lb.build(materials, cloudMat, lampMeshGroup)
  lampGroup.add(lampMeshGroup)
  const bulbMat = ctx.lampBulbMat ?? new THREE.MeshStandardMaterial({ color: '#ffe6b8', emissive: new THREE.Color('#ffb257'), emissiveIntensity: 0.25, roughness: 0.4 })
  const bulb = new THREE.Mesh(paintWhite(new THREE.BoxGeometry(0.19, 0.2, 0.19).translate(0.56, 2.19, 0)), bulbMat)
  lampGroup.add(bulb)
  const lampLight = new THREE.PointLight(0xffb45a, 0, 11, 1.8)
  lampLight.position.set(0.56, 2.06, 0)
  lampGroup.add(lampLight)
  group.add(lampGroup)

  // 「小树和石头」摆设：方木小树和三块灰石，摆在院子右前方、池塘边上。
  const groveGroup = new THREE.Group()
  const gx = GROVE_SPOT.x
  const gz = GROVE_SPOT.z
  const gy = surfaceAt(gx, gz)
  groveGroup.position.set(gx, gy, gz)
  const gb = new Builder()
  const gbark = (v: number): THREE.Color => mixC('#5b4231', '#866545', v)
  for (let k = 0; k < 4; k++) gb.add('bark', 0, 0.16 + k * 0.36, 0, 0.2 - k * 0.03, 0.37, 0.2 - k * 0.03, gbark(hash(k, 0.3, 1.1)))
  for (const [dx, dz] of [
    [0.14, 0.05],
    [-0.14, 0.06],
    [0.02, -0.15],
  ] as [number, number][]) {
    gb.add('bark', dx, 0.07, dz, 0.12, 0.13, 0.12, gbark(0.3))
  }
  for (const [dx, dz, dy, sc] of [
    [-0.15, 0.04, 1.5, 0.54],
    [0.25, -0.04, 1.62, 0.48],
    [0.02, 0.06, 1.86, 0.42],
    [-0.04, -0.2, 1.36, 0.36],
    [0.12, 0.2, 1.38, 0.34],
  ] as [number, number, number, number][]) {
    gb.add('bush', dx, dy, dz, sc, sc * 0.92, sc, gray(0.64 + 0.24 * hash(dx, dy, dz)))
  }
  for (const [dx, dz, size, tone] of [
    [0.62, 0.3, 0.32, 0.95],
    [0.96, 0.02, 0.22, 0.8],
    [0.5, -0.32, 0.18, 1.0],
  ] as [number, number, number, number][]) {
    gb.add('stone', dx, size * 0.36, dz, size * 1.25, size * 0.72, size, mixC('#8d8d88', '#b9b6ac', tone * 0.5), 0, dx * 2, 0)
  }
  gb.build(materials, cloudMat, groveGroup)
  groveGroup.visible = false
  group.add(groveGroup)

  // 9) 可以养大的方块小树与方块野花
  const tree = createVoxelTree(materials, TREE_SPOT.x, surfaceAt(TREE_SPOT.x, TREE_SPOT.z), TREE_SPOT.z)
  group.add(tree.group)
  const natureSpots = ctx.natureSpots.map(([x, z]) => ({ x, y: surfaceAt(x, z), z }))
  const flourish = createVoxelFlourish(materials, natureSpots)
  group.add(flourish.group)


  // 10) 云海鲲鹏（方块版）：驮着小岛在云里游的方块鲲鹏——宽宽的蓝背托着岛，背上长出一圈和岛底
  // 同色的岩石与苔藓（把小岛和鲲鹏连在一起）；一对像翅膀的大翼、分叉的长尾、飘在身后的长须、
  // 头后与岛后的羽鳍，夜里亮起星点。和 3D 院子的鲲鹏同一套配色与动作节奏。
  const kunMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.02 })
  // 翼板在展翼时会被太阳正面照到，单独用更哑光一点的材质，免得浅色羽面发白。
  const kunWingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 })
  const kunGlowMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
  extraMats.push(kunMat, kunWingMat, kunGlowMat)
  const kDeep = C('#0d1f34')
  const kMid = C('#143050')
  const kLight = C('#3a6f8b')
  const kFlag = C('#1c4557')
  const kBelly = C('#9fb1ab')
  const kBellyShade = C('#5d7981')
  const kFinDeep = C('#091827')
  const kFinMid = C('#153149')
  const kFinTip = C('#3b7684')
  const kFinEdge = C('#8fb9b3')
  const kHornDark = C('#2c2b31')
  const kHornLight = C('#d9c690')
  const mixK = (c1: THREE.Color | string, c2: THREE.Color | string, t: number): THREE.Color => (typeof c1 === 'string' ? C(c1) : c1.clone()).lerp(typeof c2 === 'string' ? C(c2) : c2, clamp01(t))
  const kprof: [number, number, number, number][] = [
    // x, 半宽, 背顶 y, 腹底 y
    [17.2, 1.7, -2.9, -5.3],
    [16.0, 3.4, -2.0, -6.0],
    [14.2, 4.9, -1.4, -6.35],
    [12.0, 5.9, -1.0, -6.65],
    [9.2, 6.8, -0.95, -6.9],
    [6.0, 7.5, -1.1, -7.0],
    [2.2, 7.9, -1.2, -7.05],
    [-2.0, 7.85, -1.22, -7.0],
    [-5.5, 7.4, -1.28, -6.85],
    [-8.8, 6.4, -1.45, -6.5],
    [-11.5, 4.9, -1.95, -5.95],
    [-13.6, 3.4, -2.5, -5.25],
    [-15.0, 2.2, -3.0, -4.65],
    [-15.9, 1.4, -3.35, -4.25],
  ]
  const kAt = (x: number): [number, number, number] => {
    if (x >= kprof[0][0]) return [kprof[0][1], kprof[0][2], kprof[0][3]]
    for (let i = 0; i < kprof.length - 1; i++) {
      const [x0, w0, t0, b0] = kprof[i]
      const [x1, w1, t1, b1] = kprof[i + 1]
      if (x <= x0 && x >= x1) {
        const t = (x0 - x) / Math.max(1e-6, x0 - x1)
        return [w0 + t * (w1 - w0), t0 + t * (t1 - t0), b0 + t * (b1 - b0)]
      }
    }
    const last = kprof[kprof.length - 1]
    return [last[1], last[2], last[3]]
  }
  const kBackY = (x: number, z: number): number => {
    const [hw, yt, yb] = kAt(x)
    const yn = Math.min(1, Math.abs(z) / hw)
    return yt - 0.25 - yn * yn * (yt - yb) * 0.42
  }

  const vkunRoot = new THREE.Group()
  vkunRoot.name = 'VoxelKunpeng'
  vkunRoot.scale.setScalar(ctx.kunScale)
  group.add(vkunRoot)

  const kunGlowParts: THREE.BufferGeometry[] = []
  const kunGlowCol = (i: number): THREE.Color => C(i % 3 === 0 ? '#c4ecff' : i % 3 === 1 ? '#e6f8ff' : '#d6fff4')

  {
    const parts: THREE.BufferGeometry[] = []
    for (let i = 0; i < kprof.length; i++) {
      const [x, hw, yt, yb] = kprof[i]
      const previousX = kprof[i - 1]?.[0]
      const nextX = kprof[i + 1]?.[0]
      // 截面间距不等，统一在采样点的中点交接。两边各延伸 0.01，避免浮点舍入露出云底。
      const front = previousX === undefined ? x + 0.62 : (previousX + x) / 2 + 0.01
      const back = nextX === undefined ? x - 0.275 : (x + nextX) / 2 - 0.01
      const center = (front + back) / 2
      const len = front - back
      const hh = yt - yb
      const n = hash(x * 1.3, 2.1, 0.4)
      // 三层叠出圆润的方块横截面：深蓝背、饱和蓝侧、奶白肚皮
      parts.push(boxGeo(len, hh * 0.34, hw * 1.5, center, yt - hh * 0.17, 0, mixK('#14304f', kDeep, 0.3 + 0.5 * n)))
      parts.push(boxGeo(len, hh * 0.44, hw * 2.04, center, yt - hh * 0.56, 0, mixK(kMid, kFlag, n)))
      parts.push(boxGeo(len, hh * 0.27, hw * 1.56, center, yb + hh * 0.135, 0, mixK(kBellyShade, kBelly, 0.35 + 0.5 * n)))
      // 背脊一条浅蓝高光
      parts.push(boxGeo(len, 0.09, hw * 0.92, center, yt + 0.02, 0, mixK('#3a6f8b', '#5b8fa8', n)))
      // 肩侧一块浅色高光阶，让侧面不是一整条平色
      parts.push(boxGeo(len * 0.62, 0.12, hw * 2.1, center + 0.1, yt - hh * 0.4, 0, mixK(kMid, kLight, 0.55)))
      // 肚皮褶线
      if (i > 1 && i < kprof.length - 2) {
        parts.push(boxGeo(len, 0.08, 0.12, center, yb + hh * 0.135, hw * 0.78, C('#7d9694')))
        parts.push(boxGeo(len, 0.08, 0.12, center, yb + hh * 0.135, -hw * 0.78, C('#7d9694')))
      }
    }
    // 眼睛、高光、腮红、微笑嘴线与鼻孔
    const eyeX = 13.3
    const [ehw, eyt, eyb] = kAt(eyeX)
    const eyeY = eyt - (eyt - eyb) * 0.36
    for (const side of [1, -1]) {
      parts.push(boxGeo(0.54, 0.5, 0.16, eyeX, eyeY, side * (ehw * 1.02 + 0.06), C('#070d14')))
      parts.push(boxGeo(0.22, 0.26, 0.1, eyeX + 0.04, eyeY, side * (ehw * 1.02 + 0.12), C('#ffc96a')))
      parts.push(boxGeo(0.08, 0.2, 0.1, eyeX + 0.04, eyeY, side * (ehw * 1.02 + 0.15), C('#0a0f15')))
      parts.push(boxGeo(0.16, 0.16, 0.1, eyeX + 0.1, eyeY + 0.12, side * (ehw * 1.02 + 0.12), C('#ffffff')))
      parts.push(boxGeo(0.08, 0.08, 0.1, eyeX - 0.08, eyeY - 0.1, side * (ehw * 1.02 + 0.12), C('#ffffff')))
      parts.push(boxGeo(0.2, 0.12, 0.1, eyeX - 0.1, eyeY - 0.42, side * (ehw * 1.02 + 0.1), C('#5b8a86')))
      const mouthPts = [
        [17.15, -4.55, 0.55],
        [16.2, -4.78, 0.95],
        [15.0, -4.86, 1.0],
        [13.8, -4.74, 0.98],
        [12.8, -4.5, 0.96],
      ]
      for (const [mx, my, mf] of mouthPts) {
        const [mw] = kAt(mx)
        parts.push(boxGeo(1.07, 0.13, 0.16, mx, my, side * (mw * 1.02 * mf + 0.05), C('#06111c')))
      }
    }
    for (const side of [1, -1]) {
      parts.push(boxGeo(0.34, 0.08, 0.22, 16.35, kAt(16.35)[1] + 0.03, side * 0.85, C('#1d3252')))
    }
    // 身侧鳞片：两排错落的小方块，比底色略亮或略暗，让大块的鱼身不那么平；眼后三道鳃线。
    for (let i = 0; i < 23; i++) {
      const sx = 13.4 - i * 1.32
      if (sx < -15.4) break
      const [hw, yt, yb] = kAt(sx)
      const hh = yt - yb
      for (const side of [1, -1]) {
        for (let row = 0; row < 2; row++) {
          const yy = yt - hh * (0.4 + row * 0.27 + (i % 2) * 0.07)
          const zz = hw * 1.02 + 0.03
          const n = hash(sx, row * 1.7, side * 2.3)
          const col = row === 0 ? mixK(kMid, kLight, 0.22 + 0.34 * n) : mixK(kMid, kDeep, 0.28 + 0.3 * n)
          parts.push(boxGeo(0.44, 0.3, 0.1, sx + (row % 2) * 0.42, yy, side * zz, col))
        }
      }
    }
    for (const side of [1, -1]) {
      for (let g = 0; g < 3; g++) {
        const gx = 11.6 + g * 0.52
        const [hw, yt, yb] = kAt(gx)
        const hh = yt - yb
        parts.push(boxGeo(0.16, hh * 0.3, 0.1, gx, yt - hh * 0.42, side * (hw * 1.02 + 0.03), C('#0a1a2b')))
      }
    }
    // 腹鳍一对
    for (const side of [1, -1]) {
      parts.push(boxGeo(1.8, 0.16, 1.1, -3.4, -6.15, side * 5.9, kFinMid, 0, side * 0.3, 0))
      parts.push(boxGeo(1.1, 0.14, 0.8, -4.7, -6.45, side * 7.3, mixK(kFinMid, kFinTip, 0.5), 0, side * 0.42, 0))
    }
    vkunRoot.add(merge(parts, kunMat, false, false) as THREE.Mesh)
  }

  // 长须：嘴角两对用一串小方块接出来的飘须
  const sampleCurve = (ctrl: [number, number, number][], count: number): [number, number, number][] => {
    const out: [number, number, number][] = []
    const n = ctrl.length
    for (let i = 0; i < count; i++) {
      const u = (i / (count - 1)) * (n - 1)
      const k = Math.min(n - 2, Math.floor(u))
      const t = u - k
      const p0 = ctrl[Math.max(0, k - 1)]
      const p1 = ctrl[k]
      const p2 = ctrl[k + 1]
      const p3 = ctrl[Math.min(n - 1, k + 2)]
      const cr = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)
      out.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1]), cr(p0[2], p1[2], p2[2], p3[2])])
    }
    return out
  }
  {
    const parts: THREE.BufferGeometry[] = []
    const longCtrl: [number, number, number][] = [
      [11.9, -4.35, 6.3], [11.3, -3.9, 7.6], [9.9, -3.4, 8.8], [7.5, -2.85, 9.6], [4.4, -2.35, 10.1],
      [0.6, -1.95, 10.3], [-3.4, -1.7, 10.2], [-7.4, -1.6, 9.8], [-10.8, -1.75, 9.2], [-13.4, -2.1, 8.4],
    ]
    const shortCtrl: [number, number, number][] = [
      [13.3, -5.1, 4.9], [12.5, -5.35, 6.6], [10.9, -5.55, 7.7], [8.7, -5.75, 8.4], [6.0, -5.95, 8.8],
      [3.0, -6.15, 8.9], [0.0, -6.3, 8.6],
    ]
    for (const side of [1, -1]) {
      for (const [ctrl, thick, count] of [[longCtrl, 0.3, 26], [shortCtrl, 0.24, 17]] as [typeof longCtrl, number, number][]) {
        const pts = sampleCurve(ctrl, count)
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, ay, az] = pts[i]
          const [bx, by, bz] = pts[i + 1]
          const u = i / (pts.length - 1)
          const s = thick * (1 - 0.68 * u) + 0.07
          const col = mixK(kFinMid, kFinTip, Math.min(1, u * 1.35))
          const dx = bx - ax
          const dz = side * (bz - az)
          const segLen = Math.hypot(dx, dz)
          // 一小段沿着曲线方向的细方块，首尾相接
          parts.push(boxGeo(segLen + s * 0.65, s * (1 - 0.1 * Math.abs(by - ay) / Math.max(0.2, segLen)), s * 1.15, (ax + bx) * 0.5, (ay + by) * 0.5, side * (az + bz) * 0.5, col, 0, Math.atan2(-dz, dx), 0))
        }
      }
    }
    vkunRoot.add(merge(parts, kunMat, false, false) as THREE.Mesh)
  }

  // 头后的羽冠与脖子上的小脊鳍
  {
    const parts: THREE.BufferGeometry[] = []
    for (const side of [1, -1]) {
      // 三片首尾相叠的羽板，沿「后掠 + 外张」的方向连成一片羽冠
      const crest: [number, number, number, number, number, number][] = [
        [10.9, -1.5, 3.3, 2.8, 1.15, 0.0],
        [9.5, -0.95, 4.6, 2.4, 0.92, 0.45],
        [8.2, -0.4, 5.1, 1.9, 0.66, 0.85],
      ]
      crest.forEach(([cx, cy, cz, len, h, k], i) => {
        const col = mixK(kFinDeep, kFinTip, k)
        parts.push(boxGeo(len, h, 0.26, cx, cy, side * cz, col, 0, side * 0.46, 0.5 - i * 0.03))
      })
    }
    // 一对向后上方分叉的龙角：一串渐细、渐亮的方块
    for (const side of [1, -1]) {
      const horn: [number, number, number, number, number][] = [
        [14.2, 1.9, 1.15, 0.42, 0.42],
        [13.8, 2.25, 0.95, 0.36, 0.36],
        [13.2, 2.7, 1.0, 0.32, 0.32],
        [12.4, 3.15, 1.05, 0.28, 0.28],
        [11.4, 3.5, 1.1, 0.25, 0.25],
        [10.3, 3.8, 1.15, 0.22, 0.22],
        [9.2, 4.0, 1.2, 0.18, 0.18],
        [8.3, 4.15, 1.25, 0.14, 0.14],
      ]
      horn.forEach(([hx, hy, hz, hs, hh2], i) => {
        const col = mixK(kHornDark, kHornLight, Math.min(1, i / 6))
        parts.push(boxGeo(hs * 1.2, hs, hs, hx, kAt(hx)[1] + hz, side * hy, col, 0, side * 0.25, 0.35))
      })
      // 两根小分叉
      for (const [tx, ty, tz, ts] of [[12.2, 3.5, 1.75, 0.22], [10.7, 4.05, 1.78, 0.2], [10.1, 4.45, 1.86, 0.17], [9.0, 4.85, 1.95, 0.15]] as [number, number, number, number][]) {
        parts.push(boxGeo(ts * 1.3, ts, ts, tx, kAt(tx)[1] + tz, side * ty, mixK(kHornLight, C('#f0e2b4'), 0.4), 0, side * 0.3, 0.5))
      }
    }
    const neck: [number, number][] = [[9.4, 0.85], [10.25, 1.1], [11.05, 0.95]]
    for (const [bx, bh] of neck) {
      const top = kAt(bx)[1]
      parts.push(boxGeo(0.55, bh, 0.16, bx - 0.2, top + bh * 0.42, 0, mixK(kFinDeep, kFinMid, 0.4), 0, 0, 0.36))
      parts.push(boxGeo(0.3, bh * 0.5, 0.14, bx - 0.15, top + bh * 0.94, 0, kFinTip, 0, 0, 0.42))
    }
    vkunRoot.add(merge(parts, kunMat, false, false) as THREE.Mesh)
  }

  // 岛后的羽状背帆：一排往后斜的方块羽片
  {
    const parts: THREE.BufferGeometry[] = []
    const sailBlades: [number, number][] = [[-8.2, 1.6], [-9.1, 2.3], [-10.0, 2.9], [-10.9, 2.7], [-11.8, 2.1], [-12.7, 1.4]]
    sailBlades.forEach(([bx, bh], i) => {
      const top = kAt(bx)[1]
      const col = mixK(kFinDeep, kFinMid, 0.35)
      parts.push(boxGeo(1.0, bh * 0.52, 0.18, bx - 0.35, top - 0.1 + bh * 0.26, 0, col, 0, 0, 0.34))
      parts.push(boxGeo(0.62, bh * 0.42, 0.16, bx - 0.92, top - 0.05 + bh * 0.72, 0, mixK(kFinMid, kFinTip, 0.45), 0, 0, 0.42))
      parts.push(boxGeo(0.3, bh * 0.2, 0.14, bx - 1.28, top + bh * 0.98, 0, kFinTip, 0, 0, 0.5))
      void i
    })
    vkunRoot.add(merge(parts, kunMat, false, false) as THREE.Mesh)
  }

  // 一对大翼：阶梯状的方块翼板从肩侧向后上方扫出去，翼尖翘起
  const vkunWingR = new THREE.Group()
  const vkunWingL = new THREE.Group()
  for (const [wing, side] of [[vkunWingR, 1], [vkunWingL, -1]] as [THREE.Group, number][]) {
    wing.position.set(6.6, -4.7, side * 5.6)
    const parts: THREE.BufferGeometry[] = []
    const glow: THREE.BufferGeometry[] = []
    const steps: [number, number, number, number, number, number][] = [
      // x, y, z(外扩距离), 长, 宽(弦), 颜色混合(0 深→1 亮)
      [-0.5, -0.42, 1.6, 5.6, 3.5, 0.0],
      [-2.0, -0.68, 3.7, 5.0, 3.3, 0.2],
      [-3.4, -0.8, 5.7, 4.4, 3.1, 0.42],
      [-4.7, -0.62, 7.6, 3.7, 2.7, 0.62],
      [-5.8, -0.2, 9.3, 3.0, 2.3, 0.78],
      [-6.7, 0.42, 10.8, 2.3, 1.8, 0.92],
      [-7.3, 1.05, 12.0, 1.6, 1.3, 1.0],
    ]
    steps.forEach(([sx, sy, sz, len, chord, k], i) => {
      // 墨蓝到深青的哑光羽面（和 3D 的 KunFin 一样压深，翼尖只提一点青玉色）
      const col = k <= 0.5 ? mixK(kFinDeep, kFinMid, k * 2) : mixK(kFinMid, mixK(kFinMid, kFinTip, 0.6), (k - 0.5) * 1.7)
      const thin = 0.44 - i * 0.032
      parts.push(boxGeo(len, thin, chord, sx, sy, side * sz, col))
      // 前缘一条浅色高光，翼臂上再压一条古铜金细边
      parts.push(boxGeo(len * 0.92, thin * 0.42, 0.2, sx + 0.15, sy + thin * 0.52, side * (sz - chord * 0.34), mixK(col, kFinEdge, 0.32)))
      parts.push(boxGeo(len * 0.82, thin * 0.24, 0.14, sx + 0.2, sy + thin * 0.64, side * (sz - chord * 0.46), mixK('#5a4b30', kHornLight, 0.24 + k * 0.22)))
      // 后缘一片羽尖阶，再往外拖一小片更亮的飞羽尖
      if (i < steps.length - 1) {
        parts.push(boxGeo(len * 0.55, thin * 0.8, chord * 0.34, sx - len * 0.62, sy - 0.05, side * (sz + chord * 0.36), mixK(col, kFinTip, 0.24)))
        parts.push(boxGeo(len * 0.3, thin * 0.55, chord * 0.24, sx - len * 0.96, sy - 0.14, side * (sz + chord * 0.5), mixK(col, kFinTip, 0.46)))
        // 台阶之间的立板：把相邻两块翼板连起来，翼面是连续的阶梯而不是散开的薄片
        const [nx, ny, nz, nlen, nchord] = steps[i + 1]
        const dy = Math.max(0.3, Math.abs(ny - sy) + 0.34)
        parts.push(boxGeo(nlen * 0.9, dy, chord * 0.42, (sx + nx) * 0.5, (sy + ny) * 0.5, side * (nz - nchord * 0.3), mixK(col, kFinMid, 0.25)))
      }
      // 翼缘的星光
      glow.push(boxGeo(0.16, 0.1, 0.16, sx + len * 0.34, sy + thin * 0.55, side * (sz - chord * 0.36), kunGlowCol(i)))
    })
    wing.add(merge(parts, kunWingMat, false, false) as THREE.Mesh)
    wing.add(merge(glow, kunGlowMat, false, false) as THREE.Mesh)
    vkunRoot.add(wing)
  }

  // 分叉的长尾：尾柄 + 两片舒展的尾鳍 + 尾柄上的小背鳍
  const vkunTail = new THREE.Group()
  vkunTail.position.set(-15.2, -3.8, 0)
  {
    const parts: THREE.BufferGeometry[] = []
    const glow: THREE.BufferGeometry[] = []
    parts.push(boxGeo(1.5, 1.35, 2.5, -0.45, 0.0, 0, kDeep))
    parts.push(boxGeo(1.15, 1.05, 1.9, -1.4, 0.02, 0, kMid))
    parts.push(boxGeo(0.9, 0.82, 1.3, -2.2, 0.04, 0, kFinMid))
    // 尾柄上的小背鳍
    parts.push(boxGeo(0.95, 0.9, 0.16, -0.8, 0.95, 0, kFinDeep, 0, 0, 0.34))
    parts.push(boxGeo(0.52, 0.6, 0.14, -1.25, 1.52, 0, mixK(kFinMid, kFinTip, 0.4), 0, 0, 0.42))
    const lobe: [number, number, number, number, number, number][] = [
      [-2.6, 0.08, 1.2, 3.4, 2.4, 0.0],
      [-4.0, 0.24, 3.2, 2.9, 2.2, 0.28],
      [-5.3, 0.52, 5.0, 2.3, 1.9, 0.52],
      [-6.4, 0.95, 6.5, 1.7, 1.5, 0.76],
      [-7.2, 1.5, 7.6, 1.1, 1.0, 0.95],
    ]
    for (const side of [1, -1]) {
      lobe.forEach(([sx, sy, sz, len, chord, k], i) => {
        const col = k <= 0.5 ? mixK(kFinDeep, kFinMid, k * 2) : mixK(kFinMid, kFinTip, (k - 0.5) * 2)
        const thin = 0.34 - i * 0.03
        parts.push(boxGeo(len, thin, chord, sx, sy, side * sz, col))
        parts.push(boxGeo(len * 0.5, thin * 0.8, chord * 0.34, sx - len * 0.6, sy - 0.05, side * (sz + chord * 0.36), mixK(col, kFinTip, 0.3)))
        if (i < lobe.length - 1) {
          const [nx, ny, nz, nlen, nchord] = lobe[i + 1]
          parts.push(boxGeo(nlen * 0.9, Math.max(0.26, Math.abs(ny - sy) + 0.3), chord * 0.4, (sx + nx) * 0.5, (sy + ny) * 0.5, side * (nz - nchord * 0.3), mixK(col, kFinMid, 0.25)))
        }
        if (i % 2 === 1) glow.push(boxGeo(0.15, 0.1, 0.15, sx + len * 0.3, sy + 0.18, side * (sz - chord * 0.3), kunGlowCol(i + side)))
      })
    }
    vkunTail.add(merge(parts, kunMat, false, false) as THREE.Mesh)
    vkunTail.add(merge(glow, kunGlowMat, false, false) as THREE.Mesh)
    vkunRoot.add(vkunTail)
  }

  // 夜里的星点：两侧与背上的小方块
  {
    const glowSideX = [15.4, 14.4, 13.5, 12.4, 11.2, 10.0, 8.8, 7.5, 6.2, 4.9, 3.6, 2.2, 0.8, -0.6, -2.1, -3.6, -5.2, -6.8, -8.4, -10.0, -11.5]
    glowSideX.forEach((x, i) => {
      const [hw, yt, yb] = kAt(x)
      const y = yt - (yt - yb) * (0.38 + 0.2 * hash(x, i, 1.7))
      const col = kunGlowCol(i)
      kunGlowParts.push(boxGeo(0.16, 0.16, 0.1, x, y, hw * 1.02 * 1.05, col))
      if (i % 2 === 1) {
        kunGlowParts.push(boxGeo(0.14, 0.14, 0.1, x - 0.3, y - 0.5, -hw * 1.02 * 1.05, col))
      }
      if (i % 3 === 0) {
        kunGlowParts.push(boxGeo(0.16, 0.1, 0.16, x, yt + 0.08, (hash(x, i, 4.4) - 0.5) * hw * 0.7, col))
      }
    })
    // 额头云纹
    for (const [fx, fz, fs] of [[15.6, 0, 0.2], [15.1, 0.45, 0.16], [15.1, -0.45, 0.16], [14.5, 0, 0.16], [14.2, 0.8, 0.13], [14.2, -0.8, 0.13]] as [number, number, number][]) {
      const top = kAt(fx)[1]
      kunGlowParts.push(boxGeo(0.18, 0.1, fs, fx, top + 0.06, fz, C('#e9fbff')))
    }
    vkunRoot.add(merge(kunGlowParts, kunGlowMat, false, false) as THREE.Mesh)
  }

  // 背上的岩甲与苔藓：和小岛底岩同色的方块围着岛根铺一圈，再从肩上、尾根冒出几块大岩石，
  // 几根老树根从岛沿垂下来搭在背上——小岛和鲲鹏在这个世界里也是连成一体的。
  {
    const rb = new Builder()
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * Math.PI * 2 + hash(i, 1.3, 2.1) * 0.06
      const rr = 5.9 + hash(i, 4.1, 0.7) * 1.7
      const x = Math.cos(a) * rr * 1.08
      const z = Math.sin(a) * rr
      const [hw] = kAt(x)
      if (Math.abs(z) > hw * 0.96) continue
      const y = kBackY(x, z) + 0.12
      const size = 0.56 + hash(i, 7.3, 1.9) * 0.5
      const rock = hash(i, 3.3, 4.4) < 0.62
      const col = rock
        ? mixK('#8a7f70', '#69645c', hash(i, 1.1, 2.2))
        : mixK('#4f7d41', '#79a24f', hash(i, 2.7, 3.1))
      rb.add(rock ? 'terrain' : 'grass', x, y + size * 0.15, z, size * 1.25, size * 0.72, size, col, 0, a + hash(i, 5.5, 1.2), 0)
    }
    const outcrops: [number, number, number][] = [
      [8.7, -2.3, 1.1], [9.0, 2.0, 1.0], [-9.1, -1.5, 1.1], [-8.7, 2.1, 1.0],
      [6.5, -5.4, 0.9], [6.2, 5.5, 0.9], [-5.6, -5.8, 0.95], [-5.9, 5.6, 0.9],
    ]
    outcrops.forEach(([ox, oz, os], i) => {
      const [hw] = kAt(ox)
      const zc = Math.max(-hw * 0.94, Math.min(hw * 0.94, oz))
      const y = kBackY(ox, zc)
      rb.add('terrain', ox, y + os * 0.28, zc, os * 1.4, os * 1.1, os * 1.05, mixK('#8a7f70', '#5f5a52', hash(i, 2.2, 1.1)), 0, i * 0.7, 0)
      rb.add('terrain', ox - 0.2, y + os * 0.95, zc, os * 0.75, os * 0.55, os * 0.7, mixK('#978c7c', '#6b665d', hash(i, 3.1, 2.2)), 0, i * 1.1, 0)
    })
    // 苔垫
    const mossSpots: [number, number, number][] = [
      [7.9, -3.1, 0.85], [8.2, 3.0, 0.8], [12.6, 0.9, 0.7], [6.4, -4.8, 0.6], [6.2, 4.8, 0.6],
      [-9.3, 1.6, 0.75], [-10.5, -1.3, 0.6], [10.7, -0.6, 0.5], [14.1, -1.2, 0.45],
    ]
    mossSpots.forEach(([mx, mz, ms], i) => {
      const [hw] = kAt(mx)
      const zc = Math.max(-hw * 0.94, Math.min(hw * 0.94, mz))
      const y = kBackY(mx, zc)
      rb.add('grass', mx, y + 0.16, zc, ms * 1.3, 0.34, ms, mixK('#5b8c47', '#86b05a', hash(i, 1.6, 2.3)), 0, i * 0.5, 0)
      if (i % 2 === 0) rb.add('bush', mx + 0.3, y + 0.42, zc + 0.2, ms * 0.55, 0.3, ms * 0.55, gray(0.78), 0, i, 0)
    })
    // 岛沿垂下来的方块树根
    for (let i = 0; i < 9; i++) {
      const a = i * 0.698 + 0.3
      const r0 = 5.9
      const x0 = Math.cos(a) * r0
      const z0 = Math.sin(a) * r0
      const steps = 4
      for (let k = 0; k < steps; k++) {
        const t = k / (steps - 1)
        const rr = r0 + t * 1.3
        const bx = Math.cos(a) * rr * 1.08
        const bz = Math.sin(a) * rr
        const [hw] = kAt(bx)
        if (Math.abs(bz) > hw * 0.96) break
        const by = kBackY(bx, bz) + 0.35 - t * 0.1
        rb.add('bark', bx, by, bz, 0.26 - k * 0.04, 0.26, 0.26 - k * 0.04, mixK('#42301f', '#77573d', hash(i, k, 2.5)))
      }
    }
    // 跟岛而不是鱼身缩放，保留岛沿树根和草地的接缝。
    const collar = new THREE.Group()
    collar.name = 'VoxelIslandCollar'
    collar.scale.setScalar(ctx.kunScale)
    group.add(collar)
    rb.build(materials, cloudMat, collar)
  }

  return {
    group,
    kunRoot: vkunRoot,
    teaDeck,
    sky,
    lanternGlow,
    lampGroup,
    lampLight,
    groveGroup,
    flowersMesh: meshes.flowers ?? null,
    waterMesh: meshes.water ?? null,
    pads,
    lotus,
    tree,
    flourish,
    tintClouds(night: number, glow: THREE.Color, overcast: number): void {
      cloudMat.color.copy(whiteCloud).lerp(glow, clamp01(night * 0.62))
      cloudMat.emissive.copy(warmCloud).lerp(coolCloud, clamp01(night))
      cloudMat.emissiveIntensity = Math.max(0.1, 0.42 - night * 0.3 - overcast * 0.12)
      moteMat.opacity = 0.55 + night * 0.35
    },
    update(dt: number, time: number, wind: number, fry: number, koiBoost: number, night: number, cruise: KunCruise): void {
      // 云在两侧慢慢来回飘，不会飘到院子正中挡住小屋
      for (const cloud of clouds) {
        cloud.group.position.x = cloud.baseX + Math.sin(time * 0.16 * (0.6 + wind * 0.4) * cloud.speed * 10 + cloud.phase) * 1.15
        cloud.group.position.y = cloud.baseY + Math.sin(time * 0.35 + cloud.phase) * 0.08
      }
      for (const mote of motes) {
        mote.mesh.position.set(
          mote.bx + Math.sin(time * 0.24 + mote.phase) * 0.32,
          mote.by + Math.sin(time * mote.speed + mote.phase) * mote.amp,
          mote.bz + Math.cos(time * 0.21 + mote.phase * 0.7) * 0.26,
        )
        mote.mesh.rotation.y = time * 0.4 + mote.phase
        mote.mesh.visible = Math.sin(time * 0.9 + mote.phase) > -0.5
      }
      // 小浮岛轻轻上下浮动
      for (const islet of islets) {
        islet.group.position.y = islet.baseY + Math.sin(time * 0.55 + islet.phase) * 0.07
        islet.group.rotation.y = Math.sin(time * 0.18 + islet.phase) * 0.06
      }
      // 方块翼的局部坐标与 GLB 镜像，沿用同一划翼与尾摆节奏。
      const fold = 1 - cruise.wingOpen
      const flap = fold * 0.62 - cruise.wingOpen * 0.68
      vkunWingR.rotation.set(flap - cruise.rightStroke, -cruise.sweep, 0)
      vkunWingL.rotation.set(-flap + cruise.leftStroke, cruise.sweep, 0)
      vkunTail.rotation.set(cruise.tailRoll, cruise.tailYaw, fold * 0.3 + cruise.tailPitch)
      kunGlowMat.opacity = clamp01((night - 0.2) / 0.6) * 0.92
      // 方块锦鲤：绕池慢游、时快时慢，尾巴左右摆，转弯时身子微微侧倾；池底跟着一团软影。
      const boost = 1 + koiBoost * 1.7
      for (const [index, fish] of fishList.entries()) {
        if (fish.extra) {
          const show = index - 2 < fry
          fish.group.visible = show
          fish.shadow.visible = show
        }
        if (!fish.group.visible) continue
        const wobA = 0.26 * Math.sin(time * 0.23 + fish.phase * 1.7) + 0.1 * Math.sin(time * 0.61 + fish.phase)
        const a = fish.phase + time * fish.speed * boost + wobA
        const da = fish.speed * boost + 0.26 * 0.23 * Math.cos(time * 0.23 + fish.phase * 1.7) + 0.1 * 0.61 * Math.cos(time * 0.61 + fish.phase)
        const x = pond.x + Math.cos(a) * fish.radius + Math.sin(a * 2.3 + fish.phase) * fish.drift
        const z = pond.z + Math.sin(a) * fish.radius * 0.78 - Math.cos(a * 2.1 + fish.phase * 0.7) * fish.drift * 0.6
        const gx = (-Math.sin(a) * fish.radius + Math.cos(a * 2.3 + fish.phase) * fish.drift * 2.3) * da
        const gz = (Math.cos(a) * fish.radius * 0.78 + Math.sin(a * 2.1 + fish.phase * 0.7) * fish.drift * 0.6 * 2.1) * da
        const y = pond.y - fish.depth + Math.sin(time * 1.4 + fish.phase) * fish.wobble
        const vy = Math.cos(time * 1.4 + fish.phase) * fish.wobble * 1.4
        const yaw = Math.atan2(-gz, gx)
        let dy = yaw - (fish.yaw ?? yaw)
        while (dy > Math.PI) dy -= Math.PI * 2
        while (dy < -Math.PI) dy += Math.PI * 2
        const yawNow = (fish.yaw ?? yaw) + dy * (1 - Math.exp(-dt * 7))
        fish.yaw = yawNow
        const rollGoal = Math.min(0.4, Math.max(-0.4, (dy / Math.max(1e-4, dt)) * 0.7))
        fish.roll = (fish.roll ?? 0) + (rollGoal - (fish.roll ?? 0)) * (1 - Math.exp(-dt * 4.5))
        const pitch = Math.min(0.12, Math.max(-0.12, vy * 1.6))
        fish.group.position.set(x, y, z)
        fish.group.rotation.set(fish.roll, yawNow, pitch, 'YZX')
        fish.tail.rotation.y = Math.sin(time * 7.5 * fish.wag * (0.7 + boost * 0.3) + fish.phase) * 0.55
        fish.shadow.position.set(x, pond.y - 0.125, z)
        fish.shadow.rotation.y = yawNow
        fish.shadow.visible = true
      }
    },
    dispose(): void {
      tree.dispose()
      flourish.dispose()
      const geos = new Set<THREE.BufferGeometry>()
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (mesh.isMesh) geos.add(mesh.geometry)
      })
      for (const g of geos) g.dispose()
      for (const m of extraMats) m.dispose()
    },
  }
}
