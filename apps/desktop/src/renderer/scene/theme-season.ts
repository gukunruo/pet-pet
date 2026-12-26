// 四季分明: one hue per season, and the seasons are the point.
//
// Spring is a tender yellow-green under a periwinkle sky, summer a deep green under a true blue,
// autumn amber, winter blue-white. Inside a season the far hills, the middle ground and the near
// ground differ in lightness, not in hue: the haze at the horizon carries the season's far colour
// (light.farInHaze), so the land recedes in the same hue instead of dissolving into a white wall.
//
// Three things are worth knowing before changing a number here:
// - The winter ground is capped at about 0.13 saturation on screen. The frosted moss on the
//   character is only 0.24, and it has to stay the most saturated thing in the picture.
// - The fill light is fixed for the year and slightly cool, so every season's ground comes out a
//   few degrees bluer than its palette entry. Autumn's sky is a clear blue-grey; the warmth of
//   autumn is in the ground, not in the light.
// - The season's colours are mixed over a green base (palette.day), which is what keeps a mild
//   winter green. The base is why the winter ground leans a little green-blue rather than pure blue.
import type { Theme } from './themes'

export const seasonTheme: Theme = {
  id: 'season',
  name: '四季分明',
  description: '一季一个颜色：春天嫩绿配带一点粉的天，夏天浓绿配深蓝，秋天琥珀，冬天蓝白。',
  palette: {
    seasons: {
      spring: { sky: ['#a4b4ee', '#d6d2f2'], ground: ['#d4eac6', '#c4e2b4', '#cce7ba'] },
      summer: { sky: ['#8ec6ea', '#c9e3f6'], ground: ['#a4e0b6', '#86d294', '#a6e0ac'] },
      autumn: { sky: ['#a6bfdf', '#d2dfef'], ground: ['#ecd09a', '#e6c894', '#ead4a6'] },
      winter: { sky: ['#8fc2ec', '#cfe4f8'], ground: ['#c0cdf8', '#ccd6f8', '#dde5fd'] },
    },
    night: ['#141f47', '#2c4777', '#253e69', '#1d3457', '#486a72'],
    day: ['#a9d1ea', '#dcecf4', '#c2dcb4', '#a8d098', '#96d482'],
    dawn: ['#86a0cc', '#f6e2d2', '#b9c8d2', '#9fb6c2', '#cbd8dc'],
    dusk: ['#7890c0', '#f8d3b2', '#b0b6cc', '#97a4c0', '#bac2d4'],
    greySky: ['#a9bccb', '#d3dee6'],
    greyGround: ['#dde2e8', '#3a4a60'],
    // Weather reaches the ground as well as the sky: an overcast day is less colourful than a
    // sunny one, not just darker.
    weatherSky: { sun: 0, partly: 0.08, cloud: 0.26, rain: 0.34, snow: 0.12, fog: 0.34 },
    weatherGround: { sun: 0, partly: 0.06, cloud: 0.6, rain: 0.65, snow: 0.35, fog: 0.65 },
    // Low at dawn and dusk on purpose: the season's sky bottom must not drown the peach horizon.
    strength: { groundDay: 0.88, groundNight: 0.3, skyTwilight: 0.3, skyNight: 0.1, skyDay: 0.88 },
  },
  light: {
    fill: { sky: '#e3edf5', ground: '#adbcc8', intensity: 1.85 },
    overcast: { sky: '#edf0f3', ground: '#bcc4ca', byWeather: { sun: 0, partly: 0.15, cloud: 0.6, rain: 0.8, snow: 0.5, fog: 0.85 } },
    key: { colour: '#fdf8f2', intensity: 1.9, warm: '#ffe6c8' },
    snow: [0.9, 0.94, 0.98],
    rain: '#4c6b80',
    shadow: { soft: [32, 58, 96], contact: [20, 36, 60], prop: [24, 42, 70], cast: '#203a60' },
    character: { sky: [0.93, 0.97, 1], ground: [0.82, 0.87, 0.92] },
    farInHaze: 0.35,
    opening: { skyTop: '#a9c8ea', skyBottom: '#dceaf4', ground: '#bfd6c8' },
  },
  props: 'lantern',
}
