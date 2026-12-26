// The solar term in progress. Terms are moments, not days, and lunar-javascript expresses them in
// Beijing time (UTC+8), so an instant is shifted to that wall clock before it is looked up. The
// result therefore does not depend on the time zone of the machine or of the selected city.
import { Solar } from 'lunar-javascript'

const BEIJING_OFFSET_MS = 8 * 3_600_000
const DAY_MS = 86_400_000

export interface SolarTermStage {
  /** Name of the term in progress. */
  name: string
  /** Day of the term, counting the term's own day as 1. */
  day: number
  /** True on the day the term begins. */
  firstDay: boolean
  /** The term that comes next and the day it falls on, in Beijing time. */
  next: { name: string; month: number; day: number }
}

export function solarTermStage(instant: Date): SolarTermStage {
  const shifted = new Date(instant.getTime() + BEIJING_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = shifted.getUTCMonth() + 1
  const day = shifted.getUTCDate()
  // The library's own "current term" helpers work on whole days, so the neighbours by instant are used.
  const lunar = Solar.fromYmdHms(year, month, day, shifted.getUTCHours(), shifted.getUTCMinutes(), shifted.getUTCSeconds()).getLunar()
  const prev = lunar.getPrevJieQi(false)
  const next = lunar.getNextJieQi(false)
  const prevSolar = prev.getSolar()
  const nextSolar = next.getSolar()
  const elapsed = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(prevSolar.getYear(), prevSolar.getMonth() - 1, prevSolar.getDay())) / DAY_MS)
  return {
    name: prev.getName(),
    day: elapsed + 1,
    firstDay: elapsed === 0,
    next: { name: next.getName(), month: nextSolar.getMonth(), day: nextSolar.getDay() },
  }
}

/** "今日立冬" on the term's own day, "大雪 · 第 6 天" on later days. */
export function solarTermText(stage: SolarTermStage): string {
  return stage.firstDay ? `今日${stage.name}` : `${stage.name} · 第 ${stage.day} 天`
}
