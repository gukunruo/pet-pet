// 捏宠工坊：用对话生成或调整宠物的名字、配色、小配饰与说话风格；也可以从内置形象里挑，
// 或者手动微调。小院就绪且宠物在院里时，左边的三维特写会实时更新。
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { modelConfigured, modelUsable } from '../../shared/ai'
import { PET_EYE_OPTIONS, PET_PRESETS, PET_SHELF_MAX, PET_SIGNATURE_LABELS, PET_SIZE_MAX, PET_SIZE_MIN, samePetProfile, type PetPreset, type PetProfile, type SavedPet } from '../../shared/pet-profile'
import type { ModelConfig, OutfitItem, OutfitState } from '../../shared/types'
import { getApi } from './bridge'
import { OUTFIT_ITEMS } from './garden'
import { IconChevron } from './icons'
import '../styles/studio.css'

interface Props {
  open: boolean
  onClose(): void
  profile: PetProfile
  model: ModelConfig
  modelDestination: string
  outfit: OutfitState
  reduced: boolean
  sceneAvailability: 'loading' | 'ready' | 'failed'
  petOnDesktop: boolean
  movingPet: boolean
  moveError: string | null
  onBringPetBack(): void
  onChangeProfile(next: PetProfile): void
  onOutfit(item: OutfitItem): void
  /** 换了形象时让左边的宠物蹦一下，给一点即时反馈。 */
  onReact(): void
  onAction(action: 'signature' | 'walk'): void
  /** 没有配置模型时，直接去设置的「模型与语音」页。 */
  onOpenModelSettings(opener: HTMLButtonElement): void
  /** 我的档案：保存下来的几套设定，可以切换和删除。 */
  savedPets: SavedPet[]
  onSavePet(profile: PetProfile): Promise<boolean>
  onDeletePet(id: string): Promise<boolean>
  onRestorePet(pet: SavedPet, index: number): Promise<boolean>
}

interface ChatItem {
  id: number
  role: 'user' | 'assistant'
  content: string
  tone?: 'warn'
  /** 失败的那句话：点「再试一次」时原样重发。 */
  retry?: string
}

const SUGGESTIONS = ['做一只奶黄色的小龙，贪吃又粘人', '换成白色软乎乎的小兔，说话轻一点', '把围巾换成蓝色，加一对小翅膀', '体型小一点，换一双笑眯眯的眼睛，再挂个铃铛', '叫它团子，性格安静一点']

const FEATURE_WORDS: [keyof Pick<PetProfile, 'horns' | 'tail' | 'wings' | 'bell' | 'bow'>, string][] = [
  ['horns', '小角'],
  ['tail', '尾巴'],
  ['wings', '小翅膀'],
  ['bell', '铃铛'],
  ['bow', '蝴蝶结'],
]

// 和档案栏内边距一致，为选中描边留空间。
const SHELF_EDGE = 3
const SCROLL_TOLERANCE = 1

function revealShelfCard(list: HTMLDivElement, card: HTMLElement): void {
  const start = card.offsetLeft - SHELF_EDGE
  const end = card.offsetLeft + card.offsetWidth + SHELF_EDGE
  if (start < list.scrollLeft - SCROLL_TOLERANCE) list.scrollLeft = start
  else if (end > list.scrollLeft + list.clientWidth + SCROLL_TOLERANCE) list.scrollLeft = end - list.clientWidth
}

let nextMessageId = 1

