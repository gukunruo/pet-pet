// Weather, city search and coarse IP location from Open-Meteo and ipwho.is. Runs in the main process,
// and in a plain browser when the renderer is previewed without Electron.
// No API key is used. Open-Meteo's free tier is for non-commercial use and asks for attribution
// (CC BY 4.0): the lobby links to open-meteo.com next to the weather. See docs/design/mellow-app-m1.md.
import type { CityCandidate, DailyForecast, HourlyForecast, Place, WeatherSnapshot } from './types'

const FORECAST = 'https://api.open-meteo.com/v1/forecast'
const GEOCODING = 'https://geocoding-api.open-meteo.com/v1/search'
const IP_LOCATION = 'https://ipwho.is/'
const TIMEOUT_MS = 12_000
const CURRENT = 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,rain,showers,snowfall,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
const HOURLY = 'temperature_2m,weather_code,precipitation_probability'
const DAILY = 'weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,precipitation_probability_max'
/** How many hours of forecast are kept, starting with the current one. */
const HOURLY_COUNT = 24
const DAILY_COUNT = 7
/** How far from the IP's coordinates a city of the same name may be and still count as that city, in kilometres. */
const SAME_CITY_KM = 60

export class WeatherError extends Error {
  constructor(
    message: string,
    readonly kind: 'network' | 'service' | 'data',
  ) {
    super(message)
    this.name = 'WeatherError'
  }
}

/** 按网络地址定位失败时给用户看的话，每种失败一句。 */
const LOCATE_REASON = {
  network: '连不上网络',
  service: '定位服务暂时不可用',
  data: '无法根据网络地址判断城市',
} as const

/**
 * 定位失败时给用户的那一句，主进程和浏览器替身共用，同一种失败在两边说法相同。
 * 只说失败属于哪一种：服务的状态码和英文原文都不交给渲染进程。
 * 穿过 Electron 的 IPC 回来的错误只剩一段带英文前缀的文本，所以这里认得已经写好的那三句，照原样留下；
 * 认不出的都算「无法判断」。
 */
export function locateErrorMessage(error: unknown): string {
  if (error instanceof WeatherError) return LOCATE_REASON[error.kind]
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return Object.values(LOCATE_REASON).find((reason) => message.includes(reason)) ?? LOCATE_REASON.data
}

/** 天气取不到时给用户看的话，每种失败一句；服务返回的状态码不外传。 */
const WEATHER_REASON = {
  network: '连不上网络',
  service: '天气服务暂时不可用',
  data: '天气数据暂时无法解析',
} as const

export function weatherErrorMessage(error: unknown): string {
  if (error instanceof WeatherError) return WEATHER_REASON[error.kind]
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return Object.values(WEATHER_REASON).find((reason) => message.includes(reason)) ?? WEATHER_REASON.data
}

const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** A time zone the app can actually use: one the platform's calendar knows. */
export function usableTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone })
    return true
  } catch {
    return false
  }
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, headers: { Accept: 'application/json' } })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new WeatherError('网络连接失败', 'network')
  }
  if (!response.ok) throw new WeatherError(`服务返回 ${response.status}`, 'service')
  try {
    return await response.json()
  } catch {
    throw new WeatherError('服务返回的内容无法解析', 'data')
  }
}

