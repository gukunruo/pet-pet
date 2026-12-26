// Keeps the current weather for the selected place: fetches it, caches the latest snapshot on disk,
// refreshes on a timer, and turns all of that into one small state for the renderer.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fetchWeather, weatherErrorMessage } from '../shared/open-meteo'
import type { Place, WeatherSnapshot, WeatherState } from '../shared/types'
import { DEFAULT_SETTINGS, mergeSettings, samePlace } from '../shared/settings-schema'

/** Open-Meteo's current values are 15-minute model data, so there is no point asking more often. */
const REFRESH_MS = 15 * 60_000
/** Older than this is shown as stale rather than current. */
const FRESH_MS = 30 * 60_000

export class WeatherController {
  private state: WeatherState = { status: 'none', snapshot: null, message: null }
  private timer: ReturnType<typeof setInterval> | null = null
  private inFlight: { place: Place; token: object } | null = null
  private pending: Promise<void> | null = null
  private readonly cacheFile: string

  constructor(
    dir: string,
    private readonly getPlace: () => Place | null,
    private readonly emit: (state: WeatherState) => void,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.cacheFile = join(dir, 'weather-cache.json')
  }

  start(): void {
    this.loadCache()
    void this.tick()
    this.timer = setInterval(() => void this.tick(), REFRESH_MS)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  getState(): WeatherState {
    return this.state
  }

  /** The place changed: show its cached weather at once, then fetch. */
  placeChanged(): void {
    this.loadCache()
    void this.tick()
  }

  async refresh(): Promise<WeatherState> {
    await this.tick(true)
    return this.state
  }

  private describe(snapshot: WeatherSnapshot): WeatherState {
    const age = this.now().getTime() - snapshot.fetchedAt
    return age <= FRESH_MS ? { status: 'ready', snapshot, message: null } : { status: 'stale', snapshot, message: '天气数据已过期' }
  }

  private set(state: WeatherState): void {
    this.state = state
    this.emit(state)
  }

  private cached(place: Place): WeatherSnapshot | null {
    const snapshot = this.state.snapshot
    return snapshot && samePlace(snapshot.place, place) ? snapshot : null
  }

  private async tick(force = false): Promise<void> {
    const place = this.getPlace()
    if (!place) {
      this.set({ status: 'none', snapshot: null, message: null })
      return
    }
    const cached = this.cached(place)
    if (cached && !force && this.now().getTime() - cached.fetchedAt < REFRESH_MS) {
      this.set(this.describe(cached))
      return
    }
    if (!cached) this.set({ status: 'loading', snapshot: null, message: null })
    // A request for another city says nothing about this one: it is left to finish alone.
    if (this.inFlight && !samePlace(this.inFlight.place, place)) {
      this.inFlight = null
      this.pending = null
    }
    if (this.inFlight) return this.pending ?? undefined
    this.pending = this.request(place, cached)
    return this.pending
  }

  /** Fetch the weather for `place` and publish it, unless the place changed while the request was on its way. */
  private async request(place: Place, cached: WeatherSnapshot | null): Promise<void> {
    const token = {}
    this.inFlight = { place, token }
    try {
      const snapshot = await fetchWeather(place, this.now())
      // The city changed while this was on its way: the answer is for a place nobody is looking at.
      if (!samePlace(place, this.getPlace())) return
      this.saveCache(snapshot)
      this.set(this.describe(snapshot))
    } catch (error) {
      if (!samePlace(place, this.getPlace())) return
      const reason = weatherErrorMessage(error)
      // A failed refresh never throws away usable data; it only says so.
      this.set(cached ? { status: 'stale', snapshot: cached, message: reason } : { status: 'error', snapshot: null, message: reason })
    } finally {
      // A request that has been replaced must not clear the one that replaced it.
      if (this.inFlight?.token === token) {
        this.inFlight = null
        this.pending = null
      }
    }
  }

  private loadCache(): void {
    const place = this.getPlace()
    this.state = { status: 'none', snapshot: null, message: null }
    if (!place) return
    try {
      const raw = JSON.parse(readFileSync(this.cacheFile, 'utf8')) as { snapshot?: Partial<WeatherSnapshot> }
      const snapshot = raw.snapshot
      if (!snapshot || typeof snapshot.fetchedAt !== 'number' || typeof snapshot.code !== 'number' || typeof snapshot.temperature !== 'number' || typeof snapshot.windSpeed !== 'number') return
      // A cache written before forecasts existed is not worth repairing: the next fetch replaces it.
      if (!Array.isArray(snapshot.hourly) || !Array.isArray(snapshot.daily)) return
      const snapshotPlace = mergeSettings({ ...DEFAULT_SETTINGS, place }, { place: snapshot.place }).place
      if (!snapshotPlace || !samePlace(snapshotPlace, place)) return
      this.state = this.describe({ ...(snapshot as WeatherSnapshot), place: snapshotPlace })
    } catch {
      // No cache yet.
    }
  }

  private saveCache(snapshot: WeatherSnapshot): void {
    try {
      mkdirSync(dirname(this.cacheFile), { recursive: true })
      const temp = this.cacheFile + '.tmp'
      writeFileSync(temp, JSON.stringify({ snapshot }))
      renameSync(temp, this.cacheFile)
    } catch {
      // A cache that cannot be written only costs a fetch after a restart.
    }
  }
}
