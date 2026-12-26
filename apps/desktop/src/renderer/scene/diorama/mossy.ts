// 两只宠物沿用 GLB 的顶点色与局部枢轴，大厅和桌宠共用材质、装扮和模型选择逻辑。
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { NAIWA_BODY_COLOR, sanitizePetProfile, type PetModel, type PetProfile } from '../../../shared/pet-profile'
import { loadGlb } from './assets'
import { createCharacter, type CharacterRig } from './character'
import mossyUrl from '../../assets/mossy.glb?inline'
import naiwaUrl from '../../assets/naiwa.glb?inline'
import type { DioramaMaterials } from './materials'

function prepareMossy(group: THREE.Group, materials: DioramaMaterials): void {
  // 苔藓帽与围巾的材质用贴图做凹凸（苔藓颗粒、针织纹）：
  // 苔藓帽按从头顶球心向外的球面坐标摊开，围巾按绕脖子的圆柱面摊开。
  const capMesh = group.getObjectByName('MossCap') as THREE.Mesh | null
  if (capMesh) {
    const position = capMesh.geometry.attributes.position
    const uv = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i)
      const y = position.getY(i) - 0.995
      const z = position.getZ(i)
      const len = Math.hypot(x, y, z) || 1
      uv[i * 2] = Math.atan2(x, z) / (Math.PI * 2) + 0.5
      uv[i * 2 + 1] = Math.acos(Math.min(1, Math.max(-1, y / len))) / Math.PI
    }
    capMesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  }
  const scarfMesh = group.getObjectByName('Scarf') as THREE.Mesh | null
  if (scarfMesh) {
    const position = scarfMesh.geometry.attributes.position
    const uv = new Float32Array(position.count * 2)
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i)
      const y = position.getY(i)
      const z = position.getZ(i)
      uv[i * 2] = Math.atan2(x, z) / (Math.PI * 2) + 0.5
      uv[i * 2 + 1] = y * 1.6
    }
    scarfMesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  }
  group.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    const original = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    const name = original?.name ?? ''
    const replacement = materials.mossy[name]
    if (replacement) mesh.material = replacement
  })
}

// ── 宠物形象：配色与小配饰 ────────────────────────────────────────────────────

interface RecolorEntry {
  attr: THREE.BufferAttribute
  lum: Float32Array
  avg: number
}

const BODY_MESHES = ['Body', 'Ears', 'ForearmL', 'ForearmR', 'HandL', 'HandR', 'FootL', 'FootR']
const CAP_MESHES = ['MossCap']
const ACCENT_MESHES = ['Scarf']

/**
 * 给苔苔换配色和小配饰：身体的奶油底、苔藓帽与围巾的顶点色按亮度重染成新色，
 * 保留原来的明暗起伏；小角、尾巴、小翅膀是按需露出来的程序化小部件。
 */
