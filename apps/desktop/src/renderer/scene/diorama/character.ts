// 苔苔的三维骨架：把 Blender 做的模型接到场景里，所有动作都在这里按程序叠加。
//
// 呼吸、眨眼、朝指针歪头、被摸时压扁回弹、跳一下、挥手、抬头看天、伸懒腰……季节配饰
// （冬天的围巾、春天的花、夏天的草帽、秋天的枫叶）跟着季节换。动作全部是可打断的：
// 新的动作直接从当前状态开始，不排队、不从头播。
import * as THREE from 'three'
import { createArmArticulation } from './arm-articulation'
import type { Season } from '../../../shared/types'
import type { PetEyes, PetSignature } from '../../../shared/pet-profile'
import type { CharacterMood } from '../character'

export type CharacterAction = CharacterMood | 'signature' | 'walk'

export interface CharacterOutfit {
  scarf: boolean
  hat: boolean
  flower: boolean
  gloves: boolean
}

export interface CharacterFrame {
  reduced: boolean
  season: Season
  cold: boolean
  temperature: number | null
  snowCover: number
  period: 'day' | 'night' | 'dawn' | 'dusk'
  outfit: CharacterOutfit
  /** 0..1：打瞌睡的深度。只有桌面宠物会传（夜里或久无人理时）；大厅里不传，按 0 算。 */
  doze?: number
  /** 场景驱动的站姿、步态、落座与端杯；不改变桌宠现有动作。 */
  directed?: { facing: number; scale: number; steps: number; walking: boolean; seated: number; sip: number; strideWeight: number; lean: number; inspect: number; reach: number; savor: number }
  /** 桌宠拖动或腾空时的姿态。倾角以弧度计，停住时回到零。 */
  transport?: { phase: 'drag' | 'air' | 'ground'; lean: number }
}

interface CharacterPlayOptions {
  once?: boolean
  /** 桌宠走路时由原生窗口推进位置，角色骨架只负责原地迈步。 */
  desktop?: { direction: -1 | 1; duration: number }
}

export interface CharacterRig {
  root: THREE.Group
  /** 停在地面的位置，也是移动时软影跟随的锚。 */
  ground: THREE.Vector3
  meshes: THREE.Mesh[]
  play(mood: CharacterAction, options?: CharacterPlayOptions): void
  setSignature(signature: PetSignature): void
  setLook(x: number, y: number): void
  /** 表情：圆眼 / 笑眼（收起圆眼与高光，换成弯弯的月牙）/ 亮眼（圆眼加星星高光）。 */
  setExpression(style: PetEyes): void
  update(dt: number, time: number, frame: CharacterFrame): void
  getMood(): CharacterAction
  mouth(): THREE.Vector3
  reachTeaGrip(target: THREE.Vector3, weight: number, out: THREE.Vector3): boolean
  head(): THREE.Vector3
  placeHit(stage: HTMLElement, hit: HTMLElement, camera: THREE.PerspectiveCamera): void
  dispose(): void
}

const DURATION: Partial<Record<CharacterAction, number>> = {
  pat: 1.0,
  jump: 0.85,
  wave: 1.5,
  lookUp: 1.6,
  wait: 1.8,
  shake: 0.7,
  stretch: 1.3,
  yawn: 1.5,
  drop: 0.8,
  rubEyes: 1.4,
  pick: 1.5,
  fail: 1.8,
  shiver: 1.6,
  walk: 2.5,
}

const SIGNATURE_DURATION: Record<PetSignature, number> = { moss: 2.3, naiwa: 2.6, bunny: 1.6, coal: 2.2 }

function ease(t: number): number {
  return t * t * (3 - 2 * t)
}

function ramp(value: number, from: number, to: number): number {
  return ease(THREE.MathUtils.clamp((value - from) / (to - from), 0, 1))
}

const NAIWA_STANCE = 0.62
const NAIWA_DESKTOP_CADENCE = 1.75

