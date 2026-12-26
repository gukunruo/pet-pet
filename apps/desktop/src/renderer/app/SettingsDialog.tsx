import { aiModelsFor } from '../../shared/ai-models'
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { APP_ICON_IDS, appIconName, DEFAULT_APP_ICON, type AppIconId } from '../../shared/app-icon'
import { APP_NAME } from '../../shared/brand'
import { locateErrorMessage } from '../../shared/open-meteo'
import { MAX_CUSTOM_NEWS_TAGS, PET_COMPANION_LEVELS, PET_NEWS_GROUPS, PET_NEWS_TAGS, newsTagKey, normalizeNewsKeyword, sanitizePetCompanion, type PetCompanionIntensity, type PetCompanionPreferences, type PetNewsFormat } from '../../shared/pet-companion'
import { samePetProfile } from '../../shared/pet-profile'
import { DEFAULT_SETTINGS } from '../../shared/settings-schema'
import type { CityCandidate, NightLight, PetDisplayMode, Place, PropSetId, ReduceMotion, SceneMode, Season, Settings, ThemeId, WeatherKind } from '../../shared/types'
import duskIcon from '../../../build/icon-dusk.png'
import graphiteIcon from '../../../build/icon-graphite.png'
import mistIcon from '../../../build/icon-mist.png'
import pineIcon from '../../../build/icon-pine.png'
import monochromeIcon from '../../../build/icon.png'
import { PROP_KINDS, PROP_LIT, propDescription, propName, type PropKind } from '../scene/props'
import { THEMES, themeFor } from '../scene/themeRegistry'
import { getApi } from './bridge'
import { CHARACTER_NAME } from './character'
import { IconAccessibility, IconAppIcon, IconChat, IconChevron, IconClose, IconCloudSun, IconDock, IconHeart, IconKeyboard, IconLandscape, IconNews, IconPalette, IconPostcard, IconSearch, IconSpeaker } from './icons'
import { CityPicker } from './CityPicker'
import { ShortcutList } from './Shortcuts'
import { placeLabel, placeSourceLabel } from './describe'
import { ModelSettings } from './ModelSettings'
import type { Overrides } from './useEnvironment'

interface Props {
  open: boolean
  suspended: boolean
  onClose(): void
  onBackToStudio?: () => void
  /** What to bring into view when the drawer opens: the city, the model page, or nothing for the top. */
  focus: { target: 'city' | 'ai' } | null
  settings: Settings | null
  onSettings(settings: Settings): void
  overrides: Overrides
  onOverride(patch: Partial<Overrides>): void
  /** Local minutes of the place's clock right now. */
  clock: number
  /** What the season and the weather really are, when they are not being previewed. */
  real: { season: string | null; weather: string | null }
  sceneAvailability: 'loading' | 'ready' | 'failed'
  /** 拍下院子这一帧，关闭明信片时把焦点还给入口；返回是否拍摄成功。 */
  onPostcard(opener: HTMLButtonElement): boolean
  /** 打开捏宠工坊（桌宠与形象页里的按钮）。 */
  onOpenStudio(opener: HTMLButtonElement): void
  /** 比例滑杆放在可见全景中，设置只提供入口。 */
  onOpenProportions(opener: HTMLButtonElement): void
  /** 扩展功能里的「再看一遍欢迎提示」：关掉薄片，把首页的欢迎小条再拿出来。 */
  onShowWelcome(): void
}

type PaneId = 'appearance' | 'place' | 'preview' | 'motion' | 'sound' | 'pet' | 'companion' | 'news' | 'ai' | 'extras' | 'shortcuts' | 'app-icon'
type Page = 'root' | PaneId

const PANES: Record<PaneId, { name: string; description: string; Icon: typeof IconSearch }> = {
  appearance: { name: '庭院外观', description: '主题、摆设与场景比例', Icon: IconPalette },
  place: { name: '天气与城市', description: '实况天气使用的地点', Icon: IconCloudSun },
  preview: { name: '场景预览', description: '试看季节、天气与时间', Icon: IconLandscape },
  sound: { name: '环境音', description: '随天气变化的声音和音量', Icon: IconSpeaker },
  pet: { name: '桌宠与形象', description: '捏宠工坊、活动屏幕与勿扰', Icon: IconDock },
  companion: { name: '全天陪伴', description: '主动搭话、搭话强度与关心方式', Icon: IconHeart },
  news: { name: '资讯订阅', description: '订阅标签、自定义关键词与推送形式', Icon: IconNews },
  ai: { name: '模型与语音', description: 'AI 对话、录音转写与回复朗读', Icon: IconChat },
  'app-icon': { name: 'App 图标', description: '选择 Dock 中的图标配色', Icon: IconAppIcon },
  motion: { name: '辅助功能', description: '减少动态与透明效果', Icon: IconAccessibility },
  shortcuts: { name: '键盘快捷键', description: '导航与操作的按键', Icon: IconKeyboard },
  extras: { name: '明信片与导览', description: '生成明信片、重看欢迎提示', Icon: IconPostcard },
}

const PANE_GROUPS: { name: string; ids: PaneId[] }[] = [
  { name: '陪伴与对话', ids: ['companion', 'news', 'ai'] },
  { name: '小院', ids: ['appearance', 'place', 'preview', 'sound', 'extras'] },
  { name: '应用与辅助功能', ids: ['app-icon', 'motion', 'shortcuts'] },
]
const PANE_ORDER: PaneId[] = ['pet', ...PANE_GROUPS.flatMap(({ ids }) => ids)]

/** 搜索设置时，每一页除了标题以外还能被哪些词找到：控件名、选项名、常见的叫法。 */
const PANE_KEYWORDS: Record<PaneId, string[]> = {
  appearance: ['主题', '颜色', '配色', '暖润', '春日', '场景模式', '3D', '微缩', '方块', '沙盒', '摆设', '院中摆设', '石灯笼', '园灯', '夜里点灯', '灯', '小岛', '鲲鹏', '大小', '比例'],
  place: ['城市', '地点', '位置', '定位', '网络定位', '搜索城市', '清除城市', '天气'],
  preview: ['预览', '季节', '春', '夏', '秋', '冬', '天气', '时间', '回到此刻', '天色'],
  motion: ['动态效果', '动效', '动画', '减少动态', '减少透明', '透明', '毛玻璃', '实色', '呼吸', '眨眼', '鲲鹏'],
  sound: ['环境音', '声音', '音量', '雨声', '风声', '雪声', '白噪音', '静音', '关闭声音'],
  pet: ['桌宠', '宠物', '名字', '捏宠', '工坊', '宠物档案', '口头禅', '桌宠活动', '活动屏幕', '单屏', '多屏', '勿扰'],
  companion: ['主动搭话', '主动关心', '日常关心', '搭话强度', '推送强度', '搭话频率', '关心方式', '深夜关心', '前台应用类别', '关心用模型'],
  news: ['推送内容', '标签', '关键词', '文字快讯', '推送报告', '资讯报告', '新闻', 'AI 科技', '八卦', '娱乐', '时政', '国际时事', ...PET_NEWS_GROUPS.map(({ label }) => label), ...PET_NEWS_TAGS.map(({ label }) => label)],
  ai: ['模型', 'API', '接口', '模型与宠物', '对话', '语音', '录音', '转写', '麦克风', '朗读', '自动朗读', '语音回复', '声线'],
  'app-icon': ['Dock', '程序坞', '应用图标', 'Logo', ...APP_ICON_IDS.map(appIconName)],
  extras: ['扩展功能', '明信片', '此刻明信片', '欢迎', '欢迎提示', '重新显示'],
  shortcuts: ['快捷键', '键盘', '按键', '帮助', 'Home', 'Esc', '收起界面'],
}

const APP_ICON_PREVIEWS: Record<AppIconId, string> = {
  monochrome: monochromeIcon,
  pine: pineIcon,
  dusk: duskIcon,
  mist: mistIcon,
  graphite: graphiteIcon,
}

