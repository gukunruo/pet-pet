// What 苔苔 says. Every line is short enough for a small bubble, says only what the data says, and
// never tells the user what to do. The lobby's character and the desktop pet share these lines.
import type { PetProfile } from '../../shared/pet-profile'
import type { Period, WeatherKind, WeatherSnapshot, WeatherState } from '../../shared/types'
import { mapWeather } from '../scene/weather'
import { beaufort, moonPhaseName } from './describe'

export interface LineContext {
  /** The weather shown, or null when there is none to speak of. */
  snapshot: WeatherSnapshot | null
  period: Period
  /** Minutes until sunset, while it is still ahead. */
  minutesToSunset: number | null
  days: number
  /** False when no city is set. Left out, the line falls back to the plain "还没有城市。" the lobby already shows. */
  located?: boolean
  /** False when the weather is no longer current. The line then speaks of the last reading, not of now. */
  fresh?: boolean
  /** The solar term in progress, when it is known. */
  term?: { name: string; firstDay: boolean; day: number } | null
  /** The moon, when it is known: its phase 0..1 and whether it is above the horizon. */
  moon?: { phase: number; up: boolean } | null
}

/** A line said within this long is not said again. */
const REPEAT_MS = 30 * 60_000
/** When each line was last said, so a second tap does not repeat the first one's answer. */
const said = new Map<string, number>()

/** 把此刻的情境写成一小段中文事实，交给模型当写一句话的素材。 */
export function lineContextFacts(context: LineContext, placeName: string | null): string {
  const parts: string[] = []
  parts.push(placeName ? `城市：${placeName}` : '还没有设置城市')
  const periodWord: Record<Period, string> = { night: '夜里', dawn: '清晨', day: '白天', dusk: '傍晚' }
  parts.push(`时段：${periodWord[context.period]}`)
  if (context.snapshot && context.fresh !== false) {
    const visual = mapWeather(context.snapshot.code, context.snapshot.windSpeed, { rainMm: context.snapshot.rainMm, snowfallCm: context.snapshot.snowfallCm })
    if (visual) parts.push(`天气：${visual.label}，${Math.round(context.snapshot.temperature)}°`)
  } else if (context.fresh === false) {
    parts.push('天气数据已经过期')
  }
  const left = context.minutesToSunset
  if (context.period === 'day' && left !== null && left > 0) parts.push(`离日落还有 ${Math.max(1, Math.round(left))} 分钟`)
  if (context.term) parts.push(`${context.term.name}第 ${context.term.day} 天`)
  if (context.moon && context.moon.up && context.moon.phase > 0.03 && context.moon.phase < 0.97) parts.push(`月亮是${moonPhaseName(context.moon.phase)}`)
  parts.push(`相伴第 ${context.days + 1} 天`)
  return parts.join('；')
}

/** "北京 · 晴 -7°", with "（上次更新）" when the data is no longer fresh, or null when there is no weather to show. */
export function weatherLine(state: WeatherState): string | null {
  const snapshot = state.snapshot
  if (!snapshot || (state.status !== 'ready' && state.status !== 'stale')) return null
  const visual = mapWeather(snapshot.code, snapshot.windSpeed, { rainMm: snapshot.rainMm, snowfallCm: snapshot.snowfallCm })
  if (!visual) return null
  const now = `${snapshot.place.name} · ${visual.label} ${Math.round(snapshot.temperature)}°`
  return state.status === 'stale' ? `${now}（上次更新）` : now
}

/** 非模型台词的语气：从宠物档案的说话风格、性格和物种里大致读出来，认不出就按苔苔默认的软软短句。 */
export type PetVoiceStyle = 'soft' | 'terse' | 'clingy' | 'gentle'

export interface PetVoice {
  style: PetVoiceStyle
  /** 口头禅；没填时是空字符串。 */
  catchphrase: string
}

const DEFAULT_VOICE: PetVoice = { style: 'soft', catchphrase: '' }

/** 把一份宠物档案归纳成内置台词用的语气。模型开着时台词由模型写，这里只在模型关着或兜底时用到。 */
export function petVoice(profile: PetProfile | null | undefined): PetVoice {
  if (!profile) return DEFAULT_VOICE
  const words = `${profile.tone} ${profile.persona} ${profile.species} ${profile.catchphrase}`
  const catchphrase = profile.catchphrase.trim().slice(0, 24)
  if (/话少|有点酷|酷|寡言|冷淡|高冷|外冷/.test(words)) return { style: 'terse', catchphrase }
  if (/粘人|黏人|撒娇|活泼|贪吃|热闹|抱抱/.test(words)) return { style: 'clingy', catchphrase }
  if (/慢吞吞|轻柔|胆小|轻飘|温柔|轻软/.test(words)) return { style: 'gentle', catchphrase }
  return { style: 'soft', catchphrase }
}

