// 苔苔：慢慢的原创角色，全部用代码画出来，所以放到多大都清晰，也不带任何第三方素材。
// 它是一块长着苔藓的圆石头，苔藓会按季节换装；苔藓长得很慢，这正是这个产品的意思。
//
// 这里的每一帧都只由 (look, mood, frame, face) 决定：没有时钟，没有随机数，
// 所以同样的输入永远画出同样的画面，调用方可以靠 lookKey() 判断要不要重画。
import type { Season } from '../../shared/types'
import type { CharacterAnimation, CharacterFace, CharacterLook, CharacterMood, CharacterSource } from './character'

const WIDTH = 384
const HEIGHT = 416
/** 脚踩在哪里。桌宠和大厅都按这个位置把角色放到地上，所以它不能动。 */
const BASE_Y = 396
const TAU = Math.PI * 2

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

const ellipse = (ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rotation = 0): void => {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, rotation, 0, TAU)
  ctx.fill()
}

/** 两个 #rrggbb 颜色按比例混合，得到新的 #rrggbb。 */
const mixHex = (a: string, b: string, t: number): string => {
  const pa = parseInt(a.slice(1), 16)
  const pb = parseInt(b.slice(1), 16)
  const channel = (shift: number): string => Math.round(lerp((pa >> shift) & 255, (pb >> shift) & 255, t)).toString(16).padStart(2, '0')
  return `#${channel(16)}${channel(8)}${channel(0)}`
}

/** 把 #rrggbb 颜色按 amount 的比例压向 rgb（"r,g,b"），返回 rgb() 字符串。 */
const shadeHex = (hex: string, rgb: string, amount: number): string => {
  const base = parseInt(hex.slice(1), 16)
  const [r, g, b] = rgb.split(',').map(Number)
  const mix = (shift: number, to: number): number => Math.round(lerp((base >> shift) & 255, to, amount))
  return `rgb(${mix(16, r)},${mix(8, g)},${mix(0, b)})`
}

/** #rrggbb 变成可以放进 rgba() 的 "r,g,b"。 */
const rgbOf = (hex: string): string => `${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)}`

/**
 * 一块边缘完全化开的椭圆明暗：中心最浓，向外淡到 0。
 * 硬边的色块在浅色画面里像污渍，边缘化开之后才读成体积。
 * 画的是椭圆而不是它的外接矩形：实测每块省一成多的时间，角色每秒重画 60 次，能省就省。
 */
function softPatch(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rotation: number, rgb: string, alpha: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rotation)
  ctx.scale(1, ry / rx)
  const patch = ctx.createRadialGradient(0, 0, 0, 0, 0, rx)
  // 中心平、边缘也平：没有尖顶，也没有硬边。
  patch.addColorStop(0, `rgba(${rgb},${alpha})`)
  patch.addColorStop(0.3, `rgba(${rgb},${alpha * 0.83})`)
  patch.addColorStop(0.6, `rgba(${rgb},${alpha * 0.41})`)
  patch.addColorStop(0.85, `rgba(${rgb},${alpha * 0.08})`)
  patch.addColorStop(1, `rgba(${rgb},0)`)
  ctx.fillStyle = patch
  ctx.beginPath()
  ctx.arc(0, 0, rx, 0, TAU)
  ctx.fill()
  ctx.restore()
}

// ───────────────────────── 姿势与动作表 ─────────────────────────

type EyeKind = 'open' | 'happy' | 'sad' | 'sleepy' | 'wide' | 'squeezed' | 'closed'
type MouthKind = 'smile' | 'flat' | 'grin' | 'frown' | 'o' | 'yawn' | 'wavy'

/** 一个姿势：身体怎么放、两只手在哪、脸是什么表情、头顶的东西怎么滞后。 */
interface Pose {
  /** 身体的纵向缩放：小于 1 压扁，大于 1 拉长。 */
  squash: number
  /** 离地多少像素。 */
  lift: number
  /** 身体倾斜，弧度，正值向右。 */
  tilt: number
  /** 身体水平偏移，像素。 */
  shift: number
  /** 画面左侧那只手举起的程度，0..1。 */
  armL: number
  /** 画面右侧那只手举起的程度，0..1。 */
  armR: number
  /** 举起的手额外摆动多少，弧度。 */
  swingL: number
  swingR: number
  eyes: EyeKind
  mouth: MouthKind
  /** 情绪自己带来的视线偏移，像素；和 face 的视线叠加。 */
  gazeX: number
  gazeY: number
  /** 0..1，苔藓和头顶的小芽蔫到什么程度。 */
  droop: number
  /** -1..1，头顶的东西比身体慢多少。 */
  bounce: number
  /** 头顶小芽的摆动，弧度。 */
  sway: number
  /** 0..1，脚垂下来多少（被拎起来的时候）。 */
  dangle: number
  /** 左侧那只手伸到脸前的哪里；给了坐标就把这只手画在身体前面。 */
  reach: [number, number] | null
}

const REST: Pose = {
  squash: 1,
  lift: 0,
  tilt: 0,
  shift: 0,
  armL: 0,
  armR: 0,
  swingL: 0,
  swingR: 0,
  eyes: 'open',
  mouth: 'smile',
  gazeX: 0,
  gazeY: 0,
  droop: 0,
  bounce: 0,
  sway: 0,
  dangle: 0,
  reach: null,
}

const pose = (over: Partial<Pose>): Pose => ({ ...REST, ...over })

// 每个动作的第 0 帧就是它「停住不动」时的样子：减少动态效果时动画停在这里，
// 所以它必须已经读得出这个动作，不能是半个过渡。

/** 待机：两次呼吸，第二次里往旁边看一眼。只循环这一个。 */
const IDLE = Array.from({ length: 16 }, (_, f) => {
  const t = ((f % 8) / 8) * TAU
  const breath = Math.sin(t)
  const glance = f === 10 ? 6 : f === 11 ? 9 : f === 12 ? 6 : 0
  return pose({
    squash: 1 + 0.034 * breath,
    bounce: 0.6 * Math.sin(t - 1.1),
    sway: 0.07 * Math.sin(t / 2 + 0.4),
    armL: 0.05 + 0.05 * breath,
    armR: 0.05 + 0.05 * breath,
    gazeX: glance,
    tilt: f === 11 ? 0.018 : 0,
  })
})

const WAVE_SWING = [0, 0.34, -0.26, 0.34, -0.26, 0.3, -0.12, 0]
const WAVE_ARM = [1, 1, 1, 1, 1, 1, 0.8, 0.4]
const WAVE_TILT = [-0.03, -0.045, -0.02, -0.045, -0.02, -0.04, -0.02, -0.008]
const WAVE_BOUNCE = [-0.3, -0.2, 0.25, -0.2, 0.25, -0.15, 0.1, 0.2]

const PICK_TILT = [0.03, 0.05, 0.03, 0, -0.03, -0.05, -0.03, 0]
const PICK_DANGLE = [0.6, 0.85, 1, 0.85, 0.6, 0.85, 1, 0.85]
const PICK_BOUNCE = [-0.5, -0.3, -0.1, 0.1, 0.2, 0.1, -0.1, -0.3]

const SHAKE_TILT = [0.06, -0.09, 0.1, -0.09, 0.07, -0.05, 0.025, 0]
const SHAKE_SHIFT = [2.5, -4, 4, -4, 3, -2.5, 1, 0]
const SHAKE_BOUNCE = [0.5, -0.8, 0.9, -0.9, 0.8, -0.5, 0.3, 0]
const SHAKE_ARM = [0.22, 0.36, 0.22, 0.36, 0.22, 0.3, 0.12, 0]