function naiwaStep(phase: number, distance: number) {
  // 支撑阶段随着身体前进等速向后，换脚时留出双脚同时着地的短暂间隔。
  const cycle = phase % 1
  if (cycle < NAIWA_STANCE) {
    return { forward: distance * (0.5 - cycle / NAIWA_STANCE), lift: 0, pitch: 0 }
  }
  const swing = (cycle - NAIWA_STANCE) / (1 - NAIWA_STANCE)
  const arc = Math.sin(swing * Math.PI) ** 2
  // 摆动两端接上支撑脚的速度。离地时略抬脚跟，落下前略抬脚尖。
  const tangent = -(1 - NAIWA_STANCE) / NAIWA_STANCE
  const forward = ease(swing) - 0.5 + tangent * swing * (1 - swing) * (1 - 2 * swing)
  return { forward: distance * forward, lift: arc, pitch: -arc * Math.sin(swing * Math.PI * 2) }
}

export function createCharacter(group: THREE.Group, position: THREE.Vector3, baseScale: number, walkOffset: THREE.Vector3): CharacterRig {
  const root = new THREE.Group()
  root.name = 'MossyRig'
  root.position.copy(position)
  root.scale.setScalar(baseScale)
  root.rotation.order = 'YXZ'
  root.add(group)

  const meshes: THREE.Mesh[] = []
  group.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) {
      const mesh = object as THREE.Mesh
      meshes.push(mesh)
      mesh.castShadow = true
      mesh.receiveShadow = false
    }
  })

  const find = <T extends THREE.Object3D>(name: string): T | null => group.getObjectByName(name) as T | null
  const eyes = find<THREE.Object3D>('Eyes')
  const eyeLights = find<THREE.Object3D>('EyeLights')
  let expression: PetEyes = 'open'
  const armL = find<THREE.Object3D>('ArmL')
  const armR = find<THREE.Object3D>('ArmR')
  const sprout = find<THREE.Object3D>('Sprout')
  const leafA = find<THREE.Object3D>('LeafA')
  const leafB = find<THREE.Object3D>('LeafB')
  const scarf = find<THREE.Object3D>('Scarf')
  const hat = find<THREE.Object3D>('StrawHat')
  const flower = find<THREE.Object3D>('Flower')
  const flowerCore = find<THREE.Object3D>('FlowerCore')
  const autumnLeaves = find<THREE.Object3D>('AutumnLeaves')
  const forearmL = find<THREE.Object3D>('ForearmL')
  const forearmR = find<THREE.Object3D>('ForearmR')
  const leftHand = find<THREE.Object3D>('HandL')
  const rightHand = find<THREE.Object3D>('HandR')
  const gloveL = find<THREE.Object3D>('GloveL')
  const gloveR = find<THREE.Object3D>('GloveR')
  const smile = find<THREE.Object3D>('Smile')
  const laughMouth = find<THREE.Object3D>('NaiwaLaughMouth')
  if (laughMouth) {
    laughMouth.visible = false
    laughMouth.castShadow = false
  }
  const body = find<THREE.Mesh>('Body')
  const sitShape = body?.morphTargetDictionary?.Sit
  // 两种模型的脚底原点相同，躯干底面却不同。落座时以实际坐骨位置而非脚底为锚。
  const seatContactY = sitShape === undefined ? 0.060 : 0.369
  const seatContact = new THREE.Vector3()
  const laughArms = [leftHand, rightHand, forearmL, forearmR, gloveL, gloveR]
    .map((part) => part as THREE.Mesh | null)
    .flatMap((part) => {
      const weights = part?.morphTargetInfluences
      const hug = part?.morphTargetDictionary?.Hug
      return weights && hug !== undefined ? [{ weights, hug }] : []
    })
  let happyEyes: THREE.Object3D | null = null
  const feet = (['L', 'R'] as const).map((side) => {
    const foot = find<THREE.Object3D>('Foot' + side)
    return {
      foot,
      y: foot?.position.y ?? 0,
      z: foot?.position.z ?? 0,
      stride: body?.morphTargetDictionary?.['Stride' + side],
      lift: body?.morphTargetDictionary?.['Lift' + side],
      pitch: body?.morphTargetDictionary?.['FootPitch' + side],
    }
  })
  const naiwaFeet = feet.every((foot) => foot.pitch !== undefined)
  const teaArmL = createArmArticulation(armL, 'L', !naiwaFeet)
  const teaArmR = createArmArticulation(armR, 'R', !naiwaFeet)
  const blush = group.getObjectByName('Blush') as THREE.Mesh | null
  if (blush) {
    // 腮红是贴在脸上的一层颜色：用透明材质，不投影。
    blush.castShadow = false
    const material = blush.material as THREE.MeshStandardMaterial
    material.transparent = true
    material.alphaTest = 0.01
  }
  for (const part of [eyes, eyeLights]) {
    if (part) (part as THREE.Mesh).castShadow = false
  }

  const ground = position.clone()
  const away = position.clone().add(walkOffset)
  const walkFrom = position.clone()
  let walkTo = away
  let walkYaw = 0
  let walkDistance = 0
  let desktopWalk: CharacterPlayOptions['desktop']
  let signature: PetSignature = 'moss'
  let mood: CharacterAction = 'idle'
  let moodTime = 0
  let lookX = 0
  let lookY = 0
  let lookTargetX = 0
  let lookTargetY = 0
  let blinkAt = 2.4 + Math.random() * 1.8
  let blinkT = -1

  const tmp = new THREE.Vector3()

  const dress = (outfit: CharacterOutfit): void => {
    if (scarf) scarf.visible = outfit.scarf
    if (hat) hat.visible = outfit.hat
    if (sprout) sprout.visible = !outfit.hat
    if (leafA) leafA.visible = !outfit.hat
    if (leafB) leafB.visible = !outfit.hat
    if (flower) flower.visible = outfit.flower
    if (flowerCore) flowerCore.visible = outfit.flower
    if (forearmL) forearmL.visible = outfit.gloves
    if (forearmR) forearmR.visible = outfit.gloves
    if (gloveL) gloveL.visible = outfit.gloves
    if (gloveR) gloveR.visible = outfit.gloves
    if (leftHand) leftHand.visible = !outfit.gloves
    if (rightHand) rightHand.visible = !outfit.gloves
  }

  const play = (next: CharacterAction, options?: CharacterPlayOptions): void => {
    if (next === 'walk' && mood === 'walk' && !options?.desktop) return
    desktopWalk = next === 'walk' ? options?.desktop : undefined
    if (desktopWalk) {
      ground.copy(position)
      walkYaw = desktopWalk.direction * 1.12
      walkDistance = desktopWalk.duration * 0.8
    } else if (next === 'walk') {
      walkFrom.copy(ground)
      walkTo = ground.distanceToSquared(away) < ground.distanceToSquared(position) ? position : away
      walkYaw = Math.atan2(walkTo.x - ground.x, walkTo.z - ground.z)
      walkDistance = Math.hypot(walkTo.x - ground.x, walkTo.z - ground.z)
    }
    mood = next
    moodTime = 0
  }

  const setSignature = (next: PetSignature): void => {
    if (next !== signature && mood === 'signature') play('idle')
    signature = next
  }

  const setLook = (x: number, y: number): void => {
    lookTargetX = THREE.MathUtils.clamp(x, -1, 1)
    lookTargetY = THREE.MathUtils.clamp(y, -1, 1)
  }

  const setExpression = (style: PetEyes): void => {
    expression = style
  }

  let dragPose = 0
  let airPose = 0

  const update = (dt: number, time: number, frame: CharacterFrame): void => {
    dress(frame.outfit)
    if (autumnLeaves) autumnLeaves.visible = frame.season === 'autumn' && !frame.outfit.hat
    const reduced = frame.reduced
    if (reduced && mood !== 'idle') play('idle')
    const doze = reduced ? 0 : THREE.MathUtils.clamp(frame.doze ?? 0, 0, 1)
    const phase = frame.transport?.phase
    const settle = 1 - Math.exp(-dt * 16)
    dragPose = reduced ? 0 : THREE.MathUtils.lerp(dragPose, Number(phase === 'drag'), settle)
    airPose = reduced ? 0 : THREE.MathUtils.lerp(airPose, Number(phase === 'air'), settle)

    // 指针跟随：平滑地追过去；减少动态时保持不动。
    const follow = reduced ? 0 : 1 - Math.exp(-dt * 6)
    lookX += (lookTargetX - lookX) * follow
    lookY += (lookTargetY - lookY) * follow

    // 眨眼
    if (!reduced) {
      if (blinkT >= 0) {
        blinkT += dt
        if (blinkT > 0.16) {
          blinkT = -1
          blinkAt = 2.2 + Math.random() * 3.2
        }
      } else {
        blinkAt -= dt
        if (blinkAt <= 0) blinkT = 0
      }
    }
    const blink = blinkT >= 0 ? 1 - Math.sin((blinkT / 0.16) * Math.PI) * 0.94 : 1

    // 动作叠加
    let sy = 1
    let sxz = 1
    let yOff = 0
    let yaw = reduced ? 0 : lookX * 0.17
    let pitch = reduced ? 0 : -lookY * 0.07
    let roll = reduced ? 0 : Math.sin(time * 0.62) * 0.014
    let armRaiseL = 0
    let armRaiseR = 0
    let eyeOpen = 1
    let laugh = 0
    let hug = 0
    let armForward = 0
    let armIn = 0
    let armLStep = 0
    let armRStep = 0
    let stepPhase = 0
    let stepStrength = 0
    let stepDistance = 0
    let hatTilt = 0
    let sproutZ = Math.sin(time * 1.9) * 0.055
    let sproutX = Math.sin(time * 1.35 + 1) * 0.035

    if (!reduced) {
      // 打瞌睡时呼吸放慢一点、深一点。
      const breath = Math.sin(time * (1.55 - 0.55 * doze))
      sy *= 1 + breath * (0.016 + 0.009 * doze)
      sxz *= 1 - breath * (0.007 + 0.004 * doze)
      armRaiseL += Math.sin(time * 1.1) * 0.04
      armRaiseR += Math.sin(time * 1.1 + 0.9) * 0.04
    }

    if (mood !== 'idle') {
      moodTime += dt
      const duration = desktopWalk?.duration ?? (mood === 'signature' ? SIGNATURE_DURATION[signature] : DURATION[mood] ?? 1.2)
      const p = Math.min(1, moodTime / duration)
      const t = moodTime
      const env = Math.sin(Math.PI * p)
      switch (mood) {
        case 'walk': {
          // 先转身再迈步。行走阶段匀速，中途被摸或拎起时停在脚下的位置。
          const turn = naiwaFeet && !desktopWalk
            ? ramp(p, 0, 0.12) * (1 - ramp(p, 0.85, 1))
            : ramp(p, 0, 0.17) * (1 - ramp(p, 0.81, 1))
          const progress = THREE.MathUtils.clamp((p - 0.12) / 0.73, 0, 1)
          if (!desktopWalk) ground.lerpVectors(walkFrom, walkTo, progress)
          yaw = THREE.MathUtils.lerp(yaw, walkYaw, turn)
          const stepProgress = desktopWalk ? p : progress
          stepStrength = ramp(stepProgress, 0, 0.12) * (1 - ramp(stepProgress, 0.88, 1))
          if (naiwaFeet) {
            const distance = walkDistance / (baseScale * group.scale.x)
            const cycles = desktopWalk ? duration * NAIWA_DESKTOP_CADENCE : Math.max(1, Math.round(distance / 0.40))
            stepPhase = (stepProgress * cycles + 0.31) * Math.PI * 2
            stepDistance = Math.min(0.34, distance * NAIWA_STANCE / cycles)
            // 呼吸和摆臂带出重心变化，根节点留在地表，免得支撑脚跟着悬空或穿地。
            pitch *= 1 - turn
            roll *= 1 - turn
            const weight = Math.cos(stepPhase * 2) * 0.012 * stepStrength
            sy *= 1 - weight
            sxz *= 1 + weight * 0.45
            armLStep = Math.cos(stepPhase) * 0.10 * stepStrength
          } else {
            pitch += 0.045 * turn
            stepPhase = desktopWalk ? t * Math.PI * 2.65 : progress * Math.PI * (walkDistance < 0.7 ? 2 : 4)
            yOff += (1 - Math.cos(stepPhase * 2)) * 0.018 * stepStrength
            roll += Math.sin(stepPhase) * 0.052 * stepStrength
            armLStep = 0.23 * Math.sin(stepPhase) * stepStrength
          }
          armRStep = -armLStep
          sproutX += Math.cos(stepPhase) * 0.14 * stepStrength
          break
        }
        case 'signature': {
          switch (signature) {
            case 'naiwa': {
              const gather = ramp(p, 0, 0.18) * (1 - ramp(p, 0.83, 1))
              laugh = ramp(p, 0.16, 0.30) * (1 - ramp(p, 0.77, 0.93))
              const pulse = Math.sin((p - 0.19) * Math.PI * 7)
              pitch += laugh * (-0.045 - 0.20 * pulse)
              roll += (0.032 - 0.056 * pulse) * laugh
              yaw -= 0.24 * gather
              sy *= 1 - (0.057 + 0.042 * pulse) * laugh
              sxz *= 1 + (0.036 + 0.016 * pulse) * laugh
              eyeOpen = 1 - Math.max(0.86 * laugh, 0.25 * gather)
              hug = gather
              armForward = -0.036 * pulse * laugh
              armIn = 0.024 * pulse * laugh
              armRaiseL += 0.028 * pulse * laugh
              armRaiseR -= 0.032 * pulse * laugh
              break
            }
            case 'moss': {
              const reach = ramp(p, 0, 0.23) * (1 - ramp(p, 0.58, 0.81))
              const bounce = ramp(p, 0.54, 0.62) * (1 - ramp(p, 0.76, 1))
              const flick = Math.sin((p - 0.54) * Math.PI * 13)
              armRaiseR += (1.73 + 0.12 * Math.sin(t * 14)) * reach
              yaw += 0.28 * reach
              roll -= 0.14 * reach
              pitch += 0.10 * reach
              sproutZ += -0.38 * reach + 0.29 * flick * bounce
              sproutX -= 0.30 * reach
              hatTilt = -0.12 * reach + 0.07 * flick * bounce
              eyeOpen -= 0.86 * reach
              break
            }
            case 'bunny': {
              const hop = Math.max(0, Math.sin(Math.PI * THREE.MathUtils.clamp(p / 0.43, 0, 1))) * 0.30
                + Math.max(0, Math.sin(Math.PI * THREE.MathUtils.clamp((p - 0.46) / 0.46, 0, 1))) * 0.43
              yOff += hop
              yaw += 0.34 * Math.sin(p * Math.PI * 2) * env
              roll += 0.23 * Math.sin(p * Math.PI * 2) * env
              armRaiseL += hop * 1.5
              armRaiseR += hop * 1.5
              sproutX -= hop * 0.65
              break
            }
            case 'coal': {
              const curl = ramp(p, 0, 0.24) * (1 - ramp(p, 0.61, 0.93))
              sy *= 1 - 0.27 * curl
              sxz *= 1 + 0.08 * curl
              pitch += 0.18 * curl
              yaw -= 0.46 * curl
              roll -= 0.14 * curl
              eyeOpen -= 0.91 * curl
              armForward = -0.34 * curl
              armIn = -0.50 * curl
              armRaiseL -= 0.23 * curl
              armRaiseR -= 0.23 * curl
              sproutZ -= 0.28 * curl
              break
            }
          }
          break
        }
        case 'pat': {
          const spring = Math.exp(-4.2 * t) * Math.cos(12 * t)
          sy *= 1 - 0.24 * spring
          sxz *= 1 + 0.12 * spring
          if (t < 0.5) eyeOpen = 0.1 + 0.9 * ease(Math.max(0, (t - 0.28) / 0.22))
          armRaiseL += 0.35 * env
          armRaiseR += 0.35 * env
          roll += Math.sin(t * 22) * 0.02 * Math.exp(-t * 3)
          break
        }
        case 'jump': {
          yOff = 4 * p * (1 - p) * 0.62
          const stretch = Math.sin(Math.PI * p)
          sy *= 1 + 0.13 * stretch * (p < 0.82 ? 1 : 0.2)
          sxz *= 1 - 0.06 * stretch
          if (p > 0.8) {
            const land = (p - 0.8) / 0.2
            sy *= 1 - 0.16 * Math.sin(Math.PI * land)
            sxz *= 1 + 0.09 * Math.sin(Math.PI * land)
          }
          armRaiseL += 0.9 * env
          armRaiseR += 0.9 * env
          eyeOpen = 0.85 + 0.15 * (1 - env)
          break
        }
        case 'wave': {
          armRaiseR += 1.35 + Math.sin(t * 10.5) * 0.38
          roll += -0.05 * env
          yaw += 0.05 * env
          break
        }
        case 'lookUp': {
          pitch += -0.22 * env
          yaw *= 0.4
          eyeOpen = 0.92
          sproutZ += 0.12 * env
          break
        }
        case 'wait': {
          yaw += Math.sin(t * 2.6) * 0.16 * env
          break
        }
        case 'shake': {
          yaw += Math.sin(t * 34) * 0.07 * Math.exp(-t * 3.4)
          roll += Math.sin(t * 28 + 0.8) * 0.03 * Math.exp(-t * 3.4)
          break
        }
        case 'stretch': {
          sy *= 1 + 0.12 * env
          sxz *= 1 - 0.04 * env
          armRaiseL += 0.95 * env
          armRaiseR += 0.95 * env
          eyeOpen = 1 - 0.55 * env
          break
        }
        case 'yawn': {
          sy *= 1 + 0.05 * env
          pitch += -0.08 * env
          eyeOpen = 1 - 0.7 * env
          break
        }
        case 'drop': {
          // 落地：先压扁再弹起，两次小回弹后稳稳收在原来的比例上（旧的写法收在 0.88，
          // 动作结束时会被待机硬生生拉回 1，看起来像跳了一下）。
          const spring = Math.exp(-4.4 * t) * Math.cos(13.5 * t)
          sy *= 1 - 0.24 * spring
          sxz *= 1 + 0.13 * spring
          eyeOpen = 0.82
          break
        }
        case 'rubEyes': {
          armRaiseR += 0.95 * env + Math.sin(t * 12) * 0.1
          eyeOpen = 0.25 + 0.3 * (1 - env)
          roll += Math.sin(t * 6) * 0.02
          break
        }
        case 'pick': {
          yOff += 0.06 * env
          armRaiseL += 0.12 * env
          armRaiseR += 0.20 * env
          break
        }
        case 'fail': {
          pitch += 0.12 * env
          sy *= 1 - 0.05 * env
          armRaiseL -= 0.2 * env
          armRaiseR -= 0.2 * env
          eyeOpen = 1 - 0.45 * env
          break
        }
        case 'shiver': {
          yaw += Math.sin(t * 42) * 0.012
          sxz *= 1 + Math.sin(t * 42) * 0.008
          armRaiseL += 0.2 * env
          armRaiseR += 0.2 * env
          break
        }
      }
      if (p >= 1) {
        play('idle')
      }
    }

    // 打瞌睡：头慢慢垂下去一点，眼睛几乎合上，小芽也跟着耷拉下来，偶尔轻轻晃一下。
    if (!reduced && doze > 0 && mood === 'idle') {
      yaw *= 1 - 0.8 * doze
      pitch += 0.11 * doze
      roll += Math.sin(time * 0.45) * 0.022 * doze
      eyeOpen *= 1 - 0.92 * doze
      sproutZ -= 0.2 * doze + Math.sin(time * 0.95) * 0.018 * doze
      armRaiseL -= 0.08 * doze
      armRaiseR -= 0.08 * doze
    }

    // 冷的时候轻轻缩着一点
    const coldShiver = frame.temperature !== null ? frame.temperature <= 0 : frame.snowCover > 0.5
    if (!reduced && coldShiver && mood === 'idle') sxz *= 1 - 0.006 + Math.sin(time * 1.55) * 0.004

    if (!reduced && frame.transport) {
      const lean = frame.transport.lean
      const sway = Math.sin(time * 3.2)
      const weight = dragPose + airPose
      const lag = lean * (0.70 * dragPose + airPose)
      // 拖住时掌心垂在身侧。松手后双腕稍向前，左右臂按甩出的方向错开。
      armRaiseL = THREE.MathUtils.lerp(armRaiseL, 0.04, weight) + 0.14 * airPose - lag
      armRaiseR = THREE.MathUtils.lerp(armRaiseR, 0.08, weight) + 0.20 * airPose + lag
      armForward *= 1 - weight
      armIn *= 1 - weight
      armLStep = armLStep * (1 - weight) + (0.04 + 0.025 * sway) * dragPose + 0.12 * airPose + lag
      armRStep = armRStep * (1 - weight) + (0.09 - 0.025 * sway) * dragPose + 0.21 * airPose - lag
      hug = THREE.MathUtils.lerp(hug, 0.15, weight) + 0.10 * airPose
      yOff += 0.045 * dragPose + 0.075 * airPose
      roll += lean + 0.02 * sway * dragPose
      pitch += -0.07 * airPose
    }

    const directed = frame.directed
    if (directed) {
      yaw = directed.facing
      const { seated, sip, lean, inspect, reach, savor } = directed
      // 落座是收腿和重心下沉，不是让头身一起缩成迷你版。
      sy *= 1 - (naiwaFeet ? 0.09 : 0.075) * seated
      // 先移重心，再缓缓坐实。喝茶由头身主动凑近杯沿，不用后仰来暗示吞咽。
      pitch = -0.035 * seated + 0.155 * lean + 0.09 * inspect + 0.09 * reach + 0.04 * sip + 0.042 * savor
      roll = -0.075 * reach - 0.024 * lean
      armForward -= 0.10 * seated + 0.24 * lean
      armLStep -= 0.10 * seated + 0.06 * lean + 0.06 * sip
      armRaiseL -= 0.13 * lean
      armRaiseR -= 0.09 * lean
      yOff -= 0.05 * lean * (1 - seated)
      eyeOpen *= 1 - 0.20 * sip - 0.32 * savor
      if (!reduced && directed.walking) {
        stepStrength = 0.76 * directed.strideWeight
        stepPhase = (directed.steps + 0.32) * Math.PI * 2
        stepDistance = 0.23
        armLStep += Math.cos(stepPhase) * directed.strideWeight * (naiwaFeet ? 0.09 : 0.15)
        armRStep -= Math.cos(stepPhase) * directed.strideWeight * (naiwaFeet ? 0.09 : 0.15)
        if (!naiwaFeet) yOff += (1 - Math.cos(stepPhase * 2)) * directed.strideWeight * 0.013
      }
      yOff *= directed.scale
    }

    root.position.copy(ground)
    root.position.y += yOff
    root.rotation.set(pitch, yaw, roll)
    root.scale.set(baseScale * sxz, baseScale * sy, baseScale * sxz).multiplyScalar(directed?.scale ?? 1)
    if (directed?.seated) {
      // 用当前体型、呼吸和前倾变换接触点，避免喝茶前探把臀部抬离凳面。
      seatContact.set(0, seatContactY * group.scale.y * root.scale.y, 0).applyQuaternion(root.quaternion)
      root.position.y -= seatContact.y * directed.seated
    }

    const eyeY = Math.max(0.08, eyeOpen * (reduced ? 1 : blink))
    const happy = expression === 'happy'
    happyEyes ??= find<THREE.Object3D>('PetHappyEyes')
    if (happyEyes) happyEyes.visible = happy || laugh > 0.53
    if (eyes) {
      eyes.visible = !happy && laugh <= 0.53
      eyes.scale.y = eyeY
    }
    if (eyeLights) {
      eyeLights.visible = !happy && eyeY > 0.2 && laugh <= 0.53
      eyeLights.scale.y = eyeY
    }
    if (laughMouth) {
      laughMouth.visible = laugh > 0.35
      laughMouth.scale.set(0.90 + 0.10 * laugh, 0.65 + 0.35 * laugh, 1)
      if (smile) smile.visible = !laughMouth.visible
    }
    if (armL) armL.rotation.set(armForward + armLStep, -armIn, -armRaiseL, 'YXZ')
    if (armR) armR.rotation.set(armForward + armRStep, armIn, armRaiseR, 'YXZ')
    teaArmL?.reset((directed?.lean ?? 0) * 0.29 + (directed?.seated ?? 0) * 0.14)
    teaArmR?.reset((directed?.lean ?? 0) * 0.36 + (directed?.seated ?? 0) * 0.06)
    for (const arm of laughArms) arm.weights[arm.hug] = hug
    if (hat) hat.rotation.z = hatTilt
    const sit = directed?.seated ?? 0
    if (sitShape !== undefined && body?.morphTargetInfluences) body.morphTargetInfluences[sitShape] = sit
    for (const [i, { foot, y, z, stride, lift, pitch: footPitch }] of feet.entries()) {
      const phase = stepPhase + i * Math.PI
      if (naiwaFeet && body?.morphTargetInfluences && stride !== undefined && lift !== undefined && footPitch !== undefined) {
        const step = naiwaStep(phase / (Math.PI * 2), stepDistance)
        const walk = stepStrength * (1 - sit)
        body.morphTargetInfluences[stride] = walk * step.forward / 0.18
        body.morphTargetInfluences[lift] = walk * step.lift
        body.morphTargetInfluences[footPitch] = walk * step.pitch
        continue
      }
      const stepCount = walkDistance < 0.7 ? 2 : 4
      const travel = directed ? 0.72 : Math.min(1, walkDistance / (stepCount * 0.44 * baseScale * group.scale.x))
      const forward = -Math.cos(phase) * stepStrength * travel
      const up = Math.max(0, Math.sin(phase)) * stepStrength
      if (foot) {
        foot.position.set(foot.position.x, y + 0.17 * up - 0.047 * sit, z + 0.21 * forward + 0.25 * sit)
        foot.rotation.x = -0.23 * up + 0.79 * sit
      }
      if (body?.morphTargetInfluences) {
        if (stride !== undefined) body.morphTargetInfluences[stride] = forward
        if (lift !== undefined) body.morphTargetInfluences[lift] = up
      }
    }
    if (sprout) {
      sprout.rotation.z = sproutZ + armRaiseR * 0.04
      sprout.rotation.x = sproutX
    }
    if (leafA) leafA.rotation.z = Math.sin(time * 2.15 + 0.3) * 0.09 + sproutZ * 0.6
    if (leafB) leafB.rotation.z = Math.sin(time * 2.3 + 1.6) * 0.08 + sproutZ * 0.5
    // 走路/跳时叶片有一点滞后
    if (mood === 'jump') {
      const lag = Math.sin(Math.PI * Math.min(1, moodTime / 0.85)) * 0.22
      if (sprout) sprout.rotation.x -= lag
    }

    root.updateMatrixWorld(true)
    tmp.set(0, 0, 0).applyMatrix4(root.matrixWorld)
  }

  const mouthOut = new THREE.Vector3()
  const mouth = (): THREE.Vector3 => {
    if (smile) return smile.getWorldPosition(mouthOut)
    return root.getWorldPosition(mouthOut)
  }
  const head = (): THREE.Vector3 => {
    root.updateMatrixWorld(true)
    return group.localToWorld(new THREE.Vector3(0, 2.35, 0))
  }

  const placeHit = (stage: HTMLElement, hit: HTMLElement, camera: THREE.PerspectiveCamera): void => {
    root.updateMatrixWorld(true)
    camera.updateMatrixWorld()
    const w = stage.clientWidth
    const h = stage.clientHeight
    if (w === 0 || h === 0) return
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (const x of [-0.89, 0.89]) {
      for (const y of [0.0, 2.4]) {
        for (const z of [-0.68, 0.77]) {
          tmp.set(x, y, z).applyMatrix4(group.matrixWorld).project(camera)
          const px = (tmp.x + 1) * 0.5 * w
          const py = (1 - tmp.y) * 0.5 * h
          left = Math.min(left, px)
          right = Math.max(right, px)
          top = Math.min(top, py)
          bottom = Math.max(bottom, py)
        }
      }
    }
    // 留一点点余量，好点到。
    const pad = 6
    Object.assign(hit.style, {
      left: `${Math.round(left - pad)}px`,
      top: `${Math.round(top - pad)}px`,
      width: `${Math.round(right - left + pad * 2)}px`,
      height: `${Math.round(bottom - top + pad * 2)}px`,
    })
    stage.style.setProperty('--pet-top', `${Math.round(top)}px`)
    stage.style.setProperty('--pet-right', `${Math.round(right)}px`)
    stage.style.setProperty('--pet-left', `${Math.round(left)}px`)
    stage.style.setProperty('--pet-bottom', `${Math.round(bottom)}px`)
  }

  const dispose = (): void => {
    group.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (mesh.isMesh) mesh.geometry.dispose()
    })
  }

  return { root, ground, meshes, play, setSignature, setLook, setExpression, update, getMood: () => mood,
    mouth, reachTeaGrip(target, weight, out) { if (!teaArmR) return false; teaArmR.reach(target, weight, out); return true },
    head, placeHit, dispose }
}
