// 院子里的那点事：小树长到哪了、路灯开着没有、信箱读过哪些信、池塘里放了几尾鱼苗、
// 苔苔身上穿着什么。都存在浏览器自己的肚子（localStorage）里，重开应用还在。
import { useCallback, useEffect, useState } from 'react'
import type { Season } from '../../shared/types'
import type { OutfitItem, OutfitState } from '../scene/lobby'

/** 收进「以前的信」里的一封：信的内容会变（天气、节气、小树长势……），离开信箱时把原文留一份。 */
export interface ArchivedLetter {
  id: string
  title: string
  date: string
  body: string
  /** 收进旧信的时刻。 */
  at: number
  /** 信的类别，给样式和分组用；旧版本存档里可能没有。 */
  kind?: string
}

/** 旧信最多留这么多封，最旧的先走。 */
export const ARCHIVE_MAX = 60

export interface GardenState {
  /** 小树：靠人照料一点一点长，每天自己也会长一点点。 */
  tree: {
    /** 0..100 */
    growth: number
    watered: number
    fertilized: number
    wateredAt: number | null
    fertilizedAt: number | null
    /** 上一次按天结算「自然生长」的时刻。 */
    naturalAt: number
  }
  lamp: { mode: 'auto' | 'on' | 'off' }
  pond: {
    /** 额外放了几尾鱼苗（0..3） */
    fry: number
    fedAt: number | null
    fishedAt: number | null
    catches: number
  }
  mail: { read: string[]; archive: ArchivedLetter[] }
  doorOpen: boolean
  /** 只记下用户亲手拨过的那几件；没动过的跟着季节走。 */
  outfit: Partial<Record<OutfitItem, boolean>>
  /** 第一次打开院子的时刻：院子里的花草按过了多少天慢慢长。 */
  plantedAt: number
}

export const DEFAULT_GARDEN: GardenState = {
  tree: { growth: 0, watered: 0, fertilized: 0, wateredAt: null, fertilizedAt: null, naturalAt: 0 },
  lamp: { mode: 'auto' },
  pond: { fry: 0, fedAt: null, fishedAt: null, catches: 0 },
  mail: { read: [], archive: [] },
  doorOpen: false,
  outfit: {},
  plantedAt: 0,
}

const STORAGE_KEY = 'mellow.garden.v1'
const DAY_MS = 86_400_000

export const WATER_COOLDOWN = 12_000
export const FERTILIZE_COOLDOWN = 30_000
export const FEED_COOLDOWN = 15_000
export const FISH_COOLDOWN = 6_000
/** 每次浇水、施肥只长一点点：要照料很多次，小树才会长成大树。 */
export const WATER_GAIN = 1.4
export const FERTILIZE_GAIN = 2.8
/** 没人管的时候，小树每天自己长这么一点。 */
export const NATURAL_PER_DAY = 1.2
/** 院里的花草大约多少天长大一圈。 */
export const NATURE_DAYS = 21
export const FRY_MAX = 3

/** 把两次点击之间过去的整天数换成一点自然生长（小树）。 */
export function accrueNatural(state: GardenState, now: number): GardenState {
  const last = state.tree.naturalAt > 0 ? state.tree.naturalAt : now
  const days = Math.max(0, (now - last) / DAY_MS)
  if (days <= 0) return state
  return {
    ...state,
    tree: { ...state.tree, growth: Math.min(100, state.tree.growth + days * NATURAL_PER_DAY), naturalAt: now },
  }
}

/** 院里的花草现在长到哪了：0 刚种下的小苗，1 长满（大约三周）。 */
export function natureFor(state: GardenState, now: number): number {
  if (!(state.plantedAt > 0)) return 0
  return Math.min(1, Math.max(0, (now - state.plantedAt) / (NATURE_DAYS * DAY_MS)))
}

export const OUTFIT_ITEMS: { id: OutfitItem; name: string }[] = [
  { id: 'scarf', name: '围巾' },
  { id: 'hat', name: '草帽' },
  { id: 'flower', name: '头花' },
  { id: 'gloves', name: '手套' },
]

export function growthStageName(growth: number): string {
  return growth < 25 ? '小树苗' : growth < 55 ? '小树' : growth < 85 ? '茂盛的小树' : growth < 93 ? '开花的大树' : '结果的大树'
}

/** 没亲手拨过的时候，配饰跟着季节：冬天围巾和手套、夏天草帽、春天头花。 */
export function seasonalOutfit(season: Season): OutfitState {
  return { scarf: season === 'winter', hat: season === 'summer', flower: season === 'spring', gloves: season === 'winter' }
}

export function effectiveOutfit(garden: GardenState, season: Season): OutfitState {
  const base = seasonalOutfit(season)
  return {
    scarf: garden.outfit.scarf ?? base.scarf,
    hat: garden.outfit.hat ?? base.hat,
    flower: garden.outfit.flower ?? base.flower,
    gloves: garden.outfit.gloves ?? base.gloves,
  }
}