/** 动作表：每个情绪一行动关键帧。时长是一遍的毫秒数；循环的情绪（idle、pick、shiver）靠它回到第 0 帧。 */
const TABLE: Record<CharacterMood, { duration: number; poses: Pose[] }> = {
  idle: { duration: 6400, poses: IDLE },
  wave: {
    duration: 1100,
    poses: WAVE_SWING.map((swing, f) =>
      pose({ armR: WAVE_ARM[f], swingR: swing, tilt: WAVE_TILT[f], bounce: WAVE_BOUNCE[f], eyes: f < 6 ? 'happy' : 'open', mouth: f < 6 ? 'grin' : 'smile' }),
    ),
  },
  jump: {
    duration: 840,
    poses: [
      pose({ squash: 0.93, armL: 0.15, armR: 0.15, eyes: 'happy', mouth: 'smile', bounce: 0.3 }),
      pose({ squash: 0.84, armL: 0.1, armR: 0.1, eyes: 'happy', mouth: 'grin', bounce: 0.6 }),
      pose({ squash: 1.1, lift: 22, armL: 0.8, armR: 0.8, eyes: 'happy', mouth: 'grin', bounce: -0.8 }),
      pose({ squash: 1.03, lift: 54, armL: 1, armR: 1, eyes: 'happy', mouth: 'grin', bounce: -0.6 }),
      pose({ squash: 1, lift: 64, armL: 1, armR: 1, eyes: 'happy', mouth: 'grin', bounce: 0.2 }),
      pose({ squash: 1.05, lift: 40, armL: 0.7, armR: 0.7, eyes: 'happy', mouth: 'grin', bounce: 0.9 }),
      pose({ squash: 0.84, armL: 0.15, armR: 0.15, eyes: 'happy', mouth: 'grin', bounce: 1 }),
      pose({ squash: 0.97, eyes: 'open', mouth: 'smile', bounce: 0.3 }),
    ],
  },
  wait: {
    duration: 2400,
    poses: [
      pose({ gazeX: -10, tilt: -0.02, mouth: 'flat' }),
      pose({ gazeX: -12, tilt: -0.025, mouth: 'flat' }),
      pose({ gazeX: -12, tilt: -0.025, mouth: 'flat' }),
      pose({ gazeX: -3, tilt: -0.008, mouth: 'flat' }),
      pose({ gazeX: 10, tilt: 0.02, mouth: 'flat' }),
      pose({ gazeX: 12, tilt: 0.025, mouth: 'flat' }),
      pose({ gazeX: 12, tilt: 0.025, mouth: 'flat' }),
      pose({ gazeX: 3, tilt: 0.006, mouth: 'flat' }),
    ],
  },
  fail: {
    duration: 1500,
    poses: [
      pose({ droop: 0.35, squash: 0.98, tilt: 0.012, eyes: 'sad', mouth: 'frown', bounce: 0.3, gazeY: 2 }),
      pose({ droop: 0.7, squash: 0.965, tilt: 0.022, eyes: 'sad', mouth: 'frown', bounce: 0.6, gazeY: 3 }),
      pose({ droop: 1, squash: 0.95, tilt: 0.03, eyes: 'sad', mouth: 'frown', bounce: 0.9, gazeY: 4 }),
      pose({ droop: 1, squash: 0.945, tilt: 0.032, eyes: 'sad', mouth: 'frown', bounce: 1, gazeY: 4 }),
      pose({ droop: 1, squash: 0.955, tilt: 0.03, eyes: 'sad', mouth: 'frown', bounce: 0.8, gazeY: 4 }),
      pose({ droop: 1, squash: 0.95, tilt: 0.03, eyes: 'sad', mouth: 'frown', bounce: 0.7, gazeY: 4 }),
      pose({ droop: 1, squash: 0.95, tilt: 0.03, eyes: 'sad', mouth: 'frown', bounce: 0.6, gazeY: 4 }),
      pose({ droop: 1, squash: 0.95, tilt: 0.03, eyes: 'sad', mouth: 'frown', bounce: 0.6, gazeY: 4 }),
    ],
  },
  pat: {
    duration: 900,
    poses: [
      pose({ squash: 0.93, eyes: 'squeezed', mouth: 'smile', bounce: -0.3 }),
      pose({ squash: 0.86, eyes: 'squeezed', mouth: 'smile', bounce: -0.5 }),
      pose({ squash: 0.88, eyes: 'squeezed', mouth: 'smile', bounce: -0.2 }),
      pose({ squash: 0.92, eyes: 'squeezed', mouth: 'smile', bounce: 0.2 }),
      pose({ squash: 0.96, eyes: 'happy', mouth: 'smile', bounce: 0.3 }),
      pose({ squash: 0.99, eyes: 'happy', mouth: 'smile', bounce: 0.1 }),
      pose({ eyes: 'happy', mouth: 'smile' }),
      pose({ eyes: 'open', mouth: 'smile' }),
    ],
  },
  lookUp: {
    duration: 1500,
    poses: [
      pose({ gazeY: -8, squash: 1.02, eyes: 'wide', mouth: 'o', bounce: -0.2 }),
      pose({ gazeY: -10, squash: 1.03, eyes: 'wide', mouth: 'o', bounce: -0.35 }),
      pose({ gazeY: -10, squash: 1.03, eyes: 'wide', mouth: 'o', bounce: -0.3 }),
      pose({ gazeY: -10, squash: 1.03, eyes: 'wide', mouth: 'o', bounce: -0.2 }),
      pose({ gazeY: -10, squash: 1.03, eyes: 'wide', mouth: 'o', bounce: -0.1 }),
      pose({ gazeY: -9, squash: 1.02, eyes: 'wide', mouth: 'o' }),
      pose({ gazeY: -5, squash: 1.01, eyes: 'open', mouth: 'smile' }),
      pose({ gazeY: -2, eyes: 'open', mouth: 'smile' }),
    ],
  },
  shake: {
    duration: 900,
    poses: SHAKE_TILT.map((tilt, f) =>
      pose({ tilt, shift: SHAKE_SHIFT[f], bounce: SHAKE_BOUNCE[f], armL: SHAKE_ARM[f], armR: SHAKE_ARM[f], eyes: f < 6 ? 'squeezed' : 'open', mouth: f < 6 ? 'wavy' : f < 7 ? 'flat' : 'smile' }),
    ),
  },
  stretch: {
    duration: 1400,
    poses: [
      pose({ armL: 0.72, armR: 0.72, squash: 1.03, eyes: 'squeezed', mouth: 'o', bounce: -0.3 }),
      pose({ armL: 0.92, armR: 0.92, squash: 1.07, eyes: 'squeezed', mouth: 'o', bounce: -0.5 }),
      pose({ armL: 1, armR: 1, squash: 1.11, eyes: 'squeezed', mouth: 'flat', bounce: -0.6 }),
      pose({ armL: 1, armR: 1, squash: 1.12, tilt: 0.015, eyes: 'squeezed', mouth: 'flat', bounce: -0.4 }),
      pose({ armL: 1, armR: 1, squash: 1.1, tilt: -0.015, eyes: 'squeezed', mouth: 'flat', bounce: -0.2 }),
      pose({ armL: 0.7, armR: 0.7, squash: 1.04, eyes: 'open', mouth: 'smile', bounce: 0.3 }),
      pose({ armL: 0.3, armR: 0.3, squash: 0.98, eyes: 'open', mouth: 'smile', bounce: 0.4 }),
      pose({ eyes: 'open', mouth: 'smile' }),
    ],
  },
  yawn: {
    duration: 1800,
    poses: [
      pose({ reach: [-32, -76], eyes: 'sleepy', mouth: 'o', squash: 1.02, bounce: -0.2 }),
      pose({ reach: [-29, -72], eyes: 'sleepy', mouth: 'yawn', squash: 1.04, tilt: -0.02, bounce: -0.4 }),
      pose({ reach: [-27, -70], eyes: 'squeezed', mouth: 'yawn', squash: 1.06, tilt: -0.03, bounce: -0.5 }),
      pose({ reach: [-27, -70], eyes: 'squeezed', mouth: 'yawn', squash: 1.06, tilt: -0.03, bounce: -0.3 }),
      pose({ reach: [-27, -70], eyes: 'squeezed', mouth: 'yawn', squash: 1.05, tilt: -0.025, bounce: -0.1 }),
      pose({ reach: [-34, -80], eyes: 'sleepy', mouth: 'o', squash: 1.03, tilt: -0.01, bounce: 0.2 }),
      pose({ eyes: 'sleepy', mouth: 'flat', squash: 1.01 }),
      pose({ eyes: 'open', mouth: 'smile' }),
    ],
  },
  pick: {
    duration: 900,
    poses: PICK_TILT.map((tilt, f) => pose({ lift: 24, armL: 1, armR: 1, eyes: 'wide', mouth: 'o', tilt, dangle: PICK_DANGLE[f], bounce: PICK_BOUNCE[f] })),
  },
  drop: {
    duration: 700,
    poses: [
      pose({ lift: 36, squash: 1.05, armL: 0.8, armR: 0.8, eyes: 'wide', mouth: 'o', dangle: 0.8, bounce: 0.5 }),
      pose({ lift: 14, squash: 1.08, armL: 0.6, armR: 0.6, eyes: 'wide', mouth: 'o', dangle: 0.4, bounce: 0.9 }),
      pose({ squash: 0.8, armL: 0.2, armR: 0.2, eyes: 'squeezed', mouth: 'wavy', bounce: 1 }),
      pose({ squash: 0.88, armL: 0.1, armR: 0.1, eyes: 'squeezed', mouth: 'wavy', bounce: 0.5 }),
      pose({ squash: 1.05, lift: 3, eyes: 'open', mouth: 'flat', bounce: -0.4 }),
      pose({ squash: 0.97, eyes: 'open', mouth: 'flat', bounce: 0.2 }),
      pose({ eyes: 'open', mouth: 'smile' }),
      pose({ eyes: 'open', mouth: 'smile' }),
    ],
  },
  rubEyes: {
    duration: 2000,
    poses: [
      pose({ reach: [-44, -100], eyes: 'closed', mouth: 'flat', tilt: 0.02, squash: 0.98 }),
      pose({ reach: [-44, -107], eyes: 'closed', mouth: 'flat', tilt: 0.025, squash: 0.98 }),
      pose({ reach: [-44, -99], eyes: 'closed', mouth: 'flat', tilt: 0.02, squash: 0.985 }),
      pose({ reach: [-44, -107], eyes: 'closed', mouth: 'flat', tilt: 0.025, squash: 0.98 }),
      pose({ reach: [-44, -99], eyes: 'closed', mouth: 'flat', tilt: 0.02, squash: 0.985 }),
      pose({ reach: [-52, -106], eyes: 'sleepy', mouth: 'flat', tilt: 0.015, squash: 0.99 }),
      pose({ eyes: 'sleepy', mouth: 'flat', squash: 0.995 }),
      pose({ eyes: 'open', mouth: 'smile' }),
    ],
  },
  shiver: {
    duration: 520,
    poses: Array.from({ length: 8 }, (_, f) =>
      pose({
        shift: f % 2 === 0 ? -3.5 : 3.5,
        tilt: f % 2 === 0 ? -0.012 : 0.012,
        squash: f % 2 === 0 ? 0.972 : 0.978,
        bounce: f % 2 === 0 ? 0.2 : -0.2,
        armL: 0.12,
        armR: 0.12,
        eyes: 'squeezed',
        mouth: 'wavy',
      }),
    ),
  },
}

