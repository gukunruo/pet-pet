// Node 22：node --test tools/test-pet-companion.mjs。模拟时钟、前台类别和接口，不读取真实档案。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../apps/desktop/', import.meta.url))
const build = mkdtempSync(join(tmpdir(), 'pet-companion-test-'))
after(() => rmSync(build, { recursive: true, force: true }))
symlinkSync(join(root, 'node_modules'), join(build, 'node_modules'), 'dir')
execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--target', 'es2022',
  '--module', 'commonjs', '--skipLibCheck', '--resolveJsonModule', '--esModuleInterop', '--outDir', build,
  'src/shared/lunar-javascript.d.ts', 'src/main/pet-companion-scheduler.ts', 'src/main/pet-news-inbox.ts', 'src/main/pet-news.ts', 'src/shared/settings-schema.ts'], { cwd: root, stdio: 'inherit' })
const load = createRequire(join(build, 'test.cjs'))
const { createPetCompanionScheduler, readCompanionHistory } = load('./main/pet-companion-scheduler.js')
const { careThoughts } = load('./main/pet-companion-care.js')
const { createPetNewsInbox, cleanNewsInbox } = load('./main/pet-news-inbox.js')
const { createPetNewsReader, parsePetNews, petNewsExternalUrl, PET_NEWS_FEEDS } = load('./main/pet-news.js')
const { DEFAULT_SETTINGS, mergeSettings } = load('./shared/settings-schema.js')
const { matchesNewsTerm, newsDesks, selectNewsArticles } = load('./main/pet-news-editor.js')
const { DEFAULT_PET_COMPANION, PET_NEWS_TAGS, petCompanionLineAllowed, sanitizePetCompanion } = load('./shared/pet-companion.js')
const minute = 60_000
const ai = PET_NEWS_FEEDS[0]
const world = PET_NEWS_FEEDS.find(feed => feed.topic === 'world')

const articleFor = (topic, now, suffix = 'example-model') => ({
  topic, source: topic === 'ai' ? 'OpenAI' : '联合国新闻', title: topic === 'ai' ? 'Introducing a new GPT model' : '安理会通过新决议', publishedAt: now - 2 * minute,
  url: topic === 'ai' ? 'https://openai.com/index/' + suffix : 'https://news.un.org/feed/view/zh/story/2026/12/1234',
})
function fake({ hour = 10, patch = {}, initial = [], random = () => 0 } = {}) {
  const lines = [], prompts = [], requested = []
  let catReads = 0, persisted = initial
  let settings = mergeSettings(DEFAULT_SETTINGS, patch)
  let now = new Date(2026, 11, 26, hour).getTime()
  let active = true, showing = true
  let writer = async () => undefined
  let getNews = (topic, at) => [articleFor(topic, at)]
  const deps = {
    now: () => now, settings: () => settings, available: () => active, careSurface: () => showing,
    category: async () => { catReads++; return '开发工具' },
    writeLine: async (_settings, facts) => { prompts.push(facts); return writer() },
    news: async (topic, at) => { requested.push(topic); return getNews(topic, at) },
    deliver: line => lines.push(line), save: value => { persisted = structuredClone(value) },
    random,
  }
  let scheduler = createPetCompanionScheduler(deps, initial)
  return {
    lines, prompts, requested, get catReads() { return catReads }, get history() { return persisted },
    get now() { return now }, get scheduler() { return scheduler },
    async tick(n = 1) { for (let i = 0; i < n; i++) { await scheduler.sample(); now += minute } },
    skip(minutes) { now += minute * minutes },
    active(value) { active = value },
    surface(value) { showing = value; scheduler.resetCare() },
    change(patch) { settings = mergeSettings(settings, patch); scheduler.resetPreferences() },
    writer(next) { writer = next },
    news(next) { getNews = next },
    restart() { scheduler = createPetCompanionScheduler(deps, persisted) },
  }
}

test('新旧档案默认全天本地关心，不把深夜许可扩成联网授权；清洗强度和订阅', () => {
  for (const legacy of [undefined, false, true]) {
    assert.deepEqual(mergeSettings(DEFAULT_SETTINGS, { petActivity: legacy }).petCompanion, DEFAULT_PET_COMPANION)
  }
  const clean = sanitizePetCompanion({ enabled: false, intensity: 'lively', topics: ['world', 'bogus', 'world', 'ai'], useModel: 1 })
  assert.deepEqual(clean, { ...DEFAULT_PET_COMPANION, enabled: false, intensity: 'lively', newsTags: PET_NEWS_TAGS.filter(({group}) => group !== 'entertainment').map(({id}) => id) })
  assert.deepEqual(sanitizePetCompanion({ care: false }, clean), { ...clean, care: false })
})

