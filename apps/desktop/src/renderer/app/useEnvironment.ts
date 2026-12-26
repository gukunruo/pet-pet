// The environment the lobby shows: place, sky, weather and the words that go with them.
// Data comes from the app API; the overrides are the manual scene preview from the settings.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { DEFAULT_PET_PROFILE } from '../../shared/pet-profile'
import { solarTermStage, solarTermText } from '../../shared/solar-terms'
import type { Place, Settings, Strength, WeatherSnapshot, WeatherState, WeatherStatus, WindLevel } from '../../shared/types'
import { instantAtLocalMinutes, localMinutes, localParts, moonNow, sampleSky, type GeoPlace } from '../scene/astronomy'
import { neutralSky } from '../scene/daylight'
import type { LobbyState } from '../scene/lobby'
import { mapWeather } from '../scene/weather'
import { getApi } from './bridge'
import { SEASON_NAME, WEATHER_NAME, WEATHER_STATE, nowSentence, placeSourceLabel, seasonForMonth, windText, winterCold } from './describe'

/** Older than this, a cached snapshot no longer drives the scene's weather: the sky goes neutral and the words say when the data is from. */
const SCENE_WEATHER_MAX_AGE = 6 * 3_600_000

export interface Environment {
  scene: LobbyState
  /** What the weather data is doing: no city, loading, ready, stale or failed. */
  status: WeatherStatus
  /** True when a place is set and its weather can be shown. */
  live: boolean
  /** True when the weather shown is recent enough to drive the scene as well as the words. */
  drivesScene: boolean
  place: Place | null
  placeName: string | null
  /** "网络粗定位" for a city found by network address, null when the user picked it. */
  placeSource: string | null
  temperature: string | null
  /** The weather word, or what the weather area says instead when there is none. */
  condition: string
  /** True when `condition` describes the state of the data rather than the weather. */
  conditionIsState: boolean
  details: { apparent: string | null; humidity: string | null; wind: string | null }
  /** When the data is from, in the place's own time. */
  updated: string | null
  /** Why the weather is stale or unavailable. */
  notice: string | null
  /** The line under the greeting: place, weather and local time. */
  now: string
  seasonNote: string
  localTime: string
  /** Local minutes of the place's clock, before any manual preview. */
  clock: number
  /** What the user has overridden by hand, or null when the scene follows the real data. */
  preview: string | null
  /** The solar term in progress, for example "大雪 · 第 6 天". */
  solarTerm: string
  /** 此刻节气的名字，例如「大雪」。 */
  termName: string
  /** 今天是不是这个节气的第一天。 */
  termFirstDay: boolean
  /** The next solar term and its day, in Beijing time. */
  nextTerm: string
  /** Today's sunrise and sunset in local minutes, or null when the sun does not rise or set. */
  sunrise: number | null
  sunset: number | null
  /** 0..1 between sunrise and sunset, or null when the sun does not rise or set. */
  sunProgress: number | null
  /** True when the sun stays up all day, false when it stays down, null on an ordinary day. */
  polar: boolean | null
  /** Minutes until sunset, while it is still ahead today. */
  minutesToSunset: number | null
  moon: { fraction: number; phase: number }
  /** The weather shown, for the details panel. */
  snapshot: WeatherSnapshot | null
}

export interface Overrides {
  /** Local minutes of the day, when the user previews another time. */
  minutes: number | null
  season: LobbyState['season'] | null
  weather: LobbyState['weather'] | null
  /** Debug only: a place to preview its real sky. Not offered in the settings. */
  place: GeoPlace | null
  /** Development preview only: how hard it rains or snows, and how strong the wind is. */
  strength: Strength | null
  wind: WindLevel | null
  /** Development preview only: where the wind blows from, in degrees clockwise from north. */
  windDirection: number | null
}

const NO_OVERRIDES: Overrides = { minutes: null, season: null, weather: null, place: null, strength: null, wind: null, windDirection: null }

