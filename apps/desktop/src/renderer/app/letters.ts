// 信箱里的信：都是按此刻真实的天气、节气、相伴天数和小树的长势现写的，不存正文，只存哪些读过。
// 离开信箱的旧信和节令小事件（初雪、开花、结果、第一次钓到鱼）会被收进「以前的信」留底。
import { localParts } from '../scene/astronomy'
import { APP_NAME } from '../../shared/brand'
import { effectiveOutfit, growthStageName, type GardenState } from './garden'
import type { Environment } from './useEnvironment'

export type LetterKind = 'weather' | 'tree' | 'term' | 'days' | 'welcome' | 'pond' | 'outfit' | 'event'

export interface Letter {
  id: string
  title: string
  date: string
  body: string
  kind?: LetterKind
}

const p2 = (n: number): string => String(n).padStart(2, '0')

/** 今天在这座城市自己的日历上是哪一天：给信写日期、给事件去重。 */
export function todayLabel(zone: string): { date: string; stamp: string; year: number; month: number } {
  const today = localParts(new Date(), zone)
  return {
    date: `${today.month} 月 ${today.day} 日`,
    stamp: `${today.year}-${p2(today.month)}-${p2(today.day)}`,
    year: today.year,
    month: today.month,
  }
}

/** 冬天跨年：12 月到次年 2 月都算同一个冬天（比如 2026 年冬）。 */
export function winterYear(year: number, month: number): number {
  return month >= 7 ? year : year - 1
}

const WEATHER_WORDS: Record<string, { title: string; body: string }> = {
  rain: { title: '下雨了', body: '外面在下雨。池塘的水面会荡开一圈圈涟漪，小树也喜欢这样的天气——记得带伞。' },
  snow: { title: '下雪了', body: '外面飘起了雪。屋顶、树梢和石头上会慢慢积起一层白，过一会儿再抬头看看。' },
  fog: { title: '起雾了', body: '院子外面起雾了，远处的云都躲了起来。空气湿湿的，小树喝得很饱。' },
  cloud: { title: '今天阴天', body: '今天阴天，天光是柔和的灰白色，小岛上的影子也淡了一点。' },
  partly: { title: '云很多', body: '今天云很多，太阳时不时从云缝里探出头来。' },
  sun: { title: '今天出太阳了', body: '今天是个晴天。光落在院子和苔苔身上，暖洋洋的。' },
}

/** 二十四节气各自的一句小注：节气当天的那封信会用到。 */
const TERM_NOTES: Record<string, string> = {
  立春: '春天从今天开始。风还带着一点凉，但院子里的土已经醒了，小树要准备发芽了。',
  雨水: '雨水节气，天会慢慢多起雨来。池塘的水涨一点，苔藓也喝得饱饱的。',
  惊蛰: '惊蛰到了，藏了一冬的小虫要醒了。夜里或许能听见一点细细的动静。',
  春分: '春分这天，白天和黑夜一样长。从今天起，白天会一天比一天长一点。',
  清明: '清明时节，天色常常清清爽爽的。院里的花开得正好，适合在院子里坐一会儿。',
  谷雨: '谷雨是春天最后一个节气。雨生百谷，小树这几天会长得格外快。',
  立夏: '立夏了。白天的光变得明亮起来，树荫底下也慢慢有了凉意。',
  小满: '小满，麦粒渐渐饱满。池塘里的荷叶铺开了，锦鲤游得更欢了。',
  芒种: '芒种，忙着播种的时节。院里的野花和草芽也趁这个时候往上蹿。',
  夏至: '夏至是一年里白天最长的一天。傍晚的院子里，蜻蜓会在池塘边停一停。',
  小暑: '小暑，暑气初起。午后记得躲在树荫或屋里，听一听蝉声。',
  大暑: '大暑是一年最热的时候。太阳很足，池塘的水面亮晃晃的。',
  立秋: '立秋了。暑气还没退，但清晨的风里已经能闻见一点秋天的味道。',
  处暑: '处暑，暑气到这里为止。夜里开始凉快了，萤火虫会多起来。',
  白露: '白露，草叶上会凝起一层细细的露水。早晚出门记得添件衣裳。',
  秋分: '秋分这天，白天和黑夜又一样长了。树叶开始慢慢变色。',
  寒露: '寒露，露水更凉了。小树的叶子会一天比一天黄。',
  霜降: '霜降是秋天最后一个节气。清晨的草尖上，也许会看见一层白霜。',
  立冬: '立冬了，冬天从今天开始。屋里的炉火会越来越让人觉得暖和。',
  小雪: '小雪，天开始冷了，也许会飘下今年第一场雪。',
  大雪: '大雪时节，雪会下得大起来。屋顶和树梢会慢慢积起一层白。',
  冬至: '冬至是一年里黑夜最长的一天。过了今天，白天就一天比一天长了。',
  小寒: '小寒，天寒地冻。围巾和手套要记得戴上。',
  大寒: '大寒是最后一个节气，冷到极处，春天就在前面不远了。',
}

const OUTFIT_WORDS: { key: 'scarf' | 'hat' | 'flower' | 'gloves'; verb: string; name: string }[] = [
  { key: 'hat', verb: '戴着', name: '草帽' },
  { key: 'flower', verb: '别着', name: '头花' },
  { key: 'scarf', verb: '围着', name: '围巾' },
  { key: 'gloves', verb: '戴着手套', name: '' },
]