const SEASON_WORD: Record<Season, string> = { spring: '春日', summer: '夏日', autumn: '秋日', winter: '冬日' }

const SEASONS: [Season, string][] = [
  ['spring', '春'],
  ['summer', '夏'],
  ['autumn', '秋'],
  ['winter', '冬'],
]
const WEATHERS: [WeatherKind, string][] = [
  ['sun', '晴'],
  ['partly', '多云'],
  ['cloud', '阴'],
  ['fog', '雾'],
  ['rain', '雨'],
  ['snow', '雪'],
]
const MOTIONS: [ReduceMotion, string][] = [
  ['system', '跟随系统'],
  ['on', '减少动态'],
  ['off', '正常'],
]
const TRANSPARENCIES: [ReduceMotion, string][] = [
  ['system', '跟随系统'],
  ['on', '减少透明'],
  ['off', '正常'],
]
const PET_DISPLAYS: [PetDisplayMode, string][] = [
  ['single', '当前屏幕'],
  ['multiple', '多块屏幕'],
]
const COMPANION_LEVELS = (Object.keys(PET_COMPANION_LEVELS) as PetCompanionIntensity[]).map(
  (id): [PetCompanionIntensity, string] => [id, PET_COMPANION_LEVELS[id].label],
)
const MODES: [SceneMode, string][] = [
  ['diorama', '3D 微缩'],
  ['sandbox', '方块沙盒'],
]

const pad = (value: number): string => String(value).padStart(2, '0')
const hhmm = (minutes: number): string => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
const newsEntry = (): HTMLElement | null =>
  document.getElementById('settings-enable-companion') ?? document.querySelector('#settings-news-subscriptions .news-tag')