const REACTIONS: Record<PetVoiceStyle, readonly string[]> = {
  soft: ['嗯。', '在。', '手暖和。', '别挠，痒。', '我在。'],
  terse: ['嗯。', '在。', '知道了。', '别闹。', '嗯，在。'],
  clingy: ['在呢！', '再摸摸！', '舒服～', '还要！', '嘿嘿。'],
  gentle: ['嗯…在的。', '呀，你好。', '我在这儿。', '……谢谢。', '轻轻摸。'],
}

const HELLOS: Record<PetVoiceStyle, readonly string[]> = {
  soft: ['我在这儿。'],
  terse: ['嗯，来了。', '在。'],
  clingy: ['你来啦！', '我在这儿呢！', '等你好久啦！'],
  gentle: ['啊，你回来啦。', '我在这儿。'],
}

const WAKES: Record<PetVoiceStyle, readonly string[]> = {
  soft: ['……醒了。', '嗯……眯了一小会儿。', '我没睡着。'],
  terse: ['嗯。醒了。', '只是眯了一下。', '醒着。'],
  clingy: ['睡醒啦！', '我醒啦！', '嘿嘿，醒了。'],
  gentle: ['唔……醒了。', '呀，我是不是睡着了。', '……醒来啦。'],
}

/** 从池子里挑一句，尽量不和上一句重复。 */
function pickDifferent(pool: readonly string[], last: string, random: () => number): string {
  const options = pool.length > 1 ? pool.filter((line) => line !== last) : pool
  if (options.length === 0) return pool[0] ?? ''
  return options[Math.min(options.length - 1, Math.floor(random() * options.length))] ?? ''
}

let lastReactionLine = ''

/** A word or two when it is patted. Never the same one twice running: a pat that always answers alike feels like a button. */
export function reactionLine(random: () => number = Math.random, voice: PetVoice = DEFAULT_VOICE): string {
  // 有口头禅时约四分之一的时候冒出来：能听出是它，又不至于每句都是同一句。
  const useCatchphrase = voice.catchphrase !== '' && random() < 0.28 && voice.catchphrase !== lastReactionLine
  let line = pickDifferent(useCatchphrase ? [voice.catchphrase] : REACTIONS[voice.style], lastReactionLine, random)
  if (line === lastReactionLine) line = pickDifferent(REACTIONS[voice.style], lastReactionLine, random)
  lastReactionLine = line
  return line
}

/** 打招呼时的一句：语气跟着宠物档案走，偶尔直接用口头禅。 */
export function helloLine(voice: PetVoice = DEFAULT_VOICE, random: () => number = Math.random): string {
  if (voice.catchphrase !== '' && random() < 0.3) return voice.catchphrase
  const pool = HELLOS[voice.style]
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]
}

/** 打瞌睡自然醒来时偶尔说的一句：带着刚睡醒的语气。 */
export function wakeLine(voice: PetVoice = DEFAULT_VOICE, random: () => number = Math.random): string {
  if (voice.catchphrase !== '' && random() < 0.22) return voice.catchphrase
  const pool = WAKES[voice.style]
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]
}

interface Topic {
  /** How much this kind of thing is worth saying, against the others that are true right now. */
  weight: number
  lines: string[]
}