function createMossyLook(group: THREE.Group, model: PetModel, rigMeshes: THREE.Mesh[]) {
  const naiwa = model === 'naiwa'
  const eyes = group.getObjectByName('Eyes')!
  // 模型给出眼球轴心，表情和高光沿用它的位置。横向间距与模型的眼距一致。
  const eyeX = naiwa ? 0.172 : 0.335
  const entries = new Map<string, RecolorEntry>()
  const bakedNaiwa = new Map<THREE.BufferAttribute, Float32Array>()
  const naiwaBase = new THREE.Color(NAIWA_BODY_COLOR)
  const owned: { dispose(): void }[] = []

  const prepare = (name: string): void => {
    const mesh = group.getObjectByName(name) as THREE.Mesh | null
    if (!mesh || !mesh.isMesh) return
    const attr = mesh.geometry.getAttribute('color') as THREE.BufferAttribute | undefined
    if (!attr) return
    if (naiwa && (BODY_MESHES.includes(name) || name === 'Belly')) {
      const baked = new Float32Array(attr.count * 3)
      for (let i = 0; i < attr.count; i++) {
        baked[i * 3] = attr.getX(i)
        baked[i * 3 + 1] = attr.getY(i)
        baked[i * 3 + 2] = attr.getZ(i)
      }
      bakedNaiwa.set(attr, baked)
      return
    }
    const count = attr.count
    const lum = new Float32Array(count)
    let sum = 0
    for (let i = 0; i < count; i++) {
      const l = 0.2126 * attr.getX(i) + 0.7152 * attr.getY(i) + 0.0722 * attr.getZ(i)
      lum[i] = l
      sum += l
    }
    entries.set(name, { attr, lum, avg: Math.max(1e-4, sum / Math.max(1, count)) })
  }
  for (const name of [...BODY_MESHES, ...CAP_MESHES, ...ACCENT_MESHES, 'Belly']) prepare(name)

  const recolor = (names: string[], target: THREE.Color): void => {
    for (const name of names) {
      const entry = entries.get(name)
      if (!entry) continue
      const { attr, lum, avg } = entry
      for (let i = 0; i < attr.count; i++) {
        const k = Math.min(1.45, Math.max(0.55, lum[i] / avg))
        attr.setXYZ(i, Math.min(1, target.r * k), Math.min(1, target.g * k), Math.min(1, target.b * k))
      }
      attr.needsUpdate = true
    }
  }

  // 奶娃的浅腹、暖黄色身体与棕色指尖各有底色。统一调整配色偏移以保留各区的色差。
  const tintNaiwa = (target: THREE.Color): void => {
    const dr = (target.r - naiwaBase.r) * 0.72
    const dg = (target.g - naiwaBase.g) * 0.72
    const db = (target.b - naiwaBase.b) * 0.72
    for (const [attr, baked] of bakedNaiwa) {
      for (let i = 0; i < attr.count; i++) {
        const j = i * 3
        const weight = Math.max(baked[j], baked[j + 1], baked[j + 2])
        attr.setXYZ(i, THREE.MathUtils.clamp(baked[j] + dr * weight, 0, 1),
          THREE.MathUtils.clamp(baked[j + 1] + dg * weight, 0, 1),
          THREE.MathUtils.clamp(baked[j + 2] + db * weight, 0, 1))
      }
      attr.needsUpdate = true
    }
  }

  // 小角：头顶两侧一对圆润的锥角；颜色跟着头顶配色走，略浅一点。
  const hornMat = new THREE.MeshStandardMaterial({ color: '#ffcf70', roughness: 0.58 })
  const tailMat = new THREE.MeshStandardMaterial({ color: '#ff9b3c', roughness: 0.62 })
  const wingMat = new THREE.MeshStandardMaterial({ color: '#ff7d3a', roughness: 0.66, side: THREE.DoubleSide })
  owned.push(hornMat, tailMat, wingMat)

  const hornParts: THREE.BufferGeometry[] = []
  for (const side of [-1, 1] as const) {
    const cone = new THREE.ConeGeometry(0.115, 0.32, 8)
    cone.translate(0, 0.16, 0)
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(side * (naiwa ? 0.20 : 0.38), naiwa ? 2.14 : 1.72, -0.04),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.16, 0, -side * 0.34)),
      new THREE.Vector3(1, 1, 1),
    )
    cone.applyMatrix4(m)
    hornParts.push(cone)
  }
  const hornGeo = mergeGeometries(hornParts, false) ?? hornParts[0]
  for (const p of hornParts) if (p !== hornGeo) p.dispose()
  owned.push(hornGeo)
  const horns = new THREE.Mesh(hornGeo, hornMat)
  horns.name = 'PetHorns'
  group.add(horns)

  // 小尾巴：从背后翘起来的几节圆球，节节变小。
  const tailParts: THREE.BufferGeometry[] = []
  for (const [x, y, z, r] of [
    [0, 0.43, -0.39, 0.145],
    [0.05, 0.48, -0.54, 0.118],
    [0.12, 0.58, -0.68, 0.086],
    [0.18, 0.71, -0.76, 0.061],
  ] as [number, number, number, number][]) {
    const blob = new THREE.SphereGeometry(r, 14, 10)
    blob.translate(x, y, z - (naiwa ? 0.04 : 0))
    tailParts.push(blob)
  }
  const tailGeo = mergeGeometries(tailParts, false) ?? tailParts[0]
  for (const p of tailParts) if (p !== tailGeo) p.dispose()
  owned.push(tailGeo)
  const tail = new THREE.Mesh(tailGeo, tailMat)
  tail.name = 'PetTail'
  group.add(tail)

  // 小翅膀：背后一对扁扁的蝙蝠状小翼，左右镜像。
  const wingShape = new THREE.Shape()
  wingShape.moveTo(0, 0)
  wingShape.quadraticCurveTo(0.26, 0.3, 0.62, 0.42)
  wingShape.quadraticCurveTo(0.5, 0.16, 0.66, 0.06)
  wingShape.quadraticCurveTo(0.42, 0.0, 0.5, -0.18)
  wingShape.quadraticCurveTo(0.24, -0.1, 0.12, -0.26)
  wingShape.quadraticCurveTo(0.02, -0.12, 0, 0)
  const wingGeo = new THREE.ShapeGeometry(wingShape, 10)
  owned.push(wingGeo)
  const wingR = new THREE.Mesh(wingGeo, wingMat)
  wingR.position.set(0.26, naiwa ? 1.25 : 0.85, naiwa ? -0.39 : -0.32)
  wingR.rotation.set(0.12, -0.55, 0.12)
  const wingL = new THREE.Mesh(wingGeo, wingMat)
  wingL.position.set(-wingR.position.x, wingR.position.y, wingR.position.z)
  wingL.scale.x = -1
  wingL.rotation.set(0.12, 0.55, 0.12)
  const wings = new THREE.Group()
  wings.name = 'PetWings'
  wings.add(wingL, wingR)
  group.add(wings)

  // 笑眼：两条弯弯的月牙，替代圆眼；亮眼：眼眶上多两颗星星高光。
  const eyeInk = new THREE.MeshStandardMaterial({ color: '#1d1915', roughness: 0.55 })
  const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })
  const bellMat = new THREE.MeshStandardMaterial({ color: '#f0c25a', roughness: 0.32, metalness: 0.45 })
  const bellDark = new THREE.MeshStandardMaterial({ color: '#7a5a22', roughness: 0.5 })
  const bowMat = new THREE.MeshStandardMaterial({ color: '#df5a3b', roughness: 0.72 })
  owned.push(eyeInk, glintMat, bellMat, bellDark, bowMat)

  const happyEyes = new THREE.Group()
  happyEyes.name = 'PetHappyEyes'
  const arcGeo = new THREE.TorusGeometry(naiwa ? 0.066 : 0.1, naiwa ? 0.019 : 0.027, 8, 18, Math.PI)
  owned.push(arcGeo)
  for (const side of [-1, 1] as const) {
    const arc = new THREE.Mesh(arcGeo, eyeInk)
    arc.position.copy(eyes.position)
    arc.position.x += side * eyeX
    arc.position.z += naiwa ? 0.014 : 0.012
    happyEyes.add(arc)
  }
  happyEyes.visible = false
  group.add(happyEyes)

  const starEyes = new THREE.Group()
  starEyes.name = 'PetStarEyes'
  const starShape = new THREE.Shape()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const r = i % 2 === 0 ? 1 : 0.34
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    if (i === 0) starShape.moveTo(x, y)
    else starShape.lineTo(x, y)
  }
  starShape.closePath()
  const starGeo = new THREE.ShapeGeometry(starShape)
  owned.push(starGeo)
  for (const side of [-1, 1] as const) {
    const big = new THREE.Mesh(starGeo, glintMat)
    big.position.set(side * eyeX - 0.025, 0.03, 0.022)
    big.scale.setScalar(0.046)
    const small = new THREE.Mesh(starGeo, glintMat)
    small.position.set(side * eyeX + 0.033, -0.031, 0.014)
    small.scale.setScalar(0.019)
    starEyes.add(big, small)
  }
  starEyes.visible = false
  eyes.add(starEyes)

  // 小铃铛：挂在围巾正中（不戴围巾时也挂在脖子前）的一颗金色小铃。
  const bellGroup = new THREE.Group()
  bellGroup.name = 'PetBell'
  const bellBall = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), bellMat)
  bellBall.position.set(0, 0.47, 0.86)
  bellBall.scale.set(1, 1.06, 0.92)
  const bellBand = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.014, 6, 18), bellDark)
  bellBand.position.set(0, 0.455, 0.935)
  const bellHole = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), bellDark)
  bellHole.position.set(0, 0.415, 0.955)
  const bellRing = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 6, 16), bellMat)
  bellRing.position.set(0, 0.6, 0.83)
  bellRing.rotation.x = 0.45
  bellGroup.add(bellBall, bellBand, bellHole, bellRing)
  bellGroup.position.set(0, naiwa ? 1.045 : 0.235, naiwa ? -0.41 : 0.015)
  bellGroup.visible = false
  group.add(bellGroup)

  // 蝴蝶结：戴在头顶苔藓帽一侧的小蝴蝶结，颜色跟着点缀色走。
  const bowGroup = new THREE.Group()
  bowGroup.name = 'PetBow'
  const loopGeo = new THREE.SphereGeometry(1, 14, 10)
  owned.push(loopGeo)
  for (const side of [-1, 1] as const) {
    const loop = new THREE.Mesh(loopGeo, bowMat)
    loop.position.set(side * 0.115, 0, 0.012)
    loop.scale.set(0.118, 0.082, 0.052)
    loop.rotation.z = side * 0.28
    bowGroup.add(loop)
  }
  const knot = new THREE.Mesh(loopGeo, bowMat)
  knot.scale.set(0.062, 0.062, 0.06)
  bowGroup.add(knot)
  bowGroup.position.set(naiwa ? -0.20 : -0.49, naiwa ? 2.17 : 1.74, naiwa ? 0.27 : 0.38)
  bowGroup.rotation.set(0.05, -0.62, 0.55)
  bowGroup.visible = false
  group.add(bowGroup)

  owned.push(bellBall.geometry, bellBand.geometry, bellHole.geometry, bellRing.geometry)

  const features: THREE.Mesh[] = [horns, tail, wingL, wingR]
  const featureMeshes: THREE.Object3D[] = [...features, happyEyes, starEyes, bellGroup, bowGroup]
  for (const mesh of featureMeshes) {
    mesh.traverse((child) => {
      child.castShadow = false
      child.receiveShadow = false
      const m = child as THREE.Mesh
      if (m.isMesh) rigMeshes.push(m)
    })
  }

  return {
    apply(look: PetProfile): void {
      const body = new THREE.Color(look.bodyColor)
      const cap = new THREE.Color(look.capColor)
      if (naiwa) tintNaiwa(body)
      else recolor(BODY_MESHES, body)
      recolor(CAP_MESHES, cap)
      recolor(ACCENT_MESHES, new THREE.Color(look.accentColor))
      hornMat.color.copy(cap).lerp(new THREE.Color('#fff7e4'), 0.28)
      tailMat.color.copy(cap)
      wingMat.color.set(look.accentColor)
      bowMat.color.set(look.accentColor)
      horns.visible = look.horns
      tail.visible = look.tail
      wings.visible = look.wings
      // 体型：绕脚底缩放整只模型，再叠上角色自己的挤压拉伸动画。
      const size = Number.isFinite(look.size) ? Math.min(1.18, Math.max(0.82, look.size)) : 1
      group.scale.setScalar(size)
      happyEyes.visible = look.eyes === 'happy'
      starEyes.visible = look.eyes === 'star'
      bellGroup.visible = look.bell
      bowGroup.visible = look.bow
    },
    dispose(): void {
      eyes.remove(starEyes)
      group.remove(horns, tail, wings, happyEyes, bellGroup, bowGroup)
      for (const item of owned) item.dispose()
    },
  }
}