const LOOPING: CharacterMood[] = ['idle', 'pick', 'shiver']

const ANIMATIONS = Object.fromEntries(
  Object.entries(TABLE).map(([mood, animation]) => [mood, { frames: animation.poses.length, duration: animation.duration, loop: LOOPING.includes(mood as CharacterMood) }]),
) as Record<CharacterMood, CharacterAnimation>

/** The parts of a pose that can be anywhere between two keys. The rest (eyes, mouth) changes from one key to the next. */
const MOVABLE = ['squash', 'lift', 'tilt', 'shift', 'armL', 'armR', 'swingL', 'swingR', 'gazeX', 'gazeY', 'droop', 'bounce', 'sway', 'dangle'] as const
/** How far each may go. A smooth curve through the keys can overshoot them a little; these keep that harmless. */
const LIMITS: Partial<Record<(typeof MOVABLE)[number], [number, number]>> = {
  squash: [0.6, 1.3],
  lift: [0, 90],
  armL: [0, 1.15],
  armR: [0, 1.15],
  droop: [0, 1],
  dangle: [0, 1],
}

/**
 * The pose at a fractional position in a row of keyframes. The numbers follow a smooth curve
 * through the four keys around it (Catmull-Rom), so velocity is continuous across keys: no
 * stepping, and no stop-and-go at every key the way straight segments would give.
 */
function samplePose(poses: Pose[], frame: number, loop: boolean): Pose {
  const n = poses.length
  const i = Math.min(n - 1, Math.max(0, Math.floor(frame)))
  const t = Math.min(1, Math.max(0, frame - i))
  const at = (k: number): Pose => (loop ? poses[((k % n) + n) % n] : poses[Math.min(n - 1, Math.max(0, k))])
  const p0 = at(i - 1)
  const p1 = at(i)
  const p2 = at(i + 1)
  const p3 = at(i + 2)
  const out: Pose = { ...(t < 0.5 ? p1 : p2) }
  for (const key of MOVABLE) {
    const a = p0[key]
    const b = p1[key]
    const c = p2[key]
    const d = p3[key]
    const value = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
    const limit = LIMITS[key]
    out[key] = limit ? clamp(value, limit[0], limit[1]) : value
  }
  if (p1.reach && p2.reach) out.reach = [lerp(p1.reach[0], p2.reach[0], t), lerp(p1.reach[1], p2.reach[1], t)]
  return out
}

/** A pose part-way from one to another, for the moment after the mood changes. */
function mixPose(from: Pose, to: Pose, k: number): Pose {
  const out: Pose = { ...to }
  for (const key of MOVABLE) out[key] = lerp(from[key], to[key], k)
  if (from.reach && to.reach) out.reach = [lerp(from.reach[0], to.reach[0], k), lerp(from.reach[1], to.reach[1], k)]
  else if (k < 0.5) out.reach = from.reach
  return out
}

// ───────────────────────── 穿戴 ─────────────────────────

type Prop = 'umbrella' | 'scarf' | 'sweat' | null
type Winter = 'none' | 'mild' | 'frost' | 'snow'

/** 由环境决定、画的时候不再改变的东西：穿什么、戴什么、苔藓什么颜色。 */
interface Dress {
  key: string
  season: Season
  prop: Prop
  winter: Winter
  moss: [string, string]
  /** 头顶小芽的阶段：0 是一粒带一片小叶的芽（夏天多一片刚冒头的小叶），1 两片叶，2 三片叶。 */
  stage: 0 | 1 | 2
  /** 0..1，小芽在 90 天里长到多满。 */
  grow: number
  /** 雪帽在头顶处的厚度，像素。 */
  snowDepth: number
  night: boolean
}

/** 苔藓从亮到暗两个颜色。冬天的苔藓随纬度变：暖冬是鲜绿，霜和雪里才慢慢发灰。 */
const MOSS: Record<Season, [string, string]> = {
  spring: ['#a3c982', '#5f9152'],
  summer: ['#8fc46c', '#488a44'],
  autumn: ['#a9ad62', '#74793f'],
  winter: ['#8db48c', '#4f7a5c'],
}
const WINTER_MOSS: Record<Exclude<Winter, 'none'>, [string, string]> = {
  mild: ['#9fc980', '#5a8d50'],
  frost: ['#92b690', '#507d5e'],
  snow: ['#8db48c', '#4f7a5c'],
}

/** 小芽的颜色：茎、两片叶、一粒芽。 */
const SPROUT: Record<Season, { stem: string; leafA: string; leafB: string; bud: string; vein: string }> = {
  spring: { stem: '#6aa653', leafA: '#86c765', leafB: '#72b658', bud: '#c4e39d', vein: 'rgba(60,100,45,0.35)' },
  summer: { stem: '#4f9443', leafA: '#6fbb4e', leafB: '#5aa844', bud: '#aed982', vein: 'rgba(40,90,40,0.38)' },
  autumn: { stem: '#8a8f45', leafA: '#c2a83f', leafB: '#ad8f33', bud: '#dcc96e', vein: 'rgba(100,70,20,0.35)' },
  winter: { stem: '#5d8057', leafA: '#7fa873', leafB: '#6d9865', bud: '#f3e2e5', vein: 'rgba(50,80,50,0.35)' },
}

function dressFor(look: CharacterLook): Dress {
  const winter: Winter = look.season !== 'winter' ? 'none' : look.cold < 0.6 ? 'mild' : look.cold < 0.85 ? 'frost' : 'snow'
  // 道具一次只戴一件，优先级高者胜：下雨 > 冷 > 热。这样和四季装扮叠在一起也不会挤。
  const prop: Prop =
    look.weather === 'rain'
      ? 'umbrella'
      : look.weather === 'snow' || (look.temperature !== null && look.temperature <= 5)
        ? 'scarf'
        : look.temperature !== null && look.temperature >= 30
          ? 'sweat'
          : null
  return {
    key: [look.season, look.cold, look.snow, look.weather ?? '-', look.temperature ?? '-', look.period, look.days].join('|'),
    season: look.season,
    prop,
    winter,
    moss: winter === 'none' ? MOSS[look.season] : WINTER_MOSS[winter],
    stage: look.days >= 90 ? 2 : look.days >= 30 ? 1 : 0,
    grow: clamp(look.days / 90, 0, 1),
    // 雪帽最薄也盖得住头顶一圈，最厚到苔藓的刘海。
    snowDepth: lerp(0.35, 1, clamp(look.snow, 0, 1)) * 46,
    night: look.period === 'night',
  }
}

// ───────────────────────── 身体 ─────────────────────────