test('早、午、傍晚、深夜都能主动关心；默认不查应用、不请求模型或资讯', async () => {
  const examples = ['早', '招呼', '傍晚', '夜']
  for (const [i, hour] of [8, 12, 19, 0].entries()) {
    const f = fake({ hour })
    await f.tick(3)
    assert.equal(f.lines.length, 0)
    await f.tick()
    assert.equal(f.lines.length, 1)
    assert.equal(f.lines[0].kind, 'care')
    assert(f.lines[0].text.includes(examples[i]))
    assert.deepEqual([f.catReads, f.prompts.length, f.requested.length], [0, 0, 0])
    assert.deepEqual(Object.keys(f.history[0]), ['at'])
    assert.equal(DEFAULT_PET_COMPANION.intensity, 'balanced')
  }
})

test('三档累计上限、间隔、重复台词及重启后继续限频', async () => {
  for (const [intensity, limit, gap] of [['light', 9, 25], ['balanced', 24, 10], ['lively', 48, 4]]) {
    const f = fake({ hour: 12, patch: { petCompanion: { intensity } } })
    await f.tick(600)
    assert.equal(f.lines.length, limit)
    const first = f.history[0].at
    assert(f.history.every(({ at }, i) => i === 0 || at - f.history[i - 1].at >= gap * minute))
    assert.notEqual(f.lines[0].text, f.lines[1].text)
    f.restart()
    await f.tick(60)
    assert.equal(f.lines.length, limit)
    assert.equal(f.history[0].at, first)
  }
  const quieter = fake({ patch: { petCompanion: { intensity: 'lively' } }, random: () => 0.999 })
  await quieter.tick(20)
  assert.deepEqual(quieter.history.map(({ at }) => (at - quieter.history[0].at) / minute), [0, 9, 18])
})

test('暂停和关闭时无联网、恢复需重新持续活跃；不展示在途旧回复', async () => {
  const f = fake({ patch: { petCompanion: { intensity: 'lively', useModel: true, workContext: true } } })
  await f.tick(1)
  f.active(false)
  await f.tick(35)
  f.active(true)
  await f.tick(1)
  assert.equal(f.prompts.length, 0)
  let returnLine, begin
  const requested = new Promise(resolve => { begin = resolve })
  f.writer(() => new Promise(resolve => { returnLine = resolve; begin() }))
  const pending = f.tick()
  await requested
  assert.match(f.prompts[0], /前台大致为开发工具/)
  f.change({ petDoNotDisturb: true })
  returnLine('这句不该显示。')
  await pending
  await f.tick(100)
  assert.equal(f.lines.length, 0)
  assert.equal(f.prompts.length, 1)
  f.change({ petDoNotDisturb: false, petCompanion: { enabled: false, topics: ['ai'] } })
  await f.tick(100)
  assert.deepEqual(f.requested, [])
})

test('参考前台能纯本地；模型失败退回有上下文的话；时间缺口不当成活跃', async () => {
  const f = fake({ patch: { petCompanion: { workContext: true, intensity: 'lively' } } })
  await f.tick(1)
  f.skip(30)
  await f.tick(1)
  assert.equal(f.lines.length, 0)
  await f.tick()
  assert.equal(f.catReads, 1)
  assert.match(f.lines[0].text, /卡住/)
  assert.deepEqual(f.prompts, [])
  f.change({ petCompanion: { useModel: true } })
  f.writer(async () => { throw new Error('模拟接口失败') })
  await f.tick(6)
  assert.equal(f.lines.length, 2)
  assert.equal(f.prompts.length, 1)
  assert.equal(f.catReads, 2)
  assert.notEqual(f.lines[0].text, f.lines[1].text)
})

