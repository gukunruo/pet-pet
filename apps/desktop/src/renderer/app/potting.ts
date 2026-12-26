// 盆架的时间结算不依赖帧或定时运行，实际写入由同一份事务处理。
export const PLANTS = {
  mint: { name: '薄荷', hours: 4, drops: 2 },
  viola: { name: '三色堇', hours: 6, drops: 2 },
  calendula: { name: '金盏花', hours: 8, drops: 3 },
  strawberry: { name: '草莓', hours: 10, drops: 3 },
  rosemary: { name: '迷迭香', hours: 12, drops: 4 },
  lavender: { name: '薰衣草', hours: 12, drops: 4 },
} as const

export type Plant = keyof typeof PLANTS
export const SEED_ORDER = ['calendula', 'viola', 'mint', 'strawberry', 'lavender', 'rosemary'] as const satisfies readonly Plant[]
export const ROSEMARY_COST = 4
export const EXPANSION_COST = 8
export const INITIAL_POTS = 4
export const EXPANDED_POTS = 6
// 行列是桌面的空间顺序，但旧盆号不能随着扩盆重排。
const POT_ROWS = [[0, 1, 4], [2, 3, 5]] as const
export const POT_POSITIONS = [[-.55, -.54], [.55, -.54], [-.55, .54], [.55, .54], [1.60, -.54], [1.60, .54]] as const

export function adjacentPot(index: number, key: string, count: number): number | undefined {
  const row = POT_ROWS.findIndex((items) => items.some((item) => item === index))
  if (row < 0) return
  const col = POT_ROWS[row].findIndex((item) => item === index)
  const targetRow = row + (key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0)
  const targetCol = col + (key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0)
  const target = POT_ROWS[targetRow]?.[targetCol]
  return target !== undefined && target < count ? target : undefined
}
export const TUTORIAL_MS = 72_000
const HOUR = 3_600_000
export const CANS = [
  { name: '塑料水壶', model: 'CanPlastic', hours: 24, boost: 0, cost: 0, summary: '保湿 24 小时', help: '单盆保湿 24 小时' },
  { name: '铁水壶', model: 'CanIron', hours: 48, boost: 0, cost: 5, summary: '保湿 48 小时', help: '单盆保湿 48 小时' },
  { name: '银水壶', model: 'CanSilver', hours: 72, boost: .1, cost: 10, summary: '72 小时 · 生长 +10%', help: '单盆保湿 72 小时，推进一成生长' },
  { name: '金水壶', model: 'CanGold', hours: 96, boost: .2, cost: 16, summary: '96 小时 · 同浇 · +20%', help: '同浇普通干盆，保湿 96 小时，推进两成生长' },
] as const
export const FERTILIZERS = [
  { name: '初级堆肥', model: 'FeedBasic', boost: .15, cost: 1, help: '推进 15%' },
  { name: '中级颗粒肥', model: 'FeedMineral', boost: .3, cost: 2, help: '推进 30%' },
  { name: '高级营养液', model: 'FeedTonic', boost: .5, cost: 3, help: '推进 50%' },
] as const
export type Can = 0 | 1 | 2 | 3
export type Fertilizer = 0 | 1 | 2
export type CareModel = (typeof CANS)[number]['model'] | (typeof FERTILIZERS)[number]['model']
export const SNAIL_START_HOUR = 7
export const SNAIL_END_HOUR = 22
export const SNAIL_BREAK_MS = 24_000
export const SNAIL_SNACK_MS = 35_000
export const snailOnDuty = (at: number): boolean => {
  const hour = new Date(at).getHours()
  return hour >= SNAIL_START_HOUR && hour < SNAIL_END_HOUR
}
const lastPatrolTime = (at: number): number => {
  if (snailOnDuty(at)) return at
  const night = new Date(at)
  if (night.getHours() < SNAIL_START_HOUR) night.setDate(night.getDate() - 1)
  return night.setHours(SNAIL_END_HOUR, 0, 0, 0) - 1
}

export interface Pot {
  plant: Plant
  batch: number
  credit: number
  since: number
  wetUntil: number
  tutorial: boolean
  fertilized?: true
}