function weatherTopics(snapshot: WeatherSnapshot, period: Period): Topic[] {
  const visual = mapWeather(snapshot.code, snapshot.windSpeed, { rainMm: snapshot.rainMm, snowfallCm: snapshot.snowfallCm })
  if (!visual) return []
  const topics: Topic[] = []
  const { kind, strength, label } = visual
  const name = snapshot.place.name
  // A short city name fits the bubble, and naming the place is what makes the line feel like news rather than a mood.
  const inCity = (text: string): string[] => (name.length <= 5 ? [`${name}${text}`] : [])
  // The service's own word for the weather is always right; the plainer lines below only join it when they are true too.
  const named = `外面是${label}。`
  switch (kind) {
    case 'rain':
      if (label === '雨夹雪') topics.push({ weight: 5, lines: [named, '雨和雪一起下。'] })
      else if (strength === 'strong' && label !== '毛毛雨') topics.push({ weight: 6, lines: [named, '雨下得很大。', '外面下着大雨。', ...inCity('在下大雨。')] })
      else if (strength === 'light') topics.push({ weight: 4, lines: [named, '外面在下雨。', '雨不大。', ...inCity('在下雨。')] })
      else topics.push({ weight: 5, lines: [named, '外面在下雨。', '雨还在下。', ...inCity('在下雨。')] })
      break
    case 'snow':
      if (label === '雨夹雪') topics.push({ weight: 5, lines: [named, '雨和雪一起下。'] })
      else if (strength === 'strong') topics.push({ weight: 6, lines: [named, '雪下得很大。', '外面下着大雪。', ...inCity('在下大雪。')] })
      else if (strength === 'light') topics.push({ weight: 4, lines: [named, '外面在下雪。', '雪不大。', ...inCity('在下雪。')] })
      else topics.push({ weight: 5, lines: [named, '外面在下雪。', '雪还在下。', ...inCity('在下雪。')] })
      break
    case 'fog':
      topics.push({ weight: 3, lines: [named, '外面起了雾。', '雾还没散。', ...inCity('起雾了。')] })
      break
    case 'cloud':
      topics.push({ weight: 2, lines: ['天阴着。', '云把天遮住了。'] })
      break
    case 'partly':
      // A clear sky at night has no sun to speak of, so the night gets its own words.
      topics.push(period === 'night' ? { weight: 2, lines: ['天上有云。'] } : { weight: 2, lines: ['今天多云。', '太阳在云后面。'] })
      break
    case 'sun':
      topics.push(period === 'night' ? { weight: 2, lines: ['天上没有云。', '今晚是晴天。'] } : { weight: 2, lines: ['今天出太阳了。', '外面是晴天。', ...inCity('是晴天。')] })
      break
  }

  const wind = visual.wind
  if (wind === 'windy') topics.push({ weight: 4, lines: ['风有点大。', '外面风很大。'] })
  else if (wind === 'breeze') topics.push({ weight: 1, lines: ['有风。', '风不大。'] })
  else if (beaufort(snapshot.windSpeed) === 0) topics.push({ weight: 0.5, lines: ['没有风。'] })
  // "Calm" on the Beaufort scale still has a light breeze in it, and the weather block shows its force.
  else topics.push({ weight: 0.5, lines: ['风很小。', '几乎感觉不到风。'] })

  const temperature = snapshot.temperature
  const shown = `今天 ${Math.round(temperature)}°`
  const feel = (words: string): string => `${shown}，${words}。`
  if (temperature <= -10) topics.push({ weight: 3, lines: [feel('很冷')] })
  else if (temperature <= 0) topics.push({ weight: 3, lines: [feel('冷')] })
  else if (temperature <= 10) topics.push({ weight: 1.5, lines: [feel('有点凉')] })
  else if (temperature <= 20) topics.push({ weight: 1.5, lines: [`${shown}。`] })
  else if (temperature <= 28) topics.push({ weight: 3, lines: [feel('暖和')] })
  else if (temperature <= 35) topics.push({ weight: 3, lines: [feel('热')] })
  else topics.push({ weight: 3, lines: [feel('很热')] })
  return topics
}

/** 只和天色有关的话：天气、日落、时段与月亮（不看节气与相伴天数）。 */
function skyTopics(context: LineContext): Topic[] {
  // 过期或不属于这个城市的数据不能说成「现在」；没有城市时也只说天色。
  const pool: Topic[] = context.snapshot && context.fresh !== false ? weatherTopics(context.snapshot, context.period) : []

  const left = context.minutesToSunset
  if (context.period === 'day' && left !== null && left > 0) {
    if (left <= 20) pool.push({ weight: 5, lines: ['太阳快落下去了。', '天快黑了。'] })
    else if (left < 60) pool.push({ weight: 3, lines: ['离日落不到一小时。', '太阳快要落山了。'] })
    else if (left < 120) pool.push({ weight: 1.5, lines: ['离日落还有一个多小时。'] })
    else if (left <= 150) pool.push({ weight: 1, lines: ['离日落还有两个多小时。'] })
  }

  switch (context.period) {
    case 'dawn':
      pool.push({ weight: 3, lines: ['天快亮了。', '太阳要出来了。'] })
      break
    case 'day':
      pool.push({ weight: 1, lines: ['天亮着。', '太阳在天上。'] })
      break
    case 'dusk':
      pool.push({ weight: 3, lines: ['天色暗下来了。', '太阳落下去了。'] })
      break
    case 'night':
      pool.push({ weight: 2, lines: ['天黑了。', '已经入夜了。'] })
      break
  }

  // A moon that is up and lit can be seen; a new moon cannot, whatever the sky says.
  const moon = context.moon
  if (moon && moon.up && (context.period === 'night' || context.period === 'dusk') && moon.phase > 0.03 && moon.phase < 0.97) {
    pool.push({ weight: 3, lines: [`月亮是${moonPhaseName(moon.phase)}。`, '月亮在天上。'] })
  }
  return pool
}

