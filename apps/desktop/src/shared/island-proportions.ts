/** 百分比以新默认构图为 100%，两项独立，且最宽的小岛也不大于旧版。 */
export const ISLAND_PROPORTION_RANGES = {
  island: { min: 90, max: 105 },
  kunpeng: { min: 95, max: 110 },
} as const

export type IslandProportion = keyof typeof ISLAND_PROPORTION_RANGES
export type IslandProportions = Record<IslandProportion, number>

export const DEFAULT_ISLAND_PROPORTIONS: IslandProportions = { island: 100, kunpeng: 100 }

export function sanitizeIslandProportions(value: unknown, fallback = DEFAULT_ISLAND_PROPORTIONS): IslandProportions {
  const fields = value && typeof value === 'object' ? value as Partial<IslandProportions> : {}
  const normalize = (key: IslandProportion): number => {
    const raw = fields[key]
    const { min, max } = ISLAND_PROPORTION_RANGES[key]
    return typeof raw === 'number' && Number.isFinite(raw)
      ? Math.min(max, Math.max(min, Math.round(raw)))
      : fallback[key]
  }
  return { island: normalize('island'), kunpeng: normalize('kunpeng') }
}

export function sameIslandProportions(a: IslandProportions, b: IslandProportions): boolean {
  return a.island === b.island && a.kunpeng === b.kunpeng
}
