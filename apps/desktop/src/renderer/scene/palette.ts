// Sky and ground colours for the lobby. Colours are sRGB hex; the scene converts them to linear.
import type { Period, Season, WeatherKind } from '../../shared/types'
import { resolveDaylight, type SkySample } from './daylight'
import { clearTheme, type StageColours, type Theme, type ThemePalette } from './themes'

type Rgb = [number, number, number]

const parse = (value: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16)) as Rgb
const format = (rgb: Rgb): string => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')

export function mix(a: string, b: string, t: number): string {
  const from = parse(a)
  const to = parse(b)
  return format(from.map((v, i) => v * (1 - t) + to[i] * t) as Rgb)
}

export interface StageTheme {
  skyTop: string
  skyBottom: string
  far: string
  mid: string
  ground: string
  period: Period
}

/** The theme the lobby opens with. */
export const DEFAULT_THEME: Theme = clearTheme

/**
 * The colours of the stage for one moment.
 *
 * @param cold 0..1, how cold the season is at this latitude. Autumn and winter only colour the
 * ground as far as the latitude makes them: a mild December keeps most of its green.
 * @param palette the theme's colours; the first theme when left out.
 */
export function stageTheme(sky: SkySample, season: Season, weather: WeatherKind, cold = 1, palette: ThemePalette = DEFAULT_THEME.palette): StageTheme {
  const light = resolveDaylight(sky)
  // In polar twilight the sun never climbs out of it, so dawn and dusk blend across noon instead of switching.
  const twilight = palette.dawn.map((dawn, i) => mix(dawn, palette.dusk[i], light.twilightMix)) as StageColours
  const colors = palette.night.map((night, i) => mix(mix(night, twilight[i], light.twilightK), palette.day[i], light.dayK))
  const bite = season === 'winter' || season === 'autumn' ? 0.35 + 0.65 * cold : 1
  const { strength } = palette
  const seasonStrength = (strength.groundDay + (strength.groundNight - strength.groundDay) * light.nightK) * bite
  const skyStrength = (strength.skyTwilight + (strength.skyNight - strength.skyTwilight) * light.nightK + (strength.skyDay - strength.skyTwilight) * light.dayK) * bite
  for (let i = 0; i < 2; i++) colors[i] = mix(colors[i], palette.seasons[season].sky[i], skyStrength)
  for (let i = 2; i < 5; i++) colors[i] = mix(colors[i], palette.seasons[season].ground[i - 2], seasonStrength)
  // Weather reaches the sky and the ground. A ground that keeps the colours of a clear day and only
  // gets darker is how a rainy day ends up more colourful than a sunny one.
  for (let i = 0; i < 2; i++) colors[i] = mix(colors[i], mix(palette.greySky[0], palette.greySky[1], light.nightK), palette.weatherSky[weather])
  const greyGround = mix(palette.greyGround[0], palette.greyGround[1], light.nightK)
  for (let i = 2; i < 5; i++) colors[i] = mix(colors[i], greyGround, palette.weatherGround[weather])
  return {
    skyTop: colors[0],
    skyBottom: colors[1],
    far: colors[2],
    mid: colors[3],
    ground: colors[4],
    period: light.period,
  }
}

/** WCAG relative luminance of an sRGB hex colour. */
export function luminance(hex: string): number {
  const channel = (value: number): number => {
    const v = value / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  const [r, g, b] = parse(hex)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrast(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const DARK_INK = luminance('#2a493b')
const LIGHT_INK = luminance('#f3f7f1')

/** How overlay text should sit on a backdrop of the given luminance. */
export function inkFor(backdrop: number): { tone: 'dark' | 'light'; halo: number } {
  const dark = contrast(DARK_INK, backdrop)
  const light = contrast(LIGHT_INK, backdrop)
  const best = Math.max(dark, light)
  // The halo is full while neither ink reads well and fades out once one of them does.
  return { tone: light >= dark ? 'light' : 'dark', halo: Math.min(1, Math.max(0, (6.5 - best) / 3.5)) }
}
