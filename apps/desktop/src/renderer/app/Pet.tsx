import { modelConfigForScene } from '../../shared/ai-models'
// 桌面宠物窗口：三维宠物，站在透明的窗口里。
//
// 模型和材质与大厅共用（GLB + materials.ts），动作也是同一套程序动作
// （diorama/character.ts）。窗口背景透明，只有苔苔和它脚下的那团柔和阴影；鼠标在透明的地方
// 直接穿过去。它一样可以拖动、单击摸一摸、双击跳一下说一句、三击歇一会儿、右键出菜单。
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { PetLineRequest } from '../../shared/ai'
import { APP_NAME } from '../../shared/brand'
import { CHARACTER_NAME } from '../../shared/character'
import { petCompanionLineAllowed, sanitizePetCompanion, type PetCompanionLine } from '../../shared/pet-companion'
import { DEFAULT_PET_PROFILE, samePetProfile, sanitizePetProfile, type PetProfile } from '../../shared/pet-profile'
import { solarTermStage } from '../../shared/solar-terms'
import type { OutfitItem, OutfitState, Season, Settings, WeatherKind, WeatherState } from '../../shared/types'
import { localMinutes, localParts, sampleSky } from '../scene/astronomy'
import { neutralSky, resolveDaylight } from '../scene/daylight'
import type { CharacterAction, CharacterFrame, CharacterRig } from '../scene/diorama/character'
import { createMaterials, disposeMaterials, type DioramaMaterials, type SharedUniforms } from '../scene/diorama/materials'
import { createPetModels, loadPetModels } from '../scene/diorama/mossy'
import { mapWeather } from '../scene/weather'
import { getApi } from './bridge'
import { seasonForMonth, winterCold } from './describe'
import { seasonalOutfit } from './garden'
import { changeLine, helloLine, lineContextFacts, observationLine, petVoice, reactionLine, type LineContext, type PetVoice } from './lines'

const WIDTH = 240
const HEIGHT = 300
/** How long the jump takes (same as the rig's own jump duration), for the shadow and bubble. */
const JUMP_MS = 850
/** Pointer travel, in pixels, before a press becomes a drag. */
const DRAG_THRESHOLD = 4
/** Clicks no further apart than this count as one run of taps. */
const MULTI_CLICK_MS = 1200
/** How long it rests with its eyes closed after a third tap. */
const REST_MS = 2000
/** After the rest, a run of taps still gets no answer for this long. */
const REST_QUIET_MS = 2500
/** Older than this, a snapshot is still on the bubble but no longer on the character. */
const SCENE_WEATHER_MAX_AGE = 6 * 3_600_000
/** Where the face is in the window, and how far the pointer must be from it to turn the gaze all the way. */
const FACE_X = WIDTH / 2
const FACE_Y = 190
const LOOK_RANGE = 95
/** 镜头：让苔苔在 240×300 的窗口里大约占 185 像素高，脚落在阴影上，头顶留给气泡。 */
const CAM_TARGET_Y = 1.67
const CAM_DISTANCE = 7.11
const CAM_FOV = 30
/** 自主小动作的节奏：第一次多久之后，以及之后每次的间隔（毫秒）。 */
const IDLE_FIRST_MS: readonly [number, number] = [13000, 22000]
const IDLE_EVERY_MS: readonly [number, number] = [22000, 44000]
/** 久无人理多久之后容易打瞌睡：夜里短一些，白天要更久。 */
const DOZE_NIGHT_IDLE_MS = 30_000
const DOZE_DAY_IDLE_MS = 150_000
const DOZE_MS: readonly [number, number] = [13_000, 24_000]
/** 释放速度只取最近的指针轨迹，停顿之后松手会直落。 */
const THROW_SAMPLE_MS = 115
const THROW_IDLE_MS = 85
/** 落地时影子弹一下的时长，和 pet.css 里的 pet-shadow-land 一致。 */
const LANDING_MS = 560

const AUTO_ACTIONS = ['lookUp', 'stretch', 'wait', 'yawn', 'shiver', 'shake', 'doze', 'signature', 'walk'] as const
type AutoAct = typeof AUTO_ACTIONS[number]

const SEASON_WORD: Record<Season, string> = { spring: '春天', summer: '夏天', autumn: '秋天', winter: '冬天' }
const OUTFIT_ORDER: readonly OutfitItem[] = ['hat', 'flower', 'scarf', 'gloves']
const OUTFIT_WORD: Record<OutfitItem, string> = { hat: '草帽', flower: '头花', scarf: '围巾', gloves: '手套' }

const randomBetween = (range: readonly [number, number]): number => range[0] + Math.random() * (range[1] - range[0])

/** 装扮变了之后说的一句短话：新戴上的那件优先；只摘了东西就说摘下了什么。 */
function outfitLine(before: OutfitState, after: OutfitState): string | null {
  const added = OUTFIT_ORDER.find((item) => after[item] && !before[item])
  if (added) {
    const lines: Record<OutfitItem, string> = { scarf: '围巾系好了。', hat: '草帽戴好了。', flower: '头花戴好了。', gloves: '手套暖和。' }
    return lines[added]
  }
  const removed = OUTFIT_ORDER.find((item) => before[item] && !after[item])
  return removed ? `把${OUTFIT_WORD[removed]}摘下来了。` : null
}

/** 写进模型素材里的装扮描述。 */
function outfitWords(state: OutfitState): string {
  const worn = OUTFIT_ORDER.filter((item) => state[item]).map((item) => OUTFIT_WORD[item])
  return worn.length > 0 ? `戴着${worn.join('、')}` : '什么也没戴'
}

/** 不同时段的小舞台灯光：白天暖亮、夜里偏冷偏暗并带一点暖色主光、晨昏带霞光。 */
const PERIOD_LIGHTS: Record<CharacterFrame['period'], { hemiSky: string; hemiGround: string; hemi: number; key: string; keyI: number; rim: string; rimI: number; env: number }> = {
  day: { hemiSky: '#fff4e6', hemiGround: '#93a2b5', hemi: 1.25, key: '#fff0da', keyI: 2.5, rim: '#bcd2ff', rimI: 0.9, env: 0.55 },
  dawn: { hemiSky: '#ffeee0', hemiGround: '#9a93a8', hemi: 1.15, key: '#ffe2c0', keyI: 2.35, rim: '#c6c6ff', rimI: 1.0, env: 0.5 },
  dusk: { hemiSky: '#ffead9', hemiGround: '#958da6', hemi: 1.1, key: '#ffdcb8', keyI: 2.3, rim: '#c2c4ff', rimI: 1.05, env: 0.48 },
  night: { hemiSky: '#dfe6ff', hemiGround: '#6d7590', hemi: 0.9, key: '#ffedd4', keyI: 1.85, rim: '#9db8ff', rimI: 1.25, env: 0.42 },
}

type PuffKind = 'heart' | 'spark' | 'zzz'

