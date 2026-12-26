import { createHash } from 'node:crypto'
import { PET_COMPANION_LEVELS, type PetCompanionLine, type PetNewsArticle, type PetNewsFeedGroup } from '../shared/pet-companion'
import { briefNewsArticles, newsDesks, newsHeadlineKey, selectNewsArticles, subscriptionKey } from './pet-news-editor'
import { careThoughts, type WorkCategory } from './pet-companion-care'
export type { WorkCategory } from './pet-companion-care'
import type { Settings, WeatherState } from '../shared/types'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const MAX_SAMPLE_GAP = 90_000

interface Delivery {
  at: number
  topic?: string
  articles?: string[]
  headlines?: string[]
}

export function readCompanionHistory(value: unknown, now: number): Delivery[] {
  if (!Array.isArray(value)) return []
  const hash = (item: unknown): item is string => typeof item === 'string' && /^[a-f0-9]{24}$/.test(item)
  const hashes = (items: unknown): string[] => Array.isArray(items) ? items.slice(0, 3).filter(hash) : []
  return value.slice(-220).flatMap((entry): Delivery[] => {
    if (!entry || typeof entry.at !== 'number' || !Number.isFinite(entry.at) || entry.at <= now - 4 * DAY || entry.at > now + MINUTE) return []
    const { at, topic } = entry
    const articles = hashes(entry.articles)
    if (articles.length && hash(topic)) return [{ at, topic, articles, headlines: hashes(entry.headlines) }]
    // 旧历史仍参与节流与原文去重；不会把旧栏目当作新标签。
    if ((topic === 'ai' || topic === 'world' || topic === 'entertainment') && hash(entry.article)) {
      return [{ at, topic: digest(topic), articles: [entry.article] }]
    }
    return [{ at }]
  }).sort((a, b) => a.at - b.at)
}

const angles = ['用自己的小动作引出一句话', '给一个可选的小停顿', '说一句轻巧的玩笑', '表达陪伴，不给建议', '留一个好回答的小问题']
const digest = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 24)

interface Dependencies {
  now(): number
  settings(): Settings
  available(): boolean
  careSurface?(): boolean
  weather?(): WeatherState
  category(): Promise<WorkCategory | undefined>
  writeLine(settings: Settings, facts: string): Promise<string | undefined>
  news(topic: PetNewsFeedGroup, now: number): Promise<PetNewsArticle[]>
  deliver(line: PetCompanionLine): void
  save(history: Delivery[]): void
  random?: () => number
}

