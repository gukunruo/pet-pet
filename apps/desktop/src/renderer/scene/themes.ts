// Colour schemes for the lobby. A theme decides how the real season, weather and time of day are
// painted: the colours of sky and land, the colour of the light, the ink of the shadows and what
// stands in the garden. What is painted always comes from real data; a theme never adds or removes
// weather, and never changes the time or the season.
//
// The colours on screen are not the colours written here. The ground is albedo × light, then tone
// mapped and mixed with haze, so a theme is tuned by measuring screenshots, not by reading hex codes.
import type { PropSetId, Season, ThemeId, WeatherKind } from '../../shared/types'

type Hex = string
/** Red, green and blue from 0 to 1, in the order Three.js takes them. */
type Triple = [number, number, number]
/** Sky top, sky bottom, far land, middle land, ground. */
export type StageColours = [Hex, Hex, Hex, Hex, Hex]

export interface ThemePalette {
  /** Each season's sky and its land in three depths. One hue per season: the depths differ in lightness. */
  seasons: Record<Season, { sky: [Hex, Hex]; ground: [Hex, Hex, Hex] }>
  /** The sky and land when the season's own colours are left out: deep night, full day, dawn and dusk. */
  night: StageColours
  day: StageColours
  dawn: StageColours
  dusk: StageColours
  /** Sky under cloud, by day and by night. */
  greySky: [Hex, Hex]
  /** Ground under cloud, by day and by night. */
  greyGround: [Hex, Hex]
  /** How far each kind of weather pulls the sky toward grey. */
  weatherSky: Record<WeatherKind, number>
  /** How far each kind of weather pulls the ground toward grey. */
  weatherGround: Record<WeatherKind, number>
  /** How much of the season's colours is shown, 0..1. */
  strength: {
    groundDay: number
    groundNight: number
    /** Dawn and dusk keep their peach horizon when this is low. */
    skyTwilight: number
    skyNight: number
    skyDay: number
  }
}

export interface ThemeLight {
  /** The light that fills every shadow: the colour of the open sky and of the ground it bounces from. */
  fill: { sky: Hex; ground: Hex; intensity: number }
  /** Under cloud the fill light is the grey-white of the cloud deck. `byWeather` is how far each kind of weather goes there. */
  overcast: { sky: Hex; ground: Hex; byWeather: Record<WeatherKind, number> }
  /** The sun or moon as a lamp: its colour, its strength and the warmer colour of the hour around sunrise and sunset. */
  key: { colour: Hex; intensity: number; warm: Hex }
  /** Snow lying on the ground and on the grass. */
  snow: Triple
  /** Rain by day. */
  rain: Hex
  /** Ink of the shadows: the soft one under the character, the dark one at its feet, the ones under the things in the garden, and the character's own cast shadow. */
  shadow: { soft: Triple; contact: Triple; prop: Triple; cast: Hex }
  /** The light the character itself is painted with, so it stands in the same light as the ground. */
  character: { sky: Triple; ground: Triple }
  /** 0..1: how much of the season's far colour the haze at the horizon carries. */
  farInHaze: number
  /** The colours shown before the scene's first frame, so the window never flashes another scheme. */
  opening: { skyTop: Hex; skyBottom: Hex; ground: Hex }
  /** Tips of the grass by season. A season left out keeps the grass's own colour. */
  grassTips?: Partial<Record<Season, Hex>>
}

export interface Theme {
  id: ThemeId
  name: string
  /** One sentence, shown under the name in the settings. */
  description: string
  palette: ThemePalette
  light: ThemeLight
  /** What stands in the garden when the setting says "follow the theme". */
  props: Exclude<PropSetId, 'auto'>
}

/** 清透: cold colours in the light, warm ones in things. */
export const clearTheme: Theme = {
  id: 'clear',
  name: '清透',
  description: '天是干净的白蓝，影子偏蓝，阳光只带一点暖。冬天是蓝白色的，雨雾是冷灰色。',
  palette: {
    seasons: {
      spring: { sky: ['#b4d9ee', '#f1eef2'], ground: ['#cfe6c2', '#b0d99c', '#cbe9b6'] },
      summer: { sky: ['#8cc8e6', '#d6eef2'], ground: ['#b4e0bc', '#86c88c', '#a8dc9c'] },
      autumn: { sky: ['#b9d2e2', '#f5e6cc'], ground: ['#ecd0a0', '#dab06c', '#f0d294'] },
      winter: { sky: ['#a3cbe9', '#d5e9f7'], ground: ['#b9d2ea', '#c9dff0', '#dcebf7'] },
    },
    night: ['#141f47', '#2c4777', '#253e69', '#1d3457', '#486a72'],
    day: ['#a9d1ea', '#dcecf4', '#c0d6d6', '#aac6c2', '#c4dcbc'],
    dawn: ['#9cbfe0', '#f6e2d2', '#b9c8d2', '#9fb6c2', '#cbd8dc'],
    dusk: ['#8fa9d2', '#f3d6c2', '#b0b6cc', '#97a4c0', '#bac2d4'],
    greySky: ['#a8bfcd', '#d2e0e8'],
    greyGround: ['#c2c9cf', '#3a4858'],
    weatherSky: { sun: 0, partly: 0.08, cloud: 0.2, rain: 0.28, snow: 0.12, fog: 0.32 },
    weatherGround: { sun: 0, partly: 0.04, cloud: 0.3, rain: 0.4, snow: 0.1, fog: 0.45 },
    strength: { groundDay: 0.86, groundNight: 0.24, skyTwilight: 0.3, skyNight: 0.1, skyDay: 0.82 },
  },
  light: {
    fill: { sky: '#d6e7f8', ground: '#9bb2c8', intensity: 1.85 },
    overcast: { sky: '#e8eef2', ground: '#aeb8c0', byWeather: { sun: 0, partly: 0.15, cloud: 0.6, rain: 0.8, snow: 0.5, fog: 0.85 } },
    key: { colour: '#fff6e6', intensity: 1.9, warm: '#ffe6c8' },
    snow: [0.88, 0.92, 0.96],
    rain: '#4c6b80',
    shadow: { soft: [32, 58, 96], contact: [20, 36, 60], prop: [24, 42, 70], cast: '#203a60' },
    character: { sky: [0.93, 0.97, 1], ground: [0.82, 0.87, 0.92] },
    farInHaze: 0.3,
    opening: { skyTop: '#a4cce9', skyBottom: '#d6eaf6', ground: '#bdd4e3' },
  },
  props: 'lantern',
}
