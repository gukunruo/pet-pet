export const PET_NEWS_GROUPS = [
  { id: 'ai', label: 'AI 与科技' },
  { id: 'world', label: '国际与公共议题' },
  { id: 'entertainment', label: '影视与流行文化' },
] as const

export type PetNewsFeedGroup = (typeof PET_NEWS_GROUPS)[number]['id']

export const PET_NEWS_TAGS = [
  { id: 'models', group: 'ai', label: '大模型发布', terms: ['model', 'models', 'GPT', 'Gemini', 'Claude', 'Grok', 'DeepSeek', 'Qwen', 'Llama', '模型'] },
  { id: 'research', group: 'ai', label: 'AI 研究', terms: ['research', 'paper', 'benchmark', 'study', 'dataset', 'science', 'evaluation', 'arXiv'] },
  { id: 'agents', group: 'ai', label: 'Agent 与工具', terms: ['agent', 'agents', 'automation', 'coding', 'developer tools', 'Claude Code', 'Copilot', 'Codex', 'MCP', 'terminal', 'workflow'] },
  { id: 'ai-industry', group: 'ai', label: 'AI 产业', terms: ['industry', 'enterprise', 'funding', 'acquisition', 'chip', 'chips', 'GPU', 'Nvidia', 'investment', 'data center', 'data centre'] },
  { id: 'ai-governance', group: 'ai', label: 'AI 安全与监管', terms: ['regulation', 'safety', 'security', 'privacy', 'governance', 'copyright', 'legislation', 'lawsuit'] },
  { id: 'diplomacy', group: 'world', label: '国际外交', terms: ['外交', '安理会', '大会', '峰会', '谈判', '使节', '制裁', '决议', '国际关系'] },
  { id: 'humanitarian', group: 'world', label: '人道与冲突', terms: ['人道', '难民', '停火', '冲突', '援助', '流离失所', '维和', '饥荒', '战争'] },
  { id: 'climate', group: 'world', label: '气候与环境', terms: ['气候', '环境', '海洋', '碳排放', '能源转型', '高温', '生物多样性'] },
  { id: 'health', group: 'world', label: '全球健康', terms: ['卫生', '疫苗', '医疗', '疫情', '世卫', '疾控', '健康', '疾病'] },
  { id: 'film', group: 'entertainment', label: '电影与票房', terms: ['film', 'films', 'movie', 'movies', 'box office', 'theatrical', 'cinema', 'trailer'] },
  { id: 'tv', group: 'entertainment', label: '剧集与流媒体', terms: ['TV', 'series', 'streaming', 'Netflix', 'HBO', 'Hulu', 'Disney+', 'episode'] },
  { id: 'awards', group: 'entertainment', label: '奖项与影展', terms: ['awards', 'Oscars', 'Emmys', 'Golden Globes', 'film festival', 'Cannes', 'Sundance', 'BAFTA'] },
  { id: 'people', group: 'entertainment', label: '人物与流行文化', terms: ['interview', 'actor', 'actress', 'singer', 'director', 'performer', 'music', 'concert', 'album', 'cast'] },
] as const satisfies readonly { id: string; group: PetNewsFeedGroup; label: string; terms: readonly string[] }[]

export type PetNewsTag = (typeof PET_NEWS_TAGS)[number]['id']
export type PetNewsFormat = 'text' | 'report'
export const MAX_CUSTOM_NEWS_TAGS = 12
export const MAX_NEWS_TAG_LENGTH = 24

export interface PetCompanionPreferences {
  enabled: boolean
  intensity: PetCompanionIntensity
  care: boolean
  workContext: boolean
  useModel: boolean
  newsTags: PetNewsTag[]
  newsKeywords: string[]
  newsFormat: PetNewsFormat
}

export type PetCompanionIntensity = 'light' | 'balanced' | 'lively'

export const PET_COMPANION_LEVELS = {
  light: { label: '轻声', minutes: 8, gap: 25, jitter: 15, limit: 9 },
  balanced: { label: '适中', minutes: 3, gap: 10, jitter: 8, limit: 24 },
  lively: { label: '活泼', minutes: 1, gap: 4, jitter: 5, limit: 48 },
} as const

export const DEFAULT_PET_COMPANION: PetCompanionPreferences = {
  enabled: true, intensity: 'balanced', care: true, workContext: false, useModel: false,
  newsTags: [], newsKeywords: [], newsFormat: 'text',
}

export const newsTagKey = (value: string): string => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()