const INK = '#3a3833'
const MOUTH = '#6b4a44'
const TONGUE = '#d98a84'
// 石身自上而下：顶上受光的暖白、腰部的暖灰、脚下偏冷的灰。
const STONE_TOP = '#e2ddd4'
const STONE_MID = '#c8c2b9'
const STONE_LOW = '#aba39b'
/** 靠近底部压暗的那层影子：偏冷的灰，不发棕。 */
const STONE_SHADE = '72,84,106'
/** 影子从多高开始压、压到多深（石身渐变的 0..1 位置，和原来单独铺的那一层一样）。 */
const stoneShade = (t: number): number => 0.24 * clamp((t * 236 - 168) / 68, 0, 1)
/**
 * 石身渐变的色标。底部压暗的那一层直接折进石身自己的渐变里（每个色标先按高度算好），
 * 这样画石头只要填一次，不必为了铺影子再裁剪一次、再铺一层——裁剪在软件画布上并不便宜。
 */
const STONE_STOPS: [number, string][] = [
  [0, STONE_TOP],
  [0.56, STONE_MID],
  ...[0.73, 0.85, 1].map((t): [number, string] => [t, shadeHex(mixHex(STONE_MID, STONE_LOW, (t - 0.56) / 0.44), STONE_SHADE, stoneShade(t))]),
]
// 手臂和脚在石头后面、脚下，所以比石身暗一档；但用同一族暖灰并略提亮，它们才像从这块石头上长出来的。
const ARM = '#a8a096'
const HAND = '#9d958b'
const FOOT = '#8b847b'

const SHOULDER_X = 118
const SHOULDER_Y = -108
const ARM_LENGTH = 44
const ARM_WIDTH = 21
const HAND_RADIUS = 12.5
/** 举手的那只手固定举到这个高度：正好握住伞柄。 */
const UMBRELLA_ARM = 0.8
/** 举着伞时跳不高：伞面必须留在画布里面。 */
const UMBRELLA_LIFT = 0.3

/** 手臂的角度：0.98 弧度垂在身侧，-1.1 弧度举过头顶。 */
const armAngle = (raise: number, swing: number): number => 0.98 - raise * 2.08 + swing

function handPoint(side: number, raise: number, swing: number): [number, number] {
  const angle = armAngle(raise, swing)
  return [side * (SHOULDER_X + Math.cos(angle) * ARM_LENGTH), SHOULDER_Y + Math.sin(angle) * ARM_LENGTH]
}

function drawHand(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = HAND
  ellipse(ctx, x, y, HAND_RADIUS, HAND_RADIUS)
}

/** 画在石头后面的手：从肩膀伸出来，末端是一只小手。 */
function drawArm(ctx: CanvasRenderingContext2D, side: number, raise: number, swing: number): void {
  const [hx, hy] = handPoint(side, raise, swing)
  ctx.strokeStyle = ARM
  ctx.lineWidth = ARM_WIDTH
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(side * SHOULDER_X, SHOULDER_Y)
  ctx.lineTo(hx, hy)
  ctx.stroke()
  drawHand(ctx, hx, hy)
}

/** 画在脸前面的手：揉眼睛、打哈欠时捂嘴。 */
function drawFrontArm(ctx: CanvasRenderingContext2D, target: [number, number]): void {
  const sx = -126
  const sy = -90
  ctx.strokeStyle = ARM
  ctx.lineWidth = 19
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(sx, sy)
  // 手肘垂在身侧，前臂再抬到脸上：一条平缓的弧线看起来像树干。
  ctx.quadraticCurveTo(sx + (target[0] - sx) * 0.2, Math.max(sy, target[1]) + 50, target[0], target[1])
  ctx.stroke()
  drawHand(ctx, target[0], target[1])
}

function drawFeet(ctx: CanvasRenderingContext2D, pose: Pose): void {
  // 两只脚在中间重叠，中间不会露出缝。
  ctx.fillStyle = FOOT
  const drop = pose.dangle * 9
  ellipse(ctx, -42, -5 + drop, 34, 13)
  ellipse(ctx, 42, -5 + drop, 34, 13)
}

/** 石头的轮廓，接在调用者已经开好的路径后面（不调用 beginPath）。 */
function stoneSubpath(ctx: CanvasRenderingContext2D): void {
  ctx.moveTo(0, -238)
  ctx.bezierCurveTo(78, -238, 136, -176, 136, -96)
  ctx.bezierCurveTo(136, -32, 86, 0, 0, 0)
  ctx.bezierCurveTo(-86, 0, -136, -32, -136, -96)
  ctx.bezierCurveTo(-136, -176, -78, -238, 0, -238)
  ctx.closePath()
}

function stonePath(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath()
  stoneSubpath(ctx)
}

/** 石头轮廓上的一点，t 从头顶（0）到最宽处（1），side 是哪一侧；附带朝外的法线。 */
function stonePoint(t: number, side: number): { x: number; y: number; nx: number; ny: number } {
  const u = 1 - t
  const x = 3 * u * u * t * 78 + 3 * u * t * t * 136 + t * t * t * 136
  const y = u * u * u * -238 + 3 * u * u * t * -238 + 3 * u * t * t * -176 + t * t * t * -96
  const dx = 3 * u * u * 78 + 6 * u * t * 58
  const dy = 6 * u * t * 62 + 3 * t * t * 80
  const len = Math.hypot(dx, dy) || 1
  return { x: x * side, y, nx: (dy / len) * side, ny: -dx / len }
}

/** 石头下半段轮廓上的一点，t 从最宽处（0）到脚底正中（1）；同样附带朝外的法线。 */
function stoneFoot(t: number, side: number): { x: number; y: number; nx: number; ny: number } {
  const u = 1 - t
  const x = u * u * u * 136 + 3 * u * u * t * 136 + 3 * u * t * t * 86
  const y = u * u * u * -96 + 3 * u * u * t * -32
  const dx = -300 * u * t - 258 * t * t
  const dy = 192 * u
  const len = Math.hypot(dx, dy) || 1
  return { x: x * side, y, nx: (dy / len) * side, ny: -dx / len }
}

/** 苔帽沿石头顶部鼓出来的小包：有了它们，头顶的轮廓才不是一条光滑的弧线。 */
const RIM = [-1, 1].flatMap((side) =>
  [0.07, 0.2, 0.34, 0.48].map((t, i) => {
    const p = stonePoint(t, side)
    return { x: p.x - p.nx * 1.5, y: p.y - p.ny * 1.5, r: 8.5 + 1.5 * Math.sin(i * 2.3 + side) }
  }),
)

function drawStone(ctx: CanvasRenderingContext2D): void {
  // 一块圆润的河卵石：自上而下的柔和渐变，越往下越暗、越冷。
  const body = ctx.createLinearGradient(0, -232, 0, 4)
  for (const [at, color] of STONE_STOPS) body.addColorStop(at, color)
  stonePath(ctx)
  ctx.fillStyle = body
  ctx.fill()
  // 一处宽而柔的高光：石头最亮的地方在苔藓刘海下面、眼睛旁边的肩部，边缘完全化开。
  softPatch(ctx, -72, -114, 60, 29, -0.45, '255,251,244', 0.36)
}

function capPath(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath()
  ctx.ellipse(0, -196, 138, 66, 0, 0, TAU)
}

/**
 * 苔藓上的明暗：[中心 x, 中心 y, 横向半径, 纵向半径, 旋转, 用亮色还是暗色, 浓度]。
 * 两块很大、很淡的变化加顶部一片光泽，没有斑点，也没有硬边的高光：
 * 那些在浅色画面里只会读成污渍和贴纸。
 * 三块都放在离石头轮廓和刘海下沿几步远的地方，伸出去的边浓度已经是 0。
 */
const MOSS_TONES: [number, number, number, number, number, 'glow' | 'deep', number][] = [
  [-40, -186, 66, 34, -0.2, 'glow', 0.24],
  [62, -168, 66, 36, 0.2, 'deep', 0.22],
  [-16, -218, 58, 11, -0.05, 'glow', 0.34],
]

