// 桌凳和茶具沿用 Blender 造型。这里仅驱动壶、杯、液面与交互状态。
import * as THREE from 'three'
import type { TeaAction, TeaStatus } from '../lobby'
import type { CharacterRig } from './character'

export const EMPTY_TEA: TeaStatus = { seated: false, cup: 'empty', action: null }
// 方块版沿用 Blender 的水平布局和家具高度，只替换平台底高。
export const TEA_LAYOUT = {
  // 与 Blender TEA_DECK_SECTIONS 对应：GLB 导出时 Blender 的 y 转成渲染端的 -z。
  deck: [
    { x0: -2.10, x1: 0.02, z0: -1.31, z1: 1.48, boards: 10 },
    { x0: 0.02, x1: 1.93, z0: -1.31, z1: 0.53, boards: 9 },
  ],
  seat: { x: -0.99, z: -0.44, height: 0.54, width: 1.78, depth: 0.76, slab: 0.155, supportX: 0.59 },
  table: { x: 1.10, z: -0.46, height: 0.94 },
  saucers: [[0.54, -0.32], [1.47, -0.26]] as const,
}
const duration: Record<TeaAction, number> = { sit: 1.55, stand: 1.12, pour: 1.75, drink: 3.35 }
const ease = (p: number): number => p * p * (3 - 2 * p)
const phase = (p: number, a: number, b: number): number => ease(THREE.MathUtils.clamp((p - a) / (b - a), 0, 1))

