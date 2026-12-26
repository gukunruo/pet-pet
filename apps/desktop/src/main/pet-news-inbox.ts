import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PET_NEWS_GROUPS, PET_NEWS_TAGS, normalizeNewsKeyword, type PetNewsArticle, type PetNewsEnvelope, type PetNewsEdition } from '../shared/pet-companion'
import { petNewsExternalUrl } from './pet-news'

const WEEK = 7 * 86_400_000
const MAX_EDITIONS = 7

function validArticle(value: unknown, editionAt: number): value is PetNewsArticle {
  if (!value || typeof value !== 'object') return false
  const { topic, source, title, summary, url, publishedAt } = value as Partial<PetNewsArticle>
  return typeof title === 'string' && title.trim().length > 0 && title.length <= 600 &&
    typeof url === 'string' && url.length <= 2048 && typeof source === 'string' &&
    (summary === undefined || (typeof summary === 'string' && summary.length <= 1500)) &&
    typeof publishedAt === 'number' && Number.isFinite(publishedAt) && publishedAt > editionAt - WEEK && publishedAt <= editionAt + 300_000 &&
    PET_NEWS_GROUPS.some(({ id }) => id === topic) && petNewsExternalUrl(value as PetNewsArticle) !== null
}

export function cleanNewsInbox(input: unknown, now: number): PetNewsEnvelope[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<number>()
  return input.slice(0, MAX_EDITIONS + 1).flatMap((entry): PetNewsEnvelope[] => {
    const edition: PetNewsEdition | undefined = entry?.edition
    if (!edition || !Number.isSafeInteger(edition.createdAt) || edition.createdAt <= now - WEEK ||
      edition.createdAt > now + 60_000 || seen.has(edition.createdAt) || typeof entry.unread !== 'boolean' ||
      !Array.isArray(edition.articles) || edition.articles.length < 1 || edition.articles.length > 3 ||
      !edition.articles.every((article) => validArticle(article, edition.createdAt))) return []
    const subscription = edition.subscription
    const label = subscription?.kind === 'preset' ? PET_NEWS_TAGS.find(({ id }) => id === subscription.id)?.label
      : subscription?.kind === 'keyword' ? normalizeNewsKeyword(subscription.keyword) : undefined
    if (!label || (edition.format !== 'report' && edition.format !== 'text')) return []
    seen.add(edition.createdAt)
    return [{ edition: { ...edition, label }, unread: entry.unread }]
  }).sort((a, b) => b.edition.createdAt - a.edition.createdAt).slice(0, MAX_EDITIONS)
}

export function createPetNewsInbox(dir: string, changed: () => void, now = Date.now) {
  const path = join(dir, 'pet-news-inbox.json')
  let entries: PetNewsEnvelope[] = []
  try { entries = cleanNewsInbox(JSON.parse(readFileSync(path, 'utf8')), now()) } catch { /* 首次使用或本地文件损坏。 */ }
  const get = (): PetNewsEnvelope[] => cleanNewsInbox(entries, now())
  const save = (): void => {
    // 只存公开资讯与已读状态，不存前台活动、问候或聊天内容。
    const temp = path + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify(entries), { mode: 0o600, flag: 'wx' })
      renameSync(temp, path)
    } catch {
      try { unlinkSync(temp) } catch { /* 未创建临时文件，本次仍可在内存中阅读。 */ }
    }
    changed()
  }
  return {
    get,
    unread: () => get().filter(({ unread }) => unread).length,
    add(edition: PetNewsEdition) {
      const next = get()
      if (next.some((entry) => entry.edition.createdAt === edition.createdAt)) return false
      entries = cleanNewsInbox([{ edition, unread: true }, ...next], now())
      if (!entries.some((entry) => entry.edition.createdAt === edition.createdAt)) return false
      save()
      return true
    },
    markRead(id: unknown) {
      const next = get()
      const match = next.find(({ edition, unread }) => unread && edition.createdAt === id)
      if (!match) return
      match.unread = false
      entries = next
      save()
    },
    source(id: unknown, index: unknown) {
      if (typeof index !== 'number' || !Number.isSafeInteger(index)) return null
      const article = get().find(({ edition }) => edition.createdAt === id)?.edition.articles[index]
      return article ? petNewsExternalUrl(article) : null
    },
  }
}
