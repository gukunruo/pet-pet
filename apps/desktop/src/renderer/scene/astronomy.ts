// Sun and moon above a place, from SunCalc. Everything here is local; no network is involved.
import * as SunCalc from 'suncalc'
import type { SkySample } from './daylight'

export interface GeoPlace {
  latitude: number
  longitude: number
  /** IANA time zone. */
  timezone: string
}

const MINUTE = 60_000
const DAY = 1440 * MINUTE

/** Wall-clock fields of an instant in a time zone. */
export function localParts(instant: Date, timezone: string): { year: number; month: number; day: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant)
  const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') }
}

/** Minutes from local midnight of the place. */
export function localMinutes(instant: Date, timezone: string): number {
  const { hour, minute } = localParts(instant, timezone)
  return hour * 60 + minute
}

/** The instant at which the place's wall clock reads the given minutes on the reference date. */
export function instantAtLocalMinutes(reference: Date, timezone: string, minutes: number): Date {
  const { year, month, day } = localParts(reference, timezone)
  const offset = utcOffsetMinutes(reference, timezone)
  return new Date(Date.UTC(year, month - 1, day, Math.floor(minutes / 60), minutes % 60) - offset * MINUTE)
}

/** Offset of a time zone from UTC in minutes at an instant, positive east of UTC. */
export function utcOffsetMinutes(instant: Date, timezone: string): number {
  const { year, month, day, hour, minute } = localParts(instant, timezone)
  return Math.round((Date.UTC(year, month - 1, day, hour, minute) - instant.getTime()) / MINUTE)
}

const fraction = (from: Date, to: Date, at: number): number => Math.min(1, Math.max(0, (at - from.getTime()) / (to.getTime() - from.getTime())))

export interface SkyReading extends SkySample {
  moon: { fraction: number; phase: number }
  /**
   * Minutes from local midnight of sunrise and sunset on this day, each on its own: at high
   * latitudes one of them can fall just after midnight, so that the day starts with a sunset and
   * ends with a sunrise. Null when that event does not happen on this day.
   */
  sunriseMinutes: number | null
  sunsetMinutes: number | null
  /** True when the sun stays above the horizon all day, false when it stays below, null on an ordinary day. */
  polar: boolean | null
}

export function sampleSky(instant: Date, place: GeoPlace): SkyReading {
  const offset = utcOffsetMinutes(instant, place.timezone)
  const now = instant.getTime()
  const times = SunCalc.getTimes(instant, place.latitude, place.longitude, 0, offset)
  const { sunrise, sunset, solarNoon, nadir } = times
  const nadirProgress = ((((now - nadir.getTime()) / DAY) % 1) + 1) % 1
  const moonTimes = SunCalc.getMoonTimes(instant, place.latitude, place.longitude, offset)
  const illumination = SunCalc.getMoonIllumination(instant)
  const span = (from: Date | null | undefined, to: Date | null | undefined): number | null =>
    from && to && to.getTime() > from.getTime() ? fraction(from, to, now) : null
  return {
    minutes: localMinutes(instant, place.timezone),
    sunAltitude: SunCalc.getPosition(instant, place.latitude, place.longitude).altitude,
    noonAltitude: SunCalc.getPosition(solarNoon, place.latitude, place.longitude).altitude,
    morning: now < solarNoon.getTime(),
    noonHours: (now - solarNoon.getTime()) / 3_600_000,
    sunProgress: span(sunrise, sunset),
    nadirProgress,
    moonAltitude: SunCalc.getMoonPosition(instant, place.latitude, place.longitude).altitude,
    moonProgress: span(moonTimes.rise, moonTimes.set),
    moon: { fraction: illumination.fraction, phase: illumination.phase },
    sunriseMinutes: sunrise ? localMinutes(sunrise, place.timezone) : null,
    sunsetMinutes: sunset ? localMinutes(sunset, place.timezone) : null,
    // Only a day with neither is a polar day or night; SunCalc says which side the sun stayed on.
    polar: sunrise === null && sunset === null ? (times.alwaysUp === true ? true : times.alwaysDown === true ? false : null) : null,
  }
}

/** The moon's phase when no place is known. */
export function moonNow(instant: Date): { fraction: number; phase: number } {
  const illumination = SunCalc.getMoonIllumination(instant)
  return { fraction: illumination.fraction, phase: illumination.phase }
}
