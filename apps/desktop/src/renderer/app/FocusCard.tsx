// 镜头对准院子里某样东西（或苔苔、或小屋里面）时，左下角浮出来的那张玻璃卡片：
// 告诉你它现在怎么样，以及你能对它做点什么。
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DEFAULT_ISLAND_PROPORTIONS, ISLAND_PROPORTION_RANGES, sameIslandProportions, type IslandProportions } from '../../shared/island-proportions'
import type { LobbyView, OutfitItem, OutfitState, TeaAction, TeaStatus } from '../scene/lobby'
import {
  FEED_COOLDOWN,
  FERTILIZE_COOLDOWN,
  FISH_COOLDOWN,
  FRY_MAX,
  OUTFIT_ITEMS,
  WATER_COOLDOWN,
  growthStageName,
  type GardenState,
} from './garden'
import type { Letter } from './letters'
import '../styles/focus-card.css'

export interface FocusCardProps {
  view: Exclude<LobbyView, 'home' | 'potting'>
  /** 宠物的名字，卡片标题和按钮里用它。 */
  petName: string
  petPresent: boolean
  seasonName: string
  letters: Letter[]
  /** 以前的信：离开信箱的旧信和节令小事件，新的在后。 */
  archived: Letter[]
  garden: GardenState
  outfit: OutfitState
  lampStyle: 'lantern' | 'lamp' | 'grove'
  fishing: boolean
  catchNote: string | null
  /** 刚刚照料过小树时的一句反馈（浇水 / 施肥 / 摇一摇）。 */
  treeNote?: string | null
  onClose(): void
  onOutfit(item: OutfitItem): void
  onWater(): void
  onFertilize(): void
  onShake(): void
  onToggleDoor(): void
  tea: TeaStatus
  exploring: boolean
  hearthLit: boolean
  proportions: IslandProportions
  savedProportions: IslandProportions
  proportionsFromSettings: boolean
  proportionsSuspended: boolean
  onPreviewProportions(value: IslandProportions): void
  onSaveProportions(value: IslandProportions): Promise<boolean>
  onTea(action: TeaAction): void
  onExplore(): void
  onHearth(): void
  onEnterHouse(): void
  onLeaveHouse(): void
  onSetLampMode(mode: GardenState['lamp']['mode']): void
  onChangeLampStyle(): void
  onFeed(): void
  onReleaseFry(): void
  onFish(): void
  onReadLetter(id: string): void
}

const KICKER: Record<Exclude<FocusCardProps['view'], 'kunpeng'>, string> = {
  close: '宠物',
  tree: '院中 · 小树',
  house: '院中 · 小屋',
  interior: '小屋里面',
  mailbox: '院中 · 信箱',
  lamp: '院中 · 路灯',
  pond: '院中 · 池塘',
  tea: '桥边 · 茶座',
}

const LAMP_MODES = [
  { mode: 'on', label: '点亮' },
  { mode: 'off', label: '熄灭' },
  { mode: 'auto', label: '跟随天色' },
] as const

const remaining = (cooldown: number, last: number | null, now: number): number => {
  if (last === null) return 0
  // 操作可能刚好发生在两次刷新之间，旧的时钟采样不能让倒计时超过完整时长。
  const elapsed = Math.max(0, now - last)
  return Math.max(0, cooldown - elapsed)
}
const seconds = (ms: number): string => `${Math.ceil(ms / 1000)}s`

function FocusClose({ label = '回到院子', onClose }: { label?: string; onClose(): void }) {
  return (
    <button type="button" className="focus-close" aria-label={label} onClick={onClose}>
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
        <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </button>
  )
}