test('资讯每日独立安排；没有可见宠物也留档，恢复后轮换标签且跨重启去重', async () => {
  const f = fake({ patch: { petCompanion: { intensity: 'lively', newsTags: ['models', 'diplomacy'] } } })
  f.surface(false)
  await f.tick(6)
  assert.deepEqual(f.lines.map(line => line.kind), ['news'])
  assert.deepEqual(f.requested, ['ai'])
  f.surface(true)
  await f.tick(30)
  assert.equal(f.lines.filter(line => line.kind === 'care').length, 8)
  assert.equal(f.lines.filter(line => line.kind === 'news').length, 1)
  assert.match(JSON.stringify(f.history), /[a-f0-9]{24}/)
  assert(!JSON.stringify(f.history).includes('example-model'))
  f.restart()
  await f.tick(7)
  assert.equal(f.lines.filter(line => line.kind === 'news').length, 1)
  f.skip(24 * 60)
  await f.tick(7)
  assert.deepEqual(f.lines.filter(l => l.kind === 'news').map(l => l.edition.articles[0].topic), ['ai', 'world'])
  assert(!f.requested.includes('entertainment'))
  assert.equal(readCompanionHistory(f.history, f.now + 5 * 24 * 60 * minute).length, 0)
})

test('来源缺内容不占当天配额；重试不拖住搭话，晚近同题不硬推', async () => {
  const f = fake({ patch: { petCompanion: { intensity: 'lively', newsTags: ['models'] } } })
  f.news(() => [])
  await f.tick(32)
  assert.deepEqual(f.requested, ['ai'])
  assert(f.lines.length > 5 && f.lines.every(({kind}) => kind === 'care'))
  f.news((topic, now) => [articleFor(topic, now)])
  await f.tick(5)
  assert.equal(f.lines.filter(({kind}) => kind === 'news').length, 1)
  await f.tick(60)
  assert.deepEqual(f.requested, ['ai', 'ai'])
})

test('慢模型和资讯互不等待；切换陪伴场景作废在途回应，不作废资讯', async () => {
  const f = fake({ patch: { petCompanion: { intensity: 'lively', newsTags: ['models'], useModel: true } } })
  let respond
  f.writer(() => new Promise(resolve => { respond = resolve }))
  await f.scheduler.sample()
  f.skip(1)
  const pending = f.scheduler.sample()
  await Promise.resolve()
  const otherTicks = f.tick(6)
  await otherTicks
  assert.equal(f.lines.find(({kind}) => kind === 'news')?.edition.label, '大模型发布')
  f.surface(false)
  respond('旧场景留下的一句问候。')
  await pending
  assert(!f.lines.some(({kind}) => kind === 'care'))
})

test('节日、节气、气温和类别基于真实条件，模型的近重复台词退回本地', async () => {
  const topics = (date, ...other) => careThoughts(new Date(date).getTime(), 45, ...other).thoughts
  assert(topics('2026-12-25T12:00:00+08:00').some(({fact}) => fact?.includes('圣诞节')) ||
    topics(new Date(2026, 11, 25, 12)).some(({fact}) => fact?.includes('圣诞节')))
  assert(topics('2026-09-25T12:00:00+08:00').some(({fact}) => fact?.includes('中秋节')))
  assert(topics('2026-12-22T22:00:00+08:00').some(({fact}) => fact?.includes('冬至')))
  const now = Date.now(), place = { latitude: 25, longitude: 105 }
  for (const temperature of [5, 33]) {
    const state = { status: 'ready', snapshot: { place, temperature, fetchedAt: now - minute } }
    assert(topics(now, '开发工具', state, place).some(({fact}) => fact?.includes(temperature + '℃')))
    assert(!topics(now, undefined, { ...state, status: 'stale' }, place).some(({topic}) => topic === 'weather'))
    assert(!topics(now, undefined, state, { ...place, latitude: 23 }).some(({topic}) => topic === 'weather'))
  }
  const f = fake({ patch: { petCompanion: { intensity: 'lively', useModel: true } } })
  const repeat = '我刚刚偷藏了一点点空闲给你。'
  f.writer(async () => f.lines.length ? '嘿，' + repeat : repeat)
  await f.tick(6)
  assert.equal(f.lines[0].text, repeat)
  assert.notEqual(f.lines[1].text, '嘿，' + repeat)
  assert.match(f.prompts[1], new RegExp(repeat))
  assert(!JSON.stringify(f.history).includes(repeat))
})

