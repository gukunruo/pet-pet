import { solarTermStage } from '../shared/solar-terms'
import type { Place, WeatherState } from '../shared/types'

const WORK_LINES = {
  开发工具: ['要是卡住了，先记下最想试的那一步。', '如果正收尾，记得把刚改好的那段存一下。', '我负责安静，你负责找那个藏起来的小问题。'],
  文档编辑工具: ['想不到下一句？先留个空位也行。', '如果刚写完一段，要不要甩甩手腕？'],
  设计工具: ['要是盯画面太久，可以退远一点看。', '让刚做好的画面歇一会儿，回来再看。'],
} as const
export type WorkCategory = keyof typeof WORK_LINES
type Topic = 'calendar' | 'weather' | 'work' | 'break' | 'greeting' | 'pet'
type Thought = { topic: Topic; fact?: string; lines: readonly string[] }
const TIME_LINES = {
  早上: ['早呀，我把靠窗的位置留给你了。', '早！今天适合慢一点开场。', '我醒啦。你想先从哪件小事开始？'],
  白天: ['嗨，路过打个招呼。', '你忙你的，我在这儿待一小会儿。', '这会儿见到你，也算是今天的小好事。'],
  傍晚: ['傍晚好，我来陪你等天慢慢暗下来。', '我准备把今天折个小角做书签。', '今天还剩一小截，我来坐一会儿。'],
  深夜: ['夜这么静，我就小小声说句嗨。', '我给夜里留了一盏小灯。', '如果你准备收尾，留个记号明天继续也好。'],
} as const

const FESTIVALS: Record<string, { name: string; line: string }> = {
  '1-1': { name: '元旦', line: '新年好！今天给自己一个轻一点的开头吧。' },
  '5-1': { name: '劳动节', line: '劳动节快乐！今天想忙一点，还是想闲一点？' },
  '10-1': { name: '国庆节', line: '国庆节快乐！有空的话，一起到院子里坐坐。' },
  '12-25': { name: '圣诞节', line: '圣诞快乐！我在小院里给你留一盏灯。' },
}

const LUNAR_FESTIVALS: typeof FESTIVALS = {
  '1-1': { name: '春节', line: '春节快乐！新的一年，我还在这儿陪你。' },
  '1-15': { name: '元宵节', line: '元宵快乐！今晚可以一起看看月亮。' },
  '5-5': { name: '端午节', line: '端午安康！你喜欢甜粽还是咸粽？' },
  '8-15': { name: '中秋节', line: '中秋快乐！今晚要不要在院子里赏月？' },
}
const lunarCalendar = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric', timeZone: 'Asia/Shanghai' })
function lunarFestival(day: Date) {
  const parts = lunarCalendar.formatToParts(day)
  return LUNAR_FESTIVALS[`${parts.find(({ type }) => type === 'month')?.value}-${parts.find(({ type }) => type === 'day')?.value}`]
}

export function careThoughts(now: number, elapsed: number, category?: WorkCategory, state?: WeatherState, place?: Place | null) {
  const date = new Date(now)
  const hour = date.getHours()
  const time = hour < 5 || hour >= 23 ? '深夜' : hour < 11 ? '早上' : hour < 18 ? '白天' : '傍晚'
  const thoughts: Thought[] = []
  const festival = lunarFestival(date) ?? FESTIVALS[`${date.getMonth() + 1}-${date.getDate()}`]
  const term = solarTermStage(date)
  if (festival || term.firstDay) {
    const calendar = festival ?? { name: term.name, line: `今天是${term.name}。要不要停一小会儿，看看窗外现在是什么颜色？` }
    thoughts.push({ topic: 'calendar', fact: `日历提示：${calendar.name}。`, lines: [calendar.line] })
  }
  const snapshot = state?.snapshot
  if (snapshot && state.status === 'ready' && place && snapshot.place.latitude === place.latitude && snapshot.place.longitude === place.longitude &&
    snapshot.fetchedAt <= now && now - snapshot.fetchedAt <= 90 * 60_000 && Number.isFinite(snapshot.temperature)) {
    const temp = Math.round(snapshot.temperature)
    if (temp >= 29 || temp <= 8) {
      const lines = temp >= 29
        ? [`外面大约 ${temp} 度，我把背阴的那块留给你。`, `选的城市现在大约 ${temp} 度。手边有水的话，顺手喝一口？`]
        : [`选的城市现在大约 ${temp} 度。如果等会儿出门，可以多带一件。`, `外面大约 ${temp} 度，我先替你把靠窗的座捂暖一点。`]
      thoughts.push({ topic: 'weather', fact: `所选城市的最新气温约 ${temp}℃，不是室内温度。`, lines })
    }
  }
  if (category) thoughts.push({ topic: 'work', fact: `此刻前台大致为${category}；不知道用户在做哪件事。`, lines: WORK_LINES[category] })
  if (elapsed >= 35) thoughts.push({ topic: 'break', lines: ['如果这一段告一段落，要不要看一眼远处？', '我刚伸了个懒腰。你要是也想伸一个，我等你。', '这一页还没翻完也不要紧，可以先把肩膀放下来。'] })
  thoughts.push({ topic: 'greeting', lines: TIME_LINES[time] }, { topic: 'pet', lines: [
    '刚才有片云长得像我的脑袋。我认真看了两眼。',
    '我给自己安排了一个小任务：坐在这里陪你。',
    '要是给今天选个颜色，你会选哪个？',
    '我本来想走一圈，走到一半决定原地发呆。',
    '猜猜我刚刚藏起来的是什么？是一分钟的空闲。',
    '报告，我还在。你完全不用回我。',
    '如果你也在发呆，那我们就算一起发呆了。',
  ] })
  return { time, thoughts }
}