function KunpengFocusCard({ proportions, savedProportions, proportionsFromSettings, proportionsSuspended, onPreviewProportions, onSaveProportions, onClose }: FocusCardProps) {
  // 直接观景先露出鲲鹏；从设置进来是为了编辑，直接展开。收起不提交或撤回预览。
  const [expanded, setExpanded] = useState(proportionsFromSettings)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const changed = !sameIslandProportions(proportions, savedProportions)
  const isDefault = sameIslandProportions(proportions, DEFAULT_ISLAND_PROPORTIONS)

  const preview = (value: IslandProportions): void => {
    setFeedback('')
    onPreviewProportions(value)
  }
  const save = async (): Promise<void> => {
    setSaving(true)
    const ok = await onSaveProportions(proportions)
    setFeedback(ok ? '已保存' : '保存失败，预览仍保留，可以重试。')
    setSaving(false)
  }

  return (
    <section className="focus-card" data-view="kunpeng" hidden={proportionsSuspended} data-proportions={expanded ? 'open' : 'closed'} aria-labelledby="kunpeng-focus-title">
      <header className="focus-head focus-kunpeng-head">
        <h2 className="focus-title" id="kunpeng-focus-title">云海鲲鹏</h2>
        <div className="focus-proportion-message" hidden={!expanded}>
          <p className="focus-text" id="proportion-hint" hidden={Boolean(feedback)}>拖动预览，保存后才保留。</p>
          <p className="focus-text focus-proportion-feedback" role="status">{feedback}</p>
        </div>
        <button type="button" className="focus-btn focus-proportion-toggle" aria-expanded={expanded}
          aria-controls="kunpeng-proportion-controls" aria-disabled={saving || undefined}
          onClick={() => { if (!saving) setExpanded(!expanded) }}>
          {expanded ? '收起比例' : '调整比例'}
        </button>
        <FocusClose label={proportionsFromSettings ? '返回庭院外观' : undefined} onClose={onClose} />
      </header>
      <div id="kunpeng-proportion-controls" className="focus-proportion-controls" hidden={!expanded}>
        <fieldset className="focus-proportions" disabled={saving} aria-describedby="proportion-hint">
          <legend className="sr-only">场景比例</legend>
          {([['island', '小岛大小'], ['kunpeng', '鲲鹏大小']] as const).map(([key, title]) => {
            const range = ISLAND_PROPORTION_RANGES[key]
            return (
              <div className="focus-proportion" key={key}>
                <label htmlFor={`proportion-${key}`}>{title}</label>
                <span aria-hidden="true">{proportions[key]}%</span>
                <input
                  id={`proportion-${key}`}
                  type="range"
                  min={range.min}
                  max={range.max}
                  step={1}
                  value={proportions[key]}
                  aria-valuetext={`${proportions[key]}%`}
                  onChange={(event) => preview({ ...proportions, [key]: Number(event.currentTarget.value) })}
                />
              </div>
            )
          })}
        </fieldset>
        <div className="focus-actions">
          <button type="button" className="focus-btn is-accent" aria-disabled={!changed || saving} onClick={() => { if (changed && !saving) void save() }}>
            {saving ? '正在保存…' : '保存比例'}
          </button>
          <button type="button" className="focus-btn" aria-disabled={isDefault || saving} onClick={() => { if (!isDefault && !saving) preview(DEFAULT_ISLAND_PROPORTIONS) }}>恢复默认</button>
          <button type="button" className="focus-btn" onClick={onClose}
            aria-label={proportionsFromSettings ? '返回设置：庭院外观' : undefined}>
            {proportionsFromSettings ? '返回设置' : '回到院子'}
          </button>
        </div>
      </div>
    </section>
  )
}