/** 把此刻成立的信排出来：天气、节气、池塘、小树、装扮、相伴、欢迎，最多八封。 */
export function buildLetters(environment: Environment, garden: GardenState, seasonName: string, days: number): Letter[] {
  const zone = environment.place?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const today = todayLabel(zone)
  const date = today.date
  const letters: Letter[] = []

  const weather = WEATHER_WORDS[environment.scene.weather]
  if (weather) {
    // 信 id 带上天气：同一天天气变了，旧的那封会离开信箱、收进「以前的信」。
    letters.push({ id: `weather-${today.stamp}-${environment.scene.weather}`, title: weather.title, date, body: weather.body, kind: 'weather' })
  }
  // 节气当天由那封一次性的节令信来说，这里就不再重复一封。
  if (environment.termName && !environment.termFirstDay) {
    letters.push({
      id: `term-${environment.termName}-${today.year}`,
      title: `${environment.termName} · ${seasonName}`,
      date,
      body: TERM_NOTES[environment.termName] ?? `今天是节气「${environment.termName}」。天光和日照会一点点往下一个节气挪，院子里的颜色也跟着变。`,
      kind: 'term',
    })
  }
  // 池塘小记：鱼的数量、放过的鱼苗、钓过几次，都会让这封信换个说法。
  const { fry, catches } = garden.pond
  if (fry > 0 || catches > 0) {
    const count = 2 + fry
    const parts = [`池塘里有 ${count} 条锦鲤。`]
    if (fry > 0) parts.push(`其中 ${fry} 尾是你亲手放进去的小鱼苗，已经游得像模像样了。`)
    if (catches > 0) parts.push(`你已经在池塘边钓过 ${catches} 次鱼，每次都是看一看，又轻轻放回水里。`)
    letters.push({
      id: `pond-${fry}-${catches}`,
      title: '池塘小记',
      date,
      body: parts.join(''),
      kind: 'pond',
    })
  }
  letters.push({
    id: `tree-${growthStageName(garden.tree.growth)}`,
    title: '小树的近况',
    date,
    body: `院子里的小树现在是「${growthStageName(garden.tree.growth)}」，已经长到 ${Math.round(garden.tree.growth)}%。常来浇浇水、施施肥，它会长得更快。`,
    kind: 'tree',
  })
  // 装扮小记：跟着今天的穿戴走，换一身就是另一封。
  const outfit = effectiveOutfit(garden, environment.scene.season)
  const worn = OUTFIT_WORDS.filter((item) => outfit[item.key])
  const wornKey = worn.map((item) => item.key).join('-') || 'none'
  letters.push({
    id: `outfit-${wornKey}`,
    title: '今天的装扮',
    date,
    body: worn.length
      ? `今天苔苔${worn.map((item) => `${item.verb}${item.name ? item.name : ''}`).join('、')}，在院子里走来走去。`
      : '今天苔苔什么也没戴，清清爽爽地在院子里走来走去。',
    kind: 'outfit',
  })
  if (days > 0) {
    letters.push({
      id: `days-${days + 1}`,
      title: `相伴的第 ${days + 1} 天`,
      date,
      body: `今天是苔苔和你相伴的第 ${days + 1} 天。谢谢你来院子里坐一会儿，看看天色，摸摸苔苔。`,
      kind: 'days',
    })
  }
  letters.push({
    id: 'welcome',
    title: `欢迎来到 ${APP_NAME} 的小院`,
    date: '第一封',
    body: '苔苔住在一座浮空的小岛上。院子里的小树、小屋、信箱、路灯和池塘都可以点一点：给小树浇水施肥，进屋烤烤火，喂喂池塘里的锦鲤。点苔苔还能给它换一身装扮。',
    kind: 'welcome',
  })
  return letters.slice(0, 8)
}

// ── 节令小事件：只发生一次的信，写进「以前的信」里 ────────────────────────────

export function termEventLetter(name: string, year: number, date: string): Letter {
  const note = TERM_NOTES[name] ?? `今天是节气「${name}」。天光和日照会一点点往下一个节气挪，院子里的颜色也跟着变。`
  return { id: `event-term-${name}-${year}`, title: `今日${name}`, date, body: `今天是「${name}」。${note}`, kind: 'event' }
}

export function firstSnowLetter(year: number, date: string): Letter {
  return {
    id: `event-snow-${year}`,
    title: '今年的第一场雪',
    date,
    body: '下雪了——这是今年冬天的第一场雪。屋顶、树梢和石头上会慢慢积起一层白，小树也安静下来了。',
    kind: 'event',
  }
}

export function bloomLetter(date: string): Letter {
  return {
    id: 'event-bloom',
    title: '小树开花了',
    date,
    body: '小树第一次开花了，树冠上都是小小的粉花。风一吹，花瓣就会打着转飘下来；再长一点，它就会结果了。',
    kind: 'event',
  }
}

export function fruitLetter(date: string): Letter {
  return {
    id: 'event-fruit',
    title: '小树结果了',
    date,
    body: '小树的枝头挂上了红红的小果子，还有几颗金橙色的。谢谢你一直照料它。',
    kind: 'event',
  }
}

export function firstCatchLetter(date: string): Letter {
  return {
    id: 'event-catch-1',
    title: '第一尾锦鲤',
    date,
    body: '你第一次在池塘边钓起了鱼。是一条小锦鲤，看了看，又轻轻放回池塘里了。它大概会记住你的。',
    kind: 'event',
  }
}