/** 设置暂时让位给工坊或明信片时，保留当前页和滚动位置。 */
export function SettingsDialog({ open, suspended, onClose, onBackToStudio, focus, settings, onSettings, overrides, onOverride, clock, real, sceneAvailability, onPostcard, onOpenStudio, onOpenProportions, onShowWelcome }: Props) {
  const [savedPage, setPage] = useState<Page>('root')
  const [companionOpenedFromNews, setCompanionOpenedFromNews] = useState(false)
  const visible = open && !suspended
  const page = onBackToStudio ? 'ai' : savedPage
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const previewControlsRef = useRef<HTMLElement>(null)
  const [pickerKey, setPickerKey] = useState(0)
  const [locating, setLocating] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [postcardCaptureFailed, setPostcardCaptureFailed] = useState(false)
  /** Choices made but not yet confirmed by the main process. They are shown at once and dropped if saving fails. */
  const [pending, setPending] = useState<Partial<Settings>>({})
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)
  /** The newest request per setting; an older answer that comes back late is dropped. */
  const newest = useRef<Record<string, number>>({})
  const volumeTimer = useRef(0)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const cityRef = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)
  const lastNewsEnabled = useRef<boolean | null>(null)
  /** 下一次渲染后要聚焦的标题、控件或分类。 */
  const [focusWanted, setFocusWanted] = useState<'title' | 'city' | 'search' | 'companion-switch' | 'news-resume' | PaneId | null>(null)

  const goBack = useCallback((): void => {
    setMessage(null)
    if (savedPage === 'companion' && companionOpenedFromNews) {
      setCompanionOpenedFromNews(false)
      setPage('news')
      setFocusWanted('news-resume')
      return
    }
    setPage('root')
    if (savedPage !== 'root') setFocusWanted(savedPage)
  }, [savedPage, companionOpenedFromNews])

  const cancelSearch = useCallback((): void => {
    setQuery('')
    setSearching(false)
    // 先恢复分类列表，再把焦点交给第一项，避免键盘落在无提示的页标题上。
    setFocusWanted('pet')
  }, [])

  useEffect(() => {
    if (open && !wasOpen.current) {
      wasOpen.current = true
      setCompanionOpenedFromNews(false)
      if (focus?.target === 'city') {
        setPage('place')
      } else if (focus?.target === 'ai') {
        setPage('ai')
        setFocusWanted('title')
      } else {
        setPage('root')
        setFocusWanted('title')
      }
      return
    }
    if (!open && wasOpen.current) {
      wasOpen.current = false
      setConfirmClear(false)
      setQuery('')
      setSearching(false)
      window.clearTimeout(volumeTimer.current)
    }
  }, [open, focus])

  useEffect(() => {
    if (!open || page !== 'extras') setPostcardCaptureFailed(false)
  }, [open, page])

  // 「不是这里？」 goes straight to the city, also when the sheet is already open on another page.
  useEffect(() => {
    if (!open || focus?.target !== 'city') return
    setPage('place')
    setMessage(null)
    setFocusWanted('city')
  }, [open, focus])

  // 从捏宠工坊或聊天点「去配置模型」时，直接落到模型与语音页。
  useEffect(() => {
    if (!open || focus?.target !== 'ai') return
    setPage('ai')
    setMessage(null)
    setFocusWanted('title')
  }, [open, focus])

  // A message that says something went well has done its job after a few seconds. One that warns stays until the next choice.
  useEffect(() => {
    if (message?.tone !== 'ok') return undefined
    const timer = window.setTimeout(() => setMessage(null), 4000)
    return () => window.clearTimeout(timer)
  }, [message])

  // 先切到目标页，再把焦点交给页标题、城市搜索或分类入口。
  useEffect(() => {
    if (!visible || !focusWanted) return
    if (focusWanted === 'city') cityRef.current?.querySelector('input')?.focus()
    else if (focusWanted === 'title') titleRef.current?.focus()
    else if (focusWanted === 'search') {
      searchRef.current?.focus()
      searchRef.current?.select()
    } else if (focusWanted === 'companion-switch') {
      (document.getElementById('settings-companion-switch') ?? titleRef.current)?.focus()
    } else if (focusWanted === 'news-resume') {
      (newsEntry() ?? titleRef.current)?.focus()
    } else {
      (document.querySelector<HTMLButtonElement>(`#settings-index [data-pane="${focusWanted}"]`) ?? searchRef.current)?.focus()
    }
    setFocusWanted(null)
  }, [visible, page, focusWanted])

  const openedFromStudio = Boolean(onBackToStudio)
  useEffect(() => {
    if (visible && openedFromStudio) titleRef.current?.focus({ preventScroll: true })
  }, [visible, openedFromStudio])

  // 「/」或 ⌘K / Ctrl+K：跳到搜索框。不管现在停在设置的第几页，都先回到第一页。
  useEffect(() => {
    if (!visible || openedFromStudio) return undefined
    const focusSearch = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      const typing = target && target.closest('input, textarea, select')
      const searchKey = (event.metaKey || event.ctrlKey) && (event.key === 'k' || event.key === 'K')
      const slashKey = !event.metaKey && !event.ctrlKey && !event.altKey && event.key === '/' && !typing
      if (!searchKey && !slashKey) return
      event.preventDefault()
      setPage('root')
      setCompanionOpenedFromNews(false)
      setMessage(null)
      setFocusWanted('search')
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [visible, openedFromStudio])

  useEffect(() => {
    if (!visible) return undefined
    const onKey = (event: KeyboardEvent): void => {
      // A control that used the key itself (clearing the city field, closing a menu) keeps it.
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      if (onBackToStudio) {
        onBackToStudio()
      } else if (page !== 'root') {
        goBack()
      } else if (searching) {
        cancelSearch()
      } else {
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible, onClose, onBackToStudio, goBack, cancelSearch, page, searching])

  const drop = (values: Partial<Settings>): void => {
    setPending((now) => {
      const rest = { ...now }
      for (const key of Object.keys(values)) delete rest[key as keyof Settings]
      return rest
    })
  }

  /** Save one setting, showing the choice at once. `name` says which setting, for the message when saving fails. */
  const patch = async (values: Partial<Settings>, name: string, done?: string): Promise<boolean> => {
    const fields = Object.entries(values) as [keyof Settings, unknown][]
    const key = fields.map(([field]) => field).join(',')
    const turn = (newest.current[key] ?? 0) + 1
    newest.current[key] = turn
    setMessage(null)
    setPending((now) => ({ ...now, ...values }))
    try {
      const next = await getApi().updateSettings(values)
      if (newest.current[key] !== turn) return false
      onSettings(next)
      drop(values)
      // Settings that come back unchanged were not saved.
      const saved = fields.every(([field, value]) => took(field, value, next))
      // A setting the main process has never heard of is the one a running app was built without.
      const unknown = fields.some(([field]) => !(field in next))
      setMessage(saved ? (done ? { tone: 'ok', text: done } : null) : { tone: 'warn', text: unknown ? `${name}要重启应用后才能保存。` : `${name}没有保存成功，请再试一次。` })
      return saved
    } catch {
      if (newest.current[key] !== turn) return false
      drop(values)
      setMessage({ tone: 'warn', text: `${name}没有保存成功，请再试一次。` })
      return false
    }
  }

  /** 拖动音量滑杆时立刻生效；滑完（松手）再保存一次，拖动途中不反复写盘。 */
  const onPatchSound = (volume: number): void => {
    setPending((now) => ({ ...now, sound: { ...shown.sound, volume } }))
    setMessage(null)
    volumeTimer.current && window.clearTimeout(volumeTimer.current)
    volumeTimer.current = window.setTimeout(() => {
      void getApi()
        .updateSettings({ sound: { enabled: shown.sound.enabled, volume } })
        .then((next) => {
          onSettings(next)
          drop({ sound: { enabled: shown.sound.enabled, volume } })
        })
        .catch(() => {
          drop({ sound: { enabled: shown.sound.enabled, volume } })
          setMessage({ tone: 'warn', text: '音量没有保存成功，请再试一次。' })
        })
    }, 220)
  }

  const choose = async (candidate: CityCandidate): Promise<void> => {
    // 换一个新实例，之前输入的字和结果列表就都收起来了。
    setPickerKey((key) => key + 1)
    setConfirmClear(false)
    await patch({ place: { ...candidate, source: 'manual' } }, '城市', `已设置为 ${candidate.name}。`)
  }

  const locate = async (): Promise<void> => {
    setLocating(true)
    setMessage(null)
    try {
      const next = await getApi().locateCity()
      onSettings(next)
      setConfirmClear(false)
      setMessage(next.place ? { tone: 'ok', text: `已按网络地址设置为 ${next.place.name}，只是粗略估计。` } : { tone: 'warn', text: '没有识别出城市，请手动搜索。' })
    } catch (error) {
      setMessage({ tone: 'warn', text: locateErrorMessage(error) })
    } finally {
      setLocating(false)
    }
  }

  const clearPlace = async (): Promise<void> => {
    setConfirmClear(false)
    await patch({ place: null }, '城市', '已清除城市，天气信息已收起。')
  }

  const shown: Settings = { ...DEFAULT_SETTINGS, ...settings, ...pending }
  const petName = shown.petProfile.name || CHARACTER_NAME
  const place = shown.place
  const source = place ? placeSourceLabel(place.source) : null
  const themeId: ThemeId = shown.theme
  const theme = themeFor(themeId)
  const propSet: PropSetId = shown.props
  // What actually stands in the garden, and whether it gives any light at night.
  const propKind: PropKind = propSet === 'auto' ? theme.props : propSet
  const propLit = PROP_LIT[propKind]
  const previewing = overrides.minutes !== null || overrides.season !== null || overrides.weather !== null
  const minutes = overrides.minutes ?? clock
  const activePane = page === 'root' ? null : PANES[page]
  const previewValue = previewing
    ? [overrides.season ? SEASON_WORD[overrides.season] : null, overrides.weather ? (WEATHERS.find(([key]) => key === overrides.weather)?.[1] ?? null) : null, overrides.minutes !== null ? hhmm(overrides.minutes) : null]
        .filter(Boolean)
        .join(' · ')
    : '此刻'
  const motionValue = MOTIONS.find(([key]) => key === shown.reduceMotion)?.[1] ?? MOTIONS[0][1]
  // 浏览器预览也保留这页，用本地设置模拟选择，便于走查界面。
  const showDockIconPane = !window.mellow || navigator.platform.startsWith('Mac')
  const visiblePane = (id: PaneId) => id !== 'app-icon' || showDockIconPane
  const companion = sanitizePetCompanion(shown.petCompanion)
  const newsEnabled = visible && page === 'news' ? companion.enabled : null
  useEffect(() => {
    const previous = lastNewsEnabled.current
    lastNewsEnabled.current = newsEnabled
    // 返回后才收到保存结果时，暂停入口和订阅控件会互换；仅在焦点随旧控件丢失时补焦。
    if (previous !== null && newsEnabled !== null && previous !== newsEnabled && document.activeElement === document.body) {
      newsEntry()?.focus()
    }
  }, [newsEnabled])
  const companionLevel = PET_COMPANION_LEVELS[companion.intensity]
  const newsCount = companion.newsTags.length + companion.newsKeywords.length
  const paneValues: Partial<Record<PaneId, string>> = {
    appearance: theme.name,
    place: place?.name ?? '未设置',
    preview: previewValue,
    sound: shown.sound.enabled ? `${Math.round(shown.sound.volume * 100)}%` : '关闭',
    pet: shown.petDoNotDisturb ? '勿扰中' : undefined,
    companion: !companion.enabled ? '已关闭' : shown.petDoNotDisturb ? '已暂停' : companionLevel.label,
    news: newsCount === 0 ? '未订阅' : !companion.enabled || shown.petDoNotDisturb ? '已暂停' : `${newsCount} 个标签`,
    ai: aiModelsFor(shown).enabled ? '对话已开启' : '对话关闭',
    motion: motionValue,
    'app-icon': appIconName(shown.appIcon),
  }
  const trimmed = newsTagKey(query)
  const matches = trimmed === ''
    ? []
    : PANE_ORDER.filter(visiblePane).flatMap((id) => {
        const { name, description } = PANES[id]
        const title = newsTagKey(name)
        const terms = PANE_KEYWORDS[id].map((word) => ({ word, key: newsTagKey(word) }))
        const hits = terms.filter(({ key }) => key.includes(trimmed) || (key.length > 1 && trimmed.includes(key)))
        const score = trimmed === title ? 5
          : hits.some(({ key }) => key === trimmed) ? 4
            : title.includes(trimmed) ? 3
              : hits.length ? 2
                : newsTagKey(description).includes(trimmed) ? 1 : 0
        return score > 0 ? [{ id, score, hint: hits.slice(0, 3).map(({ word }) => word).join(' · ') }] : []
      }).sort((a, b) => b.score - a.score)

  const showPane = (id: PaneId, fromNews = false): void => {
    setCompanionOpenedFromNews(fromNews)
    setPage(id)
    setFocusWanted(fromNews ? 'companion-switch' : 'title')
    // What was said on one page means nothing on the next.
    setMessage(null)
  }

  const renderPaneLink = (id: PaneId, hint?: string): ReactNode => {
    const { name, description, Icon } = PANES[id]
    const petOverview = !trimmed && id === 'pet'
    return (
      <button
        key={id}
        type="button"
        className="settings-link-row"
        data-pane={id}
        data-pet-overview={petOverview || undefined}
        onClick={() => showPane(id)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const rows = Array.from(document.querySelectorAll<HTMLButtonElement>('#settings-index [data-pane]'))
          const index = rows.indexOf(event.currentTarget)
          if (index < 0) return
          event.preventDefault()
          if (trimmed && index === 0 && event.key === 'ArrowUp') {
            searchRef.current?.focus()
            return
          }
          const offset = event.key === 'ArrowDown' ? 1 : -1
          rows[(index + offset + rows.length) % rows.length]?.focus()
        }}
      >
        <span className="settings-pane-icon"><Icon size={petOverview ? 28 : 22} /></span>
        <span className="settings-link-label">
          <span className="settings-link-name">{petOverview ? petName : name}</span>
          {petOverview && <span className="settings-link-description">{name}</span>}
          {trimmed && <span className="settings-link-description">{hint || description}</span>}
        </span>
        <span className="settings-link-trailing">
          {!trimmed && paneValues[id] && <span className="settings-link-value">{paneValues[id]}</span>}
          {!trimmed && <IconChevron size={14} />}
        </span>
      </button>
    )
  }

  const sceneReady = sceneAvailability === 'ready'
  const proportionsHint = sceneAvailability === 'loading'
    ? '小院正在载入，准备好后就能在全景中调整比例。'
    : sceneAvailability === 'failed'
      ? '小院没能载入，暂时不能调整比例。可以回到首页重新载入。'
      : '在鲲鹏全景中预览比例，保存后才会保留。'
  const appearance = (
    <>
      <div className="block">
        <p className="block-title">场景</p>
        <section className="group" aria-label="场景模式">
          <div className="row">
            <span className="row-label" id="mode-label">
              场景模式
            </span>
            <Segmented name="scene-mode" label="场景模式" value={shown.mode} options={MODES} onChange={(value) => void patch({ mode: value }, '场景模式')} />
          </div>
          <div className="row">
            <span className="row-label">鲲鹏与小岛比例</span>
            <button
              type="button"
              className="btn"
              aria-disabled={!sceneReady}
              aria-describedby="settings-proportions-hint"
              onClick={(event) => {
                if (sceneReady) onOpenProportions(event.currentTarget)
              }}
            >
              在全景中调整
            </button>
          </div>
        </section>
        <p className="group-footer" id="settings-proportions-hint" role="status">{proportionsHint}</p>
        <p className="group-footer">
          {shown.mode === 'sandbox'
            ? '方块沙盒：把同一座院子搭成体素积木小岛，草方块、台阶屋顶和方块云，天气与季节照常随真实数据变化。'
            : `3D 微缩：手工雕刻的立体微缩院子，小屋、池塘、小桥和${petName}都在同一片光里。`}
        </p>
      </div>
      <div className="block">
        <p className="block-title" id="theme-label">
          主题
        </p>
        <section className="group" aria-labelledby="theme-label">
          <ThemePicker labelId="theme-label" value={themeId} onChange={(value) => void patch({ theme: value }, '主题')} />
        </section>
        <p className="group-footer">{theme.description}</p>
      </div>
      <div className="block">
        <p className="block-title">院子</p>
        <section className="group" aria-label="院中摆设与灯光">
          <div className="row">
            <span className="row-label" id="props-label">
              院中摆设
            </span>
            <Popup
              name="props"
              labelId="props-label"
              value={propSet}
              options={[['auto', '跟随主题'], ...PROP_KINDS.map((kind) => [kind, propName(kind)] as [PropSetId, string])]}
              onChange={(value) => void patch({ props: value }, '摆设')}
            />
          </div>
          <div className="row">
            <span className="row-label" id="night-label">
              夜里点灯
            </span>
            <Switch labelId="night-label" checked={propLit && shown.nightLight === 'lantern'} disabled={!propLit} onChange={(on) => void patch({ nightLight: on ? 'lantern' : 'natural' }, '夜景')} />
          </div>
        </section>
        <p className="group-footer">
          {propSet === 'auto' ? `跟随主题：${propDescription(propKind)}` : propDescription(propKind)}
          {propLit ? '' : '这套摆设没有灯。'}
        </p>
      </div>
    </>
  )

  const city = (
    <>
      <div className="block">
        <section className="group" aria-label="城市" ref={cityRef}>
          <div className="row row-search">
            <CityPicker key={pickerKey} onChoose={(candidate) => void choose(candidate)} placeholder="搜索城市" />
          </div>
        </section>
        <p className="group-footer">
          {place ? `当前：${placeLabel(place)}${source ? `（${source}）` : ''}` : '还没有设置城市。'}
        </p>
      </div>
      <div className="block">
        <section className="group" aria-label="定位与清除">
          <button type="button" className="row row-action" onClick={() => void locate()} disabled={locating} aria-busy={locating}>
            {locating ? '正在按网络地址判断…' : '使用网络粗定位'}
          </button>
          {place && !confirmClear && (
            <button type="button" className="row row-action is-destructive" onClick={() => setConfirmClear(true)}>
              清除城市
            </button>
          )}
          {place && confirmClear && (
            <div className="row">
              <span className="row-label">清除后天气信息会收起</span>
              <span className="row-buttons">
                <button type="button" className="btn" onClick={() => setConfirmClear(false)}>
                  取消
                </button>
                <button type="button" className="btn is-destructive" onClick={() => void clearPlace()}>
                  清除
                </button>
              </span>
            </div>
          )}
        </section>
        <p className="group-footer">天气数据来自 Open-Meteo。定位只到城市级别，可能受网络出口影响。没有城市时{petName}照常可以互动。</p>
      </div>
    </>
  )

  const preview = (
    <>
      <div className="block">
        <section ref={previewControlsRef} className="group" aria-label="预览">
          <div className="row">
            <span className="row-label" id="season-label">
              季节
            </span>
            <Popup
              name="season"
              labelId="season-label"
              value={overrides.season ?? 'auto'}
              options={[['auto', real.season ? `跟随月份（${real.season}）` : '跟随月份'], ...SEASONS] as ['auto' | Season, string][]}
              onChange={(value) => onOverride({ season: value === 'auto' ? null : value })}
            />
          </div>
          <div className="row">
            <span className="row-label" id="weather-label">
              天气
            </span>
            <Popup
              name="weather"
              labelId="weather-label"
              value={overrides.weather ?? 'auto'}
              options={[['auto', real.weather ? `跟随数据（${real.weather}）` : '跟随数据'], ...WEATHERS] as ['auto' | WeatherKind, string][]}
              onChange={(value) => onOverride({ weather: value === 'auto' ? null : value })}
            />
          </div>
          <div className="row row-time">
            <label className="row-label" htmlFor="preview-time">
              时间
            </label>
            <output className="row-value" htmlFor="preview-time" data-previewing={overrides.minutes !== null}>
              {hhmm(minutes)}
            </output>
          </div>
          <div className="row-slider">
            <div className="slider-wrap">
              <div className="slider-rail" aria-hidden="true">
                <span className="slider-fill" style={{ width: `${(minutes / 1439) * 100}%` }} />
                <span className="slider-now" style={{ left: `${(clock / 1439) * 100}%` }} />
              </div>
              <input
                id="preview-time"
                className="slider"
                type="range"
                min={0}
                max={1439}
                step={5}
                value={minutes}
                aria-valuetext={hhmm(minutes)}
                onChange={(event) => onOverride({ minutes: Number(event.target.value) })}
                onKeyDown={(event) => {
                  // A whole hour at a time, for whoever is not dragging.
                  if (event.key !== 'PageUp' && event.key !== 'PageDown') return
                  event.preventDefault()
                  const next = Math.min(1439, Math.max(0, minutes + (event.key === 'PageUp' ? 60 : -60)))
                  onOverride({ minutes: next })
                }}
              />
            </div>
            <div className="slider-scale" aria-hidden="true">
              {['0:00', '6:00', '12:00', '18:00', '24:00'].map((text, index) => (
                <span key={text} style={{ left: `${index * 25}%` }}>
                  {text}
                </span>
              ))}
            </div>
          </div>
        </section>
        <p className="group-footer">只改变此刻的画面，不改变真实天气和季节；关闭应用后恢复跟随。</p>
      </div>
      {previewing && (
        <div className="block">
          <section className="group" aria-label="恢复">
            <button type="button" className="row row-action" onClick={(event) => {
              // 按钮即将移除，只在它持焦时，把焦点交给上方最近一个被重置的控件。
              if (event.currentTarget.ownerDocument.activeElement === event.currentTarget) {
                const target = overrides.minutes !== null ? '#preview-time' : overrides.weather !== null ? '#weather-popup' : '#season-popup'
                previewControlsRef.current?.querySelector<HTMLElement>(target)?.focus()
              }
              onOverride({ season: null, weather: null, minutes: null })
            }}>
              回到此刻
            </button>
          </section>
        </div>
      )}
    </>
  )

  const updateCompanion = (values: Partial<PetCompanionPreferences>, label: string): Promise<boolean> => {
    return patch({ petCompanion: sanitizePetCompanion(values, companion) }, label)
  }

  const desktopPet = (
    <>
      <div className="block">
        <p className="block-title">宠物形象</p>
        <section className="group" aria-label="宠物形象">
          <div className="row">
            <span className="row-label">当前形象</span>
            <span className="row-value">
              {petName} · {shown.petProfile.species}
            </span>
          </div>
          <button type="button" className="row row-action row-navigate" data-open-studio onClick={(event) => onOpenStudio(event.currentTarget)}>
            <span>打开捏宠工坊</span>
            <IconChevron size={15} />
          </button>
        </section>
        <p className="group-footer">在工坊里用对话生成或调整{petName}的名字、配色、体型与装扮。也可切换内置形象，或把喜欢的形象存进「我的档案」。</p>
      </div>

      <div className="block">
        <p className="block-title">桌面行为</p>
        <section className="group" aria-label="桌面行为">
          <div className="row">
            <span className="row-label">活动屏幕</span>
            <Segmented name="pet-display" label="活动屏幕" value={shown.petDisplay} options={PET_DISPLAYS} onChange={(value) => void patch({ petDisplay: value }, '活动屏幕')} />
          </div>
          <div className="row">
            <span className="row-label" id="pet-quiet-label">勿扰模式</span>
            <button
              type="button"
              role="switch"
              className="switch"
              aria-checked={shown.petDoNotDisturb}
              aria-labelledby="pet-quiet-label"
              aria-describedby="pet-quiet-details"
              onClick={() => void patch({ petDoNotDisturb: !shown.petDoNotDisturb }, '勿扰模式')}
            >
              <span className="switch-knob" />
            </button>
          </div>
        </section>
        <p className="group-footer">选择多块屏幕时，同一只宠物可以穿过相邻屏幕的接缝。</p>
        <p className="group-footer" id="pet-quiet-details">勿扰时，桌宠留在原地陪你，暂停散步和主动搭话。你仍可拖动它、摸摸它或找它聊天。</p>
      </div>
    </>
  )

  const companionPane = (
    <>
      <div className="block">
        <p className="block-title">主动搭话</p>
        <section className="group" aria-label="主动搭话">
          <CompanionSwitch id="settings-companion-switch" label="全天陪伴" checked={companion.enabled}
            onChange={(enabled) => updateCompanion({ enabled }, '全天陪伴')} />
          {companion.enabled && (
            <>
              <div className="row">
                <span className="row-label">搭话强度</span>
                <Segmented name="companion-intensity" label="搭话强度" value={companion.intensity} options={COMPANION_LEVELS}
                  onChange={(intensity) => updateCompanion({ intensity }, '搭话强度')} />
              </div>
              <CompanionSwitch label="日常关心" checked={companion.care} onChange={(care) => updateCompanion({ care }, '日常关心')} />
            </>
          )}
        </section>
        <p className="group-footer">
          {companion.enabled
            ? (shown.petDoNotDisturb ? '勿扰已开启，暂不搭话。' : `电脑活跃约 ${companionLevel.minutes} 分钟后可搭话，此后通常间隔 ${companionLevel.gap}–${companionLevel.gap + companionLevel.jitter} 分钟，24 小时最多 ${companionLevel.limit} 次。桌宠或正在看小院时可见，资讯单独安排。`)
            : '已暂停主动搭话和新资讯。你仍可查看收到过的资讯、摸摸桌宠或主动聊天。'}
        </p>
      </div>
      {companion.enabled && companion.care && (
        <div className="block">
          <p className="block-title">关心方式</p>
          <section className="group" aria-label="关心方式">
            {navigator.platform.startsWith('Mac') && (
              <CompanionSwitch label="参考前台应用类别" description="只区分大致的开发、写作或设计工具" checked={companion.workContext}
                onChange={(workContext) => updateCompanion({ workContext }, '前台应用类别')} />
            )}
            <CompanionSwitch label="用模型丰富搭话" checked={companion.useModel}
              onChange={(useModel) => updateCompanion({ useModel }, '关心用模型')} />
          </section>
          <p className="group-footer">
            本地搭话可参考时段、节气、节日，以及已选城市的新鲜气温。开启模型后，所选服务会收到本次用到的情境、宠物人设和少量近期台词以免重复；只有开启前台类别才会参考该类别。不读取屏幕、窗口标题、文件、按键或剪贴板。
          </p>
        </div>
      )}
    </>
  )

  const newsPane = companion.enabled ? (
    <NewsSubscriptions companion={companion} paused={shown.petDoNotDisturb} onChange={updateCompanion} />
  ) : (
    <div className="block">
      <p className="block-title">推送已暂停</p>
      <section className="group" aria-label="恢复资讯推送">
        <button id="settings-enable-companion" type="button" className="row row-action row-navigate" onClick={() => showPane('companion', true)}>
          <span>前往全天陪伴</span>
          <IconChevron size={15} />
        </button>
      </section>
      <p className="group-footer">
        {newsCount ? `已保留 ${newsCount} 个订阅标签。` : '目前没有订阅。'}全天陪伴已关闭，重新开启后可管理订阅。
      </p>
    </div>
  )

  const motion = (
    <>
      <div className="block">
        <section className="group" aria-label="动态">
          <div className="row">
            <span className="row-label" id="motion-label">
              动态效果
            </span>
            <Segmented name="reduce-motion" label="动态效果" value={shown.reduceMotion} options={MOTIONS} onChange={(value) => void patch({ reduceMotion: value }, '动态效果')} />
          </div>
        </section>
        <p className="group-footer">跟着系统时，会用这台电脑的「减弱动态效果」设置。选了「减少动态」以后，镜头会直接切过去，风、雨雪、花瓣、角色的晃动、鲲鹏的巡游与眨眼、云海的流动都会停下来，画面停在一个安静的时刻；桌宠和面板的过渡也一样。</p>
      </div>
      <div className="block">
        <section className="group" aria-label="减少透明">
          <div className="row">
            <span className="row-label" id="transparency-label">
              减少透明
            </span>
            <Segmented name="reduce-transparency" label="减少透明" value={shown.reduceTransparency} options={TRANSPARENCIES} onChange={(value) => void patch({ reduceTransparency: value }, '减少透明')} />
          </div>
        </section>
        <p className="group-footer">跟着系统时，会用这台电脑的「降低透明度」设置。选了「减少透明」以后，设置薄片、聚焦卡、底栏、胶囊和桌宠气泡都会换成不透明的实色底，文字更清楚。</p>
      </div>
    </>
  )

  // 声音：默认关着；打开以后按天气与风合成风声、雨声、雪落声。
  const sound = (
    <div className="block">
      <section className="group" aria-label="环境音">
        <div className="row">
          <span className="row-label" id="sound-enabled-label">
            环境音
          </span>
          <Switch
            labelId="sound-enabled-label"
            checked={shown.sound.enabled}
            onChange={(on) => void patch({ sound: { ...shown.sound, enabled: on } }, '环境音', on ? '环境音已打开。' : '环境音已关闭。')}
          />
        </div>
        <div className="row row-time">
          <label className="row-label" htmlFor="sound-volume">
            音量
          </label>
          <output className="row-value" htmlFor="sound-volume">
            {Math.round(shown.sound.volume * 100)}%
          </output>
        </div>
        <div className="row-slider">
          <div className="slider-wrap">
            <div className="slider-rail" aria-hidden="true">
              <span className="slider-fill" style={{ width: `${shown.sound.volume * 100}%` }} />
            </div>
            <input
              id="sound-volume"
              className="slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(shown.sound.volume * 100)}
              disabled={!shown.sound.enabled}
              aria-valuetext={`${Math.round(shown.sound.volume * 100)}%`}
              onChange={(event) => onPatchSound(Number(event.target.value) / 100)}
            />
          </div>
        </div>
      </section>
      <p className="group-footer">风声、雨声、雪落声和一点很轻的底噪，全部在这台电脑上实时合成，不加载文件也不联网；音量和混合跟着此刻的天气、风力和昼夜变化。默认关闭；应用切到后台时会自己安静下来。</p>
    </div>
  )

  // 扩展功能：不常驻在首页上的小东西放在这里，第一件是「此刻明信片」。
  const postcardHint = sceneAvailability === 'loading'
    ? '小院正在载入，准备好后就能生成明信片。'
    : sceneAvailability === 'failed'
      ? '小院没能载入，暂时不能拍照。可以回到首页重新载入。'
      : postcardCaptureFailed
        ? '这次没能拍下小院。可以再点一次「生成明信片」。'
        : '把院子此刻的样子排成一张带题字的明信片：可以改题字，也可以保存成图片。'
  const welcomeHint = sceneAvailability === 'loading'
    ? '小院正在载入，准备好后就能再看欢迎提示。'
    : sceneAvailability === 'failed'
      ? '小院没能载入。可以回到首页重新载入，再来看欢迎提示。'
      : '回到小院首页，再看一次欢迎提示。'
  const extras = (
    <>
      <div className="block">
        <p className="block-title">明信片</p>
        <section className="group" aria-label="此刻的明信片">
          <div className="row">
            <span className="row-label">此刻的明信片</span>
            <button
              type="button"
              className={sceneReady ? 'btn is-accent' : 'btn'}
              aria-disabled={!sceneReady}
              aria-describedby="settings-postcard-hint"
              onClick={(event) => {
                if (sceneReady) setPostcardCaptureFailed(!onPostcard(event.currentTarget))
              }}
            >
              生成明信片
            </button>
          </div>
        </section>
        <p className="group-footer" id="settings-postcard-hint" role="status">{postcardHint}</p>
      </div>
      <div className="block">
        <p className="block-title">小院导览</p>
        <section className="group" aria-label="欢迎提示">
          <div className="row">
            <span className="row-label">欢迎提示</span>
            <button
              type="button"
              className="btn"
              aria-disabled={!sceneReady}
              aria-describedby="settings-welcome-hint"
              onClick={() => {
                if (sceneReady) onShowWelcome()
              }}
            >
              再看一遍
            </button>
          </div>
        </section>
        <p className="group-footer" id="settings-welcome-hint" role="status">{welcomeHint}</p>
      </div>
    </>
  )

  const shortcuts = <ShortcutList />
  const backLabel = onBackToStudio ? '返回捏宠工坊' : page === 'companion' && companionOpenedFromNews ? '返回资讯订阅' : '返回设置'

  return (
    <aside className="settings" data-open={visible} data-page={page}
      role="dialog" aria-label="设置" aria-modal={visible} aria-hidden={!visible} inert={!visible}>
      <header className="settings-head">
        {activePane && (
          <button
            type="button"
            className="settings-back"
            aria-label={backLabel}
            title={backLabel}
            onClick={onBackToStudio ?? goBack}
          >
            <IconChevron size={21} back />
          </button>
        )}
        <h2 ref={titleRef} tabIndex={-1} className="settings-title">
          {activePane?.name ?? '设置'}
        </h2>
        <button type="button" className="settings-done" aria-label="关闭设置" onClick={onClose}>
          <IconClose size={19} />
        </button>
      </header>
      {page === 'root' && (
        <div className="settings-search-bar">
          <div className="settings-search" role="search">
            <IconSearch size={19} />
            <input
              ref={searchRef}
              type="search"
              className="settings-search-input"
              placeholder="搜索设置"
              aria-label="搜索设置"
              aria-controls="settings-index"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onFocus={() => setSearching(true)}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  const first = document.querySelector<HTMLButtonElement>('#settings-index [data-pane]')
                  if (first) {
                    event.preventDefault()
                    first.focus()
                  }
                } else if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches.length > 0) {
                  event.preventDefault()
                  showPane(matches[0].id)
                }
              }}
            />
            {query !== '' && (
              <button
                type="button"
                className="settings-search-clear"
                aria-label="清空搜索"
                onClick={() => {
                  setQuery('')
                  searchRef.current?.focus()
                }}
              >
                <IconClose size={14} />
              </button>
            )}
          </div>
          {searching && (
            <button type="button" className="settings-search-cancel settings-done"
              aria-label="取消搜索" onClick={cancelSearch}>
              取消
            </button>
          )}
        </div>
      )}
      {savedPage !== 'ai' && (
        <div className="settings-body" key={savedPage} hidden={openedFromStudio}>
          {savedPage === 'root' && (
            <nav id="settings-index" aria-label={trimmed ? '搜索结果' : '设置类别'}>
              {trimmed === '' ? (
                <>
                  <section className="settings-category group" aria-label="当前宠物">
                    {renderPaneLink('pet')}
                  </section>
                  {PANE_GROUPS.map(({ name, ids }) => (
                    <section className="settings-category" key={ids[0]} aria-labelledby={`settings-category-${ids[0]}`}>
                      <h3 className="block-title" id={`settings-category-${ids[0]}`}>{name}</h3>
                      <div className="group">{ids.filter(visiblePane).map((id) => renderPaneLink(id))}</div>
                    </section>
                  ))}
                </>
              ) : matches.length > 0 ? (
                <>
                  <p className="sr-only" role="status">{matches.length} 个相关页面</p>
                  <div className="group settings-results">{matches.map(({ id, hint }) => renderPaneLink(id, hint))}</div>
                </>
              ) : (
                <div className="settings-empty" role="status">
                  <p>没有找到与「{query.trim()}」相关的设置</p>
                  <p className="settings-empty-hint">试试主题、勿扰、转写或快捷键。</p>
                </div>
              )}
            </nav>
          )}
          {savedPage === 'appearance' && appearance}
          {savedPage === 'place' && city}
          {savedPage === 'preview' && preview}
          {savedPage === 'motion' && motion}
          {savedPage === 'sound' && sound}
          {savedPage === 'pet' && desktopPet}
          {savedPage === 'companion' && companionPane}
          {savedPage === 'news' && newsPane}
          {savedPage === 'app-icon' && (
            <div className="block">
              <p className="block-title" id="app-icon-label">Dock 配色</p>
              <div className="group app-icon-picker" role="radiogroup" aria-labelledby="app-icon-label" aria-describedby="app-icon-hint">
                {APP_ICON_IDS.map((id) => (
                  <label className="app-icon-option" key={id}>
                    <input type="radio" name="app-icon" value={id} checked={shown.appIcon === id}
                      onChange={() => void patch({ appIcon: id }, 'App 图标')} />
                    <img src={APP_ICON_PREVIEWS[id]} width="48" height="48" alt="" draggable={false} />
                    {shown.appIcon === id && (
                      <svg className="app-icon-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="m4.4 8 2.4 2.4 4.8-4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                    <span>{appIconName(id)}</span>
                    {id === DEFAULT_APP_ICON && <small>默认</small>}
                  </label>
                ))}
              </div>
              <p className="group-footer" id="app-icon-hint">选择后立即更新 macOS Dock，重新打开也会保留。Finder 显示黑白图标。</p>
            </div>
          )}
          {savedPage === 'extras' && extras}
          {savedPage === 'shortcuts' && shortcuts}
        </div>
      )}
      {page === 'ai' && (
        <div className="settings-body">
          <ModelSettings config={aiModelsFor(shown)} onPatch={patch} />
          <div className="block">
            <p className="block-title">回复朗读</p>
            <section className="group" aria-label="回复朗读">
              <div className="row">
                <span className="row-label" id="pet-read-replies-label">自动朗读新回复</span>
                <Switch
                  labelId="pet-read-replies-label"
                  describedBy="pet-read-replies-hint"
                  checked={shown.petReadReplies}
                  onChange={(on) => void patch({ petReadReplies: on }, '自动朗读')}
                />
              </div>
            </section>
            <p className="group-footer" id="pet-read-replies-hint">用本机声线播放回复。聊天在前台且勿扰关闭时才会自动朗读，也可以在聊天中点按播放。</p>
          </div>
        </div>
      )}
      {message && (
        <p className="settings-status" data-tone={message.tone} role="status">
          {message.text}
        </p>
      )}
    </aside>
  )
}