export function FocusCard(props: FocusCardProps): ReactNode {
  const { view, petName, garden, outfit, letters, lampStyle } = props
  const [now, setNow] = useState(() => Date.now())
  const [openLetter, setOpenLetter] = useState<string | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const mailScroll = useRef<HTMLDivElement>(null)
  const archiveToggle = useRef<HTMLButtonElement>(null)
  const revealArchive = useRef(false)
  const letterToReveal = useRef<HTMLLIElement>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 400)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    setOpenLetter(null)
  }, [view])
  // 走进信箱时：旧信里有没读的（比如刚发生的节令小事件），就把「以前的信」展开。
  useEffect(() => {
    if (view !== 'mailbox') return
    setArchiveOpen(props.archived.some((letter) => !garden.mail.read.includes(letter.id)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  useLayoutEffect(() => {
    if (!revealArchive.current) return
    revealArchive.current = false
    const scroll = mailScroll.current
    const toggle = archiveToggle.current
    const first = scroll?.querySelector('.focus-letters-old .focus-letter')
    if (!scroll || !toggle || !first) return
    // 手动展开后只滚动信件区，首条本来可见就不动，极矮窗口优先留住展开入口。
    const area = scroll.getBoundingClientRect()
    const needed = Math.ceil(first.getBoundingClientRect().bottom - area.bottom)
    const available = Math.floor(toggle.getBoundingClientRect().top - area.top)
    const offset = Math.min(needed, available)
    if (offset > 0) scroll.scrollTop += offset
  }, [archiveOpen])

  useLayoutEffect(() => {
    const letter = letterToReveal.current
    letterToReveal.current = null
    const scroll = mailScroll.current
    if (!letter || !scroll?.contains(letter)) return
    // 展开时先露出正文开头；收起后卡片变窄，也要留住刚读过的信件标题。
    const area = scroll.getBoundingClientRect()
    const row = letter.getBoundingClientRect()
    if (row.top < area.top || row.height > scroll.clientHeight) {
      scroll.scrollTop += row.top - area.top
    } else if (row.bottom > area.bottom) {
      scroll.scrollTop += row.bottom - area.bottom
    }
  }, [openLetter])

  if (view === 'kunpeng') return <KunpengFocusCard {...props} />

  let title = ''
  let body: ReactNode = null
  let collapseArchive: (() => void) | undefined
  let mailReading: boolean | undefined

  if (view === 'close') {
    title = `给${petName}换一身`
    body = (
      <>
        <p className="focus-text">点一点就穿上或脱下。没动过的会跟着季节自己换：冬天围巾手套、夏天草帽、春天头花。</p>
        <div className="focus-chips" role="group" aria-label={`${petName}的装扮`}>
          {OUTFIT_ITEMS.map((item) => (
            <button key={item.id} type="button" className="focus-chip" aria-pressed={outfit[item.id]} onClick={() => props.onOutfit(item.id)}>
              {item.name}
            </button>
          ))}
        </div>
      </>
    )
  } else if (view === 'tree') {
    const growth = garden.tree.growth
    const growthPercent = Math.floor(growth)
    const stage = growthStageName(growth)
    const full = growth >= 100
    const stageInfo =
      growth < 25
        ? { name: '小树', at: 25 }
        : growth < 55
          ? { name: '茂盛的小树', at: 55 }
          : growth < 85
            ? { name: '开花的大树', at: 85 }
            : growth < 93
              ? { name: '结果的大树', at: 93 }
              : null
    // 结果是最后一个外观阶段，照料要到 100% 才结束。
    const growthStatus = stageInfo
      ? `${stageInfo.name} · 还差 ${Math.ceil(stageInfo.at - growth)}%`
      : full ? '已经长成' : `还差 ${100 - growthPercent}% 长成`
    const waterLeft = full ? 0 : remaining(WATER_COOLDOWN, garden.tree.wateredAt, now)
    const fertilizeLeft = full ? 0 : remaining(FERTILIZE_COOLDOWN, garden.tree.fertilizedAt, now)
    const waterUnavailable = full || waterLeft > 0
    const fertilizeUnavailable = full || fertilizeLeft > 0
    title = stage
    body = (
      <>
        <div className="focus-progress" role="progressbar" aria-label="小树的成长" aria-valuemin={0} aria-valuemax={100} aria-valuenow={growthPercent}>
          <span style={{ width: `${growth}%` }} />
        </div>
        {/* 成长、照料次数与下一阶段；结果后改看长势。 */}
        <dl className="focus-stats">
          <div>
            <dt>成长</dt>
            <dd>{growthPercent}%</dd>
          </div>
          <div>
            <dt>已浇水</dt>
            <dd>{garden.tree.watered} 次</dd>
          </div>
          <div>
            <dt>已施肥</dt>
            <dd>{garden.tree.fertilized} 次</dd>
          </div>
          <div>
            <dt>{stageInfo ? '下一阶段' : '长势'}</dt>
            <dd>{growthStatus}</dd>
          </div>
        </dl>
        <p className="focus-text focus-text-tight">
          {full
            ? '它已经长成院子里最大的树了，枝头挂满了红红的小果子。'
            : growth >= 93
              ? '小树结果了，树冠上挂着一颗颗红红的小果子。'
              : growth >= 85
                ? '它已经开花了，树冠上都是小小的粉花；再长一点就会结果。'
                : '每天自己也会慢慢长一点；浇水、施肥会快一些，但急不来。'}
        </p>
        {props.treeNote && (
          <p className="focus-note" role="status">
            {props.treeNote}
          </p>
        )}
        <div className="focus-actions">
          {/* 和池塘一样，保留暂不可用按钮的键盘位置，让用户能回看剩余时间。 */}
          <button type="button" className="focus-btn is-accent" aria-disabled={waterUnavailable} onClick={() => { if (!waterUnavailable) props.onWater() }}>
            {waterLeft > 0 ? `浇水 ${seconds(waterLeft)}` : '浇水'}
          </button>
          <button type="button" className="focus-btn" aria-disabled={fertilizeUnavailable} onClick={() => { if (!fertilizeUnavailable) props.onFertilize() }}>
            {fertilizeLeft > 0 ? `施肥 ${seconds(fertilizeLeft)}` : '施肥'}
          </button>
          <button type="button" className="focus-btn" onClick={props.onShake}>
            摇一摇
          </button>
        </div>
      </>
    )
  } else if (view === 'house') {
    title = `${petName}的小屋`
    body = (
      <>
        <p className="focus-text">{garden.doorOpen ? '木门开着，屋里透出一点暖光。' : '门关着，屋里亮着暖光。'}</p>
        <div className="focus-actions">
          <button type="button" className="focus-btn is-accent" onClick={props.onEnterHouse}>
            进屋
          </button>
          <button type="button" className="focus-btn" onClick={props.onToggleDoor}>
            {garden.doorOpen ? '把门关上' : '把门打开'}
          </button>
        </div>
      </>
    )
  } else if (view === 'tea') {
    title = '桥边喝杯茶'
    const { action, cup, seated } = props.tea
    // 倒茶不要求先落座，但卡片始终优先引导落座；演出中不强调不可用的按钮。
    const nextAction = action ? null : !props.petPresent ? cup === 'full' ? null : 'pour' : !seated ? 'sit' : cup === 'full' ? 'drink' : 'pour'
    const note =
      action === 'sit' ? `${petName}正坐到石凳上。`
      : action === 'stand' ? `${petName}正在起身。`
      : action === 'pour' ? '茶水正从壶嘴流入杯中。'
      : action === 'drink' ? `${petName}正慢慢品茶。`
      : !props.petPresent ? (
        cup === 'full' ? `茶倒好了，等${petName}回小院后再一起喝。`
        : `${petName}在桌面上。可以先倒茶，等它回来再一起喝。`
      )
      : nextAction === 'sit' ? (
        cup === 'full' ? `茶倒好了，请${petName}先坐下吧。`
        : cup === 'sipped' ? `想再喝一杯？请${petName}先坐下。`
        : '点石凳请宠物坐下，再倒一杯热茶。'
      )
      : nextAction === 'drink' ? `茶倒好了，点茶杯邀请${petName}尝一口。`
      : cup === 'sipped' ? `${petName}喝完了，要不要再续一杯？`
      : '坐好了。点茶壶倒一杯热茶。'
    body = (
      <>
        <p className="focus-text" role="status">{note}</p>
        <div className="focus-actions">
          <button type="button" className={`focus-btn${nextAction === 'sit' ? ' is-accent' : ''}`} aria-disabled={!props.petPresent || action !== null} onClick={() => props.onTea(seated ? 'stand' : 'sit')}>{seated ? '起身' : '坐下'}</button>
          <button type="button" className={`focus-btn${nextAction === 'pour' ? ' is-accent' : ''}`} aria-disabled={action !== null || cup === 'full'} onClick={() => props.onTea('pour')}>倒茶</button>
          <button type="button" className={`focus-btn${nextAction === 'drink' ? ' is-accent' : ''}`} aria-disabled={!props.petPresent || action !== null || !seated || cup !== 'full'} onClick={() => props.onTea('drink')}>邀请喝茶</button>
        </div>
      </>
    )
  } else if (view === 'interior') {
    title = props.exploring ? '屋内漫游' : `${petName}的小屋`
    body = (
      <>
        <p className="focus-text" role="status">{!props.petPresent ? `${petName}在桌面上。你可以留在屋里看看，或调整壁炉。` : props.exploring ? 'WASD 移动宠物，拖动视角。Esc 退出漫游。' : '从门口进来，可以去壁炉旁，或在屋里走走。'}</p>
        <div className="focus-actions">
          <button type="button" id="room-explore-toggle" className={`focus-btn${props.petPresent ? ' is-accent' : ''}`} aria-disabled={!props.petPresent} onClick={props.onExplore}>
            {props.exploring ? '结束漫游' : '自由探索'}
          </button>
          <button type="button" className="focus-btn" onClick={props.onHearth}>{props.hearthLit ? '熄灭壁炉' : '点亮壁炉'}</button>
          <button type="button" className="focus-btn" onClick={props.onLeaveHouse}>出门</button>
        </div>
      </>
    )
  } else if (view === 'mailbox') {
    const ids = new Set(letters.map((letter) => letter.id))
    // 以前的信：去掉此刻还在信箱里的，新的排前面。
    const old = props.archived.filter((letter) => !ids.has(letter.id)).slice().reverse()
    mailReading = openLetter !== null && (ids.has(openLetter) || (archiveOpen && old.some((letter) => letter.id === openLetter)))
    const oldUnread = old.filter((letter) => !garden.mail.read.includes(letter.id)).length
    const unread = letters.filter((letter) => letter.kind !== 'outfit' && !garden.mail.read.includes(letter.id)).length + oldUnread
    if (archiveOpen && old.length > 0) {
      collapseArchive = () => {
        // 收起后回到列表入口，不把焦点留在即将移除的页头按钮或旧信上。
        archiveToggle.current?.focus()
        setArchiveOpen(false)
        if (openLetter && !ids.has(openLetter)) setOpenLetter(null)
      }
    }
    const renderLetter = (letter: Letter): ReactNode => {
      // 装扮小记是随身的便条，不点红点。
      const read = letter.kind === 'outfit' || garden.mail.read.includes(letter.id)
      const open = openLetter === letter.id
      return (
        <li key={letter.id}>
          <button
            type="button"
            className="focus-letter"
            data-unread={!read}
            aria-expanded={open}
            onClick={(event) => {
              letterToReveal.current = event.currentTarget.closest('li')
              setOpenLetter(open ? null : letter.id)
              if (!read) props.onReadLetter(letter.id)
            }}
          >
            <span className="focus-letter-dot" aria-hidden="true" />
            <span className="focus-letter-title">{letter.title}</span>
            <span className="focus-letter-date">{letter.date}</span>
          </button>
          {open && <p className="focus-letter-body">{letter.body}</p>}
        </li>
      )
    }
    title = '信箱'
    body = (
      <>
        <p className="focus-text">{unread > 0 ? `有 ${unread} 封没读的信。` : '信都读过了。'}</p>
        <ul className="focus-letters">{letters.map(renderLetter)}</ul>
        {old.length > 0 && (
          <div className="focus-archive">
            <button
              ref={archiveToggle}
              type="button"
              className="focus-archive-toggle"
              aria-expanded={archiveOpen}
              onClick={() => {
                if (collapseArchive) collapseArchive()
                else {
                  revealArchive.current = true
                  setArchiveOpen(true)
                }
              }}
            >
              <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>以前的信</span>
              <span className="focus-archive-count" data-unread={oldUnread > 0}>
                {oldUnread > 0 ? `${oldUnread} 封未读 · ` : ''}
                {old.length} 封
              </span>
            </button>
            {archiveOpen && <ul className="focus-letters focus-letters-old">{old.map(renderLetter)}</ul>}
          </div>
        )}
      </>
    )
  } else if (view === 'lamp') {
    const on = garden.lamp.mode === 'on'
    const auto = garden.lamp.mode === 'auto'
    title = lampStyle === 'lamp' ? '木杆园灯' : '石灯笼'
    body = (
      <>
        <p className="focus-text">
          {auto ? '按天色与夜间点灯设置开关。' : on ? '一直亮着，白天也亮。' : '现在熄着，等你想点的时候再点。'}
        </p>
        <div className="focus-actions focus-lamp-actions">
          {LAMP_MODES.map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              className={garden.lamp.mode === mode ? 'focus-btn is-accent' : 'focus-btn'}
              aria-pressed={garden.lamp.mode === mode}
              onClick={() => props.onSetLampMode(mode)}
            >
              {label}
            </button>
          ))}
          {lampStyle !== 'grove' && (
            <button type="button" className="focus-btn" onClick={props.onChangeLampStyle}>
              换一盏
            </button>
          )}
        </div>
      </>
    )
  } else {
    // pond
    const fishCount = 2 + garden.pond.fry
    const feedLeft = remaining(FEED_COOLDOWN, garden.pond.fedAt, now)
    const fishLeft = remaining(FISH_COOLDOWN, garden.pond.fishedAt, now)
    // 操作后会进入等待、冷却或满额，保留原按钮的键盘焦点。
    const fishUnavailable = props.fishing || fishLeft > 0
    const feedUnavailable = feedLeft > 0
    const fryUnavailable = garden.pond.fry >= FRY_MAX
    const pads = props.seasonName === '春日' ? '荷叶浮在水面上。' : props.seasonName === '夏日' ? '荷叶铺满了半个池塘。' : props.seasonName === '秋日' ? '荷叶黄了，慢慢卷起来。' : '荷叶沉到水底去了。'
    title = '池塘'
    body = (
      <>
        <p className="focus-text">
          池塘里有 {fishCount} 条锦鲤。{pads}
        </p>
        {props.catchNote && (
          <p className="focus-note" role="status">
            {props.catchNote}
          </p>
        )}
        <div className="focus-actions">
          <button type="button" className="focus-btn is-accent" aria-disabled={fishUnavailable} onClick={() => { if (!fishUnavailable) props.onFish() }}>
            {props.fishing ? '等鱼上钩…' : fishLeft > 0 ? `钓鱼 ${seconds(fishLeft)}` : '钓鱼'}
          </button>
          <button type="button" className="focus-btn" aria-disabled={feedUnavailable} onClick={() => { if (!feedUnavailable) props.onFeed() }}>
            {feedLeft > 0 ? `喂鱼 ${seconds(feedLeft)}` : '喂鱼'}
          </button>
          <button type="button" className="focus-btn" aria-disabled={fryUnavailable} onClick={() => { if (!fryUnavailable) props.onReleaseFry() }}>
            {fryUnavailable ? '鱼苗已放满' : `放鱼苗 ${garden.pond.fry}/${FRY_MAX}`}
          </button>
        </div>
      </>
    )
  }

  return (
    <section className="focus-card" data-view={view} data-mail-reading={mailReading} aria-label={`${KICKER[view]}${title ? `：${title}` : ''}`}>
      <header className="focus-head">
        <span className="focus-kicker">{KICKER[view]}</span>
        {collapseArchive && (
          <button type="button" className="focus-btn focus-mail-collapse" onClick={collapseArchive}>
            收起旧信
          </button>
        )}
        <FocusClose onClose={props.onClose} />
      </header>
      <h2 className="focus-title">{title}</h2>
      {view === 'mailbox' ? <div className="focus-mail-scroll" ref={mailScroll}>{body}</div> : body}
    </section>
  )
}