export function PetStudioDialog({ open, onClose, profile, model, modelDestination, outfit, reduced, sceneAvailability, petOnDesktop, movingPet, moveError, onBringPetBack, onChangeProfile, onOutfit, onReact, onAction, onOpenModelSettings, savedPets, onSavePet, onDeletePet, onRestorePet }: Props): ReactNode {
  const [local, setLocal] = useState<PetProfile>(profile)
  const [messages, setMessages] = useState<ChatItem[]>([
    { id: nextMessageId++, role: 'assistant', content: '想让我变成什么样？说说名字、颜色、性格或者想要的小配饰，也可以直接从上面的内置形象里挑一个。' },
  ])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failedSave, setFailedSave] = useState<PetProfile | null>(null)
  const savePending = useRef(false)
  const [shelfFeedback, setShelfFeedback] = useState<{
    kind: 'deleting' | 'deleted' | 'delete-error' | 'restoring' | 'restored' | 'restore-error'
    id: string
    name: string
  } | null>(null)
  // 只记最近一次确认的删除。不设倒计时，也不把撤销记录写进档案。
  const [undo, setUndo] = useState<{ pet: SavedPet; index: number } | null>(null)
  const shelfEditPending = useRef(false)
  const deleteFocus = useRef<{ id: string; index: number; button: HTMLButtonElement; keyboard: boolean } | null>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  const undoFocus = useRef<{ id: string; button: HTMLButtonElement } | null>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const shelfList = useRef<HTMLDivElement>(null)
  const shelfNav = useRef<HTMLDivElement>(null)
  const [shelfOverflow, setShelfOverflow] = useState({ previous: false, next: false })
  const modelIdentity = JSON.stringify([modelDestination, model.apiKey])
  const lastModel = useRef(modelIdentity)
  const modelRevision = useRef(0)
  useLayoutEffect(() => {
    if (lastModel.current === modelIdentity) return
    lastModel.current = modelIdentity
    modelRevision.current++
    setBusy(false)
    setMessages([{ id: nextMessageId++, role: 'assistant', content: '工坊模型已更换。原对话不会发给新模型，当前形象和输入还在。', tone: 'warn' }])
  }, [modelIdentity])
  const backRef = useRef<HTMLButtonElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const pending = useRef<PetProfile | null>(null)
  const timer = useRef(0)
  const localRef = useRef(local)
  localRef.current = local
  const changeRef = useRef(onChangeProfile)
  changeRef.current = onChangeProfile

  // 外面的形象变了（例如桌宠换了、设置同步回来）时跟上；自己刚改的还没保存时不覆盖。
  useEffect(() => {
    if (!pending.current) setLocal(profile)
  }, [profile])

  useLayoutEffect(() => {
    if (open) backRef.current?.focus({ preventScroll: true })
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    const list = shelfList.current
    const sync = (): void => {
      const left = list?.scrollLeft ?? 0
      const previous = left > SCROLL_TOLERANCE
      const next = !!list && list.scrollWidth - list.clientWidth - left > SCROLL_TOLERANCE
      // 能完整放下时收起翻阅入口；若正在操作该入口，把焦点留在档案栏。
      if (!previous && !next && shelfNav.current?.contains(document.activeElement)) {
        saveButton.current?.focus({ preventScroll: true })
      }
      setShelfOverflow((before) => before.previous === previous && before.next === next ? before : { previous, next })
    }
    sync()
    if (!list) return
    const observer = new ResizeObserver(sync)
    observer.observe(list)
    for (const card of list.children) observer.observe(card)
    list.addEventListener('scroll', sync, { passive: true })
    return () => {
      observer.disconnect()
      list.removeEventListener('scroll', sync)
    }
  }, [open, savedPets])

  useLayoutEffect(() => {
    const anchor = deleteFocus.current
    if (!anchor || shelfFeedback?.kind !== 'deleted' || savedPets.some((pet) => pet.id === anchor.id)) return
    deleteFocus.current = null
    // 键盘删除后可直接撤销；鼠标继续沿用相邻档案。用户已移焦时不抢焦。
    if (!open || document.activeElement !== document.body) return
    const cards = shelfList.current?.querySelectorAll<HTMLButtonElement>('.studio-saved-main')
    const neighbor = cards?.[Math.min(anchor.index, savedPets.length - 1)]
    const target = (anchor.keyboard ? undoButton.current : null) ?? (neighbor && !neighbor.disabled ? neighbor : saveButton.current)
    target?.focus()
  }, [open, savedPets, shelfFeedback])

  useLayoutEffect(() => {
    const anchor = undoFocus.current
    if (!anchor || shelfFeedback?.kind !== 'restored') return
    const index = savedPets.findIndex((pet) => pet.id === anchor.id)
    if (index < 0) return
    undoFocus.current = null
    if (!open || document.activeElement !== document.body) return
    const card = shelfList.current?.querySelectorAll<HTMLButtonElement>('.studio-saved-main')[index]
    const target = card && !card.disabled ? card : saveButton.current
    target?.focus()
  }, [open, savedPets, shelfFeedback])

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => logRef.current?.scrollTo({ top: logRef.current.scrollHeight }))
    }
  }, [open, messages, busy])

  useLayoutEffect(() => {
    if (!open) return undefined
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // 关掉工坊或卸载时，把还没提交的改动补交上去。
  useEffect(() => {
    if (open) return
    const waiting = pending.current
    if (!waiting) return
    pending.current = null
    window.clearTimeout(timer.current)
    changeRef.current(waiting)
  }, [open])

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      const waiting = pending.current
      if (waiting) changeRef.current(waiting)
    },
    [],
  )

  const commit = (next: PetProfile, immediate = false): void => {
    setLocal(next)
    pending.current = next
    window.clearTimeout(timer.current)
    if (immediate) {
      pending.current = null
      changeRef.current(next)
      return
    }
    timer.current = window.setTimeout(() => {
      const waiting = pending.current
      pending.current = null
      if (waiting) changeRef.current(waiting)
    }, 140)
  }

  const push = (role: ChatItem['role'], content: string, tone?: ChatItem['tone'], retry?: string): void => {
    setMessages((now) => [...now, { id: nextMessageId++, role, content, tone, retry }])
  }

  const applyPreset = (preset: PetPreset): void => {
    if (busy) return
    commit({ ...preset.profile }, true)
    onReact()
    push('assistant', `已经换成「${preset.label}」了，${preset.note.split(' · ')[1] ?? preset.note}。还可以继续说想改哪里，比如颜色或性格。`)
    // 让下一次保存时从新档案出发
    pending.current = null
  }

  const configured = modelUsable(model)
  const needsKey = !configured && modelConfigured(model)

  /** 让模型生成一份新设定。auto 表示已经自动重试过一次，再失败就把「再试一次」按钮交给用户。 */
  const runDesign = async (instruction: string, auto = false, revision = modelRevision.current): Promise<void> => {
    if (revision !== modelRevision.current) return
    setBusy(true)
    const history = messages.filter((item) => !item.tone).slice(-8).map(({ role, content }) => ({ role, content }))
    try {
      const result = await getApi().designPet({ instruction, history }, modelDestination)
      if (revision !== modelRevision.current) return
      if (result.ok && result.profile) {
        commit(result.profile, true)
        pending.current = null
        onReact()
        push('assistant', result.reply || '已经按你说的调整好了。')
      } else {
        const reason = result.error ?? '请再试一次'
        const transient = /超时|连不上|暂时不可用|频繁/.test(reason)
        if (!auto && transient) {
          push('assistant', '网络有点慢，正在悄悄再试一次…')
          await new Promise((resolve) => window.setTimeout(resolve, 700))
          await runDesign(instruction, true, revision)
          return
        }
        push('assistant', `没能生成新的设定：${reason}。可以点「再试一次」、换个说法，或者先手动微调。`, 'warn', instruction)
      }
    } catch {
      if (revision !== modelRevision.current) return
      if (!auto) {
        push('assistant', '网络有点慢，正在悄悄再试一次…')
        await new Promise((resolve) => window.setTimeout(resolve, 700))
        await runDesign(instruction, true, revision)
        return
      }
      push('assistant', '调用模型时出了点问题，请检查模型设置后再点「再试一次」。', 'warn', instruction)
    } finally {
      if (revision === modelRevision.current) setBusy(false)
    }
  }

  const send = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault()
    const instruction = input.trim()
    if (!instruction || busy) return
    push('user', instruction)
    setInput('')
    if (!configured) {
      push(
        'assistant',
        needsKey
          ? '还没有填写 API Key。可以先挑一个内置形象、在下面手动微调，或者去「设置 → 模型与语音」填上 Key 并测试接口。'
          : '还没有配置模型 API。可以先挑一个内置形象、在下面手动微调，或者去「设置 → 模型与语音」配置并测试接口。',
        'warn',
      )
      return
    }
    await runDesign(instruction)
  }

  const patch = (values: Partial<PetProfile>): void => commit({ ...localRef.current, ...values })
  const activePreset = PET_PRESETS.find((preset) => samePetProfile(preset.profile, local))?.id ?? null
  const browseShelf = (direction: -1 | 1): void => {
    const list = shelfList.current
    if (!list || !(direction < 0 ? shelfOverflow.previous : shelfOverflow.next)) return
    const cards = Array.from(list.querySelectorAll<HTMLElement>('.studio-saved'))
    const left = list.scrollLeft
    const right = left + list.clientWidth
    // 从边缘第一张没露全的档案接着看，不按固定像素跳过长名字的卡片。
    const card = direction < 0
      ? cards.reverse().find((item) => item.offsetLeft - SHELF_EDGE < left - SCROLL_TOLERANCE)
      : cards.find((item) => item.offsetLeft + item.offsetWidth + SHELF_EDGE > right + SCROLL_TOLERANCE)
    if (!card) return
    list.scrollLeft = direction < 0
      ? card.offsetLeft + card.offsetWidth + SHELF_EDGE - list.clientWidth
      : card.offsetLeft - SHELF_EDGE
  }

  const alreadySaved = savedPets.some((pet) => samePetProfile(pet.profile, local))
  const shelfFull = savedPets.length >= PET_SHELF_MAX
  const deleting = shelfFeedback?.kind === 'deleting'
  const restoring = shelfFeedback?.kind === 'restoring'
  const saveUnavailable = busy || saving || deleting || restoring || shelfFull || alreadySaved
  const editUnavailable = busy || saving || deleting || restoring
  const undoDuplicate = undo && savedPets.some((pet) => samePetProfile(pet.profile, undo.pet.profile))
  const undoUnavailable = editUnavailable || shelfFull || !!undoDuplicate
  const undoName = undo?.pet.profile.name
  const undoLabel = restoring ? '正在恢复…' : shelfFeedback?.kind === 'restore-error' ? '重试撤销' : '撤销删除'
  let shelfStatus = ''
  switch (shelfFeedback?.kind) {
    case 'deleting': shelfStatus = `正在删除「${shelfFeedback.name}」…`; break
    case 'delete-error': shelfStatus = `没有删除「${shelfFeedback.name}」，可再次点击删除。`; break
    case 'restoring': shelfStatus = `正在恢复「${shelfFeedback.name}」…`; break
    case 'restore-error': shelfStatus = `没有恢复「${shelfFeedback.name}」，可以重试。`; break
    case 'restored': shelfStatus = `已恢复档案「${shelfFeedback.name}」。当前形象不变。`; break
    default:
      if (undoName && shelfFull) shelfStatus = `档案已满，无法恢复「${undoName}」。`
      else if (undoName && undoDuplicate) shelfStatus = `「${undoName}」已存入档案，无需恢复。`
      else if (undoName) shelfStatus = `已删除档案「${undoName}」。当前形象不变。`
  }
  const saveFailed = !saving && !shelfFull && !alreadySaved && samePetProfile(failedSave, local)
  const saveCurrent = async (): Promise<void> => {
    // 保留保存按钮焦点，但在请求结束前拦截重复点击和按键。
    if (saveUnavailable || savePending.current || shelfEditPending.current) return
    const snapshot = { ...localRef.current }
    savePending.current = true
    setSaving(true)
    setFailedSave(null)
    setShelfFeedback(null)
    try {
      if (await onSavePet(snapshot)) {
        push('assistant', `已经把这套「${snapshot.name}」存进我的档案了，以后点一下就能换回来。`)
      } else {
        setFailedSave(snapshot)
      }
    } catch {
      setFailedSave(snapshot)
    } finally {
      savePending.current = false
      setSaving(false)
    }
  }
  const deleteSaved = async (pet: SavedPet, index: number, button: HTMLButtonElement): Promise<void> => {
    // 保存、删除和撤销都提交整份档案列表，不让写入彼此覆盖。
    if (editUnavailable || savePending.current || shelfEditPending.current) return
    const { id, profile: { name } } = pet
    shelfEditPending.current = true
    deleteFocus.current = document.activeElement === button ? { id, index, button, keyboard: button.matches(':focus-visible') } : null
    setShelfFeedback({ kind: 'deleting', id, name })
    let deleted = false
    try {
      deleted = await onDeletePet(id)
    } catch {
      // 未确认删除时保留原按钮与先前的撤销项。
    } finally {
      if (deleted) setUndo({ pet, index })
      else deleteFocus.current = null
      shelfEditPending.current = false
      setShelfFeedback({ kind: deleted ? 'deleted' : 'delete-error', id, name })
    }
  }
  const undoDelete = async (button: HTMLButtonElement): Promise<void> => {
    if (!undo || undoUnavailable || savePending.current || shelfEditPending.current) return
    const { pet, index } = undo
    const { id, profile: { name } } = pet
    shelfEditPending.current = true
    undoFocus.current = document.activeElement === button ? { id, button } : null
    setShelfFeedback({ kind: 'restoring', id, name })
    let restored = false
    try {
      restored = await onRestorePet(pet, index)
    } catch {
      // 未确认恢复时保留撤销按钮，可在原位重试。
    } finally {
      if (restored) setUndo(null)
      else undoFocus.current = null
      shelfEditPending.current = false
      setShelfFeedback({ kind: restored ? 'restored' : 'restore-error', id, name })
    }
  }
  const sceneReady = sceneAvailability === 'ready'
  // 没有可用的三维预览时，编辑照常，但不把桌宠带回空白的小院。
  const primaryUnavailable = !sceneReady || movingPet || (!petOnDesktop && reduced)
  const previewStatus = sceneAvailability === 'loading'
    ? petOnDesktop ? '小院载入后才能带回预览。' : '小院预览正在载入，可以先编辑或保存形象。'
    : sceneAvailability === 'failed'
      ? petOnDesktop
        ? '小院预览暂不可用，请回首页重新载入小院。'
        : '小院预览暂不可用，仍可编辑和保存形象。可回首页重新载入小院。'
      : ''

  return (
    <aside className="studio" data-open={open} data-studio role="dialog" aria-label="捏宠工坊" aria-describedby="studio-preview-note" aria-hidden={!open} inert={!open}>
      <header className="studio-head">
        <div className="studio-head-row">
          <button type="button" className="studio-back" ref={backRef} onClick={onClose}>
            <IconChevron size={17} back />
            桌宠与形象
          </button>
        </div>
        <h2>捏宠工坊</h2>
        <p className="studio-sub" id="studio-preview-note">
          {petOnDesktop ? `${local.name}在桌面上，改动会同步到桌宠。` : sceneReady
            ? `左边是${local.name}现在的样子，改名字、配色、体型、表情或小配饰都会立刻生效。`
            : null}
          <span role="status">{previewStatus}</span>
        </p>
        {(sceneReady || petOnDesktop) && <div className="studio-actions studio-features" role="group" aria-label="宠物预览">
          {/* 同一按钮从带回切为招牌动作，键盘焦点不会落到背景。 */}
          <button type="button" className="studio-chip" data-studio-preview={petOnDesktop ? 'return' : 'signature'}
            aria-disabled={primaryUnavailable}
            aria-describedby={petOnDesktop ? 'studio-preview-note' : undefined}
            onClick={() => {
              if (primaryUnavailable) return
              if (petOnDesktop) onBringPetBack()
              else onAction('signature')
            }}
          >
            {movingPet ? '正在回小院…' : petOnDesktop ? '带回小院预览' : PET_SIGNATURE_LABELS[local.signature ?? local.model]}
          </button>
          {!petOnDesktop && (
            <button type="button" className="studio-chip" disabled={reduced || movingPet} onClick={() => onAction('walk')}>走两步</button>
          )}
          {!petOnDesktop && reduced && <span className="studio-sub">已开启减少动态</span>}
        </div>}
        {sceneReady && petOnDesktop && moveError && <p className="studio-sub studio-preview-error" role="alert">{moveError}</p>}
      </header>

      <div className="studio-body" onFocus={(event) => {
        if (!event.target.matches(':focus-visible')) return
        // 浏览器可能在控件只露出一部分时停止滚动。给完整控件和焦点描边留出空间。
        const body = event.currentTarget
        const viewport = body.getBoundingClientRect()
        const control = event.target.getBoundingClientRect()
        const outlineSpace = 4
        if (control.top < viewport.top + outlineSpace) {
          body.scrollTop += control.top - viewport.top - outlineSpace
        } else if (control.bottom > viewport.bottom - outlineSpace) {
          body.scrollTop += control.bottom - viewport.bottom + outlineSpace
        }
      }}>
        <section className="studio-shelf" aria-label="我的宠物档案">
          <div>
            <div className="studio-shelf-head">
              <span className="studio-features-label">我的档案</span>
              {(shelfOverflow.previous || shelfOverflow.next) && (
                <div className="studio-shelf-nav" ref={shelfNav}>
                  <button
                    type="button"
                    className="studio-chip"
                    aria-label="向左浏览档案"
                    aria-controls="studio-shelf-list"
                    aria-disabled={!shelfOverflow.previous}
                    onClick={() => browseShelf(-1)}
                  >
                    <IconChevron size={14} back />
                  </button>
                  <button
                    type="button"
                    className="studio-chip"
                    aria-label="向右浏览档案"
                    aria-controls="studio-shelf-list"
                    aria-disabled={!shelfOverflow.next}
                    onClick={() => browseShelf(1)}
                  >
                    <IconChevron size={14} />
                  </button>
                </div>
              )}
              <button
                type="button"
                className="studio-chip studio-save"
                ref={saveButton}
                aria-disabled={saveUnavailable}
                aria-describedby={saveFailed ? 'studio-shelf-error' : undefined}
                onClick={() => void saveCurrent()}
              >
                {saving ? '正在保存…' : alreadySaved ? '已保存' : shelfFull ? `已存满 ${PET_SHELF_MAX} 套` : saveFailed ? '重试保存' : '保存当前'}
              </button>
            </div>
            <div className="studio-shelf-feedback">
              <p id="studio-shelf-status" role="status" className={`studio-sub studio-shelf-status${shelfFeedback?.kind.endsWith('-error') ? ' studio-shelf-error' : ''}`}>
                {shelfStatus}
              </p>
              {undo && (
                <button
                  type="button"
                  ref={undoButton}
                  className="studio-chip studio-shelf-undo"
                  aria-label={`${undoLabel} ${undo.pet.profile.name}`}
                  aria-describedby="studio-shelf-status"
                  aria-disabled={undoUnavailable}
                  onBlur={(event) => {
                    if (event.currentTarget.isConnected && undoFocus.current?.button === event.currentTarget) undoFocus.current = null
                  }}
                  onClick={(event) => void undoDelete(event.currentTarget)}
                >
                  {undoLabel}
                </button>
              )}
            </div>
          </div>
          {saveFailed && (
            <p className="studio-sub studio-shelf-error" id="studio-shelf-error" role="alert">
              没有保存到档案。当前形象还在，可以重试。
            </p>
          )}
          {savedPets.length > 0 ? (
            <div id="studio-shelf-list" className="studio-shelf-list" ref={shelfList} onFocusCapture={(event) => {
              const card = event.target.closest<HTMLElement>('.studio-saved')
              if (card && event.target.matches(':focus-visible')) revealShelfCard(event.currentTarget, card)
            }}>
              {savedPets.map((pet, index) => {
                const current = samePetProfile(pet.profile, local)
                return (
                  <span key={pet.id} className="studio-saved" data-active={current}>
                    <button
                      type="button"
                      className="studio-saved-main"
                      aria-pressed={current}
                      disabled={busy}
                      onClick={() => {
                        if (busy || current) return
                        commit({ ...pet.profile }, true)
                        pending.current = null
                        onReact()
                        push('assistant', `已经换回「${pet.profile.name}」了。`)
                      }}
                    >
                      <span className="studio-dots" aria-hidden="true">
                        <i style={{ background: pet.profile.bodyColor }} />
                        <i style={{ background: pet.profile.capColor }} />
                        <i style={{ background: pet.profile.accentColor }} />
                      </span>
                      <strong>{pet.profile.name}</strong>
                      <small>{pet.profile.species}</small>
                    </button>
                    <button
                      type="button"
                      className="studio-saved-del"
                      aria-label={`删除档案 ${pet.profile.name}`}
                      aria-disabled={editUnavailable}
                      aria-describedby={shelfFeedback?.kind === 'delete-error' && shelfFeedback.id === pet.id ? 'studio-shelf-status' : undefined}
                      onBlur={(event) => {
                        if (event.currentTarget.isConnected && deleteFocus.current?.button === event.currentTarget) deleteFocus.current = null
                      }}
                      onClick={(event) => void deleteSaved(pet, index, event.currentTarget)}
                    >
                      ×
                    </button>
                  </span>
                )
              })}
            </div>
          ) : (
            <p className="studio-shelf-empty">调好之后点「保存当前」，最多存 {PET_SHELF_MAX} 套，以后点一下就能换回来。</p>
          )}
        </section>

        <section className="studio-presets" aria-label="内置形象">
          {PET_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="studio-preset"
              data-preset={preset.id}
              aria-pressed={activePreset === preset.id}
              disabled={busy}
              onClick={() => applyPreset(preset)}
            >
              <span className="studio-dots" aria-hidden="true">
                <i style={{ background: preset.profile.bodyColor }} />
                <i style={{ background: preset.profile.capColor }} />
                <i style={{ background: preset.profile.accentColor }} />
              </span>
              <strong>{preset.label}</strong>
              <small>{preset.note}</small>
            </button>
          ))}
        </section>

        <details className="studio-manual" onToggle={(event) => {
          const details = event.currentTarget
          const body = details.closest<HTMLElement>('.studio-body')
          if (details.open && body) {
            // 展开时在薄片内把外观控件带到眼前，保留摘要按钮焦点。
            body.scrollTop += details.getBoundingClientRect().top - body.getBoundingClientRect().top - 6
          }
        }}>
          <summary>手动微调</summary>
          <div className="studio-manual-grid">
            <h3 className="studio-manual-heading">外观</h3>
            <div className="studio-colors">
              {(
                [
                  ['bodyColor', '身体'],
                  ['capColor', local.model === 'naiwa' ? '小角与尾巴' : '头顶'],
                  ['accentColor', '点缀'],
                ] as [keyof Pick<PetProfile, 'bodyColor' | 'capColor' | 'accentColor'>, string][]
              ).map(([key, label]) => (
                <label key={key} className="studio-color">
                  <input type="color" value={local[key]} onChange={(event) => patch({ [key]: event.target.value })} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <label className="studio-field studio-field-wide studio-size">
              <span>
                体型
                <em>
                  {local.size < 0.94 ? '小巧' : local.size > 1.06 ? '大只' : '标准'} · {Math.round(local.size * 100)}%
                </em>
              </span>
              <input type="range" min={PET_SIZE_MIN} max={PET_SIZE_MAX} step={0.02} value={local.size} onChange={(event) => patch({ size: Number(event.target.value) })} />
            </label>
            <div className="studio-features studio-eyes" role="group" aria-label="表情">
              <span className="studio-features-label">表情</span>
              {PET_EYE_OPTIONS.map((option) => (
                <button key={option.id} type="button" className="studio-chip" aria-pressed={local.eyes === option.id} onClick={() => patch({ eyes: option.id })}>
                  {option.label}
                </button>
              ))}
            </div>
            <div className="studio-features" role="group" aria-label="小配饰">
              {FEATURE_WORDS.map(([key, label]) => (
                <button key={key} type="button" className="studio-chip" aria-pressed={local[key]} onClick={() => patch({ [key]: !local[key] })}>
                  {label}
                </button>
              ))}
            </div>
            <div className="studio-features studio-outfit" role="group" aria-label="装扮">
              <span className="studio-features-label">装扮</span>
              {OUTFIT_ITEMS.map((item) => (
                <button key={item.id} type="button" className="studio-chip" aria-pressed={outfit[item.id]} onClick={() => onOutfit(item.id)}>
                  {item.name}
                </button>
              ))}
            </div>
            <h3 className="studio-manual-heading studio-manual-character">名字与性格</h3>
            <label className="studio-field">
              <span>名字</span>
              <input value={local.name} maxLength={8} onChange={(event) => patch({ name: event.target.value })} />
            </label>
            <label className="studio-field">
              <span>物种</span>
              <input value={local.species} maxLength={16} onChange={(event) => patch({ species: event.target.value })} />
            </label>
            <label className="studio-field">
              <span>说话风格</span>
              <input value={local.tone} maxLength={30} onChange={(event) => patch({ tone: event.target.value })} />
            </label>
            <label className="studio-field">
              <span>口头禅</span>
              <input value={local.catchphrase} maxLength={24} onChange={(event) => patch({ catchphrase: event.target.value })} />
            </label>
            <label className="studio-field studio-field-wide">
              <span>性格与背景</span>
              <textarea value={local.persona} maxLength={200} rows={2} onChange={(event) => patch({ persona: event.target.value })} />
            </label>
          </div>
        </details>

        <div className="studio-chat" ref={logRef} role="log" aria-live="polite" aria-label="对话记录">
          {messages.map((item) => (
            <div key={item.id} className="studio-msg" data-role={item.role} data-tone={item.tone}>
              <span>{item.content}</span>
              {item.retry && !busy && (
                <button type="button" className="studio-retry" onClick={() => void runDesign(item.retry!)}>
                  再试一次
                </button>
              )}
            </div>
          ))}
          {busy && (
            <div className="studio-msg studio-typing" data-role="assistant">
              正在想…
            </div>
          )}
        </div>

        {!configured && (
          <div className="studio-notice" role="note">
            <span>{needsKey ? '还没有填写 API Key，对话暂时不可用；内置形象和手动微调照常可用。' : '还没有配置模型 API，对话暂时不可用；内置形象和手动微调照常可用。'}</span>
            <button type="button" className="studio-link" onClick={(event) => onOpenModelSettings(event.currentTarget)}>
              去配置模型
            </button>
          </div>
        )}

        <div className="studio-suggest" aria-label="可以这样对它说">
          {SUGGESTIONS.map((text) => (
            <button
              key={text}
              type="button"
              className="studio-chip"
              disabled={busy}
              onClick={() => {
                setInput(text)
                inputRef.current?.focus()
              }}
            >
              {text}
            </button>
          ))}
        </div>

        <form className="studio-composer" onSubmit={(event) => void send(event)}>
          <input
            ref={inputRef}
            className="studio-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={configured ? `告诉${local.name}你想怎么改，或者想让它变成什么样…` : needsKey ? '在设置里填上 API Key 后，可以在这里对话生成' : '配置模型 API 后可以在这里对话生成'}
            disabled={busy}
            maxLength={400}
            aria-label="对宠物说的话"
          />
          <button type="submit" className="studio-send" disabled={busy || input.trim() === ''}>
            {busy ? '…' : '发送'}
          </button>
        </form>

      </div>
    </aside>
  )
}