/**
 * Whether what was asked for is what is now in force. A city is the same city when its name and its
 * position are: a search result carries more about a place (the service's own codes) than is saved.
 */
function took(field: keyof Settings, value: unknown, next: Settings): boolean {
  if (field === 'petProfile') return samePetProfile(value, next.petProfile)
  if (field === 'sound') {
    const asked = value as Settings['sound'] | null
    return Boolean(asked) && asked?.enabled === next.sound.enabled && asked?.volume === next.sound.volume
  }
  if (field === 'petCompanion') return JSON.stringify(value) === JSON.stringify(next.petCompanion)
  if (field === 'aiModels') return JSON.stringify(value) === JSON.stringify(next.aiModels)
  if (field === 'model') {
    const asked = value as Settings['model'] | null
    const saved = next.model
    return Boolean(asked && asked.baseUrl === saved.baseUrl && asked.apiKey === saved.apiKey &&
      asked.model === saved.model && asked.enabled === saved.enabled &&
      (asked.speechModel ?? '') === (saved.speechModel ?? '') &&
      (asked.speechBaseUrl ?? '') === (saved.speechBaseUrl ?? '') &&
      (!asked.speechBaseUrl || (asked.speechApiKey ?? '') === (saved.speechApiKey ?? '')))
  }
  if (field !== 'place') return next[field] === value
  if (value === null) return next.place === null
  const asked = value as Place
  const saved = next.place
  return saved !== null && saved.name === asked.name && saved.latitude === asked.latitude && saved.longitude === asked.longitude && saved.timezone === asked.timezone
}

