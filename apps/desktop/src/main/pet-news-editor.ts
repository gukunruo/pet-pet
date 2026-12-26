import { PET_NEWS_GROUPS, PET_NEWS_TAGS, newsTagKey, type PetCompanionPreferences, type PetNewsArticle, type PetNewsFeedGroup, type PetNewsSubscription } from '../shared/pet-companion'
import { petNewsExternalUrl, recentPetNews } from './pet-news'

export interface NewsDesk {
  subscription: PetNewsSubscription
  label: string
  groups: readonly PetNewsFeedGroup[]
  terms: readonly string[]
}

export const subscriptionKey = (subscription: PetNewsSubscription): string => subscription.kind === 'preset'
  ? `preset:${subscription.id}` : `keyword:${newsTagKey(subscription.keyword)}`

export function newsDesks(prefs: PetCompanionPreferences): NewsDesk[] {
  return [
    ...PET_NEWS_TAGS.filter((tag) => prefs.newsTags.includes(tag.id)).map(({ id, label, group, terms }): NewsDesk => ({
      subscription: { kind: 'preset', id }, label, groups: [group], terms,
    })),
    ...prefs.newsKeywords.map((keyword): NewsDesk => ({
      subscription: { kind: 'keyword', keyword }, label: keyword, groups: PET_NEWS_GROUPS.map(({ id }) => id), terms: [keyword],
    })),
  ]
}

const AGENT_SUMMARY_TERMS = ['Claude Code', 'Codex', 'Copilot', 'MCP', 'developer tools', 'AI coding'] as const
const RELEASE_TERMS = ['introducing', 'introduces', 'launch', 'launches', 'releasing', 'releases', 'released', 'announces', 'announcing', 'new model', 'new AI model', 'now available', '开源', '发布', '上线'] as const

const asciiWord = (value: string): boolean => /[a-z0-9]/.test(value)

export function matchesNewsTerm(haystack: string, needle: string): boolean {
  const text = newsTagKey(haystack).replace(/[‐‑–—]/g, '-')
  const term = newsTagKey(needle).replace(/[‐‑–—]/g, '-')
  if (!term) return false
  // 英文产品名必须有词界（AI 不匹配 said），中文则按连续关键词命中。
  for (let start = text.indexOf(term); start !== -1; start = text.indexOf(term, start + 1)) {
    if (asciiWord(term[0]!) && asciiWord(text[start - 1] ?? '')) continue
    if (asciiWord(term.at(-1)!) && asciiWord(text[start + term.length] ?? '')) continue
    return true
  }
  return false
}

export const newsHeadlineKey = (title: string): string => newsTagKey(title).replace(/[^\p{L}\p{N}]/gu, '')

function headlineWords(title: string): Set<string> {
  const words: string[] = newsTagKey(title).match(/[a-z0-9]+|\p{Script=Han}+/gu) ?? []
  return new Set(words.flatMap((word) => {
    if (/^\p{Script=Han}+$/u.test(word)) {
      const chars = Array.from(word)
      return chars.slice(2).map((last, index) => chars[index]! + chars[index + 1]! + last)
    }
    return word.length >= 3 && !['the', 'for', 'with', 'and', 'from', 'that', 'this'].includes(word) ? [word] : []
  }))
}

function repetitive(a: PetNewsArticle, b: PetNewsArticle): boolean {
  if (a.url === b.url || newsHeadlineKey(a.title) === newsHeadlineKey(b.title) ||
    (a.summary && b.summary && newsHeadlineKey(a.summary) === newsHeadlineKey(b.summary))) return true
  const left = headlineWords(a.title)
  const right = headlineWords(b.title)
  const common = [...left].filter((word) => right.has(word)).length
  return common >= 4 && common / Math.max(left.size, right.size) >= 0.75
}

export function selectNewsArticles(desk: NewsDesk, articles: PetNewsArticle[], now: number): PetNewsArticle[] {
  const ranked = articles.flatMap((item) => {
    if (!desk.groups.includes(item.topic) || !recentPetNews(item, now) || !petNewsExternalUrl(item)) return []
    // 不把未经证实的消息当成进展；保守跳过标题明确标注的传闻和软文。
    if (['rumor', 'rumors', 'rumour', 'rumours', 'sponsored', 'advertorial', '网传', '未经证实', '传闻', '广告'].some((term) => matchesNewsTerm(item.title, term))) return []
    if (desk.subscription.kind === 'preset' && desk.subscription.id === 'models' &&
      !RELEASE_TERMS.some((term) => matchesNewsTerm(item.title, term) || matchesNewsTerm(item.summary ?? '', term))) return []
    const inTitle = desk.terms.some((term) => matchesNewsTerm(item.title, term))
    // 摘要顺带提到 agent 不等于报道在讲工具。保留明确的产品及开发场景。
    const summaryTerms = desk.subscription.kind === 'preset' && desk.subscription.id === 'agents' ? AGENT_SUMMARY_TERMS : desk.terms
    const inSummary = summaryTerms.some((term) => matchesNewsTerm(item.summary ?? '', term))
    return inTitle || inSummary ? [{ item, score: inTitle ? 2 : 1 }] : []
  }).sort((a, b) => b.score - a.score || b.item.publishedAt - a.item.publishedAt)
  const unique: PetNewsArticle[] = []
  for (const { item } of ranked) if (!unique.some((other) => repetitive(item, other))) unique.push(item)
  return unique
}

export function briefNewsArticles(articles: PetNewsArticle[]): PetNewsArticle[] {
  // 报告至少有两条不同报道，且每条都需要有实质的来源摘录；尽量纳入不同媒体。
  const summarized = articles.filter(({ summary }) => summary)
  const first = summarized[0]
  if (!first) return []
  const rest = summarized.slice(1).sort((a, b) => Number(a.source === first.source) - Number(b.source === first.source))
  return [first, ...rest].slice(0, 3)
}
