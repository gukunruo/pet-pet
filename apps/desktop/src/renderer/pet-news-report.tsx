import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { PetNewsEnvelope, PetNewsReportApi } from '../shared/pet-companion'
import './styles/tokens.css'
import './styles/pet-news-report.css'

const api = (window as Window & { petNews?: PetNewsReportApi }).petNews
const date = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const label = (entry: PetNewsEnvelope): string => entry.edition.format === 'report' ? '简报' : '快讯'

function NewsReport() {
  const [entries, setEntries] = useState<PetNewsEnvelope[]>()
  const [loadError, setLoadError] = useState(false)
  const [reading, setReading] = useState<number>()
  const [failedSource, setFailedSource] = useState<number>()
  const [failedRead, setFailedRead] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const returnRow = useRef<HTMLButtonElement | null>(null)
  const listHost = useRef<HTMLOListElement>(null)
  const edition = entries?.find(({ edition }) => edition.createdAt === reading)?.edition

  useEffect(() => {
    let active = true
    let updated = false
    const off = api?.onInbox((next) => {
      updated = true
      setEntries(next)
      setLoadError(false)
    })
    void (api?.getInbox() ?? Promise.resolve([])).then((next) => {
      if (active && !updated) setEntries(next)
    }).catch(() => { if (active && !updated) setLoadError(true) })
    return () => { active = false; off?.() }
  }, [])

  useEffect(() => {
    if (!entries) return
    if (edition) {
      heading.current?.focus()
      window.scrollTo(0, 0)
    } else {
      const previous = returnRow.current
      const row = previous && listHost.current?.querySelector<HTMLButtonElement>(`[data-edition="${previous.dataset.edition}"]`)
      ;(row || heading.current)?.focus()
      returnRow.current = null
    }
  }, [edition?.createdAt, entries === undefined])

  const unread = entries?.filter((entry) => entry.unread).length ?? 0
  return (
    <main className="news-report">
      {edition ? <>
        <button type="button" className="news-back" onClick={() => setReading(undefined)}>‹ 返回资讯</button>
        <header>
          <p className="news-report-kicker">{edition.format === 'report' ? '订阅简报' : '订阅快讯'}</p>
          <h1 tabIndex={-1} ref={heading}>{edition.label}</h1>
          <p className="news-report-meta">
            <time dateTime={new Date(edition.createdAt).toISOString()}>{date.format(edition.createdAt)}</time>
            {' · '}{edition.articles.length} 条报道
          </p>
        </header>
        <p className="news-report-intro">按你的订阅整理。标题与摘录来自原始来源，可打开原文查看完整内容。</p>
        {failedRead && <p className="news-report-feedback" role="status">没能同步已读状态，稍后可重新打开这条资讯。</p>}
        <ol className="news-report-list">
          {edition.articles.map((article, index) => (
            <li key={article.url}>
              <article>
                <p className="news-report-meta">
                  {article.source}{' · '}
                  <time dateTime={new Date(article.publishedAt).toISOString()}>{date.format(article.publishedAt)}</time>
                </p>
                <h2>{article.title}</h2>
                {article.summary && <p className="news-report-summary">{article.summary}</p>}
                <button type="button" aria-label={`打开原文：${article.title}`} onClick={async () => {
                  setFailedSource(undefined)
                  try {
                    if (await api?.openSource(edition.createdAt, index)) return
                  } catch { /* 保留内容，也允许再试。 */ }
                  setFailedSource(index)
                }}>打开原文 <span aria-hidden="true">↗</span></button>
                <p className="news-report-feedback" role="status">
                  {failedSource === index ? '未能打开原文，请重试。' : ''}
                </p>
              </article>
            </li>
          ))}
        </ol>
      </> : <>
        <header>
          <p className="news-report-kicker">pet pet · 每日订阅</p>
          <h1 tabIndex={-1} ref={heading}>资讯</h1>
          <p className="news-report-meta" role="status">{unread ? `${unread} 条未读 · ` : ''}最近 7 天</p>
        </header>
        {entries?.length ? (
          <ol className="news-report-list news-inbox-list" ref={listHost}>
            {entries.map((entry) => (
              <li key={entry.edition.createdAt}>
                <button type="button" className="news-inbox-row" data-edition={entry.edition.createdAt} onClick={(event) => {
                  const id = entry.edition.createdAt
                  returnRow.current = event.currentTarget
                  setFailedSource(undefined)
                  setFailedRead(false)
                  setReading(id)
                  if (entry.unread) void api?.markRead(id).catch(() => setFailedRead(true))
                }}>
                  <span className="news-report-meta">
                    {entry.unread && <strong className="news-unread-label">未读 · </strong>}
                    {entry.edition.label} · {label(entry)} · <time dateTime={new Date(entry.edition.createdAt).toISOString()}>{date.format(entry.edition.createdAt)}</time>
                  </span>
                  <strong className="news-inbox-title">{entry.edition.articles[0]?.title}</strong>
                  {entry.edition.articles.length > 1 && <span className="news-report-meta">共 {entry.edition.articles.length} 条报道</span>}
                </button>
              </li>
            ))}
          </ol>
        ) : <p className="news-report-intro" role="status">{loadError ? '暂时无法读取资讯。关闭窗口后可以重试。' : entries === undefined ? '正在读取资讯…' : '这里暂时没有资讯。在「设置 → 资讯订阅」选择标签，有符合订阅的新内容时会出现在这里。'}</p>}
      </>}
    </main>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('找不到资讯根节点')
createRoot(root).render(<NewsReport />)