function drawMoss(ctx: CanvasRenderingContext2D, dress: Dress, pose: Pose): void {
  const [light, dark] = dress.moss
  const droop = pose.droop * 7
  // 顶部偏亮、帽檐偏深；光从左上来，所以渐变略微向右下倾斜。
  const cap = ctx.createLinearGradient(-36, -250, 30, -124)
  cap.addColorStop(0, light)
  cap.addColorStop(0.5, mixHex(light, dark, 0.5))
  cap.addColorStop(1, dark)
  // 明暗用的两个颜色跟着四季的苔藓走：亮处往暖白里提，暗处往墨绿里压。
  const tone = { glow: rgbOf(mixHex(light, '#fffbe6', 0.55)), deep: rgbOf(mixHex(dark, '#10241a', 0.4)) }
  // 苔帽的轮廓：比石头多出几个像素，但只在帽檐的椭圆之内，所以越往下越收进石头里。
  ctx.save()
  capPath(ctx)
  ctx.clip()
  const rim = (paint: string | CanvasGradient, grow: number): void => {
    ctx.fillStyle = paint
    ctx.strokeStyle = paint
    ctx.lineWidth = 9
    ctx.lineJoin = 'round'
    for (const bump of RIM) ellipse(ctx, bump.x, bump.y, bump.r + grow, bump.r + grow)
    stonePath(ctx)
    ctx.stroke()
    ctx.fill()
  }
  if (dress.winter === 'frost') {
    rim('#f2f6f9', 1.5)
    // 霜只盖住苔藓的尖：把苔帽整体压矮一点，白边就沿头顶露出来，到两侧自然变细。
    ctx.translate(0, -150)
    ctx.scale(1, 0.93)
    ctx.translate(0, 150)
  }
  rim(cap, 0)
  ctx.restore()

  ctx.save()
  stonePath(ctx)
  ctx.clip()
  // 苔藓沿着石头往下长成一簇一簇的刘海；它跟着帽檐的弧线走，两端的簇仍然盖住帽檐。
  // 整片苔藓是一条路径，簇和帽檐重叠的地方只上一次色。
  mossShape(ctx, droop)
  ctx.fillStyle = cap
  ctx.fill()
  // 明暗都放在离石头轮廓和刘海下沿几步远的地方：这一层只按石头的轮廓裁剪，
  // 椭圆伸到石头外面或刘海下面的那一圈，浓度已经是 0，所以不会在苔藓之外留下任何痕迹。
  for (const [x, y, rx, ry, rotation, shade, alpha] of MOSS_TONES) softPatch(ctx, x, y, rx, ry, rotation, tone[shade], alpha)
  // 蔫掉的苔藓褪色：盖在完全相同的形状上，所以这层颜色自己没有边。
  if (pose.droop > 0) {
    mossShape(ctx, droop)
    ctx.fillStyle = `rgba(70,74,52,${0.22 * pose.droop})`
    ctx.fill()
  }
  ctx.restore()
}

/** 苔藓的形状：帽檐的椭圆，加上下沿一排垂下来的簇。 */
function mossShape(ctx: CanvasRenderingContext2D, droop: number): void {
  // 每个椭圆都要先 moveTo 到自己的起点：否则画布会在两个椭圆之间连一条直线，
  // 那条线围出的细缝在填充时会被算成「没有覆盖」。
  ctx.beginPath()
  ctx.ellipse(0, -196, 138, 66, 0, 0, TAU)
  for (let i = 0; i < 11; i++) {
    const x = -150 + i * 30
    // 蔫的时候中间的簇往下垂，两端不动，好继续盖住帽檐。
    const y = -146 + 7 * Math.sin(i * 1.9) - 0.0011 * x * x + droop * (1 - (x / 160) * (x / 160))
    const rx = 21 + 3 * Math.sin(i * 2.7)
    ctx.moveTo(x + rx, y)
    ctx.ellipse(x, y, rx, 19, 0, 0, TAU)
  }
}

/** 雪帽的下沿：中间高两边低，顺着石头的弧度走，再带一点起伏。 */
const snowLine = (x: number, depth: number): number => -244 + depth + 0.0022 * x * x + 3 * Math.sin(x * 0.085 + 1.3) + 2 * Math.sin(x * 0.19 + 0.4)

function drawSnowCap(ctx: CanvasRenderingContext2D, depth: number): void {
  // 雪压在苔藓上：下沿是一道很淡的冷色影子，和冬天偏冷的雪白、淡蓝的影子是一家的；
  // 紧贴着雪的地方再深一点，雪才有厚度。几层很淡的色带叠出由深到浅的过渡，没有一道硬边。
  // 用色带而不是几道描边：这条起伏的下沿很长，描边每一道都要重新算出轮廓，贵得多。
  ctx.save()
  stonePath(ctx)
  ctx.clip()
  const shadow = (to: number, step: number, paint: string): void => {
    ctx.beginPath()
    for (let x = -150; x <= 150; x += step) {
      if (x === -150) ctx.moveTo(x, snowLine(x, depth) - 2)
      else ctx.lineTo(x, snowLine(x, depth) - 2)
    }
    for (let x = 150; x >= -150; x -= step) ctx.lineTo(x, snowLine(x, depth) + to)
    ctx.closePath()
    ctx.fillStyle = paint
    ctx.fill()
  }
  // 从雪线下面两像素起：上沿压在雪底下，交界处才不会露出一条缝。
  // 外面的几层很淡，取点可以稀；贴着雪的那一道要跟着下沿的起伏走，取点密一些。
  for (const [to, alpha] of [[12, 0.05], [7.5, 0.07]]) shadow(to, 12, `rgba(96,128,150,${alpha})`)
  shadow(2.5, 8, 'rgba(52,80,74,0.12)')
  ctx.restore()

  // 雪帽贴着石头：把石头轮廓加粗 12 像素（向外 6 像素），再只留下雪线以上的部分。
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(-150, -320)
  ctx.lineTo(150, -320)
  for (let x = 150; x >= -150; x -= 6) ctx.lineTo(x, snowLine(x, depth))
  ctx.closePath()
  ctx.clip()
  const snow = ctx.createLinearGradient(0, -250, 0, -150)
  snow.addColorStop(0, '#ffffff')
  snow.addColorStop(1, '#dbe6ee')
  ctx.fillStyle = snow
  ctx.strokeStyle = snow
  ctx.lineWidth = 12
  ctx.lineJoin = 'round'
  stonePath(ctx)
  ctx.stroke()
  ctx.fill()
  ctx.restore()

  // 头顶的小尖：雪帽有了它才不像一碗米饭。
  ctx.fillStyle = '#fafcfe'
  ctx.beginPath()
  ctx.moveTo(-20, -240)
  ctx.quadraticCurveTo(-5, -247, -1, -264)
  ctx.quadraticCurveTo(5, -248, 20, -240)
  ctx.closePath()
  ctx.fill()
}

// ───────────────────────── 头顶的东西 ─────────────────────────

function flower(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU - Math.PI / 2
    ctx.fillStyle = '#fbe6ea'
    ellipse(ctx, x + Math.cos(a) * size * 0.62, y + Math.sin(a) * size * 0.62, size * 0.5, size * 0.5)
  }
  ctx.fillStyle = '#f1c453'
  ellipse(ctx, x, y, size * 0.36, size * 0.36)
}

/** 一粒合着的芽：粉白的花瓣还没打开，底下托着绿萼。 */
function bud(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, calyx: string): void {
  ctx.fillStyle = color
  ellipse(ctx, x, y, size * 0.66, size * 0.82)
  ctx.fillStyle = calyx
  ellipse(ctx, x, y + size * 0.5, size * 0.7, size * 0.42)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ellipse(ctx, x - size * 0.22, y - size * 0.25, size * 0.18, size * 0.24)
}

function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, length: number, rotation: number, color: string, vein: string): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rotation)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.bezierCurveTo(length * 0.3, -length * 0.34, length * 0.75, -length * 0.26, length, 0)
  ctx.bezierCurveTo(length * 0.75, length * 0.26, length * 0.3, length * 0.34, 0, 0)
  ctx.fill()
  ctx.strokeStyle = vein
  ctx.lineWidth = Math.max(1.3, length * 0.035)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(length * 0.08, 0)
  ctx.lineTo(length * 0.88, 0)
  ctx.stroke()
  ctx.restore()
}

/** 四季的装扮：春天的花、秋天的叶、暖冬的芽。霜和雪在苔藓上，不在这里。 */
function drawToppers(ctx: CanvasRenderingContext2D, dress: Dress, pose: Pose): void {
  ctx.save()
  ctx.translate(0, pose.bounce * 6 + pose.droop * 4)
  if (dress.season === 'spring') {
    // 中间那朵开在帽檐上，上半个探出轮廓；旁边两朵留在苔藓里。
    flower(ctx, -70, -208, 12)
    flower(ctx, 38, -240, 14)
    flower(ctx, 80, -204, 12)
  } else if (dress.season === 'autumn') {
    const vein = 'rgba(120,60,20,0.3)'
    leaf(ctx, 30, -230, 52, -0.72, '#d8742c', vein)
    leaf(ctx, -22, -210, 44, -2.92, '#e2b03a', vein)
  } else if (dress.winter === 'mild') {
    const calyx = '#6f9a62'
    bud(ctx, -44, -230, 9.5, '#f8e4e8', calyx)
    bud(ctx, 36, -238, 10.5, '#fbeef0', calyx)
    bud(ctx, 78, -206, 8.5, '#f8e4e8', calyx)
  }
  ctx.restore()
}