const pad = (value: number): string => String(value).padStart(2, '0')
const hhmm = (minutes: number): string => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`

/** "预览中 · 冬 · 雪 · 21:00", or null when nothing is overridden. */
function previewNote(overrides: Overrides): string | null {
  const parts: string[] = []
  if (overrides.season) parts.push(SEASON_NAME[overrides.season])
  if (overrides.weather) parts.push(WEATHER_NAME[overrides.weather])
  if (overrides.minutes !== null) parts.push(hhmm(overrides.minutes))
  return parts.length ? `预览中 · ${parts.join(' · ')}` : null
}

/** When the data is from, in the place's time: "10:45" today, "12 月 12 日 10:45" on another day. */
function dataTime(snapshot: WeatherSnapshot, timezone: string, now: Date): string {
  const reported = snapshot.observedAt ? new Date(snapshot.observedAt) : null
  const instant = reported && Number.isFinite(reported.getTime()) ? reported : new Date(snapshot.fetchedAt)
  const parts = localParts(instant, timezone)
  const today = localParts(now, timezone)
  const time = hhmm(parts.hour * 60 + parts.minute)
  return parts.year === today.year && parts.month === today.month && parts.day === today.day ? time : `${parts.month} 月 ${parts.day} 日 ${time}`
}

export function useEnvironment(): {
  environment: Environment
  settings: Settings | null
  setSettings(settings: Settings): void
  weather: WeatherState
  overrides: Overrides
  setOverride(patch: Partial<Overrides>): void
} {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [weather, setWeather] = useState<WeatherState>({ status: 'none', snapshot: null, message: null })
  const [overrides, setOverrides] = useState<Overrides>(NO_OVERRIDES)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const api = getApi()
    void api.getSettings().then(setSettings)
    void api.getWeather().then(setWeather)
    const unsubscribe = api.onWeather(setWeather)
    const unsubscribePetSettings = api.onPetSettings(setSettings)
    const timer = window.setInterval(() => setNow(new Date()), 30_000)
    return () => {
      unsubscribe()
      unsubscribePetSettings()
      window.clearInterval(timer)
    }
  }, [])

  const setOverride = useCallback((patch: Partial<Overrides>) => {
    setOverrides((current) => ({ ...current, ...patch }))
  }, [])

  const environment = useMemo<Environment>(() => {
    const saved = settings?.place ?? null
    const place = overrides.place ?? saved
    const timezone = place?.timezone
    const clock = timezone ? localMinutes(now, timezone) : now.getHours() * 60 + now.getMinutes()
    const minutes = overrides.minutes ?? clock
    const reading = place && timezone ? sampleSky(instantAtLocalMinutes(now, timezone, minutes), place) : null
    const moon = reading?.moon ?? moonNow(now)
    const snapshot = weather.snapshot
    // Weather is only shown for the place it was fetched for.
    const usable = snapshot !== null && place !== null && snapshot.place.latitude === place.latitude && snapshot.place.longitude === place.longitude && (weather.status === 'ready' || weather.status === 'stale')
    const current = usable ? snapshot : null
    const visual = current ? mapWeather(current.code, current.windSpeed, { rainMm: current.rainMm, snowfallCm: current.snowfallCm }) : null
    const month = timezone ? localParts(now, timezone).month - 1 : now.getMonth()
    // Data that claims to be there but cannot be shown is a failure, not a silent blank.
    const status: WeatherStatus = !place ? 'none' : visual ? weather.status : weather.status === 'ready' || weather.status === 'stale' ? 'error' : weather.status
    const shown = status === 'ready' || status === 'stale'
    // A snapshot older than a few hours is still worth reading, but not worth animating the sky with.
    const drivesScene = shown && current !== null && now.getTime() - current.fetchedAt <= SCENE_WEATHER_MAX_AGE
    const temperature = shown && current ? `${Math.round(current.temperature)}°` : null
    const time = hhmm(clock)
    const updated = shown && current && timezone ? (status === 'stale' ? `上次更新 ${dataTime(current, timezone, now)} · 非最新` : `数据时刻 ${dataTime(current, timezone, now)}`) : null
    const term = solarTermStage(now)
    const notice = weather.message && (weather.status === 'error' || (weather.status === 'stale' && weather.message !== '天气数据已过期')) ? weather.message : null
    const sunrise = reading?.sunriseMinutes ?? null
    const sunset = reading?.sunsetMinutes ?? null
    return {
      scene: {
        sky: reading ?? neutralSky(minutes, moon.fraction > 0.03 ? 15 : -30),
        moon,
        // Without usable weather the scene stays neutral: no clouds, rain, snow or fog.
        weather: overrides.weather ?? (drivesScene && visual ? visual.kind : 'sun'),
        // A manual weather uses fixed strength and wind, so the preview looks the same whatever the real weather is.
        strength: overrides.strength ?? (overrides.weather ? 'normal' : (drivesScene && visual ? visual.strength : 'normal')),
        wind: overrides.wind ?? (overrides.weather ? 'breeze' : (drivesScene && visual ? visual.wind : 'breeze')),
        windDirection: overrides.windDirection ?? (overrides.weather || !drivesScene ? null : (current?.windDirection ?? null)),
        season: overrides.season ?? seasonForMonth(month, place?.latitude ?? 35),
        cold: winterCold(place?.latitude ?? 35),
        temperature: current?.temperature ?? null,
        nightLight: settings?.nightLight ?? 'lantern',
        theme: settings?.theme ?? 'clear',
        props: settings?.props ?? 'auto',
        mode: settings?.mode ?? 'diorama',
        petProfile: settings?.petProfile ?? DEFAULT_PET_PROFILE,
        days: settings?.firstOpenedAt ? Math.max(0, Math.floor((now.getTime() - settings.firstOpenedAt) / 86_400_000)) : 0,
      },
      status,
      live: shown,
      drivesScene,
      place: saved,
      placeName: saved ? saved.name : overrides.place ? '预览地点' : null,
      placeSource: saved ? placeSourceLabel(saved.source) : null,
      temperature,
      condition: shown && visual ? visual.label : WEATHER_STATE[status],
      conditionIsState: !(shown && visual),
      details: {
        apparent: shown && current && current.apparentTemperature !== null ? `体感 ${Math.round(current.apparentTemperature)}°` : null,
        humidity: shown && current && current.humidity !== null ? `湿度 ${Math.round(current.humidity)}%` : null,
        wind: shown && current ? windText(current.windSpeed, current.windDirection) : null,
      },
      updated,
      notice,
      now: nowSentence({ place: saved ? saved.name : null, label: shown && visual ? visual.label : null, temperature, time }),
      seasonNote: overrides.season ? '季节 · 预览' : place ? '季节 · 按月份' : '季节 · 示意',
      localTime: `${timezone ? '当地时间' : '本机时间'} ${time}`,
      clock,
      preview: previewNote(overrides),
      solarTerm: solarTermText(term),
      termName: term.name,
      termFirstDay: term.firstDay,
      nextTerm: `${term.next.name} ${term.next.month} 月 ${term.next.day} 日`,
      sunrise,
      sunset,
      sunProgress: reading?.sunProgress ?? null,
      polar: reading?.polar ?? null,
      minutesToSunset: sunrise !== null && sunset !== null && clock < sunset ? sunset - clock : null,
      moon,
      snapshot: current,
    }
  }, [now, overrides, settings, weather])

  return { environment, settings, setSettings, weather, overrides, setOverride }
}
