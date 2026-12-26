// 淡彩: the most restrained scheme. Sky and land are pale and cool, every grey is a blue-leaning
// one, and the character is the only saturated and the only warm thing in the picture. The answer
// to "grey and hazy" is a definite hue in every colour, not more saturation: ground mostly under
// 0.22, far hills under 0.16, sky up to 0.33.
import type { Theme } from './themes'

export const pastelTheme: Theme = {
  id: 'pastel',
  name: '淡彩',
  description: '天和地都是淡而偏冷的色，灰也是偏蓝的冷灰；颜色只留给苔苔。',
  palette: {
    seasons: {
      spring: { sky: ['#aecdf0', '#d8e6f6'], ground: ['#dbe8bc', '#cbe3ae', '#d2e6b6'] },
      summer: { sky: ['#93c6ec', '#d8ecf6'], ground: ['#c2ddcc', '#9ecbaa', '#a8d2b0'] },
      autumn: { sky: ['#b2c1e6', '#d6e0f4'], ground: ['#ecd9b6', '#dfc094', '#e6cfa4'] },
      winter: { sky: ['#9cc8ec', '#d7e9f7'], ground: ['#c9dcee', '#c8daee', '#cfdef0'] },
    },
    night: ['#141f47', '#2c4777', '#253e69', '#1d3457', '#486a72'],
    day: ['#a8d0ee', '#dcecf8', '#cfe0d8', '#b6d2b8', '#a2cc90'],
    dawn: ['#a2bce4', '#f9dcc2', '#c4cdd8', '#a9bfcc', '#c3d0d8'],
    dusk: ['#8095bd', '#e9c3a2', '#c0c6d8', '#a6b2cc', '#bcc4d8'],
    greySky: ['#b4c4d5', '#5e7188'],
    greyGround: ['#dae1e8', '#3a4858'],
    weatherSky: { sun: 0, partly: 0.08, cloud: 0.2, rain: 0.28, snow: 0.12, fog: 0.32 },
    weatherGround: { sun: 0, partly: 0.4, cloud: 0.55, rain: 0.65, snow: 0.4, fog: 0.7 },
    strength: { groundDay: 0.86, groundNight: 0.24, skyTwilight: 0.22, skyNight: 0.1, skyDay: 0.85 },
  },
  light: {
    fill: { sky: '#dce9f7', ground: '#b8c8d9', intensity: 1.85 },
    overcast: { sky: '#f6f8fa', ground: '#d8dde2', byWeather: { sun: 0, partly: 0.15, cloud: 0.6, rain: 0.8, snow: 0.7, fog: 0.85 } },
    key: { colour: '#fff7ea', intensity: 1.9, warm: '#ffe4c4' },
    snow: [1, 1, 1],
    rain: '#5a7590',
    shadow: { soft: [38, 62, 100], contact: [24, 40, 66], prop: [28, 46, 78], cast: '#2a4570' },
    character: { sky: [0.93, 0.97, 1], ground: [0.83, 0.88, 0.93] },
    farInHaze: 0.3,
    opening: { skyTop: '#a5cdf0', skyBottom: '#d9e9f8', ground: '#cfdef0' },
    grassTips: { summer: '#cfe8bc' },
  },
  props: 'lantern',
}