test('关闭前台类别后，旧情境台词不会被发送给关心模型', async () => {
  const f = fake({ patch: { petCompanion: { intensity: 'lively', useModel: true, workContext: true } } })
  f.writer(async () => '开发工具那边刚刚安静了一会儿。')
  await f.tick(2)
  assert.match(f.prompts[0], /前台大致为开发工具/)
  f.change({ petCompanion: { workContext: false } })
  await f.tick(5)
  assert(f.prompts[1])
  assert(!f.prompts[1].includes('开发工具'))
  assert.equal(f.catReads, 1)
})

test('收件箱未读跨重启，单条选读、过期与原文白名单独立生效', () => {
  let now = Date.now(), signals = 0
  const dir = mkdtempSync(join(build, 'inbox-'))
  const first = { subscription: { kind: 'preset', id: 'models' }, label: '大模型发布', format: 'text',
    createdAt: now, articles: [articleFor('ai', now)] }
  let inbox = createPetNewsInbox(dir, () => signals++, () => now)
  assert.equal(inbox.unread(), 0)
  assert(inbox.add(first))
  assert(!inbox.add(first))
  now += 60 * minute
  const second = { ...first, createdAt: now, articles: [articleFor('ai', now, 'second')] }
  assert(inbox.add(second))
  assert.equal(inbox.unread(), 2)
  assert.equal(inbox.source(first.createdAt, 0), first.articles[0].url)
  assert(!inbox.source(first.createdAt, 999))
  assert(!inbox.source('https://openai.com/', 0))
  inbox.markRead(first.createdAt)
  assert.equal(signals, 3)
  inbox = createPetNewsInbox(dir, () => signals++, () => now)
  assert.deepEqual(inbox.get().map(entry => entry.unread), [true, false])
  assert.deepEqual(cleanNewsInbox([{ unread: true, edition: { ...second, articles: [{ ...second.articles[0], url: 'https://invalid.test' }] } }], now), [])
  now += 7 * 24 * 60 * minute
  assert.equal(inbox.unread(), 0)
  assert.equal(inbox.source(first.createdAt, 0), null)
})

test('只订资讯从活跃 5 分钟起；取消订阅期间返还的内容不入队', async () => {
  const f = fake({ patch: { petCompanion: { care: false, newsTags: ['diplomacy'] } } })
  let settle, begin
  const started = new Promise(resolve => { begin = resolve })
  f.news(() => new Promise(resolve => { settle = resolve; begin() }))
  await f.tick(5)
  assert.equal(f.requested.length, 0)
  const pending = f.tick()
  await started
  f.change({ petCompanion: { newsTags: [] } })
  settle([articleFor('world', f.now)])
  await pending
  assert.equal(f.lines.length, 0)
  assert.deepEqual(f.requested, ['world'])
})

const rssItem = (link, title, at) => `<item><title>${title}</title><link>${link}</link><pubDate>${new Date(at).toUTCString()}</pubDate></item>`
const rss = items => '<rss version="2.0"><channel>' + items.join('') + '</channel></rss>'
test('RSS 保留来源与日期，拒绝陈旧、未来、自带跳转或非允许链接', () => {
  const now = Date.now()
  const entries = parsePetNews(rss([
    rssItem('https://openai.com/index/model/?utm_term=foo&amp;utm_source=x#fragment', '安全文本 &amp; 标题', now),
    rssItem('https://openai.com/index/stale', '旧的', now - 80 * 60 * minute),
    rssItem('https://openai.com/index/future', '未来', now + 6 * minute),
    rssItem('https://attacker.test/index/launch', '外站', now),
    rssItem('https://openai.com@attacker.test/index/launch', '假站', now),
    rssItem('https://openai.com:4430/index/launch', '怪端口', now),
    rssItem('https://openai.com/redirect?dest=evil', '跳转', now),
    rssItem('https://openai.com/index/markup', '&lt;div&gt;不出现在气泡&lt;/div&gt;', now),
    rssItem('javascript:arbitrary', '脚本', now),
  ]), ai, now)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].title, '安全文本 & 标题')
  assert.equal(entries[0].source, 'OpenAI')
  assert.equal(petNewsExternalUrl(entries[0]), 'https://openai.com/index/model')
  assert.equal(petNewsExternalUrl({ ...entries[0], source: 'Variety' }), null)
  assert.deepEqual(parsePetNews('<!DOCTYPE rss [<!ENTITY external SYSTEM "file:///etc/passwd">]>' + rss([]), ai, now), [])
  assert.deepEqual(parsePetNews('<rss><channel>', ai, now), [])
})