export function normalizeNewsKeyword(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 96) return undefined
  const label = value.normalize('NFKC').trim().replace(/ +/g, ' ')
  const count = Array.from(label).length
  if (count < 2 || count > MAX_NEWS_TAG_LENGTH || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._+#&/-]*$/u.test(label)) return undefined
  return label
}

export function sanitizePetCompanion(value: unknown, current = DEFAULT_PET_COMPANION): PetCompanionPreferences {
  if (!value || typeof value !== 'object') return current
  const patch = value as Record<string, unknown>
  const bool = (key: 'enabled' | 'care' | 'workContext' | 'useModel'): boolean =>
    typeof patch[key] === 'boolean' ? patch[key] : current[key]
  const tags = patch.newsTags
  const legacy = patch.topics
  let newsKeywords = current.newsKeywords
  if (Array.isArray(patch.newsKeywords)) {
    const seen = new Set<string>(PET_NEWS_TAGS.map(({ label }) => newsTagKey(label)))
    newsKeywords = []
    for (const item of patch.newsKeywords.slice(0, 72)) {
      const keyword = normalizeNewsKeyword(item)
      if (!keyword || seen.has(newsTagKey(keyword))) continue
      seen.add(newsTagKey(keyword))
      newsKeywords.push(keyword)
      if (newsKeywords.length >= MAX_CUSTOM_NEWS_TAGS) break
    }
  }
  return {
    enabled: bool('enabled'),
    intensity: patch.intensity === 'light' || patch.intensity === 'balanced' || patch.intensity === 'lively' ? patch.intensity : current.intensity,
    care: bool('care'),
    workContext: bool('workContext'),
    useModel: bool('useModel'),
    // 旧标签只迁入原来订阅的来源范围；显式新标签（包括空数组）优先。
    newsTags: Array.isArray(tags) ? PET_NEWS_TAGS.filter(({ id }) => tags.includes(id)).map(({ id }) => id)
      : Array.isArray(legacy) ? PET_NEWS_TAGS.filter(({ group }) => legacy.includes(group)).map(({ id }) => id) : current.newsTags,
    newsKeywords,
    newsFormat: patch.newsFormat === 'text' || patch.newsFormat === 'report' ? patch.newsFormat : current.newsFormat,
  }
}

export interface PetNewsArticle {
  topic: PetNewsFeedGroup
  source: string
  title: string
  summary?: string
  url: string
  publishedAt: number
}

export type PetNewsSubscription = { kind: 'preset'; id: PetNewsTag } | { kind: 'keyword'; keyword: string }

export interface PetNewsEdition {
  subscription: PetNewsSubscription
  label: string
  format: PetNewsFormat
  createdAt: number
  articles: PetNewsArticle[]
}

export const PET_NEWS_EDITION_SOURCE = 'mellow:pet:news-edition-source'

export interface PetNewsReportApi {
  getInbox(): Promise<PetNewsEnvelope[]>
  onInbox(listener: (entries: PetNewsEnvelope[]) => void): () => void
  markRead(id: number): Promise<void>
  openSource(id: number, index: number): Promise<boolean>
}

export type PetCompanionLine =
  | { kind: 'care'; text: string }
  | { kind: 'news'; text: string; edition: PetNewsEdition }

export function petCompanionLineAllowed(line: PetCompanionLine, prefs: PetCompanionPreferences): boolean {
  if (!prefs.enabled) return false
  if (line.kind === 'care') return prefs.care
  const { subscription, format } = line.edition
  return (format !== 'report' || prefs.newsFormat === 'report') && (subscription.kind === 'preset'
    ? prefs.newsTags.includes(subscription.id)
    : prefs.newsKeywords.some((term) => newsTagKey(term) === newsTagKey(subscription.keyword)))
}

export const PET_NEWS_OPEN = 'mellow:pet:news-open'
export const PET_NEWS_UNREAD_GET = 'mellow:pet:news-unread'
export const PET_NEWS_UNREAD_CHANGED = 'mellow:pet:news-unread-changed'
export const PET_NEWS_INBOX_GET = 'mellow:pet:news-inbox'
export const PET_NEWS_INBOX_CHANGED = 'mellow:pet:news-inbox-changed'
export const PET_NEWS_INBOX_READ = 'mellow:pet:news-inbox-read'

export interface PetNewsEnvelope {
  edition: PetNewsEdition
  unread: boolean
}

export const PET_COMPANION_YARD_READY = 'mellow:pet:companion-yard-ready'
