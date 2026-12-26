import { DOMParser } from '@xmldom/xmldom'
import type { PetNewsArticle, PetNewsFeedGroup } from '../shared/pet-companion'

interface Feed {
  topic: PetNewsFeedGroup
  source: string
  url: string
  host: string
  path: RegExp
}

export const PET_NEWS_FEEDS: readonly Feed[] = [
  { topic: 'ai', source: 'OpenAI', url: 'https://openai.com/news/rss.xml', host: 'openai.com', path: /^\/index\/[\w-]+\/?$/ },
  { topic: 'ai', source: 'Google DeepMind', url: 'https://deepmind.google/blog/rss.xml', host: 'deepmind.google', path: /^\/blog\/[\w-]+\/?$/ },
  { topic: 'ai', source: 'Ars Technica', url: 'https://arstechnica.com/ai/feed/', host: 'arstechnica.com', path: /^\/ai\/\d{4}\/\d{2}\/[\w-]+\/?$/ },
  { topic: 'world', source: '联合国新闻', url: 'https://news.un.org/feed/subscribe/zh/news/all/rss.xml', host: 'news.un.org', path: /^\/(?:feed\/view\/)?zh\/story\/\d{4}\/\d{2}\/\d+\/?$/ },
  { topic: 'entertainment', source: 'Variety', url: 'https://variety.com/feed/', host: 'variety.com', path: /^\/\d{4}\/[\w-]+\/[\w-]+\/[\w-]+-\d+\/?$/ },
]

const MAX_BYTES = 1_500_000
export const NEWS_MAX_AGE_MS = 72 * 60 * 60_000
const CACHE_MS = 30 * 60_000

function articleUrl(raw: string, feed: Feed): string | null {
  if (raw.length > 1000) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.hostname !== feed.host || url.port || url.username || url.password || !feed.path.test(url.pathname)) return null
    // 删除来源附带的查询参数和锚点；同一链接只算一条。
    url.search = ''
    url.hash = ''
    url.pathname = url.pathname.replace(/\/$/, '')
    return url.href
  } catch {
    return null
  }
}

export function petNewsExternalUrl(article: PetNewsArticle): string | null {
  const feed = PET_NEWS_FEEDS.find((item) => item.source === article.source && item.topic === article.topic)
  return feed ? articleUrl(article.url, feed) : null
}

export function recentPetNews(article: PetNewsArticle, now: number): boolean {
  const age = now - article.publishedAt
  return age >= -5 * 60_000 && age <= NEWS_MAX_AGE_MS
}

function feedSummary(raw: string, title: string): string | undefined {
  // 摘录只用纯文本，删除 HTML、图片、脚本和链接标记；不执行也不加载其中的资源。
  const clean = raw.slice(0, 4000)
    .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:nbsp|#160);/gi, ' ').replace(/&amp;/gi, '&').replace(/&(?:apos|#39);/gi, "'").replace(/&quot;/gi, '"')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim()
  if (clean.length < 20 || clean === title || /[<>]/.test(clean)) return undefined
  const chars = Array.from(clean)
  return chars.length <= 280 ? clean : chars.slice(0, 279).join('').trimEnd() + '…'
}

export function parsePetNews(xml: string, feed: Feed, now: number): PetNewsArticle[] {
  // 订阅源只用 RSS 2.0；拒绝 DTD/实体声明。内容仅作为纯文本，绝不送入模型。
  if (!xml || xml.length > MAX_BYTES || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) return []
  let malformed = false
  try {
    const doc = new DOMParser({ errorHandler: () => { malformed = true } }).parseFromString(xml, 'application/xml')
    if (malformed || doc.documentElement?.tagName !== 'rss') return []
    const items = doc.documentElement.getElementsByTagName('item')
    const articles: PetNewsArticle[] = []
    for (let i = 0; i < Math.min(items.length, 36); i += 1) {
      const item = items.item(i)
      const field = (name: string): string => item?.getElementsByTagName(name).item(0)?.textContent?.trim() ?? ''
      const rawTitle = field('title')
      const title = rawTitle.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim()
      const url = articleUrl(field('link'), feed)
      const summary = feedSummary(field('description'), title)
      const article = { title, ...(summary ? { summary } : {}), url: url ?? '', publishedAt: Date.parse(field('pubDate')), topic: feed.topic, source: feed.source }
      if (url && title && title.length <= 300 && !/[<>]/.test(title) && recentPetNews(article, now)) articles.push(article)
    }
    return articles.sort((a, b) => b.publishedAt - a.publishedAt)
  } catch {
    return []
  }
}

async function loadFeed(feed: Feed, now: number, request: typeof fetch): Promise<PetNewsArticle[]> {
  try {
    const response = await request(feed.url, {
      redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(6500),
      headers: { accept: 'application/rss+xml, application/xml, text/xml' },
    })
    if (!response.ok || !response.body || !/(?:xml|rss)/i.test(response.headers.get('content-type') ?? '')) {
      await response.body?.cancel()
      return []
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let bytes = 0
    let xml = ''
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        bytes += chunk.value.byteLength
        if (bytes > MAX_BYTES) return []
        xml += decoder.decode(chunk.value, { stream: true })
      }
      return parsePetNews(xml + decoder.decode(), feed, now)
    } finally {
      await reader.cancel().catch(() => undefined)
      reader.releaseLock()
    }
  } catch {
    return []
  }
}

export function createPetNewsReader(request: typeof fetch = fetch) {
  const cache = new Map<Feed, { expires: number; articles: PetNewsArticle[] }>()
  return async (topic: PetNewsFeedGroup, now: number): Promise<PetNewsArticle[]> => {
    const feeds = PET_NEWS_FEEDS.filter((feed) => feed.topic === topic)
    const lists = await Promise.all(feeds.map(async (feed) => {
      const cached = cache.get(feed)
      if (cached && cached.expires > now) return cached.articles
      const articles = await loadFeed(feed, now, request)
      cache.set(feed, { expires: now + CACHE_MS, articles })
      return articles
    }))
    return lists.flat().filter((article) => recentPetNews(article, now)).sort((a, b) => b.publishedAt - a.publishedAt)
  }
}