export interface Bench {
  version: 1
  pots: (Pot | null)[]
  drops: number
  rosemary: boolean
  tutorialUsed: boolean
  handPicked: boolean
  assisted: boolean
  // 保留旧版字段便于回退；当前日程不读取开关。
  autoWater?: boolean
  can?: Can
  canUnlocked?: Can
  snailRestUntil?: number
  at: number
}

export type BenchAction =
  | { kind: 'open' | 'read' | 'exchange' | 'expand' }
  | { kind: 'equip-can'; tier: Can }
  | { kind: 'fertilize'; index: number; batch: number; tier: Fertilizer }
  | { kind: 'plant'; index: number; plant: Plant }
  | { kind: 'water' | 'pick' | 'snail' | 'snail-water'; index: number; batch: number }

export interface BenchResult {
  bench: Bench
  note: string
  effect?: { model: CareModel; index: number }
}

export const isPlant = (value: unknown): value is Plant =>
  typeof value === 'string' && Object.hasOwn(PLANTS, value)

export function newBench(now: number): Bench {
  return {
    version: 1, drops: 0, rosemary: false, tutorialUsed: false, handPicked: false, assisted: false, at: now,
    pots: [{ plant: 'mint', batch: 0, credit: 4 * HOUR, since: now, wetUntil: now, tutorial: false }, null, null, null],
  }
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const count = (value: unknown): value is number => finite(value) && Number.isSafeInteger(value)

/** 只在没有档案时开新园；未知版本或破损档案不覆盖。 */
export function decodeBench(raw: unknown, now: number): Bench {
  if (raw === undefined) return newBench(now)
  const bench = raw as Bench | null
  if (bench?.version !== 1 || !count(bench.drops) || !finite(bench.at)
    || typeof bench.rosemary !== 'boolean' || typeof bench.tutorialUsed !== 'boolean'
    || typeof bench.handPicked !== 'boolean' || typeof bench.assisted !== 'boolean'
    || (bench.autoWater !== undefined && typeof bench.autoWater !== 'boolean')
    || (bench.autoWater && !bench.handPicked)
    || (bench.assisted && !bench.handPicked)
    || (bench.canUnlocked !== undefined && !isCan(bench.canUnlocked))
    || (bench.can !== undefined && (!isCan(bench.can) || bench.can > (bench.canUnlocked ?? 0)))
    || (bench.snailRestUntil !== undefined && (!finite(bench.snailRestUntil)
      || bench.snailRestUntil > bench.at + SNAIL_BREAK_MS))
    || !Array.isArray(bench.pots) || (bench.pots.length !== INITIAL_POTS && bench.pots.length !== EXPANDED_POTS)
    || !bench.pots.every((pot) => pot === null || (pot && isPlant(pot.plant)
      && count(pot.batch) && finite(pot.credit) && finite(pot.since) && finite(pot.wetUntil)
      && pot.since <= bench.at && typeof pot.tutorial === 'boolean'
      && (pot.fertilized === undefined || pot.fertilized === true)))) throw new Error('盆栽记录无法读取')
  return bench
}

const isCan = (tier: unknown): tier is Can => count(tier) && tier < CANS.length
const isFertilizer = (tier: unknown): tier is Fertilizer => count(tier) && tier < FERTILIZERS.length

const duration = (pot: Pot): number => pot.tutorial ? TUTORIAL_MS : PLANTS[pot.plant].hours * HOUR

function creditAt(pot: Pot, now: number): number {
  const elapsed = Math.max(0, now - pot.since)
  const wet = Math.max(0, Math.min(elapsed, pot.wetUntil - pot.since))
  // 初次花苗先等一壶水；之后干土只减速，不枯死。
  const dry = pot.tutorial && pot.wetUntil === pot.since ? 0 : (elapsed - wet) / 4
  return Math.min(duration(pot), pot.credit + wet + dry)
}

export function potView(pot: Pot, now: number) {
  const fraction = creditAt(pot, now) / duration(pot)
  const ready = fraction >= 1
  const wet = now < pot.wetUntil
  const waitingForFirstWater = pot.tutorial && pot.wetUntil === pot.since
  return {
    ready, wet,
    stage: ready || pot.batch > 0 ? 'mature' : fraction >= 0.28 ? 'leaf' : 'sprout',
    note: ready ? '可以采摘' : waitingForFirstWater ? '等第一壶水' : !wet ? '土有些干'
      : pot.batch > 0 ? '下一茬正在长' : fraction >= 0.28 ? '正在长新叶' : '正在生根',
  } as const
}

export const benchTime = (bench: Bench, now: number): number => Math.max(bench.at, now)

export function nextHarvest(bench: Bench, now: number): number {
  const at = benchTime(bench, now)
  return bench.pots.findIndex((pot) => pot && potView(pot, at).ready)
}

function needsSnailWater(pot: Pot, at: number): boolean {
  const { wet, ready } = potView(pot, at)
  // 教学花苗留给玩家亲手浇，不接已经湿润或可采的盆。
  return !pot.tutorial && !wet && !ready
}

export function nextWatering(bench: Bench, now: number): number {
  const at = benchTime(bench, now)
  if (!snailCanCare(bench, at)) return -1
  return bench.pots.findIndex((pot) => pot && needsSnailWater(pot, at))
}

export function snailCanCare(bench: Bench, now: number): boolean {
  const at = benchTime(bench, now)
  return bench.handPicked && snailOnDuty(now) && snailOnDuty(at) && at >= (bench.snailRestUntil ?? 0)
}

export function feedAvailable(pot: Pot, now: number): boolean {
  const { wet, ready } = potView(pot, now)
  return !pot.tutorial && !pot.fertilized && wet && !ready
}

/** 操作带上看到的批次。手采、代收或两个窗口同时提交，也只有第一个能入账。 */
export function changeBench(bench: Bench, action: BenchAction, now: number): BenchResult {
  const at = benchTime(bench, now)
  const unchanged = (note = ''): BenchResult => ({ bench, note })
  const change = (patch: Partial<Bench>, note: string): BenchResult => ({ bench: { ...bench, at, ...patch }, note })
  const pots = [...bench.pots]
  const pick = (index: number, pot: Pot): void => {
    const { fertilized: _fertilized, ...next } = pot
    pots[index] = { ...next, batch: pot.batch + 1, credit: 0, since: at, tutorial: false }
  }
  if (action.kind === 'read') return unchanged()
  if (action.kind === 'open') {
    // 短暂进出不扫空桌；夜间只结算上一次巡查时已经成熟的作物。
    const patrolAt = lastPatrolTime(at)
    if (!bench.handPicked || now < bench.at || at - bench.at < 6 * HOUR || patrolAt <= bench.at) return unchanged()
    let drops = 0
    const names: string[] = []
    pots.forEach((pot, index) => {
      if (!pot || !potView(pot, patrolAt).ready) return
      pick(index, pot)
      drops += PLANTS[pot.plant].drops
      names.push(`盆 ${index + 1} 的${PLANTS[pot.plant].name}`)
    })
    return drops ? change({ pots, drops: bench.drops + drops }, `离开时，小蜗牛收了${names.join('、')}，拾回 ${drops} 滴露珠。`) : unchanged()
  }
  if (action.kind === 'equip-can') {
    const { tier } = action
    const unlocked = bench.canUnlocked ?? 0
    if (!isCan(tier) || tier > unlocked + 1) return unchanged('先解锁上一把水壶。')
    if (tier === (bench.can ?? 0)) return unchanged()
    const can = CANS[tier]
    const cost = tier > unlocked ? can.cost : 0
    if (bench.drops < cost) return unchanged(`还差 ${cost - bench.drops} 滴露珠。`)
    return change({ can: tier, canUnlocked: tier > unlocked ? tier : unlocked, drops: bench.drops - cost },
      cost ? `换到了${can.name}，以后可以随时换回来。` : `拿起了${can.name}。`)
  }
  if (action.kind === 'exchange') {
    if (bench.rosemary) return unchanged('种子簿里已经有迷迭香。')
    if (bench.drops < ROSEMARY_COST) return unchanged(`还差 ${ROSEMARY_COST - bench.drops} 滴露珠，等一盆成熟再来换。`)
    return change({ drops: bench.drops - ROSEMARY_COST, rosemary: true }, '迷迭香已收进种子簿，可以选一个空盆播种。')
  }
  if (action.kind === 'expand') {
    if (pots.length !== INITIAL_POTS) return unchanged('小园已经有六盆，没有再扣露珠。')
    if (bench.drops < EXPANSION_COST) return unchanged(`还差 ${EXPANSION_COST - bench.drops} 滴露珠。`)
    // 容量由数组长度表示，旧四盆不迁移；一次写入同时记录扣款和新盆。
    return change({ pots: [...pots, null, null], drops: bench.drops - EXPANSION_COST }, '木台接好了。5、6 号盆可以播种。')
  }
  if (!('index' in action) || !Number.isInteger(action.index) || action.index < 0 || action.index >= pots.length) return unchanged()
  const { index } = action
  const pot = pots[index]
  if (action.kind === 'plant') {
    if (pot) return unchanged('这只盆已经种好了。')
    if (!isPlant(action.plant) || (action.plant === 'rosemary' && !bench.rosemary)) return unchanged('先到种子簿兑换这包种子。')
    const tutorial = action.plant === 'calendula' && !bench.tutorialUsed
    pots[index] = { plant: action.plant, batch: 0, credit: 0, since: at, wetUntil: at, tutorial }
    return change({ pots, tutorialUsed: bench.tutorialUsed || tutorial }, `种下了${PLANTS[action.plant].name}。给土浇一点水吧。`)
  }
  if (!pot || pot.batch !== action.batch) {
    return unchanged(action.kind === 'snail' || action.kind === 'snail-water' ? '' : '这批已经收过，盆里正长着下一批。')
  }
  const { wet, ready } = potView(pot, at)
  if (action.kind === 'fertilize') {
    if (!isFertilizer(action.tier) || !feedAvailable(pot, at)) return unchanged()
    const feed = FERTILIZERS[action.tier]
    if (bench.drops < feed.cost) return unchanged(`还差 ${feed.cost - bench.drops} 滴露珠。`)
    pots[index] = { ...pot, credit: Math.min(duration(pot), creditAt(pot, at) + duration(pot) * feed.boost), since: at, fertilized: true }
    return { ...change({ pots, drops: bench.drops - feed.cost }, `给盆 ${index + 1} 加了${feed.name}，${feed.help}。`),
      effect: { model: feed.model, index } }
  }
  if (action.kind === 'water' || action.kind === 'snail-water') {
    const automatic = action.kind === 'snail-water'
    if (automatic && (!snailCanCare(bench, now) || !needsSnailWater(pot, at))) return unchanged()
    if (ready || wet) return unchanged()
    const tier = automatic ? 0 : bench.can ?? 0
    const can = CANS[tier]
    const soak = (i: number, plant: Pot): void => {
      const hours = plant.tutorial ? CANS[0].hours : can.hours
      const bonus = plant.tutorial ? 0 : can.boost * duration(plant)
      pots[i] = { ...plant, credit: Math.min(duration(plant), creditAt(plant, at) + bonus), since: at, wetUntil: at + hours * HOUR }
    }
    soak(index, pot)
    if (automatic) return change({ pots, snailRestUntil: at + SNAIL_BREAK_MS }, `小蜗牛给盆 ${index + 1} 的${PLANTS[pot.plant].name}浇了水。`)
    let watered = 1
    if (tier === 3 && !pot.tutorial) pots.forEach((other, i) => {
      if (i !== index && other && needsSnailWater(other, at)) { soak(i, other); watered += 1 }
    })
    return { ...change({ pots }, pot.tutorial ? '浇透了。第一朵花约一分钟后开放，离开也会继续长。'
      : `${can.name}浇好了 ${watered} 盆，保湿 ${can.hours} 小时。`), effect: { model: can.model, index } }
  }
  const automatic = action.kind === 'snail'
  if (!ready || (automatic && !snailCanCare(bench, now))) return unchanged()
  const { name, drops } = PLANTS[pot.plant]
  pick(index, pot)
  return change({ pots, drops: bench.drops + drops, handPicked: bench.handPicked || !automatic,
    ...(automatic ? { snailRestUntil: at + SNAIL_BREAK_MS } : {}) },
    `${automatic ? '小蜗牛采了' : '采了'}盆 ${index + 1} 的${name}，收下 ${drops} 滴露珠。`)
}