const NEWS_DELIVERY_FORMATS: [PetNewsFormat, string][] = [['text', '文字快讯'], ['report', '资讯报告']]

function NewsSubscriptions({ companion, paused, onChange }: {
  companion: PetCompanionPreferences
  paused: boolean
  onChange: (values: Partial<PetCompanionPreferences>, label: string) => Promise<boolean>
}): ReactNode {
  const [draft, setDraft] = useState('')
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'error'; invalid?: boolean } | null>(null)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const note = useRef<HTMLParagraphElement>(null)
  const count = companion.newsTags.length + companion.newsKeywords.length

  useEffect(() => {
    const field = form.current
    const message = note.current
    const scroller = field?.closest<HTMLElement>('.settings-body')
    if (!feedback || !field || !message || !scroller || !field.contains(document.activeElement)) return
    // 只在仍操作关键词表单时移动设置的滚动区，让矮窗露出结果，不抢走焦点。
    const bottom = scroller.getBoundingClientRect().top + scroller.clientHeight
    const clipped = Math.ceil(message.getBoundingClientRect().bottom - bottom)
    if (clipped > 0) scroller.scrollTop += clipped + 6
  }, [feedback])

  const rejectKeyword = (text: string): void => {
    setFeedback({ text, tone: 'error', invalid: true })
    input.current?.focus()
  }

  const addKeyword = async (): Promise<void> => {
    if (saving) return
    const keyword = normalizeNewsKeyword(draft)
    if (!keyword) { rejectKeyword('请输入 2–24 字的关键词，例如「端侧模型」或「Claude Code」。'); return }
    const key = newsTagKey(keyword)
    if (companion.newsKeywords.some((term) => newsTagKey(term) === key)) {
      rejectKeyword('这个关键词已经订阅了。'); return
    }
    if (PET_NEWS_TAGS.some(({ label }) => newsTagKey(label) === key)) {
      rejectKeyword('上方已有同名标签，直接点选即可。'); return
    }
    if (companion.newsKeywords.length >= MAX_CUSTOM_NEWS_TAGS) {
      rejectKeyword(`最多订阅 ${MAX_CUSTOM_NEWS_TAGS} 个自定义关键词。`); return
    }
    setSaving(true)
    setFeedback(null)
    input.current?.focus()
    try {
      if (await onChange({ newsKeywords: [...companion.newsKeywords, keyword] }, '关键词订阅')) {
        setDraft((current) => current === draft ? '' : current)
        setFeedback({ text: `已订阅「${keyword}」。`, tone: 'ok' })
      } else {
        setFeedback({ text: '没能添加，关键词已保留，可再试一次。', tone: 'error' })
      }
    } finally { setSaving(false) }
  }

  const removeKeyword = async (keyword: string, wasFocused: boolean): Promise<void> => {
    if (saving) return
    // 删除后保留可继续输入的焦点；不替其他控件抢焦。
    if (wasFocused) input.current?.focus()
    setSaving(true)
    setFeedback(null)
    try {
      const removed = await onChange({ newsKeywords: companion.newsKeywords.filter((item) => item !== keyword) }, '关键词订阅')
      setFeedback(removed
        ? { text: `已取消订阅「${keyword}」。`, tone: 'ok' }
        : { text: `未能取消订阅「${keyword}」，可再试一次。`, tone: 'error' })
    } finally { setSaving(false) }
  }
  return (
    <div className="block">
      <p className="block-title">订阅内容</p>
      <section id="settings-news-subscriptions" className="group news-subscriptions" aria-label="订阅内容">
        <p className="news-subscriptions-status" role="status">
          {count ? `已订阅 ${count} 个标签` : '暂未订阅，点标签即可开启'}
          {paused && '。勿扰已开启，暂不推送，可编辑订阅或回看已有资讯。'}
        </p>
        {PET_NEWS_GROUPS.map((group) => (
          <div className="news-tag-group" role="group" aria-label={group.label} key={group.id}>
            <p className="news-tag-heading">{group.label}</p>
            <div className="news-tag-list">
              {PET_NEWS_TAGS.filter((tag) => tag.group === group.id).map(({ id, label }) => {
                const selected = companion.newsTags.includes(id)
                return (
                  <button className="news-tag" key={id} type="button" aria-pressed={selected}
                    onClick={() => void onChange({
                      newsTags: selected ? companion.newsTags.filter((tag) => tag !== id) : [...companion.newsTags, id],
                    }, label)}>
                    <svg aria-hidden="true" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d={selected ? 'M3.5 8.5l3 3 6-7' : 'M8 3.5v9m-4.5-4.5h9'} />
                    </svg>
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
        <div className="news-tag-group news-custom">
          <label className="news-tag-heading" htmlFor="news-keyword">自定义关键词</label>
          <form ref={form} className="news-keyword-form" onSubmit={(event) => { event.preventDefault(); void addKeyword() }}>
            <input ref={input} id="news-keyword" value={draft} placeholder="例如：Claude Code、端侧模型"
              maxLength={48} autoComplete="off" aria-describedby="news-keyword-note"
              aria-invalid={feedback?.invalid || undefined} onChange={(event) => { setDraft(event.currentTarget.value); setFeedback(null) }} />
            <button type="submit" className="news-tag news-tag-action" disabled={saving}>添加</button>
          </form>
          <p ref={note} className="news-keyword-note" id="news-keyword-note" role={feedback?.tone === 'error' ? 'alert' : 'status'}>
            {feedback?.text ?? '添加即订阅。关键词在本机匹配内置公开来源，不对外发送。'}
          </p>
          {companion.newsKeywords.length > 0 && (
            <div className="news-tag-list" role="group" aria-label="已订阅的自定义关键词">
              {companion.newsKeywords.map((keyword) => (
                <button className="news-tag news-tag-action" key={keyword} type="button" aria-label={`取消订阅 ${keyword}`} disabled={saving}
                  onClick={(event) => void removeKeyword(keyword, document.activeElement === event.currentTarget)}>
                  {keyword}<span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="news-tag-group news-format">
          <p className="news-tag-heading">推送形式</p>
          <Segmented name="pet-news-format" label="推送形式" value={companion.newsFormat} options={NEWS_DELIVERY_FORMATS}
            onChange={(newsFormat) => void onChange({ newsFormat }, '推送形式')} />
          <p className="news-keyword-note">
            {companion.newsFormat === 'report'
              ? '同一标签有 2–3 条不同报道时发简报，材料不足则发快讯。每日最多一份，有合适来源才发。'
              : '每日最多一条有来源的快讯；没有合适的新内容时不发。'}
            {' 错过提醒也没关系，可在小院右上角或桌宠右键菜单打开「资讯」。'}
          </p>
        </div>
      </section>
    </div>
  )
}

function CompanionSwitch({ id, label, description, checked, onChange }: {
  id?: string
  label: string
  description?: string
  checked: boolean
  onChange(checked: boolean): void
}): ReactNode {
  return (
    <div className="row">
      <span className="row-label">
        {label}
        {description && <small className="row-note">{description}</small>}
      </span>
      <button id={id} type="button" role="switch" className="switch" aria-label={label}
        aria-checked={checked} onClick={() => onChange(!checked)}>
        <span className="switch-knob" />
      </button>
    </div>
  )
}

interface ThemePickerProps {
  labelId: string
  value: ThemeId
  onChange(value: ThemeId): void
}

/** 四个主题各画成一张小风景：天空、太阳、缓坡，还有一间小屋和一棵树；选中的那张描一圈苔绿。 */
function ThemePicker({ labelId, value, onChange }: ThemePickerProps): ReactNode {
  return (
    <div className="theme-picker" role="radiogroup" aria-labelledby={labelId}>
      {THEMES.map((option) => {
        const selected = option.id === value
        const style = {
          '--sw-top': option.light.opening.skyTop,
          '--sw-bottom': option.light.opening.skyBottom,
          '--sw-ground': option.light.opening.ground,
          '--sw-tree': option.palette.seasons.summer.ground[1],
          '--sw-sun': option.light.key.warm,
        } as CSSProperties
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className="theme-option"
            data-theme-option={option.id}
            onClick={() => {
              if (!selected) onChange(option.id)
            }}
            onKeyDown={(event) => {
              // 方向键在四张色样之间走，走到哪张就换到哪张。
              const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
              if (step === 0) return
              event.preventDefault()
              const group = event.currentTarget.parentElement
              const buttons = Array.from(group?.querySelectorAll<HTMLButtonElement>('[data-theme-option]') ?? [])
              const at = buttons.indexOf(event.currentTarget)
              const next = (at + step + buttons.length) % buttons.length
              const nextId = buttons[next]?.dataset.themeOption as ThemeId | undefined
              if (!nextId) return
              buttons[next].focus()
              if (nextId !== value) onChange(nextId)
            }}
          >
            <span className="theme-swatch" aria-hidden="true" style={style}>
              <i className="theme-sun" />
              <i className="theme-hill" />
              <i className="theme-house" />
              <i className="theme-tree" />
            </span>
            <span className="theme-name">{option.name}</span>
          </button>
        )
      })}
    </div>
  )
}

interface SwitchProps {
  labelId: string
  describedBy?: string
  checked: boolean
  disabled?: boolean
  onChange(on: boolean): void
}

/** On or off, in one control. */
function Switch({ labelId, describedBy, checked, disabled = false, onChange }: SwitchProps): ReactNode {
  return (
    <button type="button" role="switch" className="switch" aria-checked={checked} aria-labelledby={labelId} aria-describedby={describedBy} disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="switch-knob" />
    </button>
  )
}

interface PopupProps<T extends string> {
  /** Marks the control in the page, for checks. */
  name: string
  labelId: string
  value: T
  options: [T, string][]
  onChange(value: T): void
}

/** One value out of several, shown as the chosen one; the rest open below it. */
function Popup<T extends string>({ name, labelId, value, options, onChange }: PopupProps<T>): ReactNode {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const buttonId = `${name}-popup`
  const listId = `${name}-list`
  const current = options.find(([option]) => option === value)?.[1] ?? options[0][1]

  // Whatever takes the pointer or the page elsewhere closes the menu: a press outside it, a scroll.
  useEffect(() => {
    if (!open) return undefined
    const close = (): void => setOpen(false)
    const onDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('scroll', close, true)
    }
  }, [open])

  // The chosen row takes the focus when the menu opens, so the arrow keys go on from where the choice stands.
  useEffect(() => {
    if (!open) return
    const items = listRef.current?.querySelectorAll<HTMLLIElement>('[role="option"]')
    items?.[Math.max(0, options.findIndex(([option]) => option === value))]?.focus()
    // Only when the menu opens: after that the arrow keys own the focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const choose = (option: T): void => {
    setOpen(false)
    buttonRef.current?.focus()
    if (option !== value) onChange(option)
  }

  const onOptionKey = (event: ReactKeyboardEvent<HTMLLIElement>, index: number): void => {
    const items = Array.from(listRef.current?.querySelectorAll<HTMLLIElement>('[role="option"]') ?? [])
    const move = (to: number): void => {
      event.preventDefault()
      items[(to + items.length) % items.length]?.focus()
    }
    if (event.key === 'ArrowDown') move(index + 1)
    else if (event.key === 'ArrowUp') move(index - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(items.length - 1)
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      choose(options[index][0])
    } else if (event.key === 'Escape') {
      // The menu keeps this Escape; the panel's own Escape is for when no menu is open.
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
    } else if (event.key === 'Tab') setOpen(false)
  }

  return (
    <div className="popup" ref={rootRef} data-popup={name}>
      <button
        ref={buttonRef}
        type="button"
        className="popup-button"
        id={buttonId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={`${labelId} ${buttonId}`}
        onClick={() => setOpen((now) => !now)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          setOpen(true)
        }}
      >
        <span>{current}</span>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4.5 6.2 8 3l3.5 3.2M4.5 9.8 8 13l3.5-3.2" />
        </svg>
      </button>
      {open && (
        <ul className="popup-menu" role="listbox" id={listId} aria-labelledby={buttonId} ref={listRef}>
          {options.map(([option, text], index) => (
            <li
              key={option}
              role="option"
              tabIndex={-1}
              className="popup-option"
              aria-selected={option === value}
              onClick={() => choose(option)}
              onKeyDown={(event) => onOptionKey(event, index)}
            >
              <svg className="popup-check" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3.5 8.4l2.9 2.9 6.1-6.4" />
              </svg>
              {text}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface SegmentedProps<T extends string> {
  name: string
  label: string
  value: T
  options: [T, string][]
  onChange(value: T): void
}

/** A row of choices, all of them visible, one of them chosen. */
function Segmented<T extends string>({ name, label, value, options, onChange }: SegmentedProps<T>): ReactNode {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([option, text]) => (
        <label key={option} className="seg-item" data-selected={value === option}>
          <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
          {text}
        </label>
      ))}
    </div>
  )
}