/** 大厅和桌宠共享模型选择，载入两套独立网格。 */
export async function loadPetModels(): Promise<Record<PetModel, THREE.Group>> {
  const [moss, naiwa] = await Promise.all([loadGlb(mossyUrl), loadGlb(naiwaUrl)])
  return { moss, naiwa }
}

export function createPetModels(
  groups: Record<PetModel, THREE.Group>,
  materials: DioramaMaterials,
  parent: THREE.Object3D,
  position: THREE.Vector3,
  scale: number,
  walkOffset: THREE.Vector3,
) {
  const setup = (model: PetModel) => {
    const group = groups[model]
    prepareMossy(group, materials)
    const rig = createCharacter(group, position, scale, walkOffset)
    const look = createMossyLook(group, model, rig.meshes)
    rig.root.visible = false
    parent.add(rig.root)
    return { rig, look }
  }
  const models = { moss: setup('moss'), naiwa: setup('naiwa') }
  let active: CharacterRig | null = null
  return {
    apply(profile: PetProfile, visible = true): CharacterRig {
      const safe = sanitizePetProfile(profile)
      const selected = models[safe.model]
      if (active !== selected.rig) {
        if (active) active.root.visible = false
        active = selected.rig
        active.play('idle')
      }
      selected.look.apply(safe)
      active.setSignature(safe.signature ?? safe.model)
      active.setExpression(safe.eyes)
      active.root.visible = visible
      return active
    },
    moveTo(target: THREE.Object3D): void {
      for (const { rig } of Object.values(models)) target.add(rig.root)
    },
    dispose(): void {
      for (const { rig, look } of Object.values(models)) {
        rig.root.removeFromParent()
        look.dispose()
        rig.dispose()
      }
    },
  }
}
