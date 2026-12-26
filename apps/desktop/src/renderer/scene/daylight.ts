// Turns the sun's altitude into the continuous values the lobby is lit with.
// Altitude, not clock time, drives everything, so polar day, polar night and places without a
// civil twilight need no special cases.
import type { Period } from '../../shared/types'

/** One sample of the sky above a place. Computed in astronomy.ts. */
export interface SkySample {
  /** Minutes from local midnight of the place. */
  minutes: number
  /** Apparent altitude of the sun in degrees. */
  sunAltitude: number
  /** Apparent altitude of the sun at its highest point today, in degrees. It is what makes a winter sun in the north sit lower than a tropical one. */
  noonAltitude: number
  /** True before the sun's upper transit. */
  morning: boolean
  /** Hours from the sun's upper transit; negative in the morning. */
  noonHours: number
  /** 0..1 between sunrise and sunset; null when the sun does not rise or set on this day. */
  sunProgress: number | null
  /** 0..1 since the sun's lowest point, over 24 hours. */
  nadirProgress: number
  /** Apparent altitude of the moon in degrees. */
  moonAltitude: number
  /** 0..1 between moonrise and moonset; null when the moon does not rise or set on this day. */
  moonProgress: number | null
}

// Apparent altitudes in degrees. The horizon is where SunCalc's sunrise and sunset fall.
export const HORIZON = -0.35
const CIVIL = -6
const NAUTICAL = -12
const ASTRONOMICAL = -18
const GOLDEN = 6
const FADE = 2.5

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))
/** 0 at `from`, 1 at `to`; `from` may be greater than `to` for a falling ramp. */
const ramp = (from: number, to: number, x: number): number => {
  const t = clamp01((x - from) / (to - from))
  return t * t * (3 - 2 * t)
}

export interface Daylight {
  period: Period
  /** 0 at night, 1 in twilight, 0 again by day: how far the sky has left the night palette. */
  twilightK: number
  /** 0 in twilight, 1 by day: how far the sky has reached the day palette. */
  dayK: number
  /** 1 at night, 0 by day. */
  nightK: number
  /** 1 while the key light is warm, in twilight and the golden hour. */
  warmK: number
  /** 0 for the dawn palette, 1 for the dusk palette, blended across the sun's highest point. */
  twilightMix: number
  /** 0..1, how far the ambient light has turned to night blue. */
  nightMix: number
  sunVisible: boolean
  moonVisible: boolean
  /** 0..1, position of the sun along its arc. */
  sunProgress: number
  /** 0..1, position of the moon along its arc. */
  moonProgress: number
  sunFade: number
  moonFade: number
  /** Strength of the directional light and its shadow; zero when neither body lights the scene. */
  keyFade: number
  /** 0..1 along the arc the key light comes from: the moon's at 0, the sun's at 1. */
  keyProgress: number
  /** Apparent altitude of whichever body is lighting the scene, in degrees. It sets how long the shadows are. */
  keyAltitude: number
  /** 0..1, how far the lanterns are lit. */
  lampLevel: number
  starLevel: number
  morning: boolean
}

export function resolveDaylight(sky: SkySample): Daylight {
  const alt = sky.sunAltitude
  const twilightK = ramp(ASTRONOMICAL, CIVIL, alt)
  const dayK = ramp(HORIZON, GOLDEN, alt)
  const nightK = 1 - twilightK
  const warmK = twilightK * (1 - ramp(0, GOLDEN, alt))
  const nightMix = ramp(HORIZON, NAUTICAL, alt)
  const sunFade = ramp(HORIZON - FADE, HORIZON + FADE, alt)
  const sunVisible = alt > HORIZON
  // The moon fades out as the sun comes up, and in as it goes down, so neither ever pops.
  const moonNight = ramp(-FADE, FADE, sky.moonAltitude)
  const moonFade = moonNight * (1 - sunFade)
  const moonVisible = moonFade > 0
  const period: Period = alt <= ASTRONOMICAL ? 'night' : alt < HORIZON ? (sky.morning ? 'dawn' : 'dusk') : 'day'

  // The sun crosses the sky between sunrise and sunset; without those events it follows its lowest point.
  const sunProgress = sky.sunProgress ?? sky.nadirProgress
  const moonProgress = sky.moonProgress ?? (sky.nadirProgress + 0.5) % 1
  // The key light hands over from moon to sun while both are near the horizon: its strength and its
  // direction are weighted by how much each body shows, so neither the light nor the shadows jump.
  const keyFade = sunFade + moonNight * (1 - sunFade)
  const keyMix = keyFade > 0 ? sunFade / keyFade : 0

  return {
    period,
    twilightK,
    dayK,
    nightK,
    warmK,
    twilightMix: ramp(-0.75, 0.75, sky.noonHours),
    nightMix,
    sunVisible,
    moonVisible,
    sunProgress,
    moonProgress,
    sunFade,
    moonFade,
    keyFade,
    keyProgress: moonProgress + (sunProgress - moonProgress) * keyMix,
    keyAltitude: sky.sunAltitude * keyMix + sky.moonAltitude * (1 - keyMix),
    lampLevel: nightMix,
    starLevel: ramp(NAUTICAL, ASTRONOMICAL, alt),
    morning: sky.morning,
  }
}

/** A neutral day for when no place is known: the sun is up from 06:00 to 18:00. */
export function neutralSky(minutes: number, moonAltitude = -30): SkySample {
  const h = (((minutes % 1440) + 1440) % 1440) / 60
  const sunAltitude = 55 * Math.sin((2 * Math.PI * (h - 6)) / 24)
  return {
    minutes,
    sunAltitude,
    noonAltitude: 55,
    morning: h < 12,
    noonHours: h - 12,
    sunProgress: clamp01((h - 6) / 12),
    nadirProgress: (((h + 6) % 24) + 24) % 24 / 24,
    moonAltitude: sunAltitude > 0 ? moonAltitude : -sunAltitude,
    moonProgress: h >= 18 ? (h - 18) / 12 : (h + 6) / 12,
  }
}
