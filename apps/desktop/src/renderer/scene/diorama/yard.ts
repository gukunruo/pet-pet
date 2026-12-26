// 院子里可以点一点的东西：会长大的小树、能开关的房门、信箱上的未读小红点。
//
// 小树和房门都是在这个文件里现搭的：小树用岛上的材质（树皮、灌木）画逐顶点颜色，
// 所以它跟着季节换色、下雪时枝头积雪、风里会摆；房门是一块挂在门框上的木板，绕铰链转开。
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { DioramaMaterials } from './materials'

// ── 小工具 ────────────────────────────────────────────────────────────────────

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v))
}

function smoothstep(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** 给几何体刷上逐顶点颜色（可以是常数或函数）。 */
function paint(geometry: THREE.BufferGeometry, color: THREE.Color | ((x: number, y: number, z: number) => THREE.Color)): THREE.BufferGeometry {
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

function hash(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return s - Math.floor(s)
}

// ── 小树 ──────────────────────────────────────────────────────────────────────

export interface TreeHandle {
  group: THREE.Group
  /** 树冠中心的世界坐标：用来对准镜头、落小光点。 */
  anchor: THREE.Vector3
  /** 树冠与树干的半径（世界单位），用作点击热区与镜头距离。 */
  radius: number
  height: number
  stage: number
  setGrowth(growth: number): void
  shake(power?: number): void
  update(dtMs: number, time: number, wind: number): void
  dispose(): void
}

const TREE_BARK_DARK = new THREE.Color('#5a4434')
const TREE_BARK_LIGHT = new THREE.Color('#7c6047')

export function createTree(materials: DioramaMaterials, x: number, groundY: number, z: number): TreeHandle {
  const group = new THREE.Group()
  group.name = 'YardTree'
  group.position.set(x, groundY, z)
  const soil = new THREE.MeshStandardMaterial({ color: '#6f5a44', roughness: 1 })
  const blossom = new THREE.MeshStandardMaterial({ color: '#f8bfd0', roughness: 0.55, emissive: new THREE.Color('#f39aae'), emissiveIntensity: 0.07 })
  const fruitRed = new THREE.MeshStandardMaterial({ color: '#e25c3c', roughness: 0.42, emissive: new THREE.Color('#b8381c'), emissiveIntensity: 0.05 })
  const fruitGold = new THREE.MeshStandardMaterial({ color: '#f0a13e', roughness: 0.45, emissive: new THREE.Color('#c9721c'), emissiveIntensity: 0.05 })
  const disposables: { dispose(): void }[] = [soil, blossom, fruitRed, fruitGold]

  // 树根旁的一小圈松土：从树苗起就一直在。
  const moundGeo = new THREE.CylinderGeometry(0.17, 0.26, 0.045, 20)
  disposables.push(moundGeo)
  const mound = new THREE.Mesh(moundGeo, soil)
  mound.position.y = 0.008
  mound.receiveShadow = true
  group.add(mound)

  const tree = new THREE.Group()
  group.add(tree)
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

  const rebuild = (growth: number): void => {
    clear()
    const t = clamp01(growth / 100)
    stage = t < 0.25 ? 0 : t < 0.55 ? 1 : t < 0.85 ? 2 : 3
    height = 0.62 + 1.95 * smoothstep(0, 0.95, t)
    const trunkR = 0.05 + 0.17 * Math.pow(t, 0.9)
    // 小树（阶段 1）的树冠收小一点，看着更年轻；长到茂盛以后才撑开。
    const canopyR = (0.34 + 0.72 * Math.pow(t, 0.82)) * (stage === 1 ? 0.88 : 1)
    radius = Math.max(0.55, canopyR * 1.05 + 0.25)
    // 年轻的叶子更嫩：在季节色上偏黄绿、亮一点，跟后面深一点的茂盛树冠区分开。
    const leafTint = (v: number): THREE.Color =>
      stage === 1 ? new THREE.Color(v * 1.06, v * 1.15, v * 0.84) : stage === 2 ? new THREE.Color(v * 1.01, v * 1.03, v * 0.97) : new THREE.Color(v, v, v)

    const barkColor = (vx: number, vy: number, vz: number): THREE.Color => {
      // 纵向木纹：绕树一圈有深浅条纹，沿高度方向变化很慢；越往上颜色越浅一点。
      const angle = Math.atan2(vz, vx)
      const streak = 0.5 + 0.5 * Math.sin(angle * 7 + hash(Math.round(vx * 9), Math.round(vz * 9), 1.7) * 4 + vy * 0.55)
      const fine = hash(Math.round(vx * 12), Math.round(vy * 2.4), Math.round(vz * 12))
      const lift = vy / Math.max(0.3, height)
      const shade = 0.8 + 0.16 * streak + 0.1 * fine + 0.09 * lift
      return TREE_BARK_DARK.clone().lerp(TREE_BARK_LIGHT, clamp01(streak * 0.65 + lift * 0.3)).multiplyScalar(shade)
    }

    // 树干：下粗上细，越往上颜色越浅一点。
    const trunkGeo = paint(new THREE.CylinderGeometry(trunkR * 0.72, trunkR * 1.3, height, 10, 6).translate(0, height / 2, 0), barkColor)
    const trunk = new THREE.Mesh(trunkGeo, materials.bark)
    trunk.castShadow = true
    trunk.receiveShadow = true
    tree.add(trunk)
    // 树根：贴地的一圈根颈，让树干不是直直插进土里。
    const flareH = height * 0.12 + 0.04
    const flareGeo = paint(new THREE.CylinderGeometry(trunkR * 1.02, trunkR * 1.85, flareH, 10, 2).translate(0, flareH / 2, 0), barkColor)
    const flare = new THREE.Mesh(flareGeo, materials.bark)
    flare.castShadow = true
    flare.receiveShadow = true
    tree.add(flare)

    // 大一点的树有两根伸出来的枝，斜着探进树冠里。
    if (stage >= 2) {
      for (const side of [-1, 1]) {
        const len = canopyR * 0.72
        const branchGeo = paint(new THREE.CylinderGeometry(trunkR * 0.2, trunkR * 0.44, len, 7).translate(0, len / 2, 0), barkColor)
        const branch = new THREE.Mesh(branchGeo, materials.bark)
        branch.position.set(side * trunkR * 0.4, height * 0.66, 0)
        branch.rotation.z = -side * 0.72
        branch.rotation.x = side * 0.18
        branch.castShadow = true
        tree.add(branch)
      }
    }

    // 树冠：一团一团绒绒的叶子。小树苗是两片斜斜张开的嫩叶，越大团越多。
    const blobs: { x: number; y: number; z: number; r: number }[] = []
    if (stage === 0) {
      // 小树苗：两片斜斜张开的嫩叶，用苔苔头顶那套叶子材质，冬天也保持一点鲜绿。
      const grow = 0.74 + 0.26 * (t / 0.25)
      const leafDeep = new THREE.Color('#5c9b50')
      const leafLight = new THREE.Color('#a2d47a')
      for (const side of [-1, 1] as const) {
        const leafGeo = paint(
          new THREE.SphereGeometry(1, 16, 12)
            .scale(0.105 * grow, 0.25 * grow, 0.052 * grow)
            .rotateX(-0.12)
            .rotateZ(side * 0.88)
            .translate(side * 0.155 * grow, height + 0.16 * grow, side * 0.03),
          (vx, vy, vz) => {
            const rel = clamp01((vy - height) / (0.42 * grow))
            const nn = 0.5 + 0.5 * hash(vx * 9, vy * 9, vz * 9)
            return leafDeep.clone().lerp(leafLight, clamp01(0.2 + rel * 0.72 + (nn - 0.5) * 0.2))
          },
        )
        const leafMesh = new THREE.Mesh(leafGeo, materials.leaf)
        leafMesh.castShadow = true
        leafMesh.receiveShadow = true
        tree.add(leafMesh)
      }
      // 两片叶子中间再冒一粒小嫩芽，像刚破土的芽尖。
      const budGeo = paint(
        new THREE.SphereGeometry(1, 12, 10)
          .scale(0.042 * grow, 0.115 * grow, 0.036 * grow)
          .rotateX(0.08)
          .translate(0, height + 0.115 * grow, 0),
        (vx, vy, vz) => {
          const rel = clamp01((vy - height) / (0.2 * grow))
          return leafDeep.clone().lerp(leafLight, clamp01(0.45 + rel * 0.5 + (hash(vx * 9, vy * 9, vz * 9) - 0.5) * 0.14))
        },
      )
      const budMesh = new THREE.Mesh(budGeo, materials.leaf)
      budMesh.castShadow = true
      budMesh.receiveShadow = true
      tree.add(budMesh)
    } else {
      const count = stage === 1 ? 3 : stage === 2 ? 7 : 9
      blobs.push({ x: 0, y: height + canopyR * 0.46, z: 0, r: canopyR * (stage === 1 ? 0.7 : 0.74) })
      for (let i = 1; i < count; i++) {
        const a = i * 2.399 + 0.5
        const rr = canopyR * (0.5 + 0.15 * Math.sin(i * 1.7 + 0.4))
        blobs.push({
          x: Math.cos(a) * rr,
          y: height + canopyR * (0.12 + 0.26 * Math.abs(Math.sin(i * 1.9 + 0.7))),
          z: Math.sin(a) * rr * 0.84,
          r: canopyR * (0.4 + 0.13 * Math.cos(i * 1.3 + 0.2)),
        })
      }
    }
    for (const [index, b] of blobs.entries()) {
      const radiusLocal = Math.max(0.1, b.r)
      const fog = hash(index * 3.1 + 0.5, 1.3, 2.7)
      // 先捏一团凹凸不平的叶簇：用平滑法线的球体，再用几组不同频率的正弦把表面推开，
      // 轮廓就不会像光滑的乒乓球，也不会像刻面石头。
      const raw = new THREE.SphereGeometry(radiusLocal, 22, 16)
      const rp = raw.attributes.position
      for (let i = 0; i < rp.count; i++) {
        const dx = rp.getX(i) / radiusLocal
        const dy = rp.getY(i) / radiusLocal
        const dz = rp.getZ(i) / radiusLocal
        const lump = Math.sin(dx * 3.1 + index * 1.7 + dy * 1.9) * Math.cos(dz * 2.7 - dy * 1.4 + 0.6)
        const fine = Math.sin(dx * 6.3 + dz * 5.1 + index * 2.3) * Math.sin(dy * 5.7 + dx * 2.2)
        const crinkle = Math.sin(dx * 12.1 + dy * 9.3 + index * 1.1) * Math.sin(dz * 11.7 - dy * 7.1 + index * 0.6)
        const f = 1 + 0.16 * lump + 0.065 * fine + 0.032 * crinkle
        rp.setXYZ(i, dx * radiusLocal * f, dy * radiusLocal * f * 0.92, dz * radiusLocal * f)
      }
      raw.translate(b.x, b.y, b.z)
      raw.computeVertexNormals()
      const leafGeo = paint(raw, (vx, vy, vz) => {
        // 灰度：岛上灌木的材质颜色（跟着季节）会乘上去；顶上更亮、底下更暗。
        const n = 0.5 + 0.5 * hash(Math.round(vx * 7 + index * 1.7), Math.round(vy * 7), Math.round(vz * 7))
        const top = 0.84 + 0.28 * clamp01((vy - (b.y - radiusLocal)) / (radiusLocal * 2))
        const v = Math.min(1.25, Math.max(0.55, (0.8 + 0.26 * n + 0.06 * fog) * top))
        return leafTint(v)
      })
      const leaf = new THREE.Mesh(leafGeo, materials.bush)
      leaf.castShadow = true
      leaf.receiveShadow = true
      tree.add(leaf)
    }

    // 叶团外缘再缀一圈小小的叶簇，让树冠的轮廓有零碎的叶片感，不再是几颗光滑的球。
    if (stage >= 1) {
      const puffs = stage === 1 ? 5 : stage === 2 ? 13 : 18
      for (let i = 0; i < puffs; i++) {
        const blob = blobs[1 + (i % (blobs.length - 1))]
        const a = i * 2.39 + 0.7
        const el = 0.15 + 0.75 * ((i * 0.37) % 1)
        const dx = Math.cos(a) * Math.cos(el * 1.1)
        const dy = Math.sin(el * 1.2)
        const dz = Math.sin(a) * Math.cos(el * 1.1)
        const pr = Math.max(0.07, blob.r * (0.26 + 0.12 * ((i * 0.61) % 1)))
        const geo = new THREE.SphereGeometry(pr, 12, 9)
        const pp = geo.attributes.position
        for (let k = 0; k < pp.count; k++) {
          const ux = pp.getX(k) / pr
          const uy = pp.getY(k) / pr
          const uz = pp.getZ(k) / pr
          const f = 1 + 0.16 * Math.sin(ux * 3.4 + i) * Math.cos(uz * 3.1 + uy * 2.2) + 0.07 * Math.sin(ux * 7.1 + uy * 6.3 + i)
          pp.setXYZ(k, ux * pr * f, uy * pr * f * 0.9, uz * pr * f)
        }
        geo.computeVertexNormals()
        const shade = 0.82 + 0.26 * ((i * 0.47) % 1)
        paint(geo, leafTint(shade))
        const puff = new THREE.Mesh(geo, materials.bush)
        puff.position.set(blob.x + dx * blob.r * 0.92, blob.y + dy * blob.r * 0.82, blob.z + dz * blob.r * 0.92)
        puff.castShadow = true
        puff.receiveShadow = true
        tree.add(puff)
      }
    }

    // 长成大树以后，树冠上开出许多小小的粉花：五片扁花瓣围着一颗花心，贴着叶团表面朝外开。
    if (t >= 0.84) {
      const petalParts: THREE.BufferGeometry[] = []
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2
        petalParts.push(
          new THREE.SphereGeometry(0.5, 6, 4)
            .scale(0.56, 0.24, 0.34)
            .translate(Math.cos(a) * 0.52, 0, Math.sin(a) * 0.52)
            .toNonIndexed(),
        )
      }
      petalParts.push(new THREE.SphereGeometry(0.3, 6, 4).scale(1, 0.5, 1).translate(0, 0.06, 0).toNonIndexed())
      const flowerGeo = mergeGeometries(petalParts, false) ?? new THREE.SphereGeometry(1, 8, 6)
      for (const part of petalParts) part.dispose()
      disposables.push(flowerGeo)
      const count = 34
      const upAxis = new THREE.Vector3(0, 1, 0)
      for (let i = 0; i < count; i++) {
        const blobIndex = i % blobs.length
        const blob = blobs[blobIndex]
        const a = i * 2.17 + 0.4
        const up = 0.05 + 0.78 * ((i * 0.381) % 1)
        const dx = Math.cos(a) * Math.sqrt(1 - up * up)
        const dy = up
        const dz = Math.sin(a) * Math.sqrt(1 - up * up)
        // 按叶团表面同一组起伏算出这个方向的表面半径，小花正好贴在上面。
        const lump = Math.sin(dx * 3.1 + blobIndex * 1.7 + dy * 1.9) * Math.cos(dz * 2.7 - dy * 1.4 + 0.6)
        const fine = Math.sin(dx * 6.3 + dz * 5.1 + blobIndex * 2.3) * Math.sin(dy * 5.7 + dx * 2.2)
        const f = (1 + 0.16 * lump + 0.065 * fine) * 1.03
        const petal = new THREE.Mesh(flowerGeo, blossom)
        const r = (0.082 + 0.042 * ((i * 0.61) % 1)) * (0.74 + 0.4 * t)
        petal.scale.setScalar(r)
        petal.quaternion.setFromUnitVectors(upAxis, new THREE.Vector3(dx, dy, dz).normalize())
        petal.position.set(blob.x + dx * blob.r * f, blob.y + dy * blob.r * f * 0.92, blob.z + dz * blob.r * f)
        petal.castShadow = false
        tree.add(petal)
      }
    }

    // 结果：长到快满的时候，树冠上结出一颗颗红红的小果子，越接近长成越多。
    const fruitK = smoothstep(0.92, 0.99, t)
    if (fruitK > 0.01) {
      const fruitCount = 18
      const fruitGeo = new THREE.SphereGeometry(1, 12, 10)
      disposables.push(fruitGeo)
      const canopyC = new THREE.Vector3(0, height + canopyR * 0.46, 0)
      for (let i = 0; i < fruitCount; i++) {
        const appear = smoothstep((i / fruitCount) * 0.6, (i / fruitCount) * 0.6 + 0.22, fruitK)
        if (appear <= 0.01) continue
        const a = i * 2.39996 + 0.4
        const up = -0.32 + 0.78 * ((i * 0.618) % 1)
        const dx = Math.cos(a) * Math.sqrt(1 - up * up)
        const dy = up
        const dz = Math.sin(a) * Math.sqrt(1 - up * up)
        // 从树冠中心往这个方向找最外层的叶团表面：果子挂在整个树冠的外沿，不会被别的叶团埋住。
        let reach = 0
        for (const b of blobs) {
          const ox = b.x - canopyC.x
          const oy = b.y - canopyC.y
          const oz = b.z - canopyC.z
          const proj = ox * dx + oy * dy + oz * dz
          const disc = proj * proj - (ox * ox + oy * oy + oz * oz) + b.r * b.r * 1.08
          if (disc <= 0) continue
          reach = Math.max(reach, proj + Math.sqrt(disc))
        }
        if (reach <= 0) continue
        const fruit = new THREE.Mesh(fruitGeo, i % 4 === 3 ? fruitGold : fruitRed)
        const r = (0.066 + 0.026 * ((i * 0.57) % 1)) * (0.55 + 0.45 * appear)
        fruit.scale.set(r, r * 0.94, r)
        const out = reach + r * 0.32
        fruit.position.set(canopyC.x + dx * out, canopyC.y + dy * out - r * 0.18, canopyC.z + dz * out)
        fruit.castShadow = false
        tree.add(fruit)
      }
    }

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

// ── 房门 ──────────────────────────────────────────────────────────────────────

export interface DoorRig {
  group: THREE.Group
  setOpen(open: boolean): void
  update(dtMs: number): void
  dispose(): void
}

/** 挂在小屋门框上的门板：绕左边铰链向外打开，露出里面暖光。 */
export function createDoorRig(houseFrame: THREE.Matrix4): DoorRig {
  const group = new THREE.Group()
  group.name = 'HouseDoor'
  // 用 GLB 中房屋的局部坐标，对齐门框和门板。
  group.applyMatrix4(houseFrame)

  const wood = new THREE.MeshStandardMaterial({ color: '#915a33', roughness: 0.78 })
  const darkWood = new THREE.MeshStandardMaterial({ color: '#6f4528', roughness: 0.82 })
  const brass = new THREE.MeshStandardMaterial({ color: '#e2b25e', roughness: 0.35, metalness: 0.55 })
  const recess = new THREE.MeshStandardMaterial({ color: '#241811', roughness: 1, emissive: new THREE.Color('#ff9c4f'), emissiveIntensity: 0 })
  const disposables: { dispose(): void }[] = [wood, darkWood, brass, recess]

  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item)
    return item
  }

  // 门后的门洞：门关上时被门板盖住，门开了就露出里面的暗与暖光。
  const recessMesh = new THREE.Mesh(track(new THREE.PlaneGeometry(0.5, 0.82)), recess)
  recessMesh.position.set(-0.32, 0.67, 0.812)
  group.add(recessMesh)

  const hinge = new THREE.Group()
  hinge.position.set(-0.58, 0.67, 0.826)
  group.add(hinge)
  const door = new THREE.Mesh(track(new THREE.BoxGeometry(0.52, 0.86, 0.045)), wood)
  door.position.set(0.26, 0, 0)
  door.castShadow = true
  hinge.add(door)
  for (const y of [-0.24, 0.24]) {
    const strip = new THREE.Mesh(track(new THREE.BoxGeometry(0.52, 0.07, 0.052)), darkWood)
    strip.position.set(0.26, y, 0)
    hinge.add(strip)
  }
  const knob = new THREE.Mesh(track(new THREE.SphereGeometry(0.045, 12, 10)), brass)
  knob.position.set(0.45, -0.02, 0.04)
  hinge.add(knob)
  // 门上的一扇小圆窗，和屋顶的圆窗呼应。
  const round = new THREE.Mesh(track(new THREE.CircleGeometry(0.09, 20)), darkWood)
  round.position.set(0.26, 0.08, 0.024)
  hinge.add(round)
  const roundGlass = new THREE.Mesh(track(new THREE.CircleGeometry(0.06, 18)), new THREE.MeshBasicMaterial({ color: '#f8dfae', toneMapped: false }))
  roundGlass.position.set(0.26, 0.08, 0.027)
  disposables.push(roundGlass.material as THREE.Material)
  hinge.add(roundGlass)

  let openNow = 0
  let goal = 0

  return {
    group,
    setOpen(open: boolean) {
      goal = open ? 1 : 0
    },
    update(dtMs: number) {
      if (dtMs <= 0) return
      const k = 1 - Math.exp(-dtMs / 130)
      openNow += (goal - openNow) * k
      if (Math.abs(goal - openNow) < 0.002) openNow = goal
      const eased = openNow * openNow * (3 - 2 * openNow)
      hinge.rotation.y = -1.95 * eased
      recess.emissiveIntensity = eased * 2.6
      recessMesh.visible = openNow > 0.02 || true
    },
    dispose() {
      for (const item of disposables) item.dispose()
    },
  }
}

// ── 信箱的未读小红点 ──────────────────────────────────────────────────────────

export interface MailBadge {
  sprite: THREE.Sprite
  setUnread(count: number): void
  update(time: number): void
  dispose(): void
}

export function createMailBadge(parent: THREE.Object3D, position: THREE.Vector3): MailBadge {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  // 红点里一只小信封。
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, 27, 0, Math.PI * 2)
  ctx.fillStyle = '#e5484d'
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(255,255,255,0.92)'
  ctx.stroke()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 3.4
  ctx.lineJoin = 'round'
  ctx.strokeRect(19, 24, 26, 18)
  ctx.beginPath()
  ctx.moveTo(20, 26)
  ctx.lineTo(32, 35)
  ctx.lineTo(44, 26)
  ctx.stroke()
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.setScalar(0.2)
  sprite.position.copy(position)
  sprite.renderOrder = 9
  sprite.visible = false
  parent.add(sprite)
  let visible = false
  return {
    sprite,
    setUnread(count: number) {
      visible = count > 0
      sprite.visible = visible
    },
    update(time: number) {
      if (!visible) return
      sprite.position.y = position.y + Math.sin(time * 2.2) * 0.05
    },
    dispose() {
      parent.remove(sprite)
      map.dispose()
      material.dispose()
    },
  }
}

