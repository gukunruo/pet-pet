// 暖润：温和的绘本感。暖色从光里来，不往每样东西上涂。
//
// 改这份文件之前先读这四条：
//
// 1. palette 里的地面色是反照率，不是屏幕上的颜色。它偏淡、接近中性，是有意的：暖色由光染上去
//    （key #fff4dc、fill #f9f4ea，晴天下地面约被染成 R:G:B ≈ 0.95 : 0.87 : 0.76）。
//    冬天的 #d8dad8 看上去一点不暖，屏幕上却是暖白 (202,197,174)；秋天的 #ded4bc 看上去是米色，
//    屏幕上是麦黄 (202,191,150)。不要因为调色板看着冷或淡就把它改暖：改暖之后屏幕上的地面会发黄发闷，
//    阴雨天还会变成土黄。
// 2. 屏幕上量到的数字才是验收依据（1512×982 截图，取样点见 /tmp/mellow-m1-work/warm/measure.py）。
//    改了 light 里的任何一项，反照率与屏幕颜色的关系就变了，必须重新截图量。
// 3. farInHaze = 1：地平线的雾色就等于当季的远景色。所以远山、远处地面和近处地面是同一个色相的
//    明度阶梯，冬天的地平线是奶油色。把它调小，雾色会回到天空底色（蓝），远山会被拉成发绿的灰。
// 4. 阴雨雾雪靠 greyGround（中性偏暖的灰）把地面拉灰，天空靠 greySky（干净的冷灰）。暖色主光在
//    阴天并没有关掉，所以中性的灰反照率上屏后是中性暖灰（色相 45–60），不是冷灰；这是有意的，
//    换来的是冬天和秋天的阴雨天不发绿。
//
// 夜晚的五元组和清透主题完全相同；阴天的份额由接口乘了 (1 − nightMix)，夜里下雨不会变亮。
import type { Theme } from './themes'

export const warmTheme: Theme = {
  id: 'warm',
  name: '暖润',
  description: '日光是奶油色，春天嫩绿、夏天青绿、秋天麦黄，冬天暖白，阴雨天是中性暖灰。',
  palette: {
    seasons: {
      // 天空底 = 天空顶的浅色调，同一个色相；暖色只留给清晨和黄昏。
      spring: { sky: ['#9fcbe6', '#c9dfef'], ground: ['#d6e4c6', '#d8e6c2', '#d8e6c2'] },
      summer: { sky: ['#8fc3e3', '#c6dcee'], ground: ['#b4dcbc', '#b0dcbc', '#b0dcbc'] },
      autumn: { sky: ['#a4c6de', '#cadfee'], ground: ['#e0d6c0', '#ded4bc', '#ded4bc'] },
      winter: { sky: ['#a2c9e6', '#c4daee'], ground: ['#d8d4ca', '#d8d9d6', '#d8dad8'] },
    },
    night: ['#141f47', '#2c4777', '#253e69', '#1d3457', '#486a72'],
    day: ['#a5cde6', '#cfe3f0', '#b6d6a8', '#a2ce94', '#9ac884'],
    dawn: ['#b0a8d4', '#f8dcc0', '#b9c6c4', '#a6b9a8', '#c8d6b6'],
    dusk: ['#5b6d99', '#d39a78', '#7c8098', '#686b80', '#8a8372'],
    // 阴天的天空：白天是干净的冷灰，夜里比晴夜略暗，下雨不会把夜空照亮。
    greySky: ['#a8bcd0', '#33415a'],
    // 阴天的地面：中性偏暖的灰。暖光下上屏是中性暖灰，色相落在 45–60，不会掉进 70–150 的绿灰。
    greyGround: ['#dad8d2', '#3a4858'],
    weatherSky: { sun: 0, partly: 0.08, cloud: 0.5, rain: 0.58, snow: 0.3, fog: 0.62 },
    weatherGround: { sun: 0, partly: 0.04, cloud: 0.7, rain: 0.76, snow: 0.6, fog: 0.84 },
    strength: { groundDay: 0.88, groundNight: 0.24, skyTwilight: 0.15, skyNight: 0.1, skyDay: 0.85 },
  },
  light: {
    fill: { sky: '#f9f4ea', ground: '#a9a592', intensity: 1.85 },
    overcast: { sky: '#eef2f5', ground: '#a9b4c0', byWeather: { sun: 0, partly: 0.15, cloud: 0.6, rain: 0.8, snow: 0.5, fog: 0.85 } },
    key: { colour: '#fff4dc', intensity: 1.9, warm: '#ffdcb4' },
    snow: [0.88, 0.95, 1],
    rain: '#5c6d70',
    shadow: { soft: [70, 56, 42], contact: [46, 37, 30], prop: [54, 44, 36], cast: '#4a3b2e' },
    character: { sky: [1, 0.97, 0.93], ground: [0.86, 0.83, 0.75] },
    farInHaze: 1,
    opening: { skyTop: '#a2c9e6', skyBottom: '#c4daee', ground: '#d8dad8' },
    // 草尖：冬天是暖白，秋天是淡金。草尖只取色相、亮度跟地面走，所以阴天它们不会单独发绿。
    grassTips: { winter: '#eeebe0', autumn: '#f2e4b6' },
  },
  props: 'lantern',
}