/** 头顶常驻的小芽：随相伴的天数长大。雪帽盖住头顶时，它从雪里钻出来。 */
function drawSprout(ctx: CanvasRenderingContext2D, dress: Dress, pose: Pose): void {
  const colors = SPROUT[dress.season]
  const grow = dress.grow
  const height = 24 + 13 * grow
  const size = 21 + 11 * grow
  const hang = pose.droop * 0.6
  ctx.save()
  ctx.translate(0, (dress.winter === 'snow' ? -246 : -238) + pose.bounce * 6 + pose.droop * 4)
  ctx.rotate(pose.sway + pose.bounce * 0.1 + pose.droop * 0.45)
  ctx.strokeStyle = colors.stem
  ctx.lineWidth = 4.6 + grow * 1.4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(0, 3)
  ctx.quadraticCurveTo(-3, -height * 0.5, 1.5, -height)
  ctx.stroke()
  const tx = 1.5
  const ty = -height
  if (dress.stage === 0) {
    leaf(ctx, tx, ty, size, -0.7 + hang, colors.leafA, colors.vein)
    // 夏天的芽本来就多一片：另一侧探出一片刚冒头的小叶。
    if (dress.season === 'summer') leaf(ctx, tx, ty, size * 0.6, -2.5 - hang, colors.leafB, colors.vein)
    bud(ctx, tx, ty - 2, 9, colors.bud, colors.stem)
  } else if (dress.stage === 1) {
    leaf(ctx, tx, ty, size, -2.6 - hang, colors.leafA, colors.vein)
    leaf(ctx, tx, ty, size, -0.55 + hang, colors.leafB, colors.vein)
  } else {
    leaf(ctx, tx, ty, size, -2.6 - hang, colors.leafA, colors.vein)
    leaf(ctx, tx, ty, size, -0.55 + hang, colors.leafB, colors.vein)
    // 第三片是新叶：朝上、小一点、颜色浅一点。
    leaf(ctx, tx, ty, size * 0.72, -1.3, colors.bud, colors.vein)
  }
  ctx.restore()
}

// ───────────────────────── 道具 ─────────────────────────

// 围巾：柔和的暖红，是画面里唯一的高饱和点缀。布的体积只靠很小的色差和几道很淡的纹，不靠硬边。
const SCARF = '#dc6f56'
const SCARF_LIGHT = '#e88b73'
const SCARF_DARK = '#b9543f'
/** 布面背光处和投在石头上的影子：偏冷的深色，落在暖灰的石头上不发棕。 */
const SCARF_SHADE = '66,58,74'
/** 布面上的褶和纹。 */
const SCARF_CREASE = '120,48,36'
/** 结在哪里。 */
const KNOT_X = 60

/** 围巾的中线：两头高、中间低，像围在一个圆东西上。 */
const scarfLine = (x: number): number => -46 + 12 * (x / 120) * (x / 120)

/**
 * 围巾的一层在石头轮廓上收在哪里（半宽）：中线上下 offset 处的那条线，和向外多出 grow 像素的石头轮廓的交点。
 * 围巾的形状不随姿势变，所以只在加载时算一次。
 */
function bandEnd(offset: number, grow: number): number {
  // 石头下半段的轮廓在高度 y 处的半宽；轮廓向外多出 grow 时沿法线挪。
  const halfWidth = (y: number): number => {
    let low = 0
    let high = 1
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2
      const p = stoneFoot(mid, 1)
      if (p.y + p.ny * grow < y) low = mid
      else high = mid
    }
    const p = stoneFoot((low + high) / 2, 1)
    return p.x + p.nx * grow
  }
  let low = 60
  let high = 140
  for (let i = 0; i < 24; i++) {
    const x = (low + high) / 2
    if (halfWidth(scarfLine(x) + offset) > x) low = x
    else high = x
  }
  return (low + high) / 2
}

/** 布面的各层：[上沿离中线多少, 下沿离中线多少, 颜色, 浓度]，自上而下由亮到暗。 */
const BAND_LAYERS: [number, number, string, number][] = [
  [-11, -2, SCARF_LIGHT, 0.2],
  [-11, -5.5, SCARF_LIGHT, 0.24],
  [-11, -8.2, SCARF_LIGHT, 0.28],
  [2, 11, SCARF_DARK, 0.18],
  [5.5, 11, SCARF_DARK, 0.22],
  [8.2, 11, SCARF_DARK, 0.26],
]
/** 影子从布面底下起（6），所以和布面没有接缝；越往下越淡。 */
const SHADOW_LAYERS: [number, number][] = [[21, 0.05], [15.5, 0.06]]
/** 布面比石头多出两个像素（布的厚度）；影子落在石头上，所以正好到石头的轮廓为止。 */
const BAND_ENDS = BAND_LAYERS.map(([from, to]) => [bandEnd(from, 2), bandEnd(to, 2)])
const BAND_BASE_ENDS = [bandEnd(-11, 2), bandEnd(11, 2)]
const SHADOW_ENDS = SHADOW_LAYERS.map(([, to]) => bandEnd(to, 0))
const SHADOW_TOP_END = bandEnd(6, 0)

/**
 * 围巾的一条横带：中线以上 from、以下 to 之间的部分，上沿和下沿的两头分别收在 endFrom 和 endTo（半宽）。
 * 中线是一条抛物线，所以每条沿正好是一条二次曲线：一条横带只要两段曲线加两条收边的直线。
 */
function bandStrip(ctx: CanvasRenderingContext2D, from: number, to: number, endFrom: number, endTo: number, paint: string): void {
  const top = scarfLine(endFrom) + from
  const bottom = scarfLine(endTo) + to
  ctx.beginPath()
  ctx.moveTo(-endFrom, top)
  ctx.quadraticCurveTo(0, 2 * scarfLine(0) - scarfLine(endFrom) + from, endFrom, top)
  ctx.lineTo(endTo, bottom)
  ctx.quadraticCurveTo(0, 2 * scarfLine(0) - scarfLine(endTo) + to, -endTo, bottom)
  ctx.closePath()
  ctx.fillStyle = paint
  ctx.fill()
}