export function createTeaTerrace(island: THREE.Group, parent: THREE.Group, frame: THREE.Matrix4, onStatus: (status: TeaStatus) => void) {
  const pot = island.getObjectByName('TeaPot')
  const cup = island.getObjectByName('TeaCup')
  const liquid = island.getObjectByName('TeaLiquid') as THREE.Mesh | undefined
  const deck = island.getObjectByName('MarkerTeaDeck')
  const seat = island.getObjectByName('MarkerTeaSeat')
  if (!pot || !cup || !liquid || !deck || !seat) return null
  // 岛模型是在世界转动之前装入的，这两个根节点跟随同一个 worldRoot。
  const potBase = pot.getWorldPosition(new THREE.Vector3())
  const cupBase = cup.getWorldPosition(new THREE.Vector3())
  const deckBase = deck.getWorldPosition(new THREE.Vector3()).y
  const seatBase = seat.getWorldPosition(new THREE.Vector3())
  const seatHeight = seatBase.y - deckBase
  const frameYaw = Math.atan2(frame.elements[8], frame.elements[10])
  const potYaw = pot.rotation.y
  const potRest = pot.quaternion.clone()
  const cupRest = cup.quaternion.clone()
  parent.add(pot, cup)
  pot.position.copy(potBase)
  cup.position.copy(cupBase)
  const colors = liquid.geometry.getAttribute('color')
  const liquor = new THREE.Color(colors.getX(0), colors.getY(0), colors.getZ(0))
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.006, 1, 8), new THREE.MeshStandardMaterial({ color: liquor, roughness: 0.36 }))
  stream.name = 'TeaStream'
  parent.add(stream)
  const deckPoint = (x: number, z: number) => {
    const pos = new THREE.Vector3(x, 0, z).applyMatrix4(frame)
    pos.y = deckBase + offset
    return pos
  }
  const yAxis = new THREE.Vector3(0, 1, 0)
  const lip = new THREE.Vector3()
  const end = new THREE.Vector3()
  const flow = new THREE.Vector3()
  const tilt = new THREE.Quaternion()
  const turn = new THREE.Euler(0, 0, 0, 'YXZ')
  const armTarget = new THREE.Vector3()
  const palm = new THREE.Vector3()
  const palmOffset = new THREE.Vector3()
  const cupTarget = new THREE.Vector3()
  const toMouth = new THREE.Vector3()
  const sipRim = new THREE.Vector3()
  const teaInverse = new THREE.Matrix4()
  const take = 0.28
  const put = 0.89
  let offset = 0
  let status = EMPTY_TEA
  let elapsed = 0
  let p = 0
  // 先挪到凳前，再把重心移到凳面的前半边。点位离前沿仍有余量，脚垂在前沿外。
  const { x: seatX, z: seatZ, depth: seatDepth } = TEA_LAYOUT.seat
  const waiting = () => deckPoint(-0.59, 1.02)
  const approach = () => deckPoint(seatX, 0.54)
  const perching = () => deckPoint(seatX, seatZ + seatDepth / 2 - 0.08)

  function publish(next: TeaStatus): void {
    if (next.action === status.action && next.cup === status.cup && next.seated === status.seated) return
    status = next
    onStatus(next)
  }

  function restoreProps(): void {
    pot!.position.copy(potBase).y += offset
    cup!.position.copy(cupBase).y += offset
    pot!.quaternion.copy(potRest)
    cup!.quaternion.copy(cupRest)
    liquid!.visible = status.cup === 'full'
    liquid!.position.y = 0.068
    liquid!.scale.setScalar(1)
    stream.visible = false
  }

  function advance(action: TeaAction): void {
    publish({
      action: null,
      seated: action === 'sit' || (action !== 'stand' && status.seated),
      cup: action === 'pour' ? 'full' : action === 'drink' ? 'sipped' : status.cup,
    })
    restoreProps()
  }

  restoreProps()
  return {
    pot, cup, deckBase, waiting, frameYaw,
    get deckHeight() { return deckBase + offset },
    seat(): THREE.Vector3 { return seatBase.clone().addScaledVector(yAxis, offset) },
    deck: deckPoint,
    setDeck(height: number): void { offset = height - deckBase; restoreProps() },
    setVisible(visible: boolean): void { pot.visible = cup.visible = visible; if (!visible) stream.visible = false },
    get status() { return status },
    reset(): void { publish(EMPTY_TEA); elapsed = p = 0; restoreProps() },
    act(action: TeaAction, reduced: boolean): boolean {
      if (status.action || (action === 'sit' && status.seated) || (action === 'stand' && !status.seated)) return false
      if (action === 'pour' && status.cup === 'full') return false
      if (action === 'drink' && (!status.seated || status.cup !== 'full')) return false
      elapsed = p = 0
      if (reduced) advance(action)
      else publish({ ...status, action })
      return true
    },
    tick(dt: number, reduced: boolean) {
      const action = status.action
      if (action) {
        elapsed += dt
        p = Math.min(1, elapsed / duration[action])
        if (p >= 1 || reduced) advance(action)
      }
      const moving = status.action === 'sit' || status.action === 'stand'
      const progress = status.action === 'sit' ? p : status.action === 'stand' ? 1 - p : Number(status.seated)
      const drinking = status.action === 'drink'
      const sit = phase(progress, 0.45, 0.94)
      const step = phase(progress, 0.03, 0.48)
      const mount = phase(progress, 0.44, 0.92)
      const rise = phase(progress, 0.40, 0.86)
      const lean = phase(progress, 0.34, 0.60) * (1 - phase(progress, 0.67, 0.96))
      const inspect = drinking ? phase(p, 0.01, 0.14) * (1 - phase(p, 0.23, 0.40)) : 0
      const sip = drinking ? phase(p, 0.54, 0.62) * (1 - phase(p, 0.69, 0.76)) : 0
      const reach = drinking ? phase(p, 0.10, take) * (1 - phase(p, take, 0.51))
        + phase(p, 0.71, put) * (1 - phase(p, put, 1)) : 0
      const savor = drinking ? phase(p, 0.74, 0.86) * (1 - phase(p, 0.90, 1)) : 0
      const strideWeight = moving ? phase(progress, 0.03, 0.14) * (1 - phase(progress, 0.35, 0.50)) : 0
      const foot = waiting().lerp(approach(), step).lerp(perching(), mount)
      // 苔苔短腿，用一次小幅撑起越过凳沿。快落到凳面时再卸力，起身按相反顺序。
      foot.y += THREE.MathUtils.lerp(0.023, seatHeight + 0.003, rise) + 0.14 * Math.sin(Math.PI * mount)
      const facing = frameYaw + THREE.MathUtils.lerp(0.25, 0.39, sit) - 0.17 * reach + 0.12 * inspect
      return { foot, sit, sip, lean, inspect, reach, savor, facing, strideWeight, steps: 1 + (1 - step) * 1.5 }
    },
    updateProps(rig?: CharacterRig): void {
      restoreProps()
      if (status.action === 'pour') {
        const lift = phase(p, 0, 0.28) * (1 - phase(p, 0.78, 1))
        const tip = phase(p, 0.2, 0.42) * (1 - phase(p, 0.68, 0.86))
        const pourYaw = 2.65 + frameYaw
        const finalYaw = potYaw + Math.atan2(Math.sin(pourYaw - potYaw), Math.cos(pourYaw - potYaw))
        pot.quaternion.setFromEuler(turn.set(0, THREE.MathUtils.lerp(potYaw, finalYaw, lift), -1.04 * tip))
        lip.set(0.347, 0.247, 0).applyQuaternion(pot.quaternion)
        // 抬起并把壶嘴对准杯口，水柱才不会落到桌上。
        pot.position.lerp(end.copy(cup.position).sub(lip).addScaledVector(yAxis, 0.28), lift)
        lip.add(pot.position)
        if (p > 0.40 && p < 0.73) {
          end.copy(cup.position).addScaledVector(yAxis, 0.072 * cup.scale.y)
          flow.subVectors(lip, end)
          stream.position.copy(lip).lerp(end, 0.5)
          stream.scale.set(1, flow.length(), 1)
          stream.quaternion.setFromUnitVectors(yAxis, flow.normalize())
          stream.visible = true
        }
        const fill = phase(p, 0.43, 0.74)
        liquid.visible = fill > 0
        liquid.position.y = THREE.MathUtils.lerp(0.036, 0.068, fill)
        liquid.scale.setScalar(0.75 + 0.25 * fill)
      } else if (status.action === 'drink' && rig) {
        const lift = phase(p, take, 0.51) * (1 - phase(p, 0.70, put))
        const tip = phase(p, 0.54, 0.62) * (1 - phase(p, 0.69, 0.76))
        const weight = phase(p, 0.10, take) * (1 - phase(p, put, 0.99))
        teaInverse.copy(parent.matrixWorld).invert()
        // 杯先停在杯碟上等手到位，抬杯期间由真实掌心反算杯的位置。
        tilt.setFromEuler(turn.set(-0.46 * tip, rig.root.rotation.y, 0))
        cup.quaternion.slerp(tilt, lift)
        // 对准近身侧的杯沿，而非把杯底放到嘴边。未倾杯时在嘴下留一点空间。
        toMouth.set(0.037, -0.013 - 0.056 * (1 - tip), 0.015).applyQuaternion(rig.root.quaternion)
        sipRim.set(0, 0.102, -0.073).multiply(cup.scale).applyQuaternion(tilt)
        end.copy(rig.mouth()).applyMatrix4(teaInverse).add(toMouth).sub(sipRim)
        cupTarget.copy(cup.position).lerp(end, lift).y += 0.19 * Math.sin(Math.PI * lift)
        palmOffset.set(0.149, 0.046, 0.015).applyQuaternion(cup.quaternion)
        armTarget.copy(cupTarget).add(palmOffset)
        parent.localToWorld(armTarget)
        if (rig.reachTeaGrip(armTarget, weight, palm) && p >= take && p <= put) {
          cup.position.copy(palm).applyMatrix4(teaInverse).sub(palmOffset)
        }
        liquid.visible = p < 0.67
      }
    },
    dispose(): void {
      parent.remove(pot, cup, stream)
      stream.geometry.dispose()
      stream.material.dispose()
    },
  }
}
