import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { LobbyScene } from '../scene/lobby'
import { adjacentPot, benchTime, CANS, EXPANDED_POTS, EXPANSION_COST, FERTILIZERS, feedAvailable, INITIAL_POTS, nextHarvest, nextWatering, PLANTS, potView,
  ROSEMARY_COST, SEED_ORDER, SNAIL_SNACK_MS, snailCanCare, snailOnDuty, type Bench, type BenchAction, type Can, type CareModel, type Fertilizer } from './potting'
import { PottingTool } from './PottingTool'
import { saveBench } from './potting-store'
import '../styles/potting.css'

export function PottingView({ scene, open, shown, selected, onSelect, onClose, onTree, onChat, onSettings }: {
  scene: LobbyScene | null
  open: boolean
  shown: boolean
  selected: number
  onSelect: (index: number) => void
  onClose: () => void
  onTree: () => void
  onChat: () => void
  onSettings: (opener: HTMLButtonElement) => void
}) {
  const region = useRef<HTMLElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const potButtons = useRef<(HTMLButtonElement | null)[]>([])
  const alive = useRef(false)
  const active = useRef(false)
  const shownRef = useRef(shown)
  shownRef.current = shown
  const opened = useRef(false)
  const session = useRef(0)
  const initialFocus = useRef(false)
  const retryAction = useRef<BenchAction>({ kind: 'open' })
  const [bench, setBench] = useState<Bench | null>(null)
  const [drawer, setDrawer] = useState<'water' | 'feed' | 'seed' | 'expand' | null>(null)
  const focusSeeds = useRef(false)
  const drawerPot = useRef(selected)
  const [modelPreview, setModelPreview] = useState<CareModel | null>(null)
  const [effect, setEffect] = useState<{ model: CareModel; index: number; id: number } | null>(null)
  const [patrolAfter, setPatrolAfter] = useState(0)
  const [snackUntil, setSnackUntil] = useState(0)
  const sequence = useRef(0)
  const [note, setNote] = useState('')
  const [failure, setFailure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sessionReady, setSessionReady] = useState(false)
  const [visible, setVisible] = useState(() => !document.hidden)
  const [now, setNow] = useState(Date.now)
  const at = bench ? benchTime(bench, now) : now
  const potCount = bench?.pots.length ?? INITIAL_POTS
  const pot = bench?.pots[selected] ?? null
  const current = pot ? potView(pot, at) : null
  const equipped = bench?.can ?? 0
  const unlocked = bench?.canUnlocked ?? 0
  const night = !snailOnDuty(now)
  const resting = now < (bench?.snailRestUntil ?? 0)
  const boosted = !night && now < snackUntil
  const canFertilize = Boolean(pot && feedAvailable(pot, at))
  const needsWater = Boolean(pot && !current?.wet && !current?.ready)
  const working = Boolean(bench && !night && now >= patrolAfter && snailCanCare(bench, now))
  const harvestTarget = working && bench ? nextHarvest(bench, now) : -1
  const tripKind = harvestTarget >= 0 ? 'snail' : 'snail-water'
  const target = harvestTarget >= 0 ? harvestTarget : working && bench ? nextWatering(bench, now) : -1
  const targetBatch = target >= 0 ? bench?.pots[target]?.batch : undefined
  const travelling = targetBatch !== undefined && sessionReady && shown && visible && !busy && !failure

  const submit = useCallback(async (action: BenchAction) => {
    if (!alive.current || active.current) return
    active.current = true
    const autonomous = action.kind === 'snail' || action.kind === 'snail-water'
    const token = session.current
    retryAction.current = autonomous ? { kind: 'read' } : action
    setBusy(true)
    setFailure(false)
    try {
      const result = await saveBench(action, () => alive.current &&
        (!autonomous || (session.current === token && shownRef.current && !document.hidden)))
      if (!alive.current || !result) return
      setBench(result.bench)
      setNow(Date.now())
      if (result.note) setNote(result.note)
      if (result.effect) setEffect({ ...result.effect, id: ++sequence.current })
    } catch {
      if (alive.current) setFailure(true)
    } finally {
      active.current = false
      if (alive.current) setBusy(false)
    }
  }, [])

  useEffect(() => {
    alive.current = true
    // 首页也看得到自己种的盆；这里仅查档，不补结算。
    void submit({ kind: 'read' })
    return () => { alive.current = false }
  }, [submit])

  useEffect(() => {
    if (!open) {
      opened.current = false
      session.current += 1
      setSessionReady(false)
      initialFocus.current = false
      setDrawer(null)
      setModelPreview(null)
      setEffect(null)
      setNote('')
      return
    }
    if (!shown || busy || active.current || opened.current) return
    opened.current = true
    setPatrolAfter(Date.now() + 8_000)
    // 暂时去聊天或设置不算关园，避免重入多做一次离线结算。
    const token = ++session.current
    void submit({ kind: 'open' }).then(() => {
      if (alive.current && session.current === token) setSessionReady(true)
    })
  }, [open, shown, busy, submit])

  useLayoutEffect(() => {
    if (shown && !initialFocus.current) {
      initialFocus.current = true
      ;(potButtons.current[selected] ?? back.current)?.focus({ preventScroll: true })
    }
  }, [shown, selected])

  useEffect(() => {
    const onVisibility = (): void => {
      setVisible(!document.hidden)
      if (!document.hidden) setNow(Date.now())
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  useEffect(() => {
    if (!visible || !shown || !bench) return
    let timer = 0
    function update() {
      const clock = Date.now()
      const fast = bench?.pots.some((p) => p?.tutorial && potView(p, clock).wet && !potView(p, clock).ready)
      setNow(clock)
      const waiting = clock < patrolAfter || (bench?.snailRestUntil ?? 0) > clock || clock < snackUntil
      timer = window.setTimeout(update, fast || waiting ? 1000 : snailOnDuty(clock) ? 5000 : 10_000)
    }
    update()
    return () => window.clearTimeout(timer)
  }, [bench, shown, visible, patrolAfter, snackUntil])

  useLayoutEffect(() => {
    if (drawerPot.current !== selected) {
      drawerPot.current = selected
      if (drawer !== 'expand') { setDrawer(null); setModelPreview(null) }
      setNote('')
    } else if ((drawer === 'seed' && pot) || (drawer === 'feed' && !canFertilize) || (drawer === 'water' && !needsWater)) {
      if (shown && region.current?.querySelector('#potting-shelf')?.contains(document.activeElement)) {
        region.current?.querySelector<HTMLButtonElement>('#potting-primary')?.focus({ preventScroll: true })
      }
      setDrawer(null)
      setModelPreview(null)
    } else if (shown && drawer === 'seed' && focusSeeds.current) {
      focusSeeds.current = false
      region.current?.querySelector<HTMLButtonElement>('#potting-seed-calendula')?.focus({ preventScroll: true })
    }
  }, [selected, drawer, pot, canFertilize, needsWater, shown])

  useLayoutEffect(() => {
    scene?.setPotting({
      pots: bench?.pots.map((item) => item ? { plant: item.plant, ...potView(item, at) } : null) ?? [],
      active: shown && visible,
      expanded: Boolean(drawer),
      resting,
      night, boosted,
      preview: drawer === 'feed' && canFertilize ? modelPreview ?? FERTILIZERS[0].model
        : needsWater ? (drawer === 'water' ? modelPreview ?? CANS[equipped].model : CANS[equipped].model) : null,
      effect,
      trip: travelling ? { target, batch: targetBatch, kind: tripKind, arrive: () => {
        if (shownRef.current) void submit({ kind: tripKind, index: target, batch: targetBatch })
      } } : null,
    })
  }, [scene, bench, at, shown, visible, travelling, target, targetBatch, tripKind, submit, drawer, resting, night, boosted, needsWater, canFertilize, modelPreview, equipped, effect])

  const choose = (index: number): void => {
    onSelect(index)
    potButtons.current[index]?.focus({ preventScroll: true })
  }

  const toolsUnavailable = !bench || !sessionReady || busy || failure
  const hasExtraPots = potCount === EXPANDED_POTS
  const expansionUnavailable = toolsUnavailable || hasExtraPots || (bench?.drops ?? 0) < EXPANSION_COST
  const actionUnavailable = toolsUnavailable || Boolean(pot && !current?.ready && !needsWater && !canFertilize)
  const toggleDrawer = (next: NonNullable<typeof drawer>): void => {
    const wants = next === drawer ? null : next
    focusSeeds.current = wants === 'seed'
    setDrawer(wants)
    setModelPreview(wants === 'feed' ? FERTILIZERS[0].model : null)
  }
  const primary = (): void => {
    if (actionUnavailable) return
    if (!pot) toggleDrawer('seed')
    else if (current?.ready || needsWater) void submit({ kind: current?.ready ? 'pick' : 'water', index: selected, batch: pot.batch })
    else if (canFertilize) toggleDrawer('feed')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (!shown || event.altKey || event.metaKey || event.ctrlKey) return
    if (event.key === 'Escape' && drawer) {
      event.preventDefault()
      const trigger = drawer === 'seed' || drawer === 'feed' ? '#potting-primary' : `#potting-${drawer}-shelf`
      region.current?.querySelector<HTMLButtonElement>(trigger)?.focus({ preventScroll: true })
      toggleDrawer(drawer)
      return
    }
    if (event.key === 'Home' && !(event.target instanceof HTMLInputElement)) {
      event.preventDefault()
      onClose()
      return
    }
    if (/^[1-6]$/.test(event.key) && Number(event.key) <= potCount) {
      event.preventDefault()
      choose(Number(event.key) - 1)
      return
    }
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.potting-pin')
    if (!button) return
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault()
      const next = adjacentPot(Number(button.dataset.index), event.key, potCount)
      if (next !== undefined) choose(next)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (!event.repeat && selected === Number(button.dataset.index)) primary()
    }
  }

  const title = pot ? PLANTS[pot.plant].name : '空陶盆'
  const primaryTool = !pot ? 'seeds' : current?.ready ? 'pick' : needsWater ? CANS[equipped].model : canFertilize ? 'FeedBasic' : 'sprout'
  const actionLabel = !pot ? '选种子' : current?.ready ? '采摘' : needsWater ? '浇水' : canFertilize ? '施肥' : '等它长大'
  const snailLabel = night ? '夜里在窝里休息' : travelling ? `去${tripKind === 'snail' ? '采摘' : '浇水'} · ${target + 1} 号盆`
    : boosted ? '吃完点心，爬得快一点' : resting ? '在窝里歇一会儿' : '在木台上慢慢逛'
  const feedSnail = (): void => {
    const clock = Date.now()
    if (!snailOnDuty(clock) || clock < snackUntil) return
    setNow(clock)
    setSnackUntil(clock + SNAIL_SNACK_MS)
  }
  const retry = (): void => {
    const opener = document.activeElement
    const action = retryAction.current
    void submit(action).then(() => {
      if (shownRef.current && document.activeElement === document.body && opener && !opener.isConnected) {
        const next = action.kind === 'expand'
          ? (drawer === 'expand' ? '#potting-expand' : '#potting-expand-shelf')
          : action.kind === 'exchange' ? '#potting-seed-rosemary' : action.kind === 'plant' ? `#potting-seed-${action.plant}` : action.kind === 'equip-can' ? `#potting-can-${action.tier}`
          : action.kind === 'fertilize' ? `#potting-feed-${action.tier}` : '#potting-primary'
        ;(region.current?.querySelector<HTMLButtonElement>(next) ?? back.current)?.focus({ preventScroll: true })
      }
    })
  }

  return (
    <section className="potting-view" hidden={!shown} ref={region} aria-labelledby="potting-title" onKeyDown={onKeyDown}>
      <header className="potting-top">
        <button ref={back} className="potting-button potting-nav" type="button" aria-label="返回庭院" title="返回庭院" onClick={onClose}><PottingTool kind="back" /></button>
        <div className="potting-title">
          <h2 id="potting-title">盆栽小园</h2>
        </div>
        <span className="potting-balance"><PottingTool kind="dew" />{bench ? <><strong>{bench.drops}</strong> 滴露珠</> : '露珠 —'}</span>
        <button className="potting-button potting-nav potting-expansion-nav" type="button" id="potting-expand-shelf"
          aria-expanded={drawer === 'expand'} aria-controls="potting-shelf"
          aria-label={hasExtraPots ? '查看已解锁的六盆' : '扩盆'} title={hasExtraPots ? '查看已解锁的六盆' : '扩盆'}
          onClick={() => toggleDrawer('expand')}>
          <PottingTool kind="expand" /><span aria-hidden="true">{hasExtraPots ? '六盆' : '扩盆'}</span>
        </button>
        <button className="potting-button potting-nav potting-tree" type="button" aria-label="去看院树" title="去看院树" onClick={onTree}><PottingTool kind="tree" /></button>
        <button className="potting-button potting-nav potting-chat" type="button" aria-label="聊聊天" title="聊聊天" onClick={onChat}><PottingTool kind="chat" /></button>
        <button className="potting-button potting-nav" type="button" aria-label="设置" title="设置" onClick={(event) => onSettings(event.currentTarget)}><PottingTool kind="settings" /></button>
      </header>
      <div className="potting-pins" role="group" aria-label={`场景盆位，方向键或数字 1 至 ${potCount} 选盆，回车照料`}>
        {Array.from({length: potCount}, (_, index) => {
          const item = bench?.pots[index] ?? null
          const state = item ? potView(item, at) : null
          return (
            <button key={index} ref={(node) => { potButtons.current[index] = node }} data-index={index}
              className="potting-pin" type="button" aria-pressed={selected === index}
              tabIndex={selected === index ? 0 : -1} onClick={() => choose(index)}
              aria-label={`盆 ${index + 1}，${item ? PLANTS[item.plant].name : '空陶盆'}，${state?.note ?? (bench ? '可以播种' : '记录未就绪')}`}>
              {index + 1}{state?.ready && <span aria-hidden="true" className="potting-pin-ready" />}
            </button>
          )
        })}
      </div>
      <div className="potting-dock" data-no-orbit>
        {bench && <>
          <div className="potting-care">
            <div className="potting-current">
              <h3><span>{selected + 1} 号盆</span>{title}</h3>
              <p>{!pot ? '挑一种喜欢的种下吧。' : current?.ready ? `可以采摘 · ${PLANTS[pot.plant].drops} 滴露珠`
                : needsWater ? current?.note : `土是湿的 · ${current?.note}`}</p>
            </div>
            <div className="potting-tools">
              {needsWater && <button className="potting-tool" type="button" id="potting-water-shelf" aria-expanded={drawer === 'water'}
                aria-controls="potting-shelf" onClick={() => toggleDrawer('water')}>
                <PottingTool kind={CANS[equipped].model} /><span>换水壶</span>
              </button>}
              <button className="potting-tool potting-primary" type="button" id="potting-primary" aria-disabled={actionUnavailable}
                data-mode={!pot ? 'seed' : canFertilize ? 'feed' : undefined}
                aria-controls={!pot || canFertilize ? 'potting-shelf' : undefined}
                aria-expanded={!pot ? drawer === 'seed' : canFertilize ? drawer === 'feed' : undefined}
                aria-label={needsWater ? `用${CANS[equipped].name}浇水` : actionLabel} onClick={primary}>
                <PottingTool kind={primaryTool} /><span>{actionLabel}</span>
              </button>
            </div>
          </div>
          <div className="potting-shelf" id="potting-shelf" hidden={!drawer}
            role="group" aria-label={drawer === 'expand' ? '扩盆' : drawer === 'water' ? '四把水壶' : drawer === 'feed' ? '三种肥料' : '选种子'}>
            {drawer === 'water' && <div className="potting-choices potting-cans">
              {CANS.map((can, level) => {
                const tier = level as Can
                const locked = tier > unlocked
                const disabled = toolsUnavailable || (locked && (tier > unlocked + 1 || bench.drops < can.cost))
                const price = equipped === tier ? '正在用' : !locked ? '已收录' : tier > unlocked + 1 ? `需前一级 · ${can.cost} 滴` : `${can.cost} 滴露珠`
                return <button key={can.model} id={`potting-can-${tier}`} className="potting-item" type="button"
                  data-preview={(modelPreview ?? CANS[equipped].model) === can.model || undefined}
                  aria-pressed={equipped === tier} aria-disabled={disabled} aria-label={`${can.name}，${can.help}，${price}`}
                  title={can.help} onFocus={() => setModelPreview(can.model)}
                  onPointerEnter={() => setModelPreview(can.model)}
                  onClick={() => { setModelPreview(can.model); if (!disabled) void submit({ kind: 'equip-can', tier }) }}>
                  <PottingTool kind={can.model} /><span className="potting-item-copy"><strong>{can.name}</strong><small>{can.summary}</small><em>{price}</em></span>
                </button>
              })}
            </div>}
            {drawer === 'feed' && <>
              <p id="potting-feed-tip">每茬只施一次；使用时扣露珠。</p>
              <div className="potting-choices potting-feeds">
                {FERTILIZERS.map((feed, level) => {
                  const tier = level as Fertilizer
                  const disabled = toolsUnavailable || !pot || !feedAvailable(pot, at) || bench.drops < feed.cost
                  return <button key={feed.model} id={`potting-feed-${tier}`} className="potting-item" type="button"
                    data-preview={modelPreview === feed.model || undefined}
                    aria-label={`${feed.name}，${feed.help}，${feed.cost} 滴露珠`} aria-describedby="potting-feed-tip" aria-disabled={disabled}
                    onFocus={() => setModelPreview(feed.model)}
                    onPointerEnter={() => setModelPreview(feed.model)}
                    onClick={() => { setModelPreview(feed.model); if (!disabled && pot) void submit({ kind: 'fertilize', index: selected, batch: pot.batch, tier }) }}>
                    <PottingTool kind={feed.model} /><span className="potting-item-copy"><strong>{feed.name}</strong><small>{feed.help}</small><em>{feed.cost} 滴露珠</em></span>
                  </button>
                })}
              </div>
            </>}
            {drawer === 'seed' && <>
              <p className="potting-shelf-hint">选中后直接种在 {selected + 1} 号盆。</p>
              <div className="potting-choices potting-seeds">
                {SEED_ORDER.map((plant) => {
                  const locked = plant === 'rosemary' && !bench.rosemary
                  const profile = PLANTS[plant]
                  const disabled = toolsUnavailable || Boolean(pot) || (locked && bench.drops < ROSEMARY_COST)
                  const firstFlower = plant === 'calendula' && !bench.tutorialUsed
                  const growth = firstFlower ? '约 1 分钟' : `${profile.hours} 小时`
                  const details = locked ? (disabled && bench.drops < ROSEMARY_COST ? `差 ${ROSEMARY_COST - bench.drops} 滴` : `兑换 ${ROSEMARY_COST} 滴`)
                    : `${growth} · ${profile.drops} 滴`
                  return <button key={plant} id={`potting-seed-${plant}`} className="potting-item potting-seed-item" type="button"
                    aria-disabled={disabled}
                    aria-label={locked ? `兑换${profile.name}，需 ${ROSEMARY_COST} 滴露珠${bench.drops < ROSEMARY_COST ? `，${details}` : ''}`
                      : `种${profile.name}，浇水后约 ${firstFlower ? '1 分钟' : growth} 成熟，可收 ${profile.drops} 滴露珠`}
                    onClick={() => { if (!disabled) void submit(locked ? { kind: 'exchange' } : { kind: 'plant', index: selected, plant }) }}>
                    <PottingTool kind={plant} /><strong>{profile.name}</strong><small>{details}</small>
                  </button>
                })}
              </div>
            </>}
            {drawer === 'expand' && <div className="potting-exchange potting-expansion">
              <div>
                <h4>{hasExtraPots ? '小园已扩至六盆' : '给木台加两只陶盆'}</h4>
                <p id="potting-expansion-tip">{hasExtraPots ? '可以按 5、6 选新盆，原来的四盆没有挪动。'
                  : bench.drops < EXPANSION_COST ? `一次兑换，还差 ${EXPANSION_COST - bench.drops} 滴露珠。`
                    : '只付一次，原来的四盆不搬动。'}</p>
              </div>
              <button className="potting-button potting-exchange-action" type="button" id="potting-expand"
                aria-disabled={expansionUnavailable} aria-describedby="potting-expansion-tip"
                onClick={() => { if (!expansionUnavailable) void submit({ kind: 'expand' }) }}>
                <PottingTool kind="expand" /><span>{hasExtraPots ? '已扩盆' : `用 ${EXPANSION_COST} 滴扩盆`}</span>
              </button>
            </div>}
          </div>
        </>}
        <div className="potting-feedback">
          <p role="status">{failure ? (bench ? '这次没能保存，尚未记账。' : '盆栽记录没能打开，原记录没有改动。') :
            !sessionReady || !bench ? '正在打开盆栽记录…' : note || `点陶盆或按 1–${potCount} 换盆`}</p>
          {bench && !failure && <div className="potting-snail">
            <span className="potting-snail-status"><PottingTool kind="snail" />{snailLabel}</span>
            <button className="potting-button potting-snack" type="button" aria-disabled={night || boosted}
              title={night ? '白天再来喂它' : boosted ? '它刚吃过点心' : '免费喂一颗小点心'}
              onClick={feedSnail}><PottingTool kind="snack" />喂蜗牛</button>
          </div>}
          {failure && <button className="potting-button" type="button" onClick={retry}>重试</button>}
        </div>
      </div>
    </section>
  )
}