function drawScarf(ctx: CanvasRenderingContext2D, pose: Pose): void {
  // 围巾是围着石头的，两头绕到后面去：每一条横带都沿着石头的轮廓收边，
  // 不是套在石头外面、两头露着圆头的一圈。横带用纯色一层层叠，不用描边也不用裁剪，几乎不花时间。

  // 围巾在石头上压出的影子：几层很淡的横带叠出由深到浅的过渡，只落在石头里面。
  SHADOW_LAYERS.forEach(([, to], i) => bandStrip(ctx, 6, to, SHADOW_TOP_END, SHADOW_ENDS[i], `rgba(${SCARF_SHADE},${SHADOW_LAYERS[i][1]})`))

  // 布面：上沿受光，下沿是背光的底面。
  bandStrip(ctx, -11, 11, BAND_BASE_ENDS[0], BAND_BASE_ENDS[1], SCARF)
  BAND_LAYERS.forEach(([from, to, color, alpha], i) => bandStrip(ctx, from, to, BAND_ENDS[i][0], BAND_ENDS[i][1], `rgba(${rgbOf(color)},${alpha})`))

  // 针织的罗纹：顺着布面走的三道很淡的线。缩到桌宠大小就看不见了，所以不会显脏。
  ctx.lineCap = 'butt'
  ctx.strokeStyle = `rgba(${SCARF_CREASE},0.12)`
  ctx.lineWidth = 1.4
  for (const offset of [-5.4, -1, 3.4]) {
    const end = bandEnd(offset, 2) - 2
    ctx.beginPath()
    ctx.moveTo(-end, scarfLine(-end) + offset)
    ctx.quadraticCurveTo(0, 2 * scarfLine(0) - scarfLine(end) + offset, end, scarfLine(end) + offset)
    ctx.stroke()
  }

  // 垂下来的一截：从结的下面出来，略带弧度，末端是流苏。
  const ky = scarfLine(KNOT_X)
  ctx.save()
  ctx.translate(KNOT_X, ky + 2)
  ctx.rotate(-0.16 + pose.bounce * 0.12)
  // 它在石头上的影子：只贴着右边的一弯，向下越来越窄，到尾巴中段就收没了——
  // 尾巴的末端已经贴着石头的下沿，影子再往下就落到石头外面去了。
  ctx.beginPath()
  ctx.moveTo(4, 2)
  ctx.lineTo(9, 2)
  ctx.quadraticCurveTo(18.5, 11, 11.5, 27)
  ctx.lineTo(4, 27)
  ctx.closePath()
  ctx.fillStyle = `rgba(${SCARF_SHADE},0.12)`
  ctx.fill()
  // 布面：左边略微外鼓、右边收一点，整截就带了一点弧度。
  ctx.fillStyle = SCARF
  ctx.beginPath()
  ctx.moveTo(-10.5, 2)
  ctx.quadraticCurveTo(-13.5, 20, -11.5, 36)
  ctx.quadraticCurveTo(0, 39.5, 12, 35.5)
  ctx.quadraticCurveTo(11.5, 18, 10, 2)
  ctx.closePath()
  ctx.fill()
  // 左边受光、右边背光，和围在身上的那一圈是同一种布。
  ctx.lineCap = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = `rgba(${rgbOf(SCARF_LIGHT)},0.35)`
  ctx.beginPath()
  ctx.moveTo(-8.6, 4)
  ctx.quadraticCurveTo(-11.4, 20, -9.6, 34)
  ctx.stroke()
  ctx.lineWidth = 3.4
  ctx.strokeStyle = `rgba(${rgbOf(SCARF_DARK)},0.5)`
  ctx.beginPath()
  ctx.moveTo(8.2, 4)
  ctx.quadraticCurveTo(9.6, 18, 10.2, 33)
  ctx.stroke()
  // 末端一道织纹。
  ctx.lineCap = 'butt'
  ctx.lineWidth = 3.6
  ctx.strokeStyle = `rgba(${SCARF_CREASE},0.42)`
  ctx.beginPath()
  ctx.moveTo(-12.2, 27.6)
  ctx.lineTo(11.6, 27.2)
  ctx.stroke()
  // 流苏：细一点，每根长短略有不同。
  ctx.lineCap = 'round'
  ctx.lineWidth = 1.5
  ctx.strokeStyle = SCARF
  ctx.beginPath()
  for (const [x, length] of [[-10.2, 6], [-6.8, 7], [-3.4, 6.4], [0, 7.2], [3.4, 6.2], [6.8, 7], [10.2, 6]]) {
    const y = 36 + 1.6 * (1 - (x / 11) * (x / 11))
    ctx.moveTo(x, y)
    ctx.lineTo(x, y + length)
  }
  ctx.stroke()
  ctx.restore()

  // 结：两截布在这里交叠，所以比布面鼓一点；上面一道斜的褶，两侧各有一道被收拢的短褶。
  const knotY = ky - 0.5
  ctx.fillStyle = `rgba(${SCARF_CREASE},0.2)`
  ellipse(ctx, KNOT_X, knotY + 3, 13.5, 10.5)
  const knot = ctx.createLinearGradient(0, knotY - 11, 0, knotY + 11)
  knot.addColorStop(0, SCARF_LIGHT)
  knot.addColorStop(0.5, SCARF)
  knot.addColorStop(1, SCARF_DARK)
  ctx.fillStyle = knot
  ctx.beginPath()
  ctx.moveTo(KNOT_X - 12.5, knotY + 1.5)
  ctx.bezierCurveTo(KNOT_X - 13, knotY - 7, KNOT_X - 7, knotY - 11, KNOT_X + 0.5, knotY - 11)
  ctx.bezierCurveTo(KNOT_X + 8, knotY - 11, KNOT_X + 13.5, knotY - 6.5, KNOT_X + 13, knotY + 1)
  ctx.bezierCurveTo(KNOT_X + 12.5, knotY + 8, KNOT_X + 6.5, knotY + 10.5, KNOT_X, knotY + 10.5)
  ctx.bezierCurveTo(KNOT_X - 7, knotY + 10.5, KNOT_X - 12, knotY + 8, KNOT_X - 12.5, knotY + 1.5)
  ctx.closePath()
  ctx.fill()
  ctx.lineWidth = 1.6
  ctx.strokeStyle = `rgba(${SCARF_CREASE},0.3)`
  ctx.beginPath()
  ctx.moveTo(KNOT_X + 9, knotY - 7.5)
  ctx.quadraticCurveTo(KNOT_X + 1, knotY - 1, KNOT_X - 9, knotY + 5.5)
  ctx.stroke()
  ctx.strokeStyle = `rgba(${rgbOf(SCARF_LIGHT)},0.5)`
  ctx.beginPath()
  ctx.moveTo(KNOT_X + 7.4, knotY - 9)
  ctx.quadraticCurveTo(KNOT_X - 0.6, knotY - 2.8, KNOT_X - 10, knotY + 3.4)
  ctx.stroke()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = `rgba(${SCARF_CREASE},0.22)`
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(KNOT_X + side * 12.5, knotY - 3.5)
    ctx.quadraticCurveTo(KNOT_X + side * 16.5, knotY - 3.5, KNOT_X + side * 19.5, knotY - 6.5)
    ctx.stroke()
  }
}

function drawSweat(ctx: CanvasRenderingContext2D): void {
  ctx.save()
  ctx.translate(102, -130)
  ctx.rotate(0.22)
  ctx.beginPath()
  ctx.moveTo(0, -11)
  ctx.bezierCurveTo(4.5, -5, 7, 0, 7, 3.5)
  ctx.arc(0, 3.5, 7, 0, Math.PI)
  ctx.bezierCurveTo(-7, 0, -4.5, -5, 0, -11)
  ctx.closePath()
  ctx.fillStyle = '#a9d8ee'
  ctx.fill()
  ctx.strokeStyle = 'rgba(70,120,150,0.45)'
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ellipse(ctx, -2.4, 3, 1.9, 2.8, 0.3)
  ctx.restore()
}

/** 右手举着一片叶子当伞：柄从手里伸到头顶上方，叶面罩在头上。 */
function drawUmbrella(ctx: CanvasRenderingContext2D, hx: number, hy: number): void {
  const cx = 0
  const cy = -320
  const ux = cx - hx
  const uy = cy + 4 - hy
  const len = Math.hypot(ux, uy)
  ctx.strokeStyle = '#5d9150'
  ctx.lineWidth = 7
  ctx.lineCap = 'round'
  ctx.beginPath()
  // 柄比手多伸出一点，看起来才是握着；再长，蹲下时柄尾会碰到画布边。
  ctx.moveTo(hx - (ux / len) * 14, hy - (uy / len) * 14)
  ctx.lineTo(cx, cy + 4)
  ctx.stroke()

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(0.06)
  const blade = ctx.createLinearGradient(0, -24, 0, 12)
  blade.addColorStop(0, '#93d27c')
  blade.addColorStop(1, '#4f9a4e')
  ctx.fillStyle = blade
  ctx.beginPath()
  ctx.moveTo(-102, 4)
  ctx.bezierCurveTo(-70, -28, 66, -32, 102, 0)
  ctx.bezierCurveTo(60, 13, -60, 15, -102, 4)
  ctx.fill()
  // 叶背：下沿一条暗边，叶子才有厚度。
  ctx.fillStyle = 'rgba(40,80,45,0.32)'
  ctx.beginPath()
  ctx.moveTo(-102, 4)
  ctx.bezierCurveTo(-60, 15, 60, 13, 102, 0)
  ctx.bezierCurveTo(60, 5, -60, 7, -102, 4)
  ctx.fill()
  ctx.strokeStyle = 'rgba(40,90,45,0.32)'
  ctx.lineWidth = 2.2
  for (const [ex, ey] of [[-76, -5], [-38, -15], [8, -20], [52, -14], [82, -4]]) {
    ctx.beginPath()
    ctx.moveTo(0, 7)
    ctx.quadraticCurveTo(ex * 0.5, ey * 0.3 + 3, ex, ey)
    ctx.stroke()
  }
  ctx.restore()
}

// ───────────────────────── 脸 ─────────────────────────

/** 一只圆眼睛；lidY 以上被眼皮盖住，传 null 就是全睁。 */
function eyeball(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, lidY: number | null): void {
  ctx.save()
  if (lidY !== null) {
    ctx.beginPath()
    ctx.rect(x - rx - 3, lidY, rx * 2 + 6, ry * 2 + 6)
    ctx.clip()
  }
  ctx.fillStyle = INK
  ellipse(ctx, x, y, rx, ry)
  // 高光跟着瞳孔走；眼皮压下来时它往下滑一点，免得被盖住。
  ctx.fillStyle = 'rgba(255,255,255,0.95)'
  ellipse(ctx, x - rx * 0.32, lidY === null ? y - ry * 0.4 : Math.max(y - ry * 0.4, lidY + rx * 0.42), rx * 0.36, rx * 0.36)
  if (lidY === null) {
    ctx.fillStyle = 'rgba(255,255,255,0.45)'
    ellipse(ctx, x + rx * 0.36, y + ry * 0.42, rx * 0.17, rx * 0.17)
  }
  ctx.restore()
}

