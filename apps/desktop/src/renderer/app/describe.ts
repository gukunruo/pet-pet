// User-facing words for the environment. Kept apart from the scene so copy can change without touching rendering.
import type { Place, Season, WeatherKind, WeatherStatus } from '../../shared/types'

const WEATHER: Record<WeatherKind, { message: string; pet: string }> = {
  sun: { message: '今天也慢慢来。', pet: '晒着太阳' },
  partly: { message: '云层散开，阳光正好。', pet: '看着云' },
  cloud: { message: '天空有些云。', pet: '安静地陪着你' },
  fog: { message: '窗外起了雾。', pet: '慢慢等雾散开' },
  rain: { message: '外面下着雨。', pet: '听一会儿雨' },
  snow: { message: '今天飘起了雪。', pet: '看看窗外的雪' },
}

export const SEASON_NAME: Record<Season, string> = { spring: '春日', summer: '夏日', autumn: '秋日', winter: '冬日' }

export const WEATHER_NAME: Record<WeatherKind, string> = { sun: '晴', partly: '多云', cloud: '阴', fog: '雾', rain: '雨', snow: '雪' }

/** What the weather area says when there is no weather word to show. An empty word means the weather itself is shown. */
export const WEATHER_STATE: Record<WeatherStatus, string> = {
  none: '还没有城市',
  loading: '正在获取天气…',
  ready: '',
  stale: '',
  error: '天气暂时取不到',
}

export function weatherMessage(weather: WeatherKind): string {
  return WEATHER[weather].message
}

export function petStatus(weather: WeatherKind): string {
  return WEATHER[weather].pet
}

export function moonPhaseName(phase: number): string {
  if (phase < 0.02 || phase >= 0.98) return '新月'
  if (phase < 0.215) return '蛾眉月'
  if (phase < 0.285) return '上弦月'
  if (phase < 0.475) return '盈凸月'
  if (phase < 0.525) return '满月'
  if (phase < 0.715) return '亏凸月'
  if (phase < 0.785) return '下弦月'
  return '残月'
}

const NORTHERN: Season[] = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter']

/** Season by month (0 = January) on the northern hemisphere; the southern hemisphere is shifted by half a year. */
export function seasonForMonth(month: number, latitude: number): Season {
  return NORTHERN[latitude < 0 ? (month + 6) % 12 : month]
}

/** How cold a winter is at a latitude: 0 in the tropics, 1 from about 40° upward. */
export function winterCold(latitude: number): number {
  return Math.min(1, Math.max(0, (Math.abs(latitude) - 18) / 22))
}

/** The line under the greeting. It says where, what the weather is and what time it is there, or says plainly that there is no city yet. */
export function nowSentence(input: { place: string | null; label: string | null; temperature: string | null; time: string }): string {
  if (!input.place) return '还没有城市 · 天空是示意'
  const weather = input.label && input.temperature ? ` · ${input.label} ${input.temperature}` : ''
  return `${input.place}${weather} · 当地时间 ${input.time}`
}

const COMPASS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北']
/** Upper bounds of the Beaufort scale in km/h, from force 0 to force 11. */
const BEAUFORT = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118]

export function beaufort(kmh: number): number {
  const force = BEAUFORT.findIndex((limit) => kmh < limit)
  return force === -1 ? 12 : force
}

/** "北风 3 级": the direction the wind blows from, and its force on the Beaufort scale. */
export function windText(kmh: number, direction: number | null): string {
  const force = beaufort(kmh)
  if (direction === null) return `风力 ${force} 级`
  return `${COMPASS[Math.round(direction / 45) % 8]}风 ${force} 级`
}

/** A city and its region are the same name when the region is the city itself, as in 北京 and 北京市. */
export function placeLabel(place: Place): string {
  const region = place.admin1
  if (!region || region === place.name || region === `${place.name}市` || region.startsWith(place.name)) return place.name
  return `${place.name} · ${region}`
}

export function placeSourceLabel(source: Place['source']): string | null {
  if (source === 'ip') return '网络粗定位'
  if (source === 'default') return '默认城市'
  return null
}