test('拉取按栏目隔离、限时、不跟重定向、不带凭据、缓存且失败后静默', async () => {
  const now = Date.now(), calls = []
  const read = createPetNewsReader(async (url, opts) => {
    calls.push([url, opts])
    assert.equal(url, world.url)
    return new Response(rss([rssItem('https://news.un.org/feed/view/zh/story/2026/12/1234', '新闻', now)]),
      { headers: { 'content-type': 'application/rss+xml' } })
  })
  assert.equal((await read('world', now)).length, 1)
  assert.equal((await read('world', now + minute)).length, 1)
  assert.equal(calls.length, 1)
  const [, options] = calls[0]
  assert.equal(options.redirect, 'error')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.referrerPolicy, 'no-referrer')
  assert('signal' in options)
  assert(!('authorization' in options.headers))
  const failed = createPetNewsReader(async () => new Response('<html>网关错误</html>', { headers: { 'content-type': 'text/html' } }))
  assert.deepEqual(await failed('world', now), [])
  const oversized = createPetNewsReader(async () => new Response('x'.repeat(1_500_001), { headers: { 'content-type': 'application/xml' } }))
  assert.deepEqual(await oversized('world', now), [])
})

test('标签迁移不订阅旧来源之外的内容，显式取消不被旧设置覆盖；自定义清洗并去重限数', () => {
  const clean = sanitizePetCompanion({
    topics: ['entertainment'], newsTags: ['models', 'models', 'invalid'],
    newsKeywords: ['  Ｃｌａｕｄｅ   Code ', 'claude code', '大模型发布', 'a', 'https://domain.test', '端侧模型', 'A'.repeat(25), ...Array.from({ length: 20 }, (_, i) => `词条${i}`)],
    newsFormat: 'report',
  })
  assert.deepEqual(clean.newsTags, ['models'])
  assert.deepEqual(clean.newsKeywords.slice(0, 3), ['Claude Code', '端侧模型', '词条0'])
  assert.equal(clean.newsKeywords.length, 12)
  assert.equal(clean.newsFormat, 'report')
  assert.deepEqual(sanitizePetCompanion({ topics: ['ai'], newsTags: [] }, clean).newsTags, [])
  for (const group of ['ai', 'world', 'entertainment']) {
    const migrated = sanitizePetCompanion({ topics: [group] })
    assert(migrated.newsTags.length > 0)
    assert(newsDesks(migrated).every(desk => desk.groups.length === 1 && desk.groups[0] === group))
  }
})

test('词界、中文、全半角、标题优先、无关/旧闻/传闻/复述不入围', () => {
  assert(!matchesNewsTerm('they said this', 'AI'))
  assert(!matchesNewsTerm('news about CLAUDE CODEX', 'Claude Code'))
  assert(matchesNewsTerm('The ＡＩ model · Claude  Code 2', 'Claude Code'))
  assert(matchesNewsTerm('GPT–5 arrives', 'GPT-5'))
  assert(matchesNewsTerm('在移动设备上使用端侧模型', '端侧模型'))
  const now = Date.now()
  const desk = newsDesks(sanitizePetCompanion({ newsKeywords: ['Claude Code'] }))[0]
  const article = (suffix, title, summary, at = now) => ({ ...articleFor('ai', now, suffix), title, summary, publishedAt: at })
  const candidates = selectNewsArticles(desk, [
    article('in-summary', 'Tool gets a real update', 'A new feature in Claude Code and its editor interface', now),
    article('in-title', 'Claude Code adds offline templates', 'A test summary describing a new feature', now - 2 * minute),
    article('copy', 'Claude Code adds offline templates!', 'A duplicate summary from another RSS entry', now - 3 * minute),
    article('old', 'Claude Code gets a feature', '', now - 80 * 60 * minute),
    article('rumor', 'Claude Code rumors surface', ''),
    article('unrelated', 'Claude Codex is hypothetical', ''),
  ], now)
  assert.deepEqual(candidates.map(row => row.url.split('/').at(-1)), ['in-title', 'in-summary'])
  const models = newsDesks(sanitizePetCompanion({ newsTags: ['models'] }))[0]
  assert(!selectNewsArticles(models, [article('not-launch', 'Why GPT is not a calculator', 'An opinion piece about arithmetic.')], now).length)
  assert.equal(selectNewsArticles(models, [article('launch', 'Introducing a new GPT model', 'An announcement from the model team.')], now).length, 1)
  const agents = newsDesks(sanitizePetCompanion({ newsTags: ['agents'] }))[0]
  assert(!selectNewsArticles(agents, [article('creative', 'A creative writing study', 'Unexpected behaviors appeared in AI agents.')], now).length)
  assert.equal(selectNewsArticles(agents, [article('tools', 'A new editor feature', 'A new feature in Claude Code and its editor interface.')], now).length, 1)
})