/** "+08:00" for 28800 seconds, "+05:30" for 19800. */
function offsetText(seconds: number): string {
  const sign = seconds < 0 ? '-' : '+'
  const total = Math.round(Math.abs(seconds) / 60)
  return `${sign}${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

const series = (row: Record<string, unknown> | undefined, key: string): unknown[] => {
  const value = row?.[key]
  return Array.isArray(value) ? value : []
}

/** The next hours, starting with the hour the current reading belongs to. */
function hourlyForecast(body: Record<string, unknown>, currentTime: string | null): HourlyForecast[] {
  const hourly = body.hourly as Record<string, unknown> | undefined
  const times = series(hourly, 'time')
  const temperatures = series(hourly, 'temperature_2m')
  const codes = series(hourly, 'weather_code')
  const chances = series(hourly, 'precipitation_probability')
  // Times are ISO strings without offset, so comparing them as text compares them as moments.
  const hour = currentTime ? `${currentTime.slice(0, 13)}:00` : null
  const start = hour ? Math.max(0, times.findIndex((time) => typeof time === 'string' && time >= hour)) : 0
  const forecast: HourlyForecast[] = []
  for (let i = start; i < times.length && forecast.length < HOURLY_COUNT; i++) {
    const time = typeof times[i] === 'string' ? (times[i] as string) : null
    const temperature = number(temperatures[i])
    const code = number(codes[i])
    if (time === null || temperature === null || code === null) continue
    forecast.push({ time, temperature, code, precipitationProbability: number(chances[i]) })
  }
  return forecast
}

function dailyForecast(body: Record<string, unknown>): DailyForecast[] {
  const daily = body.daily as Record<string, unknown> | undefined
  const dates = series(daily, 'time')
  const codes = series(daily, 'weather_code')
  const maxima = series(daily, 'temperature_2m_max')
  const minima = series(daily, 'temperature_2m_min')
  const uv = series(daily, 'uv_index_max')
  const chances = series(daily, 'precipitation_probability_max')
  const forecast: DailyForecast[] = []
  for (let i = 0; i < dates.length && forecast.length < DAILY_COUNT; i++) {
    const date = typeof dates[i] === 'string' ? (dates[i] as string) : null
    const code = number(codes[i])
    const max = number(maxima[i])
    const min = number(minima[i])
    if (date === null || code === null || max === null || min === null) continue
    forecast.push({ date, code, max, min, uvIndex: number(uv[i]), precipitationProbability: number(chances[i]) })
  }
  return forecast
}

export async function fetchWeather(place: Place, now: Date, signal?: AbortSignal): Promise<WeatherSnapshot> {
  const params = new URLSearchParams({
    latitude: place.latitude.toFixed(4),
    longitude: place.longitude.toFixed(4),
    current: CURRENT,
    hourly: HOURLY,
    daily: DAILY,
    timezone: place.timezone,
    forecast_days: String(DAILY_COUNT),
  })
  const body = (await getJson(`${FORECAST}?${params}`, signal)) as Record<string, unknown>
  const current = body.current as Record<string, unknown> | undefined
  if (!current) throw new WeatherError('服务没有返回当前天气', 'data')
  const code = number(current.weather_code)
  const temperature = number(current.temperature_2m)
  const windSpeed = number(current.wind_speed_10m)
  if (code === null || temperature === null || windSpeed === null) throw new WeatherError('服务返回的天气数据不完整', 'data')
  const time = typeof current.time === 'string' ? current.time : null
  const offset = number(body.utc_offset_seconds)
  const rain = number(current.rain)
  const showers = number(current.showers)
  const isDay = number(current.is_day)
  return {
    place,
    fetchedAt: now.getTime(),
    observedAt: time && offset !== null ? `${time}${offsetText(offset)}` : time,
    code,
    temperature,
    windSpeed,
    windDirection: number(current.wind_direction_10m),
    isDay: isDay === null ? null : isDay === 1,
    rainMm: rain === null && showers === null ? null : (rain ?? 0) + (showers ?? 0),
    snowfallCm: number(current.snowfall),
    apparentTemperature: number(current.apparent_temperature),
    humidity: number(current.relative_humidity_2m),
    windGusts: number(current.wind_gusts_10m),
    hourly: hourlyForecast(body, time),
    daily: dailyForecast(body),
  }
}

export async function searchCities(query: string, signal?: AbortSignal): Promise<CityCandidate[]> {
  const trimmed = query.trim()
  if (trimmed.length < 2) return []
  const params = new URLSearchParams({ name: trimmed, count: '8', language: 'zh', format: 'json' })
  const body = (await getJson(`${GEOCODING}?${params}`, signal)) as { results?: unknown[] }
  if (!Array.isArray(body.results)) return []
  const candidates: CityCandidate[] = []
  for (const item of body.results) {
    const row = item as Record<string, unknown>
    const latitude = number(row.latitude)
    const longitude = number(row.longitude)
    const name = typeof row.name === 'string' && row.name.trim() ? row.name : null
    const timezone = typeof row.timezone === 'string' && usableTimezone(row.timezone) ? row.timezone : null
    if (name === null || latitude === null || longitude === null || timezone === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue
    candidates.push({
      name,
      admin1: typeof row.admin1 === 'string' ? row.admin1 : undefined,
      admin2: typeof row.admin2 === 'string' ? row.admin2 : undefined,
      country: typeof row.country === 'string' ? row.country : undefined,
      latitude,
      longitude,
      timezone,
      featureCode: typeof row.feature_code === 'string' ? row.feature_code : undefined,
      population: number(row.population) ?? undefined,
    })
  }
  return candidates
}

/** Great-circle distance in kilometres. */
function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180
  const dLat = toRad(bLat - aLat)
  const dLon = toRad(bLon - aLon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * The IP service answers in English; the app speaks Chinese. The same name is looked up again in
 * Chinese, and a match close to the IP's coordinates replaces the English name. A search returns
 * everything that shares the name, an airport included, so the match is the populated place with the
 * most people rather than simply the nearest. A failure here only costs the translation, so the
 * English place is kept.
 */
async function inChinese(place: Place, signal?: AbortSignal): Promise<Place> {
  try {
    const match = (await searchCities(place.name, signal))
      .map((candidate) => ({ candidate, km: distanceKm(place.latitude, place.longitude, candidate.latitude, candidate.longitude) }))
      .filter((entry) => entry.km <= SAME_CITY_KM)
      .sort((a, b) => {
        const people = (b.candidate.population ?? 0) - (a.candidate.population ?? 0)
        return people !== 0 ? people : a.km - b.km
      })[0]
    if (!match) return place
    const { name, admin1, country, latitude, longitude, timezone } = match.candidate
    return { ...place, name, admin1, country, latitude, longitude, timezone }
  } catch {
    return place
  }
}

/** The city of the public IP address this machine uses. It is coarse and can be wrong; the user can always pick a city. */
export async function locateByIp(signal?: AbortSignal): Promise<Place> {
  let body: Record<string, unknown>
  try {
    body = (await getJson(IP_LOCATION, signal)) as Record<string, unknown>
  } catch (error) {
    // The service answers "too many requests" when it is busy, which usually clears in a moment.
    if (!(error instanceof WeatherError) || error.kind !== 'service') throw error
    await new Promise((resolve) => setTimeout(resolve, 1500))
    body = (await getJson(IP_LOCATION, signal)) as Record<string, unknown>
  }
  if (body.success !== true) throw new WeatherError('无法根据网络地址判断城市', 'data')
  const latitude = number(body.latitude)
  const longitude = number(body.longitude)
  const timezone = (body.timezone as { id?: unknown } | undefined)?.id
  const name = typeof body.city === 'string' && body.city.trim() ? body.city : null
  // An answer the app could not use, an empty name or a time zone it does not know, is a failed
  // lookup: saving it would only throw away the city the user already has.
  if (name === null || latitude === null || longitude === null || typeof timezone !== 'string' || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || !usableTimezone(timezone)) {
    throw new WeatherError('无法根据网络地址判断城市', 'data')
  }
  return inChinese(
    {
      name,
      admin1: typeof body.region === 'string' ? body.region : undefined,
      country: typeof body.country === 'string' ? body.country : undefined,
      latitude,
      longitude,
      timezone,
      source: 'ip',
    },
    signal,
  )
}