function drawEye(ctx: CanvasRenderingContext2D, side: number, kind: EyeKind, x: number, y: number, closure: number): void {
  ctx.strokeStyle = INK
  ctx.lineWidth = 4
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (kind === 'happy') {
    ctx.beginPath()
    ctx.arc(x, y + 7, 10.5, Math.PI * 1.12, Math.PI * 1.88)
    ctx.stroke()
    return
  }
  if (kind === 'closed' || closure >= 0.9) {
    ctx.beginPath()
    ctx.arc(x, y - 3, 10, Math.PI * 0.16, Math.PI * 0.84)
    ctx.stroke()
    return
  }
  if (kind === 'squeezed') {
    ctx.beginPath()
    ctx.moveTo(x + side * 7, y - 8)
    ctx.lineTo(x - side * 7, y)
    ctx.lineTo(x + side * 7, y + 8)
    ctx.stroke()
    return
  }
  if (kind === 'sad') {
    // 难过的眼睛：上眼皮从里向外垂下来，盖住小半个眼睛。
    const rx = 9.5
    const ry = 13
    const outerX = x + side * 10.5
    const innerX = x - side * 9
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(x + side * 16, y + 0.3)
    ctx.lineTo(x - side * 14, y - 12)
    ctx.lineTo(x - side * 14, y + ry + 5)
    ctx.lineTo(x + side * 16, y + ry + 5)
    ctx.closePath()
    ctx.clip()
    eyeball(ctx, x, y, rx, ry, null)
    ctx.restore()
    ctx.lineWidth = 3.4
    ctx.beginPath()
    ctx.moveTo(outerX, y - 2)
    ctx.lineTo(innerX, y - 10)
    ctx.stroke()
    return
  }
  const wide = kind === 'wide'
  const rx = wide ? 11.5 : 9.5
  const ry = wide ? 15.5 : 13
  const lidY = closure > 0.02 ? y - ry + closure * 2 * ry : null
  eyeball(ctx, x, y, rx, ry, lidY)
  if (lidY !== null) {
    ctx.lineWidth = 3.4
    ctx.beginPath()
    ctx.moveTo(x - rx - 1.5, lidY)
    ctx.quadraticCurveTo(x, lidY + 2.5, x + rx + 1.5, lidY)
    ctx.stroke()
  }
}

function drawFace(ctx: CanvasRenderingContext2D, pose: Pose, face: CharacterFace, night: boolean): void {
  // 瞳孔跟着视线走；情绪自己的偏移叠加在上面，但不让眼睛滑出脸。
  const dx = clamp(clamp(face.lookX, -1, 1) * 12 + pose.gazeX, -17, 17)
  const dy = clamp(clamp(face.lookY, -1, 1) * 7 + pose.gazeY, -11, 11)
  ctx.fillStyle = 'rgba(232,142,136,0.36)'
  ellipse(ctx, -68 + dx * 0.12, -78 + dy * 0.1, 18, 9.5)
  ellipse(ctx, 68 + dx * 0.12, -78 + dy * 0.1, 18, 9.5)

  const blink = clamp(face.blink, 0, 1)
  // 夜里眼皮半垂；情绪自己规定了眼睛的（开心、睁大、眯紧……）就照情绪的来。
  const base = pose.eyes === 'sleepy' ? 0.56 : pose.eyes === 'open' && night ? 0.42 : 0
  const closure = Math.max(blink, base)
  for (const side of [-1, 1]) drawEye(ctx, side, pose.eyes, side * 41 + dx, -102 + dy, closure)

  const mx = dx * 0.35
  const my = -76 + dy * 0.3
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#4a4640'
  ctx.lineWidth = 3.4
  switch (pose.mouth) {
    case 'smile':
      ctx.beginPath()
      ctx.arc(mx, my - 8, 9, Math.PI * 0.2, Math.PI * 0.8)
      ctx.stroke()
      break
    case 'flat':
      ctx.beginPath()
      ctx.moveTo(mx - 7, my)
      ctx.lineTo(mx + 7, my)
      ctx.stroke()
      break
    case 'frown':
      ctx.beginPath()
      ctx.arc(mx, my + 7, 9, Math.PI * 1.2, Math.PI * 1.8)
      ctx.stroke()
      break
    case 'wavy':
      ctx.beginPath()
      ctx.moveTo(mx - 10, my)
      ctx.quadraticCurveTo(mx - 7.5, my - 4, mx - 5, my)
      ctx.quadraticCurveTo(mx - 2.5, my + 4, mx, my)
      ctx.quadraticCurveTo(mx + 2.5, my - 4, mx + 5, my)
      ctx.quadraticCurveTo(mx + 7.5, my + 4, mx + 10, my)
      ctx.stroke()
      break
    case 'o':
      ctx.fillStyle = MOUTH
      ellipse(ctx, mx, my, 4.6, 5.6)
      break
    case 'grin':
      ctx.fillStyle = MOUTH
      ctx.beginPath()
      ctx.moveTo(mx - 10, my - 5)
      ctx.lineTo(mx + 10, my - 5)
      ctx.arc(mx, my - 5, 10, 0, Math.PI)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = TONGUE
      ellipse(ctx, mx, my + 2, 5, 2.8)
      break
    case 'yawn':
      ctx.fillStyle = MOUTH
      ellipse(ctx, mx, my + 2, 10, 13)
      ctx.fillStyle = TONGUE
      ellipse(ctx, mx, my + 9, 6, 4.5)
      break
  }
}

// ───────────────────────── 合成 ─────────────────────────

function drawCharacter(ctx: CanvasRenderingContext2D, dress: Dress, pose: Pose, face: CharacterFace): void {
  const holding = dress.prop === 'umbrella'
  // 右手举着伞的时候，右手的动作改由左手来做（挥手、伸展、被拎起来……）。
  const armL = holding ? Math.max(pose.armL, pose.armR) : pose.armL
  const swingL = holding ? pose.swingL + pose.swingR : pose.swingL
  const armR = holding ? UMBRELLA_ARM : pose.armR
  const swingR = holding ? 0 : pose.swingR

  ctx.save()
  ctx.translate(WIDTH / 2 + pose.shift, BASE_Y - pose.lift * (holding ? UMBRELLA_LIFT : 1))
  ctx.rotate(pose.tilt)
  ctx.scale(1 + (1 - pose.squash) * 0.55, pose.squash)
  drawFeet(ctx, pose)
  // A hand that reaches to the face is drawn in front of the body instead; there is only one left arm.
  if (!pose.reach) drawArm(ctx, -1, armL, swingL)
  drawArm(ctx, 1, armR, swingR)
  drawStone(ctx)
  drawMoss(ctx, dress, pose)
  if (dress.winter === 'snow') drawSnowCap(ctx, dress.snowDepth)
  drawToppers(ctx, dress, pose)
  drawSprout(ctx, dress, pose)
  if (dress.prop === 'scarf') drawScarf(ctx, pose)
  drawFace(ctx, pose, face, dress.night)
  if (dress.prop === 'sweat') drawSweat(ctx)
  if (pose.reach) drawFrontArm(ctx, pose.reach)
  if (holding) {
    const [hx, hy] = handPoint(1, armR, swingR)
    drawUmbrella(ctx, hx, hy)
    // 手画在伞柄上面，才看得出是它握着。
    drawHand(ctx, hx, hy)
  }
  ctx.restore()
}

export function createMossCharacter(): CharacterSource {
  const look: CharacterLook = { season: 'spring', cold: 1, snow: 0, weather: null, temperature: null, period: 'day', days: 0 }
  // 穿戴只在环境变化时重算；一帧可能画好几次，逐次再算一遍是浪费。
  let dress = dressFor(look)
  // The pose on the canvas right now. A new mood starts from it instead of popping into its first key.
  let shown: Pose | null = null
  return {
    width: WIDTH,
    height: HEIGHT,
    animations: ANIMATIONS,
    setLook(next) {
      Object.assign(look, next)
      dress = dressFor(look)
    },
    lookKey() {
      return dress.key
    },
    draw(ctx, mood, frame, face, blend = 1) {
      const animation = ANIMATIONS[mood] ?? ANIMATIONS.idle
      const target = samplePose(TABLE[mood]?.poses ?? IDLE, frame, animation.loop)
      const pose = blend < 1 && shown ? mixPose(shown, target, blend * blend * (3 - 2 * blend)) : target
      shown = pose
      drawCharacter(ctx, dress, pose, face)
    },
  }
}