test('报告至少两条有效摘录，每日限频，跨标签和重启去重，移除自定义即不再允许', async () => {
  const f = fake({ patch: { petCompanion: { care: false, newsTags: ['agents'], newsKeywords: ['Claude Code'], newsFormat: 'report', intensity: 'lively' } } })
  f.news((topic, now) => topic === 'ai' ? [
    { ...articleFor(topic, now, 'one'), title: 'Claude Code adds offline templates', summary: 'The editor can now prepare local prompts without a network connection.' },
    { ...articleFor(topic, now, 'two'), source: 'Google DeepMind', url: 'https://deepmind.google/blog/two', title: 'A test of Agent memory on CPU devices', summary: 'The researchers evaluated Claude Code memory on personal computers.' },
    { ...articleFor(topic, now, 'copy'), title: 'Claude Code adds offline templates!', summary: 'This would repeat the same development.' },
  ] : [])
  await f.tick(6)
  assert.deepEqual(f.requested, ['ai'])
  const line = f.lines[0]
  assert.equal(line.edition.format, 'report')
  assert.equal(line.edition.articles.length, 2)
  assert.equal(new Set(line.edition.articles.map(({source}) => source)).size, 2)
  assert.equal(f.history.length, 1)
  assert.equal(f.history[0].articles.length, 2)
  assert(!JSON.stringify(f.history).includes('Claude Code'))
  f.restart()
  f.change({ petCompanion: { newsTags: [] } })
  await f.tick(90)
  assert.equal(f.lines.length, 1)
  assert.equal(petCompanionLineAllowed(line, sanitizePetCompanion({ newsTags: [], newsFormat: 'report' })), false)
  const custom = { ...line, edition: { ...line.edition, subscription: { kind: 'keyword', keyword: 'Claude Code' } } }
  assert(petCompanionLineAllowed(custom, sanitizePetCompanion({ newsKeywords: ['CLAUDE CODE'], newsFormat: 'report' })))
  assert(!petCompanionLineAllowed(custom, sanitizePetCompanion({ newsKeywords: [], newsFormat: 'report' })))
  assert(!petCompanionLineAllowed(custom, sanitizePetCompanion({ newsKeywords: ['CLAUDE CODE'], newsFormat: 'text' })))
})

test('报告材料不足退回短文字，固定来源不接收关键词；旧哈希仍然生效', async () => {
  const f = fake({ patch: { petCompanion: { care: false, newsKeywords: ['安理会'], newsFormat: 'report' } } })
  await f.tick(6)
  assert.deepEqual(f.requested, ['ai', 'world', 'entertainment'])
  assert.equal(f.lines[0].edition.format, 'text')
  assert.equal(f.lines[0].edition.label, '安理会')
  assert.equal(f.lines[0].edition.articles.length, 1)
  assert.match(f.lines[0].text, /^联合国新闻 · /)
  const old = fake({ patch: { petCompanion: { care: false, newsTags: ['models'] } },
    initial: [{ at: f.now - 6 * 60 * minute, topic: 'ai', article: '4e946346dfb5322f7edfec40' }] })
  await old.tick(6)
  assert.equal(old.lines.length, 0)
})

test('摘录剥除标记、脚本和图片，保留可追溯的安全纯文本', () => {
  const now = Date.now()
  const item = rssItem('https://openai.com/index/source', 'A separate title', now)
    .replace('</item>', '<description><![CDATA[<p>A new feature for the <b>example model</b> with more coverage.</p><script>dropMe()</script><img src="https://evil.test/pixel">]]></description></item>')
  const parsed = parsePetNews(rss([item]), ai, now)
  assert.equal(parsed[0].summary, 'A new feature for the example model with more coverage.')
})