/** 小粒子贴图：被摸时冒的小爱心、跳起来时的星光、歇一会儿时飘起来的 z。 */
function spriteTexture(kind: PuffKind): THREE.CanvasTexture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D canvas unavailable')
  if (kind === 'heart') {
    ctx.fillStyle = '#ff8ea6'
    ctx.strokeStyle = 'rgba(255,255,255,0.92)'
    ctx.lineWidth = 3
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(32, 53)
    ctx.bezierCurveTo(10, 39, 7, 22, 20, 15)
    ctx.bezierCurveTo(27, 11, 32, 16, 32, 22)
    ctx.bezierCurveTo(32, 16, 37, 11, 44, 15)
    ctx.bezierCurveTo(57, 22, 54, 39, 32, 53)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    ctx.beginPath()
    ctx.ellipse(22, 24, 4.5, 3, -0.6, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'spark') {
    ctx.fillStyle = '#ffecae'
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'
    ctx.lineWidth = 2.5
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(32, 5)
    ctx.quadraticCurveTo(36, 26, 59, 32)
    ctx.quadraticCurveTo(36, 38, 32, 59)
    ctx.quadraticCurveTo(28, 38, 5, 32)
    ctx.quadraticCurveTo(28, 26, 32, 5)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#fff7de'
    ctx.beginPath()
    ctx.arc(32, 32, 5, 0, Math.PI * 2)
    ctx.fill()
  } else {
    ctx.font = '800 44px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 6
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'
    ctx.lineJoin = 'round'
    ctx.strokeText('z', 32, 34)
    ctx.fillStyle = '#9cc0ee'
    ctx.fillText('z', 32, 34)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function Pet() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const petRef = useRef<HTMLDivElement>(null)
  const [bubble, setBubble] = useState<string | null>(null)
  const [newsBubble, setNewsBubble] = useState(false)
  const [newsHint, setNewsHint] = useState(false)
  const [thinking, setThinking] = useState(false)
  const [petName, setPetName] = useState(CHARACTER_NAME)
  const [mood, setMood] = useState<CharacterAction>('idle')
  const [pressed, setPressed] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [lifted, setLifted] = useState(false)
  const [hopping, setHopping] = useState(false)
  const [landing, setLanding] = useState(false)
  const [gliding, setGliding] = useState(false)
  const [dozing, setDozing] = useState(false)
  const [still, setStill] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [solidBubble, setSolidBubble] = useState(() => matchMedia('(prefers-reduced-transparency: reduce)').matches)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const api = getApi()
    const systemReduced = matchMedia('(prefers-reduced-motion: reduce)')
    const systemReducedTransparency = matchMedia('(prefers-reduced-transparency: reduce)')
    // Until the saved settings say otherwise, the system's own wish for less motion is followed.
    let reduced = systemReduced.matches
    let saved: Settings | null = null
    let weather: WeatherState = { status: 'none', snapshot: null, message: null }
    let outfit: OutfitState | null = null
    let seasonNow: Season = 'spring'
    let coldNow = false
    let periodNow: CharacterFrame['period'] = 'day'
    let temperatureNow: number | null = null
    let today: LineContext = { snapshot: null, period: 'day', minutesToSunset: null, days: 0, located: false }
    let shownMood: CharacterAction | null = null
    let shownGroundX = Number.NaN
    let bubbleTimer = 0
    let hopTimer = 0
    let minuteTimer = 0
    let lastHello = -Infinity
    /** 气泡里此刻有字或在等模型写词；自主小动作有台词时会避开。 */
    let speaking = false
    // 自主小动作：上次被用户碰过的时间、下一次小动作的时间，以及正在打瞌睡的状态。
    let idleSince = performance.now()
    let nextAutoAt = performance.now() + randomBetween(IDLE_FIRST_MS)
    let lastAuto: AutoAct | null = null
    let nextWalkAt = idleSince + 11_000
    let dozeNow = 0
    let dozeTarget = 0
    let dozingNow = false
    let dozeUntil = 0
    let zzzAt = 0
    // 档案读出来的语气与口头禅（模型关着时的内置台词用），以及上一次看到的天气种类。
    let voice: PetVoice = petVoice(DEFAULT_PET_PROFILE)
    let lastWeatherKind: WeatherKind | null = null
    let followTimer = 0
    let landingTimer = 0
    // A run of taps: how many there have been, when the last one was, and when the pet is resting or winding down.
    let taps = 0
    let lastTap = -Infinity
    let restUntil = -Infinity
    let quietUntil = -Infinity
    let disposed = false

    // Three.js 的东西等模型加载好了再建。
    let renderer: THREE.WebGLRenderer | null = null
    let scene: THREE.Scene | null = null
    let camera: THREE.PerspectiveCamera | null = null
    let rig: CharacterRig | null = null
    let petModels: ReturnType<typeof createPetModels> | null = null
    let materials: DioramaMaterials | null = null
    let envRT: THREE.WebGLRenderTarget | null = null
    let pmrem: THREE.PMREMGenerator | null = null
    let envGeo: THREE.BufferGeometry | null = null
    let envMat: THREE.ShaderMaterial | null = null
    let frameRequest = 0
    let needsUpdate = true
    let last = performance.now()
    let time = 0
    let lookXTarget = 0
    let lookYTarget = 0
    let lookUntil = 0
    // 拖动时身子跟着甩动的角度（度），以及这一下拖动的速度估算。
    let tiltNow = 0
    let tiltTarget = 0
    let lastPointerX = 0
    let lastMoveAt = 0
    let velX = 0
    let flying = false
    let walking: { direction: -1 | 1; duration: number } | null = null
    const petEl = petRef.current
    let hemi: THREE.HemisphereLight | null = null
    let keyLight: THREE.DirectionalLight | null = null
    let rimLightRef: THREE.DirectionalLight | null = null
    const lightTmp = new THREE.Color()
    interface Puff {
      sprite: THREE.Sprite
      mat: THREE.SpriteMaterial
      kind: PuffKind
      /** 秒；负数表示没在用。 */
      life: number
      max: number
      vx: number
      vy: number
      vz: number
      peak: number
      sway: number
      phase: number
    }
    const puffs: Puff[] = []
    const raycaster = new THREE.Raycaster()
    const pointerNdc = new THREE.Vector2()
    const cleanups: (() => void)[] = []

    let automaticLine = false
    let currentCompanionLine: PetCompanionLine | undefined
    let waitingNews: Extract<PetCompanionLine, { kind: 'news' }> | undefined
    let chatOpen = false
    const canShowCompanion = (line: PetCompanionLine): boolean =>
      !disposed && saved !== null && !drag && !flying && !chatOpen && !saved.petDoNotDisturb &&
      petCompanionLineAllowed(line, sanitizePetCompanion(saved.petCompanion))
    const showCompanion = (line: PetCompanionLine): void => {
      say(line.text, line.kind === 'news' ? 16000 : 7800, true, line)
    }
    const say = (text: string, ms: number, automatic = false, companion?: PetCompanionLine): void => {
      waitingNews = undefined
      automaticLine = automatic
      currentCompanionLine = companion
      setNewsBubble(companion?.kind === 'news')
      setNewsHint(false)
      setThinking(false)
      setBubble(text)
      speaking = true
      window.clearTimeout(bubbleTimer)
      bubbleTimer = window.setTimeout(() => {
        speaking = false
        currentCompanionLine = undefined
        if (waitingNews && canShowCompanion(waitingNews)) {
          showCompanion(waitingNews)
          return
        }
        waitingNews = undefined
        setNewsBubble(false)
        setBubble(null)
      }, ms)
    }

    /** 模型对话开着时请接口写一句；失败、超时或没开时退回内置句子。等模型的时候气泡里先转三个小点。 */
    let lineSeq = 0
    const clearAutomaticBubble = (): void => {
      waitingNews = undefined
      if (!speaking || !automaticLine) return
      lineSeq += 1
      window.clearTimeout(bubbleTimer)
      currentCompanionLine = undefined
      setNewsBubble(false)
      setBubble(null)
      setThinking(false)
      speaking = false
    }
    const sayAi = (kind: PetLineRequest['kind'], facts: string, fallback: () => string, ms: number, automatic = false): void => {
      if (automatic && (saved?.petDoNotDisturb || chatOpen)) return
      waitingNews = undefined
      automaticLine = automatic
      currentCompanionLine = undefined
      setNewsBubble(false)
      const model = saved && modelConfigForScene(saved, 'line')
      const seq = ++lineSeq
      if (!(model?.enabled && model.baseUrl.trim() !== '' && model.model.trim() !== '')) {
        say(fallback(), ms, automatic)
        return
      }
      let settled = false
      window.clearTimeout(bubbleTimer)
      setBubble(null)
      speaking = true
      setThinking(true)
      const slow = window.setTimeout(() => {
        if (!disposed && !settled && seq === lineSeq && !(automatic && saved?.petDoNotDisturb)) say(fallback(), ms, automatic)
      }, 3600)
      const finish = (text: string, isModel: boolean): void => {
        window.clearTimeout(slow)
        if (disposed || seq !== lineSeq || (automatic && saved?.petDoNotDisturb)) return
        if (isModel || !settled) {
          settled = true
          say(text, ms, automatic)
        }
      }
      void api
        .generatePetLine({ kind, facts })
        .then((result) => finish(result.ok && result.text ? result.text : fallback(), Boolean(result.ok && result.text)))
        .catch(() => finish(fallback(), false))
    }

    /** The shadow is whole again: the hop is over, or something else has taken its place. */
    const ground = (): void => {
      window.clearTimeout(hopTimer)
      setHopping(false)
    }

    /** 冒几粒小粒子：被摸时的小爱心、跳起来时的星光、歇一会儿时飘起来的 z。 */
    const burst = (kind: PuffKind, count: number): void => {
      if (reduced || !rig) return
      const origin = rig.head()
      let made = 0
      for (const p of puffs) {
        if (made >= count) break
        if (p.kind !== kind || p.life >= 0) continue
        p.life = 0
        p.max = kind === 'zzz' ? 2.0 : 1.0 + Math.random() * 0.25
        // 从头顶两侧冒出来，往两边散开，不躲在气泡后面。
        const side = made % 2 === 0 ? 1 : -1
        p.sprite.position.set(origin.x + side * (0.16 + Math.random() * 0.3), origin.y - (kind === 'zzz' ? 0.5 : 0.4) + Math.random() * 0.16, origin.z + 0.25)
        p.vx = side * (kind === 'zzz' ? 0.16 + Math.random() * 0.12 : 0.3 + Math.random() * 0.25)
        p.vy = kind === 'zzz' ? 0.46 : 0.78 + Math.random() * 0.3
        p.vz = 0.08
        p.peak = kind === 'zzz' ? 0.4 : kind === 'heart' ? 0.32 : 0.27
        p.sway = 0.12 + Math.random() * 0.14
        p.phase = Math.random() * Math.PI * 2
        p.sprite.scale.setScalar(p.peak * 0.4)
        p.sprite.visible = true
        made++
      }
    }

    /** A one-shot mood, unless the user asked for stillness: then only the words are left. */
    const act = (next: CharacterAction): void => {
      if (reduced || !rig) return
      rig.play(next, { once: true })
      ground()
      if (next === 'pat') burst('heart', 2)
      else if (next === 'jump') burst('spark', 3)
      else if (next === 'wave') burst('spark', 1)
      // The shadow on the ground shrinks while it is in the air.
      if (next !== 'jump') return
      setHopping(true)
      hopTimer = window.setTimeout(() => setHopping(false), JUMP_MS)
    }

    /** A run of taps ends with its eyes closed for about two seconds, not with more of the same. */
    const rest = (): void => {
      const length = REST_MS
      if (!reduced && rig) {
        rig.play('rubEyes', { once: true })
        ground()
      }
      restUntil = performance.now() + length
      quietUntil = restUntil + REST_QUIET_MS
      say('……歇一会儿', 2600)
      burst('zzz', 1)
      window.setTimeout(() => {
        if (!disposed) burst('zzz', 1)
      }, 520)
    }

    /** 醒来：结束瞌睡，让眼睛立刻睁开。 */
    const wake = (): void => {
      if (!dozingNow && dozeTarget === 0 && dozeNow === 0) return
      dozingNow = false
      dozeTarget = 0
      dozeNow = 0
      setDozing(false)
      needsUpdate = true
    }

    /** 用户碰了碰它：重新开始计「多久没人理」，把下一回自主小动作往后推，并叫醒它。 */
    const touch = (): void => {
      waitingNews = undefined
      idleSince = performance.now()
      nextAutoAt = performance.now() + randomBetween(IDLE_EVERY_MS)
      window.clearTimeout(followTimer)
      wake()
    }

    const scheduleAuto = (range: readonly [number, number] = IDLE_EVERY_MS): void => {
      nextAutoAt = performance.now() + randomBetween(range)
    }

    /** 写进模型素材里的此刻情境：在天气/时段之外，再带上季节和身上的装扮。 */
    const petFacts = (extra: string): string =>
      `${lineContextFacts(today, saved?.place?.name ?? null)}；季节：${SEASON_WORD[seasonNow]}；你${outfitWords(outfit ?? seasonalOutfit(seasonNow))}；${extra}`

    /** 此刻真的在下的天气（只认没过期的当前城市快照），用来决定要不要抖抖雨水。 */
    const weatherKindNow = (): WeatherKind | null => {
      const snapshot = today.snapshot
      if (!snapshot || today.fresh === false) return null
      return mapWeather(snapshot.code, snapshot.windSpeed, { rainMm: snapshot.rainMm, snowfallCm: snapshot.snowfallCm })?.kind ?? null
    }

    /** 挑下一个自主小动作：天色、季节、冷暖、天气和「多久没人理」一起决定。 */
    const pickAuto = (now: number): AutoAct => {
      const idleFor = now - idleSince
      const nightish = periodNow === 'night' || periodNow === 'dusk'
      if (now >= nextWalkAt && lastAuto !== 'walk') return 'walk'
      const dozeAfter = nightish ? DOZE_NIGHT_IDLE_MS : DOZE_DAY_IDLE_MS
      if (idleFor >= dozeAfter && Math.random() < (nightish ? 0.85 : 0.45)) return 'doze'
      const choices: { act: AutoAct; weight: number }[] = [
        { act: 'lookUp', weight: 3 },
        { act: 'stretch', weight: 2 },
        { act: 'wait', weight: 2 },
        { act: 'yawn', weight: nightish ? 2 : 1 },
        { act: 'signature', weight: nightish ? 1.5 : 3 },
      ]
      if (coldNow && (temperatureNow === null || temperatureNow <= 2)) choices.push({ act: 'shiver', weight: 2.5 })
      if (weatherKindNow() === 'rain') choices.push({ act: 'shake', weight: 2.5 })
      if (seasonNow === 'summer' && (temperatureNow === null || temperatureNow >= 28)) choices.push({ act: 'yawn', weight: 1.2 })
      if (periodNow === 'dawn') choices.push({ act: 'stretch', weight: 1.5 })
      // 不连着做同一个动作。
      const pool = choices.filter((choice) => choice.act !== lastAuto)
      const list = pool.length > 0 ? pool : choices
      let ticket = Math.random() * list.reduce((sum, choice) => sum + choice.weight, 0)
      return (list.find((choice) => (ticket -= choice.weight) < 0) ?? list[list.length - 1]).act
    }

    const startDoze = (): void => {
      dozingNow = true
      dozeTarget = 1
      dozeUntil = performance.now() + randomBetween(DOZE_MS)
      zzzAt = performance.now() + 1100
      setDozing(true)
      needsUpdate = true
    }

    /** 做一个自主小动作；`forced` 只给调试/验证用。做不了（在拖、在歇、在动）时返回 null。 */
    const autoAct = (forced?: AutoAct): AutoAct | null => {
      if (!rig || reduced || saved?.petDoNotDisturb || flying || walking) return null
      const now = performance.now()
      if (drag || now < restUntil) return null
      const choice = forced ?? pickAuto(now)
      lastAuto = choice
      if (choice === 'doze') {
        startDoze()
        return choice
      }
      if (choice === 'walk') {
        nextWalkAt = now + randomBetween([70_000, 110_000])
        if (window.mellow) void api.drivePet({ type: 'walk' })
        else act('walk')
      } else act(choice)
      if (choice === 'stretch' && Math.random() < 0.45) {
        // 伸完懒腰，有时跟着打个哈欠。
        window.clearTimeout(followTimer)
        followTimer = window.setTimeout(() => {
          if (!disposed && !reduced && !saved?.petDoNotDisturb && !dozingNow && !drag && rig?.getMood() === 'idle') rig?.play('yawn', { once: true })
        }, 1400)
      }
      return choice
    }

    const frameFor = (quiet: boolean): CharacterFrame => ({
      reduced: quiet,
      season: seasonNow,
      cold: coldNow,
      temperature: temperatureNow,
      snowCover: 0,
      period: periodNow,
      outfit: outfit ?? seasonalOutfit(seasonNow),
      doze: quiet ? 0 : dozeNow,
      transport: { phase: drag?.moved ? 'drag' : flying ? 'air' : 'ground', lean: -tiltNow * Math.PI / 180 },
    })

    /** 天气变了用动作回应，不再绕过主动搭话的强度限制。 */
    const announceWeather = (from: WeatherKind, to: WeatherKind): void => {
      const line = changeLine(from, to)
      if (!line) return
      const now = performance.now()
      if (drag || flying || walking || speaking || saved?.petDoNotDisturb || now < restUntil) return
      if (dozingNow) wake()
      if (!reduced && rig && rig.getMood() === 'idle') rig.play(to === 'rain' || to === 'snow' ? 'lookUp' : 'wait', { once: true })
    }

    /** Dress for the place, the sky and the weather that are saved or fetched, and note what can be said about them. */
    const dress = (): void => {
      const place = saved?.place ?? null
      const now = new Date()
      const clock = place ? localMinutes(now, place.timezone) : now.getHours() * 60 + now.getMinutes()
      const month = place ? localParts(now, place.timezone).month - 1 : now.getMonth()
      const reading = place ? sampleSky(now, place) : null
      const period = resolveDaylight(reading ?? neutralSky(clock)).period
      // Weather only counts for the city it was fetched for, and only while it is recent enough to still be true.
      const snapshot = weather.snapshot
      const usable =
        snapshot !== null && place !== null && (weather.status === 'ready' || weather.status === 'stale') && snapshot.place.latitude === place.latitude && snapshot.place.longitude === place.longitude && now.getTime() - snapshot.fetchedAt <= SCENE_WEATHER_MAX_AGE ? snapshot : null
      const visual = usable ? mapWeather(usable.code, usable.windSpeed, { rainMm: usable.rainMm, snowfallCm: usable.snowfallCm }) : null
      const days = saved?.firstOpenedAt ? Math.max(0, Math.floor((now.getTime() - saved.firstOpenedAt) / 86_400_000)) : 0
      seasonNow = seasonForMonth(month, place?.latitude ?? 35)
      coldNow = winterCold(place?.latitude ?? 35) > 0.5
      periodNow = period
      temperatureNow = usable?.temperature ?? null
      needsUpdate = true
      const term = solarTermStage(now)
      const sunset = reading?.sunsetMinutes ?? null
      today = {
        snapshot: usable,
        fresh: usable !== null && weather.status === 'ready',
        period,
        minutesToSunset: reading?.sunriseMinutes !== null && sunset !== null && clock < sunset ? sunset - clock : null,
        days,
        located: place !== null,
        term: { name: term.name, firstDay: term.firstDay, day: term.day },
        moon: reading ? { phase: reading.moon.phase, up: reading.moonAltitude > 0 } : null,
      }
      // 只认新鲜的当前城市天气：第一次拿到不算变化，过期数据也不说成「刚刚变了」。
      const kind = usable !== null && weather.status === 'ready' && visual ? visual.kind : null
      if (kind === null) {
        lastWeatherKind = null
      } else {
        const previous = lastWeatherKind
        lastWeatherKind = kind
        if (previous !== null && previous !== kind && rig) announceWeather(previous, kind)
      }
    }

    /** 应用内的选择优先，跟随系统时即时响应系统设置。 */
    const applyPreferences = (): void => {
      setSolidBubble(saved?.reduceTransparency === 'on' || (saved?.reduceTransparency !== 'off' && systemReducedTransparency.matches))
      const nextReduced = saved?.reduceMotion === 'on' || (saved?.reduceMotion !== 'off' && systemReduced.matches)
      void api.drivePet({ type: 'reduced', value: nextReduced })
      if (nextReduced === reduced) return
      reduced = nextReduced
      setStill(reduced)
      needsUpdate = true
      if (!reduced) return
      // 停下正在播放的动作，保留原地的桌宠和正在显示的台词。
      if (rig) rig.play('idle')
      for (const p of puffs) {
        p.life = -1
        p.sprite.visible = false
      }
      setLifted(false)
      window.clearTimeout(hopTimer)
      setHopping(false)
      flying = false
      walking = null
      setGliding(false)
      window.clearTimeout(followTimer)
      window.clearTimeout(landingTimer)
      setLanding(false)
      tiltNow = 0
      tiltTarget = 0
      lookXTarget = 0
      lookYTarget = 0
      lookUntil = 0
      wake()
    }

    const applyPetProfile = (profile: PetProfile): void => {
      voice = petVoice(profile)
      if (petModels) rig = petModels.apply(profile)
      shownGroundX = Number.NaN
      // 苔苔的圆身和短臂占用更宽的画幅。按形象和体型给挥手留边，并固定脚底在画面中的位置。
      const naiwa = profile.model === 'naiwa'
      const waveRoom = Math.max(0, profile.size - (naiwa ? 1.02 : 0.97))
      const distance = CAM_DISTANCE + 0.45 + waveRoom * (naiwa ? 7 : 10)
      const targetY = CAM_TARGET_Y * distance / CAM_DISTANCE - 0.085
      const targetX = -0.18 + waveRoom * (naiwa ? 0.40 : 0.20)
      camera?.position.set(targetX, targetY, distance)
      camera?.lookAt(targetX, targetY, 0)
    }

    /** Read the saved settings again: the city, model or pet profile may have changed in the lobby. */
    const applySaved = (next: Settings): void => {
      const previous = saved
      saved = next
      if (next.petDoNotDisturb && !previous?.petDoNotDisturb) {
        window.clearTimeout(followTimer)
        wake()
        if (rig && !drag && !flying && !walking && !speaking) rig.play('idle')
        clearAutomaticBubble()
        if (rig && !drag && !flying && !walking) rig.play('idle')
      } else if (!next.petDoNotDisturb && previous?.petDoNotDisturb) scheduleAuto()
      const companion = sanitizePetCompanion(next.petCompanion)
      if (waitingNews && !petCompanionLineAllowed(waitingNews, companion)) waitingNews = undefined
      if (currentCompanionLine && !petCompanionLineAllowed(currentCompanionLine, companion)) {
        clearAutomaticBubble()
      }

      const profile = sanitizePetProfile(next.petProfile)
      if (!previous || !samePetProfile(previous.petProfile, profile)) {
        applyPetProfile(profile)
        if (walking) rig?.play('walk', { desktop: walking })
      }
      if (!previous || previous.reduceMotion !== next.reduceMotion || previous.reduceTransparency !== next.reduceTransparency) applyPreferences()
      dress()
      const name = profile.name || CHARACTER_NAME
      setPetName(name)
      document.title = `${APP_NAME} · ${name}`
      needsUpdate = true
    }

    const refresh = (): void => {
      void api.getSettings().then((next) => {
        if (disposed) return
        applySaved(next)
      })
    }

    const pat = (): void => {
      touch()
      act('pat')
      sayAi('pat', petFacts('主人刚轻轻摸了摸你。'), () => reactionLine(Math.random, voice), 2800)
    }

    const hello = (): void => {
      const now = performance.now()
      if (saved?.petDoNotDisturb || now - lastHello < 1500) return
      lastHello = now
      touch()
      // 打完招呼之后，第一次自主小动作来得稍早一点，别让窗口里半天没动静。
      scheduleAuto(IDLE_FIRST_MS)
      const speak = (): void => {
        if (disposed || saved?.petDoNotDisturb) return
        act('wave')
        sayAi('hello', petFacts('主人刚回到桌宠旁边，跟你打了个招呼。'), () => helloLine(voice), 4200, true)
      }
      // 「打个招呼」的命令可能比第一次读设置还早到：先拿到设置，再决定用不用模型。
      if (saved) {
        refresh()
        speak()
      } else {
        void api
          .getSettings()
          .then((next) => {
            if (disposed) return
            applySaved(next)
            speak()
          })
          .catch(() => speak())
      }
    }

    /** Is the pointer on the pet (with a few pixels of slack)? Raycast the visible character itself. */
    const hits = (x: number, y: number): boolean => {
      if (!rig || !camera) return false
      camera.updateMatrixWorld()
      const visible = rig.meshes.filter((mesh) => {
        let node: THREE.Object3D | null = mesh
        while (node) {
          if (!node.visible) return false
          node = node.parent
        }
        return true
      })
      for (const [ox, oy] of [
        [0, 0],
        [-3, 0],
        [3, 0],
        [0, -3],
        [0, 3],
      ] as const) {
        pointerNdc.set(((x + ox) / WIDTH) * 2 - 1, -(((y + oy) / HEIGHT) * 2 - 1))
        raycaster.setFromCamera(pointerNdc, camera)
        if (raycaster.intersectObjects(visible, false).length > 0) return true
      }
      return false
    }

    interface PointerSample { x: number; y: number; at: number }
    interface Drag {
      pointerId: number
      start: PointerSample
      samples: PointerSample[]
      moved: boolean
      pending: { dx: number; dy: number } | null
    }
    let drag: Drag | null = null
    let suppressClick = false
    const sample = (event: PointerEvent): PointerSample => ({ x: event.screenX, y: event.screenY, at: performance.now() })

    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0 || drag) return
      suppressClick = false
      touch()
      const start = sample(event)
      drag = { pointerId: event.pointerId, start, samples: [start], moved: false, pending: null }
      tiltTarget = 0
      velX = 0
      lastPointerX = start.x
      lastMoveAt = start.at
      window.clearTimeout(landingTimer)
      setLanding(false)
      setPressed(true)
      if (flying || walking) rig?.play('idle')
      flying = false
      walking = null
      setGliding(false)
      setLifted(false)
      void api.drivePet({ type: 'grab' })
      try {
        canvas.setPointerCapture(event.pointerId)
      } catch {
        // 合成事件没有可捕获的指针。
      }
    }

    const onPointerMove = (event: PointerEvent): void => {
      const current = drag
      if (!current || event.pointerId !== current.pointerId) return
      const next = sample(event)
      const dx = next.x - current.start.x
      const dy = next.y - current.start.y
      if (!current.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
      if (!current.moved) {
        current.moved = true
        setDragging(true)
        if (!reduced) {
          rig?.play('idle')
          setLifted(true)
        }
      }
      if (!current.pending) requestAnimationFrame(() => {
        if (drag !== current || !current.pending) return
        void api.drivePet({ type: 'move', ...current.pending })
        current.pending = null
      })
      current.pending = { dx, dy }
      current.samples = current.samples.filter((p) => next.at - p.at <= THROW_SAMPLE_MS)
      current.samples.push(next)
      const span = Math.max(8, next.at - lastMoveAt) / 1000
      velX = velX * 0.5 + ((next.x - lastPointerX) / span) * 0.5
      lastPointerX = next.x
      lastMoveAt = next.at
      tiltTarget = Math.max(-10, Math.min(10, -velX * 0.012))
    }

    const landed = (): void => {
      tiltTarget = 0
      setDragging(false)
      setLifted(false)
      if (reduced) return
      setLanding(true)
      window.clearTimeout(landingTimer)
      landingTimer = window.setTimeout(() => setLanding(false), LANDING_MS)
      act('drop')
    }

    const onPointerUp = (event: PointerEvent): void => {
      const current = drag
      if (!current || event.pointerId !== current.pointerId) return
      drag = null
      setPressed(false)
      if (!current.moved) {
        void api.drivePet({ type: 'cancel' })
        return
      }
      suppressClick = true
      setDragging(false)
      const end = sample(event)
      const lastSample = current.samples.at(-1)
      const first = lastSample && end.at - lastSample.at <= THROW_IDLE_MS
        ? current.samples.find((p) => end.at - p.at <= THROW_SAMPLE_MS && p.at < lastSample.at)
        : undefined
      const span = first ? Math.max(16, end.at - first.at) / 1000 : 1
      const vx = first ? (end.x - first.x) / span : 0
      const vy = first ? (end.y - first.y) / span : 0
      void api.drivePet({ type: 'release', dx: end.x - current.start.x, dy: end.y - current.start.y, vx, vy })
      if (!window.mellow || reduced) landed()
    }

    const onPointerCancel = (event: PointerEvent): void => {
      if (drag?.pointerId !== event.pointerId) return
      const moved = drag.moved
      drag = null
      setPressed(false)
      void api.drivePet({ type: 'cancel' })
      if (moved) landed()
    }

    // Taps are counted by time rather than by the event's own click count, so a slow hand gets the
    // same answers as a quick one. One tap: patted. Two: a hop and something true about today.
    // Three: it rests. Going back to the lobby is in the right-click menu, never in a gesture.
    const onClick = (): void => {
      if (suppressClick) {
        suppressClick = false
        return
      }
      touch()
      const now = performance.now()
      const quick = now - lastTap <= MULTI_CLICK_MS
      taps = quick ? taps + 1 : 1
      lastTap = now
      if (now < restUntil) return
      if (quick && now < quietUntil) return
      if (taps === 1) pat()
      else if (taps === 2) {
        act('jump')
        sayAi('observe', petFacts('主人刚双击了你，你开心地跳了一下。'), () => observationLine(today), 3800)
      } else if (taps === 3) rest()
    }

    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault()
      waitingNews = undefined
      void api.showPetMenu()
    }

    // The window lets the mouse through by default; the page says when the pointer is on the pet.
    let passthrough: boolean | null = null
    const onMouseMove = (event: MouseEvent): void => {
      if (drag) return
      const onPet = hits(event.clientX, event.clientY) || Boolean(document.elementFromPoint(event.clientX, event.clientY)?.closest('.pet-news-open'))
      if (onPet !== passthrough) {
        passthrough = onPet
        void api.setPetPassthrough(!onPet)
      }
      // 指针在它身上时，当作有人陪着：先别急着打瞌睡或自己玩；正在打瞌睡的话就醒过来。
      if (onPet) {
        idleSince = performance.now()
        if (dozingNow) wake()
      }
      // While the pointer is in the window the eyes follow it; left alone for a few seconds they drift back by themselves.
      if (!reduced) {
        lookXTarget = Math.min(1, Math.max(-1, (event.clientX - FACE_X) / LOOK_RANGE))
        lookYTarget = Math.min(1, Math.max(-1, (event.clientY - FACE_Y) / LOOK_RANGE))
        lookUntil = performance.now() + 3500
      }
    }

    const onVisibility = (): void => {
      if (document.hidden) return
      passthrough = null
      touch()
      refresh()
    }

    const setup = async (): Promise<void> => {
      const models = await loadPetModels()
      if (disposed) return

      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.NeutralToneMapping
      renderer.toneMappingExposure = 1.0
      renderer.setClearColor(0x000000, 0)
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(WIDTH, HEIGHT, false)

      scene = new THREE.Scene()
      camera = new THREE.PerspectiveCamera(CAM_FOV, WIDTH / HEIGHT, 0.1, 40)

      // 小舞台的灯：一盏暖色的主光从右前上方来，一盏冷色的背光勾边，半球光补一点天地的颜色。
      // 色温与亮度跟着时段轻轻变化（见 PERIOD_LIGHTS），夜里桌宠也会偏冷一点、安静一点。
      hemi = new THREE.HemisphereLight(0xfff4e6, 0x93a2b5, 1.25)
      keyLight = new THREE.DirectionalLight(0xfff0da, 2.5)
      keyLight.position.set(3.2, 5.4, 6)
      rimLightRef = new THREE.DirectionalLight(0xbcd2ff, 0.9)
      rimLightRef.position.set(-4, 3.6, -3.5)
      scene.add(hemi, keyLight, rimLightRef)

      // 给眼睛和绒面一点环境反射：一小片暖白的天和灰蓝的地。
      envGeo = new THREE.SphereGeometry(20, 24, 16)
      envMat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            vec3 col = mix(vec3(0.68, 0.74, 0.84), vec3(1.0, 0.97, 0.92), smoothstep(-0.7, 0.7, d.y));
            float s = max(dot(d, normalize(vec3(0.4, 0.6, 0.7))), 0.0);
            col += vec3(1.0, 0.92, 0.8) * pow(s, 8.0) * 0.7;
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }
        `,
      })
      const envScene = new THREE.Scene()
      envScene.add(new THREE.Mesh(envGeo, envMat))
      pmrem = new THREE.PMREMGenerator(renderer)
      envRT = pmrem.fromScene(envScene, 0, 0.1, 100)
      scene.environment = envRT.texture
      scene.environmentIntensity = 0.55

      const shared: SharedUniforms = {
        time: { value: 0 },
        snow: { value: 0 },
        snowColor: { value: new THREE.Color(0.92, 0.95, 0.98) },
        wet: { value: 0 },
        wind: { value: 0 },
        frost: { value: 0 },
      }
      materials = createMaterials(shared)
      // 透明窗口内的两处落脚点，走动不调用拖拽的屏幕移动接口。
      petModels = createPetModels(models, materials, scene, new THREE.Vector3(), 1, new THREE.Vector3(-0.44, 0, 0.05))
      const profile = sanitizePetProfile(saved?.petProfile ?? DEFAULT_PET_PROFILE)
      applyPetProfile(profile)
      const profileName = profile.name || CHARACTER_NAME
      setPetName(profileName)
      document.title = `${APP_NAME} · ${profileName}`

      // 几粒小粒子：爱心、星光和 z，各备一小池，用完就藏起来。
      const pool = (kind: PuffKind, count: number): void => {
        const tex = spriteTexture(kind)
        for (let i = 0; i < count; i++) {
          const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, opacity: 0, fog: false, toneMapped: false })
          const sprite = new THREE.Sprite(mat)
          sprite.visible = false
          sprite.renderOrder = 20
          scene?.add(sprite)
          puffs.push({ sprite, mat, kind, life: -1, max: 1, vx: 0, vy: 0, vz: 0, peak: 0.3, sway: 0.1, phase: 0 })
          cleanups.push(() => mat.dispose())
        }
        cleanups.push(() => tex.dispose())
      }
      pool('heart', 4)
      pool('spark', 5)
      pool('zzz', 3)

      // The first show happens before the page is ready, so the greeting comes from here.
      canvas.parentElement?.style.setProperty('--hop-ms', `${JUMP_MS}ms`)
      canvas.addEventListener('pointerdown', onPointerDown)
      canvas.addEventListener('pointermove', onPointerMove)
      canvas.addEventListener('pointerup', onPointerUp)
      canvas.addEventListener('pointercancel', onPointerCancel)
      canvas.addEventListener('lostpointercapture', onPointerCancel)
      canvas.addEventListener('click', onClick)
      canvas.addEventListener('contextmenu', onContextMenu)
      window.addEventListener('mousemove', onMouseMove)
      document.addEventListener('visibilitychange', onVisibility)
      cleanups.push(() => {
        canvas.removeEventListener('pointerdown', onPointerDown)
        canvas.removeEventListener('pointermove', onPointerMove)
        canvas.removeEventListener('pointerup', onPointerUp)
        canvas.removeEventListener('pointercancel', onPointerCancel)
        canvas.removeEventListener('lostpointercapture', onPointerCancel)
        canvas.removeEventListener('click', onClick)
        canvas.removeEventListener('contextmenu', onContextMenu)
        window.removeEventListener('mousemove', onMouseMove)
        document.removeEventListener('visibilitychange', onVisibility)
      })

      // 冒烟检查用：数一数这一帧里画了多少个不透明的像素，以及它占了窗口里的哪一块（CSS 像素）。
      ;(window as unknown as { __mellowPet?: unknown }).__mellowPet = {
        painted: (): number => {
          if (!renderer || !scene || !camera) return 0
          renderer.render(scene, camera)
          const gl = renderer.getContext()
          const w = gl.drawingBufferWidth
          const h = gl.drawingBufferHeight
          const pixels = new Uint8Array(w * h * 4)
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
          let painted = 0
          for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 40) painted++
          return painted
        },
        bounds: (): [number, number, number, number] | null => {
          if (!renderer || !scene || !camera) return null
          renderer.render(scene, camera)
          const gl = renderer.getContext()
          const w = gl.drawingBufferWidth
          const h = gl.drawingBufferHeight
          const pixels = new Uint8Array(w * h * 4)
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
          const sx = WIDTH / w
          const sy = HEIGHT / h
          let minX = Infinity
          let minY = Infinity
          let maxX = -Infinity
          let maxY = -Infinity
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              if (pixels[(y * w + x) * 4 + 3] > 40) {
                const px = x * sx
                const py = (h - 1 - y) * sy
                if (px < minX) minX = px
                if (px > maxX) maxX = px
                if (py < minY) minY = py
                if (py > maxY) maxY = py
              }
            }
          }
          return Number.isFinite(minX) ? [Math.round(minX), Math.round(minY), Math.round(maxX), Math.round(maxY)] : null
        },
        // 验证用：立刻做下一个自主小动作（可指定动作名），以及此刻的自主状态。
        auto: (kind?: string): string | null => {
          const forced = AUTO_ACTIONS.find((action) => action === kind)
          return autoAct(forced)
        },
        state: () => ({
          mood: rig?.getMood() ?? 'idle',
          x: rig?.ground.x ?? 0,
          dozing: dozingNow,
          doze: Number(dozeNow.toFixed(2)),
          gliding: flying,
          walking: walking !== null,
          nextAutoIn: Math.round(Math.max(0, nextAutoAt - performance.now())),
          voice: voice.style,
          catchphrase: voice.catchphrase,
          weather: lastWeatherKind,
        }),
      }

      const projected = new THREE.Vector3()
      last = performance.now()
      const loop = (now: number): void => {
        const dtMs = Math.min(100, now - last)
        last = now
        if (!reduced) {
          const dt = dtMs / 1000
          time += dt
          if (lookUntil !== 0 && now > lookUntil) {
            lookXTarget = 0
            lookYTarget = 0
            lookUntil = 0
          }
          // 打瞌睡：隔一会儿从头顶冒一个 z，到点了醒来伸个懒腰或打个哈欠。
          if (dozingNow) {
            if (now >= zzzAt) {
              burst('zzz', 1)
              zzzAt = now + 2300 + Math.random() * 1200
            }
            if (now >= dozeUntil) {
              dozingNow = false
              dozeTarget = 0
              setDozing(false)
              if (rig && rig.getMood() === 'idle') rig.play(Math.random() < 0.5 ? 'stretch' : 'yawn', { once: true })
            }
          }
          if (dozeNow !== dozeTarget) {
            const dk = 1 - Math.exp(-dt * (dozeTarget > dozeNow ? 1.3 : 8))
            dozeNow += (dozeTarget - dozeNow) * dk
            if (Math.abs(dozeNow - dozeTarget) < 0.002) dozeNow = dozeTarget
          }
          // 小粒子往上飘、轻轻晃，淡出后藏起来。
          for (const p of puffs) {
            if (p.life < 0) continue
            p.life += dt
            const t = p.life / p.max
            if (t >= 1) {
              p.life = -1
              p.sprite.visible = false
              continue
            }
            p.sprite.position.x += p.vx * dt + Math.sin(time * 2.4 + p.phase) * p.sway * dt
            p.sprite.position.y += p.vy * dt * (1 - t * 0.55)
            p.sprite.position.z += p.vz * dt
            const pop = t < 0.16 ? t / 0.16 : 1
            const grow = p.kind === 'zzz' ? 0.7 + t * 0.45 : 0.55 + 0.45 * pop
            p.sprite.scale.setScalar(p.peak * grow)
            p.mat.opacity = t < 0.16 ? pop : t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.4) : 1
          }
          // 被拎着走时朝拖动方向轻轻荡，停下就荡回来。
          if (drag && drag.moved) {
            if (now - lastMoveAt > 70) tiltTarget *= Math.exp(-dt * 9)
            tiltNow += (tiltTarget - tiltNow) * (1 - Math.exp(-dt * 12))
          } else if (flying) {
            tiltNow += (tiltTarget - tiltNow) * (1 - Math.exp(-dt * 14))
          } else if (tiltNow !== 0 || tiltTarget !== 0) {
            tiltTarget = 0
            tiltNow *= Math.exp(-dt * 10)
            if (Math.abs(tiltNow) < 0.05) tiltNow = 0
          }
          rig?.setLook(lookXTarget, lookYTarget)
          rig?.update(dt, time, frameFor(false))
          // 小舞台的灯色跟着时段慢慢过渡。
          const target = PERIOD_LIGHTS[periodNow]
          const lk = 1 - Math.exp(-dt * 1.6)
          if (hemi && keyLight && rimLightRef && scene) {
            hemi.color.lerp(lightTmp.set(target.hemiSky), lk)
            hemi.groundColor.lerp(lightTmp.set(target.hemiGround), lk)
            hemi.intensity += (target.hemi - hemi.intensity) * lk
            keyLight.color.lerp(lightTmp.set(target.key), lk)
            keyLight.intensity += (target.keyI - keyLight.intensity) * lk
            rimLightRef.color.lerp(lightTmp.set(target.rim), lk)
            rimLightRef.intensity += (target.rimI - rimLightRef.intensity) * lk
            const envNow = scene.environmentIntensity ?? 0.55
            scene.environmentIntensity = envNow + (target.env - envNow) * lk
          }
          // 自主小动作：到点了、它又正好闲着（没被拖、没在歇、没在说话、指针也不在它身上），就做一个小动作。
          if (now >= nextAutoAt) {
            const canAuto = rig !== null && rig.getMood() === 'idle' && !drag && !flying && !walking && !saved?.petDoNotDisturb && !dozingNow && !speaking && passthrough !== true && now >= restUntil
            if (canAuto) {
              autoAct()
              scheduleAuto()
            } else {
              nextAutoAt = now + 3500 + Math.random() * 3500
            }
          }
          needsUpdate = true
        } else if (needsUpdate) {
          rig?.setLook(0, 0)
          rig?.update(0, time, frameFor(true))
        }
        if (needsUpdate && renderer && scene && camera) {
          const x = rig?.ground.x ?? 0
          if (shownGroundX !== x) {
            shownGroundX = x
            camera.updateMatrixWorld()
            if (rig) projected.copy(rig.ground)
            else projected.set(0, 0, 0)
            projected.project(camera)
            petEl?.style.setProperty('--pet-walk-x', `${(projected.x * WIDTH * 0.5).toFixed(2)}px`)
            petEl?.style.setProperty('--pet-ground-y', `${((1 - projected.y) * HEIGHT * 0.5).toFixed(2)}px`)
          }
          renderer.render(scene, camera)
          needsUpdate = false
        }
        const currentMood = rig?.getMood() ?? 'idle'
        if (shownMood !== currentMood) {
          shownMood = currentMood
          setMood(currentMood)
        }
        frameRequest = requestAnimationFrame(loop)
      }
      frameRequest = requestAnimationFrame(loop)
      // 第一次打招呼前确保已经拿到设置：模型对话开着时，开场白也要由模型来写。
      if (!saved) {
        try {
          const initial = await api.getSettings()
          if (disposed) return
          applySaved(initial)
        } catch {
          // 拿不到设置就按默认值打招呼。
        }
      }
      hello()
    }

    systemReduced.addEventListener('change', applyPreferences)
    systemReducedTransparency.addEventListener('change', applyPreferences)
    const unsubscribeWeather = api.onWeather((state) => {
      weather = state
      dress()
    })
    const unsubscribeCommand = api.onPetCommand((command) => {
      passthrough = null
      if (command === 'hello') hello()
      else pat()
    })
    const unsubscribeChatAction = api.onDesktopChatAction((action) => {
      touch()
      act(action)
    })
    const unsubscribeMotion = api.onPetMotion((state) => {
      if (disposed || reduced || drag) return
      const wasFlying = flying
      const wasWalking = walking !== null
      if (state.type === 'walk') {
        if (saved?.petDoNotDisturb) return
        walking = { direction: state.direction, duration: state.duration }
        rig?.play('walk', { desktop: walking })
        return
      }
      walking = null
      flying = state.type === 'air'
      setGliding(flying)
      if (state.type === 'air') {
        tiltTarget = Math.max(-11, Math.min(11, -state.vx * 0.012))
        setLifted(true)
        if (!wasFlying) rig?.play('idle')
      } else if (state.type === 'land') landed()
      else {
        setLifted(false)
        if (wasFlying || wasWalking) rig?.play('idle')
      }
    })
    const unsubscribeChatVisibility = api.onDesktopChatVisibility((open) => {
      chatOpen = open
      if (open) clearAutomaticBubble()
    })
    const unsubscribeCompanion = api.onPetCompanionLine?.((line) => {
      if (!canShowCompanion(line)) return
      if (!speaking) showCompanion(line)
      // 同一轮的资讯只等当前主动问候结束，不打断、不排在摸宠或聊天之后；收件箱始终可回看。
      else if (line.kind === 'news' && currentCompanionLine?.kind === 'care') waitingNews = line
    })
    const unsubscribeOutfit = api.onPetOutfit((next) => {
      const before = outfit ?? seasonalOutfit(seasonNow)
      outfit = next
      needsUpdate = true
      if (!next || saved?.petDoNotDisturb || chatOpen || !sanitizePetCompanion(saved?.petCompanion).enabled || speaking) return
      // 换了装扮（或换季自己换了）时，说一句身上变了什么。
      const line = outfitLine(before, next)
      if (!line) return
      touch()
      if (!reduced && rig) act('pat')
      say(line, 3000, true)
    })
    const unsubscribeSettings = api.onPetSettings((next) => {
      if (disposed) return
      applySaved(next)
    })
    void api.getPetOutfit().then((next) => {
      if (disposed || next === null) return
      outfit = next
      needsUpdate = true
    })
    void api.getWeather().then((state) => {
      weather = state
      dress()
    })
    refresh()
    minuteTimer = window.setInterval(refresh, 60_000)
    void setup().catch((error: unknown) => console.error('[mellow] pet scene failed to load', error))

    return () => {
      disposed = true
      cancelAnimationFrame(frameRequest)
      window.clearTimeout(bubbleTimer)
      window.clearTimeout(hopTimer)
      window.clearTimeout(followTimer)
      window.clearTimeout(landingTimer)
      window.clearInterval(minuteTimer)
      if (drag) void api.drivePet({ type: 'cancel' })
      unsubscribeMotion()
      unsubscribeWeather()
      unsubscribeCommand()
      unsubscribeChatAction()
      unsubscribeChatVisibility()
      unsubscribeCompanion?.()
      unsubscribeOutfit()
      unsubscribeSettings()
      systemReduced.removeEventListener('change', applyPreferences)
      systemReducedTransparency.removeEventListener('change', applyPreferences)
      for (const cleanup of cleanups) cleanup()
      delete (window as unknown as { __mellowPet?: unknown }).__mellowPet
      petModels?.dispose()
      if (materials) disposeMaterials(materials)
      envRT?.dispose()
      pmrem?.dispose()
      envGeo?.dispose()
      envMat?.dispose()
      renderer?.dispose()
    }
  }, [])

  const classes = ['pet', pressed && 'pressed', dragging && 'dragging', lifted && 'lifted', gliding && 'gliding', landing && 'landing', dozing && 'dozing', hopping && 'hopping', still && 'still', solidBubble && 'solid-bubble'].filter(Boolean).join(' ')
  return (
    <div className={classes} data-mood={mood} ref={petRef}>
      <div className="pet-shadow" aria-hidden="true" />
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} role="img" aria-label={`${petName}，桌面宠物`} />
      <div className={`pet-bubble${thinking ? ' typing' : newsBubble ? ' is-news' : ''}`} role="status" hidden={!thinking && !bubble}>
        {thinking ? (
          <>
            <i />
            <i />
            <i />
          </>
        ) : (
          <>
            {bubble}
            {newsBubble && <button type="button" className="pet-news-open" aria-haspopup="dialog" onClick={() => {
              void getApi().openPetNews().then((opened) => { if (!opened) setNewsHint(true) }).catch(() => setNewsHint(true))
            }}>{newsHint ? '重试打开资讯' : '查看资讯 ›'}</button>}
          </>
        )}
      </div>
    </div>
  )
}