/** 把几封信收进「以前的信」：已经在里面的不重复收，太多的从最旧的开始丢。 */
export function archiveLetters(state: GardenState, letters: Omit<ArchivedLetter, 'at'>[], at: number): GardenState {
  const existing = new Set(state.mail.archive.map((letter) => letter.id))
  const fresh = letters.filter((letter) => !existing.has(letter.id))
  if (fresh.length === 0) return state
  return {
    ...state,
    mail: {
      ...state.mail,
      archive: [...state.mail.archive, ...fresh.map((letter) => ({ ...letter, at }))].slice(-ARCHIVE_MAX),
    },
  }
}

const finite = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)
const timeOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** 读出来的东西可能被改坏或来自旧版本：每一样都检查一遍，缺的用默认值。 */
function mergeGarden(raw: unknown): GardenState {
  const g = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const tree = (g.tree && typeof g.tree === 'object' ? g.tree : {}) as Record<string, unknown>
  const lamp = (g.lamp && typeof g.lamp === 'object' ? g.lamp : {}) as Record<string, unknown>
  const pond = (g.pond && typeof g.pond === 'object' ? g.pond : {}) as Record<string, unknown>
  const mail = (g.mail && typeof g.mail === 'object' ? g.mail : {}) as Record<string, unknown>
  const outfitRaw = (g.outfit && typeof g.outfit === 'object' ? g.outfit : {}) as Record<string, unknown>
  const outfit: Partial<Record<OutfitItem, boolean>> = {}
  for (const item of OUTFIT_ITEMS) {
    if (typeof outfitRaw[item.id] === 'boolean') outfit[item.id] = outfitRaw[item.id] as boolean
  }
  const read = Array.isArray(mail.read) ? mail.read.filter((id): id is string => typeof id === 'string').slice(-200) : []
  // 旧信：旧版本没有这一项，缺了就当作空；每条都检查一遍，坏掉的条目丢掉。
  const archive: ArchivedLetter[] = []
  if (Array.isArray(mail.archive)) {
    for (const item of mail.archive) {
      if (!item || typeof item !== 'object') continue
      const entry = item as Record<string, unknown>
      if (typeof entry.id !== 'string' || typeof entry.title !== 'string' || typeof entry.body !== 'string') continue
      archive.push({
        id: entry.id,
        title: entry.title,
        date: typeof entry.date === 'string' ? entry.date : '',
        body: entry.body,
        at: finite(entry.at, 0),
        ...(typeof entry.kind === 'string' ? { kind: entry.kind } : {}),
      })
    }
  }
  return {
    tree: {
      growth: Math.min(100, Math.max(0, finite(tree.growth, 0))),
      watered: Math.max(0, Math.round(finite(tree.watered, 0))),
      fertilized: Math.max(0, Math.round(finite(tree.fertilized, 0))),
      wateredAt: timeOrNull(tree.wateredAt),
      fertilizedAt: timeOrNull(tree.fertilizedAt),
      naturalAt: timeOrNull(tree.naturalAt) ?? Date.now(),
    },
    lamp: { mode: lamp.mode === 'on' || lamp.mode === 'off' ? lamp.mode : 'auto' },
    pond: {
      fry: Math.min(FRY_MAX, Math.max(0, Math.round(finite(pond.fry, 0)))),
      fedAt: timeOrNull(pond.fedAt),
      fishedAt: timeOrNull(pond.fishedAt),
      catches: Math.max(0, Math.round(finite(pond.catches, 0))),
    },
    mail: { read, archive: archive.slice(-ARCHIVE_MAX) },
    doorOpen: g.doorOpen === true,
    outfit,
    plantedAt: timeOrNull(g.plantedAt) ?? Date.now(),
  }
}

function load(): GardenState {
  try {
    return mergeGarden(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return DEFAULT_GARDEN
  }
}

/** 院子里的状态，改了会立刻写进 localStorage。 */
export function useGarden(): [GardenState, (update: (prev: GardenState) => GardenState) => void] {
  const [garden, setGarden] = useState<GardenState>(load)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(garden))
    } catch {
      // 存不了就只在这一次打开里生效。
    }
  }, [garden])
  // 小树的自然生长按真正过去的时间结算：应用开着就每分钟看一眼，重开时也补上。
  useEffect(() => {
    const settle = (): void => {
      setGarden((prev) => accrueNatural(mergeGarden(prev), Date.now()))
    }
    settle()
    const timer = window.setInterval(settle, 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const update = useCallback((fn: (prev: GardenState) => GardenState) => {
    setGarden((prev) => mergeGarden(fn(prev)))
  }, [])
  return [garden, update]
}