// ── 院里的花草：按日子慢慢长 ────────────────────────────────────────────────

export interface FlourishHandle {
  group: THREE.Group
  /** 0 刚种下的小苗，1 长满。 */
  setNature(value: number): void
  dispose(): void
}

/** 几丛小小的野花：每丛几根细茎顶着小花头，底下两片叶。用岛上花与草的同一套材质，随风轻轻摆。 */
export function createFlourish(materials: DioramaMaterials, spots: { x: number; y: number; z: number }[]): FlourishHandle {
  const group = new THREE.Group()
  group.name = 'GardenFlourish'
  const palette = ['#f5a6c2', '#fff2da', '#f4cd5e', '#c5b0e8', '#f08f7a']
  const clusters: THREE.Mesh[] = []
  const disposables: THREE.BufferGeometry[] = []
  let seed = 9137
  const rand = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)

  spots.forEach((spot, index) => {
    const parts: THREE.BufferGeometry[] = []
    const flowers = 2 + Math.floor(rand() * 3)
    const stemColor = new THREE.Color('#709a59')
    const leafColor = new THREE.Color('#7dac61')
    const centerColor = new THREE.Color('#f8d062')
    for (let i = 0; i < flowers; i++) {
      const angle = rand() * Math.PI * 2
      const spread = 0.05 + rand() * 0.1
      const h = 0.17 + rand() * 0.14
      const fx = Math.cos(angle) * spread
      const fz = Math.sin(angle) * spread
      parts.push(paint(new THREE.CylinderGeometry(0.005, 0.008, h, 5).translate(fx, h / 2, fz), stemColor))
      // 小花头：五片扁花瓣围着一颗金黄花心，微微歪向一边，比一个圆球更像真的花。
      const colour = new THREE.Color(palette[(index + i * 2) % palette.length])
      const s = 0.068 + rand() * 0.03
      const bloom = new THREE.Matrix4().compose(
        new THREE.Vector3(fx, h + 0.022, fz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler((rand() - 0.5) * 0.55, rand() * Math.PI * 2, (rand() - 0.5) * 0.55)),
        new THREE.Vector3(s, s, s),
      )
      for (let k = 0; k < 5; k++) {
        const pa = (k / 5) * Math.PI * 2
        const petal = new THREE.SphereGeometry(0.5, 6, 4)
          .scale(0.58, 0.2, 0.38)
          .rotateY(-pa)
          .translate(Math.cos(pa) * 0.46, 0, Math.sin(pa) * 0.46)
          .applyMatrix4(bloom)
        parts.push(paint(petal, colour))
      }
      const heart = new THREE.SphereGeometry(0.3, 6, 4).scale(1, 0.55, 1).translate(0, 0.1, 0).applyMatrix4(bloom)
      parts.push(paint(heart, centerColor))
      // 茎底两片小叶，交错着朝外。
      for (const side of [-1, 1] as const) {
        if (side === 1 && rand() < 0.35) continue
        const leafAngle = angle + side * 1.25
        parts.push(
          paint(
            new THREE.SphereGeometry(1, 7, 5)
              .scale(0.08, 0.022, 0.044)
              .rotateY(-leafAngle)
              .translate(fx + Math.cos(leafAngle) * 0.065, 0.035 + rand() * 0.015, fz + Math.sin(leafAngle) * 0.065),
            leafColor,
          ),
        )
      }
    }
    const merged = mergeGeometries(
      parts.map((part) => (part.index ? part.toNonIndexed() : part)),
      false,
    )
    for (const part of parts) part.dispose()
    if (!merged) return
    const mesh = new THREE.Mesh(merged, materials.flowers)
    mesh.position.set(spot.x, spot.y, spot.z)
    mesh.rotation.y = index * 1.37
    mesh.castShadow = false
    mesh.receiveShadow = false
    group.add(mesh)
    clusters.push(mesh)
    disposables.push(merged)
  })

  return {
    group,
    setNature(value: number) {
      const scale = 0.42 + 0.68 * Math.min(1, Math.max(0, value))
      for (const mesh of clusters) mesh.scale.setScalar(scale)
    },
    dispose() {
      for (const geometry of disposables) geometry.dispose()
    },
  }
}
