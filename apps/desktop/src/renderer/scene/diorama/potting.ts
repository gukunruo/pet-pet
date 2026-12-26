// 育苗桌模型和可动模板来自 Blender；这里仅负责摆放、取景锚点和演出。
import * as THREE from 'three'
import type { PottingAppearance } from '../lobby'
import { EXPANDED_POTS, INITIAL_POTS, POT_POSITIONS } from '../../app/potting'

export const POTTING_ANGLE = -0.67
const LAMP_SHIFT = .96
const HOME_X = -1.0
const SNAIL_SPEED = .26
const SNAIL_BOOST = 1.3
const AISLE_PAUSE = 2.1
const title = (part: string): string => part[0].toUpperCase() + part.slice(1)

export function createPottingDisplay(asset: THREE.Group, frame: THREE.Matrix4, ground: (x: number, z: number) => number) {
  const templates = asset.children.filter((node) => node.name.startsWith('Potting'))
  const take = (name: string) => templates.find((node) => node.name === 'Potting' + name)
  const ownedGeometry = new Set<THREE.BufferGeometry>()
  const ownedMaterials = new Set<THREE.Material>()
  const deck = take('Deck')
  const snail = take('Snail')
  if (!deck || !snail) return null

  const group = new THREE.Group()
  group.name = 'PottingBench'
  group.position.setFromMatrixPosition(frame)
  group.rotation.y = POTTING_ANGLE
  const groundX = group.position.x
  const groundZ = group.position.z
  const angle = group.rotation.y
  const groundSamples = [ground(groundX, groundZ)]
  for (const x of [-1.05, 1.05]) for (const z of [-.78, .78]) {
    groundSamples.push(ground(groundX + x * Math.cos(angle) + z * Math.sin(angle), groundZ - x * Math.sin(angle) + z * Math.cos(angle)))
  }
  group.position.y = Math.max(...groundSamples) + .42
  for (const node of templates) {
    asset.remove(node)
    node.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = !node.name.endsWith('Dew')
      mesh.receiveShadow = true
      const material = mesh.material as THREE.MeshStandardMaterial
      if (material.name === 'PottingGlaze') material.roughness = .43
      if (material.name === 'PottingLampGlow') material.emissive.set('#faba75')
      ownedGeometry.add(mesh.geometry)
      if (material.name.startsWith('Potting')) ownedMaterials.add(material)
    })
  }
  group.add(deck, snail)
  const extension = take('Extension')
  if (extension) { extension.visible = false; group.add(extension) }
  const bed = take('SnailBed')
  if (bed) group.add(bed)
  const tools = new THREE.Group()
  tools.name = 'PottingTools'
  group.add(tools)
  for (const node of templates) if (/^Potting(Can|Feed)/.test(node.name)) {
    node.visible = false
    tools.add(node)
  }
  const trim = take('Trim')
  if (trim) group.add(trim)
  const lamp = take('Lamp')
  const glass = take('LampGlass') as THREE.Mesh | undefined
  if (lamp) group.add(lamp)
  if (glass) group.add(glass)
  const light = new THREE.PointLight(0xffd3a0, 0, 3.1, 2)
  light.position.set(.98, .34, -.035)
  group.add(light)
  snail.position.set(HOME_X, .066, 0)
  snail.rotation.y = -.22

  const slots = POT_POSITIONS.map(([x, z], index) => {
    const root = new THREE.Group()
    root.name = `PottingSlot${index + 1}`
    root.position.set(x, 0, z)
    root.visible = index < INITIAL_POTS
    const vessel = take('Vessel' + index)
    const dry = take('SoilDry')?.clone()
    const wet = take('SoilWet')?.clone()
    const dew = take('Dew')?.clone()
    if (vessel) root.add(vessel)
    if (dry) root.add(dry)
    if (wet) { wet.visible = false; root.add(wet) }
    if (dew) {
      dew.position.set(.19, .49, .16)
      dew.visible = false
      root.add(dew)
    }
    group.add(root)
    return { root, dry, wet, dew, plant: null as THREE.Object3D | null, key: '', isWet: false, ready: false }
  })
  const label = new THREE.Vector3()
  const effect = new THREE.Vector3()
  let active = false
  let extended = false
  let resting = true
  let night = false
  let boosted = false
  let pause = .6
  let towardFarEnd = true
  let stride = 0
  let tool: THREE.Object3D | undefined
  let toolName = ''
  let previewName = ''
  let effectId = -1
  let toolElapsed = 1
  let targetIndex: number | null = null
  const toolPose = (fraction: number): void => {
    if (!tool) return
    const up = Math.sin(Math.PI * fraction)
    const [x, z] = targetIndex === null ? [0, 0] : POT_POSITIONS[targetIndex]
    const reach = up * up
    const isCan = toolName.startsWith('Can')
    tool.position.set(THREE.MathUtils.lerp(0, x - (isCan ? .19 : .04), reach),
      .025 + (isCan ? .69 : .60) * up, THREE.MathUtils.lerp(.66, z, reach))
    tool.rotation.set(0, isCan ? -.23 : -.16, isCan ? -.7 * reach : .72 * reach)
    tool.scale.setScalar(.74 + .08 * up)
  }
  type Trip = Pick<NonNullable<PottingAppearance['trip']>, 'target' | 'batch' | 'kind'>
  const sameTrip = (a: Trip | null, b: Trip | null): boolean =>
    a?.target === b?.target && a?.batch === b?.batch && a?.kind === b?.kind
  let pending: Trip | null = null
  let trip: Trip | null = null
  let handled = false

  // 动画沿中缝逐段爬，任务切换也从现在的位置继续，不跳回窝。
  const move = (x: number, z: number, dt: number, instant: boolean, asleep = false): boolean => {
    const dx = x - snail.position.x
    const dz = z - snail.position.z
    const distance = Math.hypot(dx, dz)
    const advance = instant ? distance : Math.min(distance, dt * SNAIL_SPEED * (boosted ? SNAIL_BOOST : 1))
    if (distance > 0.00001) {
      const heading = Math.atan2(-dz, dx)
      const turn = Math.atan2(Math.sin(heading - snail.rotation.y), Math.cos(heading - snail.rotation.y))
      snail.rotation.y += instant ? turn : turn * (1 - Math.exp(-7.5 * dt))
      if (advance >= distance) { snail.position.x = x; snail.position.z = z }
      else {
        snail.position.x += dx / distance * advance
        snail.position.z += dz / distance * advance
      }
    }
    const arrived = advance >= distance || distance <= 0.00001
    const settling = asleep && arrived
    const lift = .06 * (1 - THREE.MathUtils.smoothstep(snail.position.x, HOME_X, -.83))
    snail.position.y = .006 + lift
    stride = (stride + advance * 13) % (Math.PI * 2)
    const stretch = settling ? .88 : arrived || instant ? 1 : 1 + .026 * Math.sin(stride)
    snail.scale.set(stretch, settling ? .68 : 1, settling ? .91 : 1)
    if (settling) {
      const turn = 2.65 - snail.rotation.y
      snail.rotation.y += instant ? turn : Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-5 * dt))
    }
    return arrived
  }

  return {
    group, slots,
    get extended() { return extended },
    debug() {
      return { snail: { x: snail.position.x, z: snail.position.z, boosted, night, target: trip?.target ?? null },
        plants: slots.map((slot) => slot.plant?.name ?? null) }
    },
    toolKind(): 'water' | 'feed' | null {
      return active && tool && targetIndex === null ? (toolName.startsWith('Can') ? 'water' : 'feed') : null
    },
    setLamp(level: number) {
      light.visible = level > .015
      light.intensity = 1.5 * level
      const material = glass?.material as THREE.MeshStandardMaterial | undefined
      if (material) material.emissiveIntensity = .14 + level * 1.08
    },
    setMode(sandbox: boolean) {
      // 体素小院的铺面略高，陶盆保留自己的三维轮廓。
      group.position.y = Math.max(...groundSamples) + (sandbox ? .50 : .42)
    },
    setLook(input: PottingAppearance, splash: (point: THREE.Vector3) => void): boolean {
      let changed = false
      const hasExtension = input.pots.length === EXPANDED_POTS
      if (extended !== hasExtension) {
        extended = hasExtension
        if (extension) extension.visible = extended
        // 灯移到桌尾，让蜗牛去新盆时仍沿原来的中缝。
        if (lamp) lamp.position.x = extended ? LAMP_SHIFT : 0
        if (glass) glass.position.x = extended ? LAMP_SHIFT : 0
        light.position.x = .98 + (extended ? LAMP_SHIFT : 0)
        changed = true
      }
      if (active !== input.active || resting !== input.resting || night !== input.night || boosted !== input.boosted) {
        if (!active && input.active) pause = .6
        active = input.active
        resting = input.resting
        night = input.night
        boosted = input.boosted
        changed = true
      }
      const action = active ? input.effect : null
      const newEffect = action !== null && action.id !== effectId
      if (newEffect) {
        effectId = action.id
        targetIndex = action.index
        toolElapsed = 0
      } else if (!active) {
        targetIndex = null
        toolElapsed = 1
      }
      previewName = input.preview ?? ''
      const name = targetIndex === null ? previewName : input.effect?.model ?? previewName
      if (name !== toolName || tools.visible !== active || (action && toolElapsed === 0)) {
        if (tool) tool.visible = false
        tool = tools.children.find((node) => node.name === 'Potting' + name)
        if (tool) tool.visible = true
        toolName = name
        tools.visible = active
        toolPose(0)
        changed = true
      }
      for (const [i, slot] of slots.entries()) {
        slot.root.visible = i < INITIAL_POTS || extended
        const visual = input.pots[i]
        const key = visual ? title(visual.plant) + title(visual.stage) : ''
        if (key !== slot.key) {
          if (slot.plant) slot.root.remove(slot.plant)
          slot.plant = key ? take(key)?.clone() ?? null : null
          if (slot.plant) {
            slot.plant.position.y = .315
            slot.plant.rotation.y = i * .92
            slot.root.add(slot.plant)
          }
          slot.key = key
          changed = true
        }
        const wet = visual?.wet ?? false
        if (slot.isWet !== wet) {
          if (slot.dry) slot.dry.visible = !wet
          if (slot.wet) slot.wet.visible = wet
          if (wet && active && !(newEffect && action.index === i)) splash(slot.root.localToWorld(effect.set(0, .36, 0)))
          slot.isWet = wet
          changed = true
        }
        const ready = visual?.ready ?? false
        if (slot.ready !== ready) {
          if (slot.dew) slot.dew.visible = ready
          slot.ready = ready
          changed = true
        }
      }

      const next = active ? input.trip : null
      if (!sameTrip(next, pending)) {
        pending = next
        // 旧任务取消后不能沿用「已抵达」标记；下次仍按当前批次和位置判断。
        trip = null
        handled = false
        changed = true
      }
      return changed
    },
    step(dt: number, reduced: boolean, arrive: () => void, care?: (point: THREE.Vector3, fertilizer: boolean) => void): void {
      if (!active) return
      if (targetIndex !== null) {
        const before = toolElapsed
        toolElapsed = reduced ? 1 : Math.min(1, toolElapsed + dt / .92)
        toolPose(toolElapsed)
        if (!reduced && before < .45 && toolElapsed >= .45) {
          care?.(slots[targetIndex].root.localToWorld(effect.set(0, .37, 0)), toolName.startsWith('Feed'))
        }
        if (toolElapsed === 1) {
          targetIndex = null
          if (previewName !== toolName) {
            if (tool) tool.visible = false
            toolName = previewName
            tool = tools.children.find((node) => node.name === 'Potting' + toolName)
            if (tool) tool.visible = true
            toolPose(0)
          }
        }
      }
      if (!trip && pending) { trip = pending; pause = 0 }
      if (trip) {
        if (handled) return
        const [x, z] = POT_POSITIONS[trip.target]
        // 未到目标列时先回中缝，再转到对面盆边，避免穿过陶盆。
        const approachZ = Math.sign(z) * .23
        const crossing = Math.abs(snail.position.x - x) > .001 || snail.position.z * approachZ < 0
        if (!reduced && crossing && Math.abs(snail.position.z) > .001) move(snail.position.x, 0, dt, false)
        else if (!reduced && Math.abs(snail.position.x - x) > .001) move(x, 0, dt, false)
        else if (move(x, approachZ, dt, reduced)) {
          handled = true
          arrive()
        }
        return
      }
      if (reduced) { move(HOME_X, 0, 0, true, night); return }
      if (Math.abs(snail.position.z) > .001) { move(snail.position.x, 0, dt, false); return }
      if (night || (resting && !boosted)) {
        move(HOME_X, 0, dt, false, night)
        towardFarEnd = true
        pause = .6
      } else if (pause > 0) pause = Math.max(0, pause - dt)
      else if (move(towardFarEnd ? (extended ? 1.40 : .57) : -.74, 0, dt, false)) {
        towardFarEnd = !towardFarEnd
        pause = AISLE_PAUSE
      }
    },
    dispose() {
      for (const geometry of ownedGeometry) geometry.dispose()
      for (const material of ownedMaterials) material.dispose()
      group.removeFromParent()
    },
    pin(index: number) {
      return slots[index].root.localToWorld(label.set(0, .18, .28))
    },
  }
}