/** Everything that is true right now, each with the lines that say it. */
function topics(context: LineContext): Topic[] {
  const pool = skyTopics(context)

  const term = context.term
  if (term) pool.push(term.firstDay ? { weight: 6, lines: [`今天是${term.name}。`] } : { weight: 2, lines: [`${term.name}第 ${term.day} 天。`] })

  // The first day is worth naming; later ones are only said now and then, as a fact of the day.
  pool.push(context.days <= 0 ? { weight: 6, lines: ['今天是第 1 天。'] } : { weight: 2, lines: [`今天是第 ${context.days + 1} 天。`] })
  return pool
}

/** 从候选里按分量挑一句；30 分钟内说过的不再挑，全说过时挑最久没说的一句。 */
function pickFresh(pool: Topic[], random: () => number): string {
  const now = Date.now()
  const fresh = pool
    .map((topic) => ({ weight: topic.weight, lines: topic.lines.filter((line) => now - (said.get(line) ?? -Infinity) >= REPEAT_MS) }))
    .filter((topic) => topic.lines.length > 0)

  let line: string
  if (fresh.length > 0) {
    let ticket = random() * fresh.reduce((sum, topic) => sum + topic.weight, 0)
    const topic = fresh.find((candidate) => (ticket -= candidate.weight) < 0) ?? fresh[fresh.length - 1]
    line = topic.lines[Math.floor(random() * topic.lines.length)]
  } else {
    // Everything true right now was said within the half hour. Silence would read as a broken pet, so the one said longest ago is said again.
    const all = pool.flatMap((topic) => topic.lines)
    line = all.reduce((oldest, candidate) => ((said.get(candidate) ?? -Infinity) < (said.get(oldest) ?? -Infinity) ? candidate : oldest))
  }
  said.set(line, now)
  for (const [key, at] of said) if (now - at >= REPEAT_MS) said.delete(key)
  return line
}

/** One true thing about right now, picked at random from everything that is true, and not said twice within half an hour. */
export function observationLine(context: LineContext, random: () => number = Math.random): string {
  if (context.located === false) return '还没有城市，回大厅设置一下'
  if (!context.snapshot) return context.located === true ? '天气暂时取不到' : '还没有城市。'
  if (context.fresh === false) {
    // Weather that is no longer current cannot be spoken of in the present tense.
    const visual = mapWeather(context.snapshot.code, context.snapshot.windSpeed, { rainMm: context.snapshot.rainMm, snowfallCm: context.snapshot.snowfallCm })
    return visual ? `上次更新时外面是${visual.label}。` : '天气暂时取不到。'
  }
  return pickFresh(topics(context), random)
}

/**
 * 桌宠独自抬头看窗外时说的一句：只说天色、天气、月亮和日落，不说节气、相伴天数，也不催用户去设城市。
 * 数据过期时不把旧天气说成现在。
 */
export function skyLine(context: LineContext, random: () => number = Math.random): string {
  return pickFresh(skyTopics(context), random)
}

/** What it says when the weather itself changes. A change not worth a word gets null. */
export function changeLine(from: WeatherKind, to: WeatherKind): string | null {
  if (from === to) return null
  if (to === 'rain') return '开始下雨了。'
  if (to === 'snow') return '下雪了。'
  if (from === 'rain') return '雨停了。'
  if (from === 'snow') return '雪停了。'
  if (to === 'fog') return '起雾了。'
  if (from === 'fog') return '雾散了。'
  if (to === 'cloud' && (from === 'sun' || from === 'partly')) return '天阴下来了。'
  if (to === 'sun' && (from === 'cloud' || from === 'partly')) return '天晴了。'
  return null
}