export function createPetCompanionScheduler(deps: Dependencies, initialHistory: unknown = []) {
  let history = readCompanionHistory(initialHistory, deps.now())
  let activity: { start: number; last: number } | undefined
  let revision = 0
  let careRevision = 0
  let busyCare = false
  let busyNews = false
  let careActivity: number | undefined
  let careDelayFraction = -1
  let lastCalendarDay: string | undefined
  let newsAttemptAt = -Infinity
  const recentLines: string[] = []
  let promptLineCount = 0
  const recentTopics: string[] = []
  const random = deps.random ?? Math.random
  const resetCare = (): void => { careActivity = undefined; careRevision += 1 }
  const reset = (): void => {
    activity = undefined
    resetCare()
    revision += 1
  }
  const resetPreferences = (): void => {
    reset()
    // 改模型、城市或前台授权后，不把之前情境生成的台词带进新请求。
    promptLineCount = 0
  }
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!
  const lineKey = (line: string): string => line.replace(/[\p{P}\p{Z}\s]/gu, '')
  const eligible = (): boolean => {
    const { petCompanion, petDoNotDisturb } = deps.settings()
    return petCompanion.enabled && !petDoNotDisturb && (petCompanion.care || petCompanion.newsTags.length > 0 || petCompanion.newsKeywords.length > 0) && deps.available()
  }
  const commit = (line: PetCompanionLine, valid: () => boolean): void => {
    if (!valid()) return
    const at = deps.now()
    history = readCompanionHistory(history, at)
    if (line.kind === 'news') {
      const { edition } = line
      history.push({ at, topic: digest(subscriptionKey(edition.subscription)),
        articles: edition.articles.map(({ url }) => digest(url)),
        headlines: edition.articles.map(({ title }) => digest(newsHeadlineKey(title))),
      })
    } else {
      history.push({ at })
      recentLines.unshift(line.text)
      recentLines.length = Math.min(8, recentLines.length)
      promptLineCount = Math.min(4, promptLineCount + 1)
      careDelayFraction = random()
    }
    // 只保留限频时间和去重哈希，不落盘应用、工作状态、标题或台词。
    deps.save(history)
    deps.deliver(line)
  }

  async function gatherNews(now: number, prefs: Settings['petCompanion'], valid: () => boolean): Promise<void> {
    const desks = newsDesks(prefs)
    const lastTopic = [...history].reverse().find((entry) => entry.topic)?.topic
    const index = (desks.findIndex(({ subscription }) => digest(subscriptionKey(subscription)) === lastTopic) + 1) % desks.length
    const ordered = [...desks.slice(index), ...desks.slice(0, index)]
    const seenArticles = new Set(history.flatMap((entry) => entry.articles ?? []))
    const seenHeadlines = new Set(history.flatMap((entry) => entry.headlines ?? []))
    const pool = new Map<PetNewsFeedGroup, Promise<PetNewsArticle[]>>()
    let fallbackNews: PetCompanionLine | undefined
    for (const desk of ordered) {
      if (!valid()) return
      const lists = await Promise.all(desk.groups.map((group) => {
        let pending = pool.get(group)
        if (!pending) {
          pending = deps.news(group, now).catch(() => [])
          pool.set(group, pending)
        }
        return pending
      }))
      if (!valid()) return
      const candidates = selectNewsArticles(desk, lists.flat().filter(({ url, title }) =>
        !seenArticles.has(digest(url)) && !seenHeadlines.has(digest(newsHeadlineKey(title)))), deps.now())
      const article = candidates[0]
      if (!article) continue
      const chars = Array.from(article.title)
      const headline = chars.length > 53 ? chars.slice(0, 52).join('').trimEnd() + '…' : article.title
      const { subscription, label } = desk
      fallbackNews ??= { kind: 'news', text: `${article.source} · ${headline}`,
        edition: { subscription, label, format: 'text', createdAt: deps.now(), articles: [article] } }
      if (prefs.newsFormat === 'text') break
      const articles = briefNewsArticles(candidates)
      if (articles.length >= 2) {
        commit({ kind: 'news', text: `资讯简报 · ${label}｜${articles.length} 条更新`,
          edition: { subscription, label, format: 'report', createdAt: deps.now(), articles } }, valid)
        return
      }
    }
    if (fallbackNews) commit(fallbackNews, valid)
  }

  async function writeCare(now: number, elapsed: number, prefs: Settings['petCompanion'], valid: () => boolean): Promise<void> {
    const category = prefs.workContext ? await deps.category().catch(() => undefined) : undefined
    if (!valid()) return
    const settings = deps.settings()
    const { time, thoughts } = careThoughts(now, elapsed, category, deps.weather?.(), settings.place)
    const recentKeys = recentLines.map(lineKey)
    const options = thoughts.filter(({ topic }) => topic !== 'calendar' || lastCalendarDay !== localDay(now)).map((item) => ({ ...item, lines: item.lines.filter((line) => !recentKeys.includes(lineKey(line))) }))
      .filter(({ lines }) => lines.length)
    const fresh = options.filter(({ topic }) => !recentTopics.slice(0, 2).includes(topic))
    const calendar = fresh.find(({ topic }) => topic === 'calendar' && lastCalendarDay !== localDay(now))
    const choice = calendar ?? pick(fresh.length ? fresh : options.length ? options : thoughts)
    const fallback = pick(choice.lines)
    let line: string | undefined
    // 只给部分随口搭话走模型，避免高档下每次都请求。
    if (prefs.useModel && random() < 0.55) {
      const variant = pick(angles)
      const roundedMinutes = Math.min(120, Math.floor(elapsed / 5) * 5)
      const recent = promptLineCount ? `以下是你最近说过的话，仅用于避免重复：${JSON.stringify(recentLines.slice(0, promptLineCount))}。` : ''
      const facts = `本机时段：${time}。电脑持续活跃约 ${roundedMinutes < 5 ? '不到 5' : roundedMinutes} 分钟（不等于在工作）。${choice.fact ?? ''}这次的主题参考：${fallback}。角度：${variant}。不要提应用名、编新闻、断言用户行为或重复这几句话。${recent}`
      line = await deps.writeLine(settings, facts).catch(() => undefined)
    }
    if (!valid()) return
    const key = line ? lineKey(line) : ''
    // 不只拦标点差异，也拦改写成「同一句加个语气词」。
    const repeats = recentKeys.some((previous) => previous === key ||
      (key.length >= 10 && previous.length >= 10 && (key.includes(previous) || previous.includes(key))))
    if (choice.topic === 'calendar') lastCalendarDay = localDay(now)
    recentTopics.unshift(choice.topic)
    recentTopics.length = Math.min(3, recentTopics.length)
    commit({ kind: 'care', text: line && key && !repeats ? line : fallback }, valid)
  }

  const localDay = (at: number): string => new Date(at).toDateString()
  return {
    reset,
    resetCare,
    resetPreferences,
    async sample(): Promise<void> {
      if (!eligible()) {
        if (activity || busyNews || busyCare) reset()
        return
      }
      const now = deps.now()
      if (!activity || now <= activity.last || now - activity.last > MAX_SAMPLE_GAP) {
        reset()
        activity = { start: now, last: now }
      }
      activity.last = now
      const surface = deps.careSurface?.() ?? true
      if (surface) careActivity ??= now
      else if (careActivity !== undefined) resetCare()
      history = readCompanionHistory(history, now)
      const prefs = deps.settings().petCompanion
      const level = PET_COMPANION_LEVELS[prefs.intensity]
      const care = history.filter((entry) => !entry.topic && entry.at > now - DAY)
      const lastCare = care.at(-1)
      if (careDelayFraction < 0) careDelayFraction = random()
      const elapsed = careActivity === undefined ? 0 : Math.floor((now - careActivity) / MINUTE)
      const gap = level.gap + Math.floor(careDelayFraction * (level.jitter + 1))
      const canCare = surface && prefs.care && !busyCare && elapsed >= level.minutes && care.length < level.limit &&
        (!lastCare || now - lastCare.at >= gap * MINUTE)
      const canNews = !busyNews && (prefs.newsTags.length > 0 || prefs.newsKeywords.length > 0) &&
        now - activity.start >= 5 * MINUTE && now - newsAttemptAt >= 30 * MINUTE &&
        !history.some((entry) => entry.topic && localDay(entry.at) === localDay(now))
      const version = revision
      const valid = (): boolean => version === revision && eligible()
      const pending: Promise<void>[] = []
      if (canNews) {
        busyNews = true
        newsAttemptAt = now
        pending.push(gatherNews(now, prefs, valid).finally(() => { busyNews = false }))
      }
      if (canCare) {
        busyCare = true
        const careVersion = careRevision
        pending.push(writeCare(now, elapsed, prefs, () => valid() && careVersion === careRevision && (deps.careSurface?.() ?? true)).finally(() => { busyCare = false }))
      }
      await Promise.all(pending)
    },
  }
}
