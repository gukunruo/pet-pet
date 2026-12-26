import { aiDestination, modelConfigForScene } from '../../shared/ai-models'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { PetLineKind } from '../../shared/ai'
import { petCompanionLineAllowed, sanitizePetCompanion } from '../../shared/pet-companion'
import { APP_NAME } from '../../shared/brand'
import { sameIslandProportions, sanitizeIslandProportions, type IslandProportions } from '../../shared/island-proportions'
import { PET_SHELF_MAX, samePetProfile, sanitizePetProfile, type PetProfile, type SavedPet } from '../../shared/pet-profile'
import { solarTermStage } from '../../shared/solar-terms'
import type { Place } from '../../shared/types'
import type { Ink, LobbyScene, LobbyTheme, LobbyView, OutfitItem, PanoramaFraming, TeaStatus, TreeShakeFeedback } from '../scene/lobby'
import { createLobbyScene } from '../scene/diorama'
import { instantAtLocalMinutes, localParts, sampleSky } from '../scene/astronomy'
import { themeFor } from '../scene/themeRegistry'
import { mapWeather } from '../scene/weather'
import { createAmbience, type AmbienceHandle } from './ambience'
import { getApi } from './bridge'
import { CHARACTER_NAME } from './character'
import { IconChat, IconDock, IconEye, IconGear, IconHeart, IconKeyboard, IconNews, IconSprout, IconTeacup } from './icons'
import { SEASON_NAME, WEATHER_NAME, moonPhaseName, petStatus } from './describe'
import { changeLine, lineContextFacts, observationLine, petVoice, reactionLine, type LineContext } from './lines'
import { PlaceCard } from './PlaceCard'
import { PetChat } from './PetChat'
import { PetStudioDialog } from './PetStudioDialog'
import { PottingView } from './PottingDialog'
import { PostcardDialog } from './PostcardDialog'
import { captionLines } from './postcard'
import { FocusCard } from './FocusCard'
import { FEED_COOLDOWN, FERTILIZE_COOLDOWN, FERTILIZE_GAIN, FISH_COOLDOWN, FRY_MAX, WATER_COOLDOWN, WATER_GAIN, archiveLetters, effectiveOutfit, natureFor, useGarden, type GardenState } from './garden'
import { bloomLetter, buildLetters, firstCatchLetter, firstSnowLetter, fruitLetter, termEventLetter, todayLabel, winterYear, type Letter } from './letters'
import { SettingsDialog } from './SettingsDialog'
import { ShortcutsCard } from './Shortcuts'
import { useEnvironment, type Overrides } from './useEnvironment'
import { WeatherIcon } from './WeatherIcon'
import { WeatherPanel } from './WeatherPanel'

const DISMISSED_KEY = 'mellow.place-card.dismissed'
const WELCOME_KEY = 'mellow.welcome.v1'
const OPENING_KEY = 'mellow.opening'
const SUNSET_KEY = 'mellow.sunset'

const TREE_SHAKE_NOTES: Record<TreeShakeFeedback, string> = {
  snow: '枝头的雪簌簌落下来。',
  leaf: '几片叶子打着转飘下来。',
  green: '几片绿叶轻轻飘下来。',
  petal: '花瓣被摇下来啦。',
  sapling: '小树苗晃呀晃。',
  shake: '摇了摇小树。',
}

/**
 * The opening runs the sky from an earlier moment to now. It starts at sunrise by day, and near
 * dusk or dawn otherwise, so that it never flashes through a whole day and night in a few seconds.
 */
function openingSpan(sunrise: number, sunset: number, clock: number): { from: number; to: number; note: string } | null {
  if (clock < sunrise) {
    const from = Math.max(0, sunrise - 60)
    return clock > from ? { from, to: clock, note: '天色，从黎明到此刻' } : null
  }
  if (clock < sunset) return clock > sunrise ? { from: sunrise, to: clock, note: '今天的光，从日出到现在' } : null
  const from = Math.max(sunrise, sunset - 90)
  return clock > from ? { from, to: clock, note: '天色，从黄昏到此刻' } : null
}

/** "Today in that city": the opening and the sunset reminder each happen once per city and day, by the city's own calendar. */
function dayKey(place: Place): string {
  const { year, month, day } = localParts(new Date(), place.timezone)
  return `${place.latitude},${place.longitude},${year}-${month}-${day}`
}


const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
function cnNumber(value: number): string {
  if (value <= 10) return CN_DIGITS[value]
  if (value < 20) return `十${CN_DIGITS[value - 10]}`
  const tens = Math.floor(value / 10)
  const rest = value % 10
  return `${CN_DIGITS[tens]}十${rest === 0 ? '' : CN_DIGITS[rest]}`
}

/** What the postcard dialog needs: the captured frame and the words that go on the card. */
interface PostcardState {
  photo: string
  captions: string[]
  meta: string[]
  date: string
}

export function App() {
  const stageRef = useRef<HTMLDivElement>(null)
  const topRightRef = useRef<HTMLDivElement>(null)
  const hitRef = useRef<HTMLButtonElement>(null)
  const sceneRef = useRef<LobbyScene | null>(null)
  const bubbleTimer = useRef(0)
  const noteTimer = useRef(0)
  const locateHintTimer = useRef(0)
  const locateHintSeen = useRef<string | null>(null)
  const lineSeq = useRef(0)
  const [newsUnread, setNewsUnread] = useState(0)
  const scheduledBubble = useRef<string | null>(null)
  const settingsRef = useRef<ReturnType<typeof useEnvironment>['settings']>(null)
  const reducedRef = useRef(false)
  const lastMinutes = useRef<number | null>(null)
  const lastWeather = useRef<string | null>(null)
  const lastPlace = useRef<string | null>(null)
  const lastLook = useRef<{ look: string; rest: string } | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [theme, setTheme] = useState<LobbyTheme | null>(null)
  const [bubble, setBubble] = useState<string | null>(null)
  const [onDesktop, setOnDesktop] = useState<boolean | null>(null)
  const onDesktopRef = useRef<boolean | null>(null)
  const [movingPet, setMovingPet] = useState(false)
  const movingPetRef = useRef(false)
  const [moveError, setMoveError] = useState<string | null>(null)
  const [openingNote, setOpeningNote] = useState<string | null>(null)
  const [locateHint, setLocateHint] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsFocus, setSettingsFocus] = useState<{ target: 'city' | 'ai' } | null>(null)
  const [proportionsAction, setProportionsAction] = useState<HTMLButtonElement | null>(null)
  const [studioOpen, setStudioOpen] = useState(false)
  const [studioModelOpen, setStudioModelOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [cardDismissed, setCardDismissed] = useState(() => sessionStorage.getItem(DISMISSED_KEY) === '1')
  const [bare, setBare] = useState(false)
  const [hideUi, setHideUi] = useState(false)
  const [sceneLoad, setSceneLoad] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [systemReduced, setSystemReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [systemReducedTransparency, setSystemReducedTransparency] = useState(() => matchMedia('(prefers-reduced-transparency: reduce)').matches)
  const [view, setView] = useState<LobbyView>('home')
  const [tea, setTea] = useState<TeaStatus>({ seated: false, cup: 'empty', action: null })
  const [exploring, setExploring] = useState(false)
  const [hearthLit, setHearthLit] = useState(true)
  const viewRef = useRef(view)
  viewRef.current = view
  const chatOrigin = useRef<{ view: LobbyView; panorama: PanoramaFraming | null } | null>(null)
  const [welcomeMode, setWelcomeMode] = useState<'first' | 'replay' | null>(null)
  const welcomeGuide = useRef<HTMLElement>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [postcard, setPostcard] = useState<PostcardState | null>(null)
  const [pottingOpen, setPottingOpen] = useState(false)
  const [pottingSelected, setPottingSelected] = useState(0)
  const pottingOrigin = useRef<'home' | 'tree'>('home')
  const pottingButton = useRef<HTMLButtonElement>(null)
  const pottingReturnFocus = useRef<HTMLElement | null>(null)
  const pottingAvailableRef = useRef(false)
  const weatherButton = useRef<HTMLButtonElement>(null)
  const shortcutsButton = useRef<HTMLButtonElement>(null)
  const shortcutsReturnFocus = useRef<HTMLElement | null>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const retrySceneButton = useRef<HTMLButtonElement>(null)
  const settingsReturnFocus = useRef<HTMLElement | null>(null)
  const settingsAction = useRef<HTMLButtonElement | null>(null)
  const studioModelAction = useRef<HTMLButtonElement | null>(null)
  const chatButton = useRef<HTMLButtonElement>(null)
  const nearbyButton = useRef<HTMLButtonElement>(null)
  const petLocationButton = useRef<HTMLButtonElement>(null)
  const teaButton = useRef<HTMLButtonElement>(null)
  const focusAfterView = useRef<'card' | 'return' | 'tea-return' | null>(null)
  const ambienceRef = useRef<AmbienceHandle | null>(null)
  const { environment, settings, setSettings, overrides, setOverride } = useEnvironment()
  const [sizePreview, setSizePreview] = useState<IslandProportions | null>(null)
  const savedSize = useMemo(() => sanitizeIslandProportions(settings?.islandProportions), [settings?.islandProportions])
  const hasPlace = environment.place !== null
  const sceneFailed = status === 'failed' || sceneLoad === 'failed'
  const sceneReady = !sceneFailed && sceneLoad === 'ready'
  const sceneVisible = sceneReady || sceneFailed
  // 没有可观景的画面时，沉浸模式不隐藏恢复入口。
  const chromeHidden = !sceneFailed && (bare || hideUi)
  const sceneAvailability = sceneFailed ? 'failed' : sceneLoad
  // 聊天可以暂借宠物近景，但不等于退出全景编辑。
  const panoramaParked = chatOpen && chatOrigin.current?.view === 'kunpeng' && !sceneFailed
  const focusCardView = panoramaParked ? 'kunpeng' : view
  const settingsSuspended = (studioOpen && !studioModelOpen) || postcard !== null || proportionsAction !== null
  const settingsVisible = settingsOpen && !settingsSuspended
  const sceneControlsAvailable = sceneVisible && (!settingsOpen || (proportionsAction !== null && focusCardView === 'kunpeng')) && !studioOpen
  const stageInert = settingsVisible || (studioOpen && !sceneReady)
  // 近景保留场景预览和底栏，页头两侧只在院子首页可用。
  const pottingShown = pottingOpen && view === 'potting' && sceneReady && !settingsOpen && !studioOpen && !chatOpen
  const homeHeaderAvailable = sceneControlsAvailable && !panoramaParked && (view === 'home' || sceneFailed) && !chromeHidden
  const replayVisible = welcomeMode === 'replay' && sceneReady && homeHeaderAvailable && !chatOpen && !shortcutsOpen && !panelOpen
  const showPlaceCard = !hasPlace && !cardDismissed && !sceneFailed
  const avoidPlaceCard = showPlaceCard && homeHeaderAvailable && !shortcutsOpen && !replayVisible
  const explorationInterrupted = settingsOpen || studioOpen || chatOpen || shortcutsOpen || panelOpen || postcard !== null || chromeHidden || welcomeMode !== null
  pottingAvailableRef.current = sceneReady && (view === 'home' || view === 'tree') && !chromeHidden &&
    !pottingOpen && !settingsOpen && !studioOpen && !chatOpen && !shortcutsOpen && !postcard

  const openPotting = (opener: HTMLElement | null): void => {
    if (!pottingAvailableRef.current) return
    pottingOrigin.current = viewRef.current === 'tree' ? 'tree' : 'home'
    pottingReturnFocus.current = opener
    setPanelOpen(false)
    setPottingSelected(0)
    setPottingOpen(true)
    sceneRef.current?.setView('potting')
  }

  const closePotting = (): void => {
    setPottingOpen(false)
    sceneRef.current?.setView(pottingOrigin.current)
  }

  useLayoutEffect(() => {
    if (pottingOpen || !pottingReturnFocus.current) return
    const opener = pottingReturnFocus.current
    pottingReturnFocus.current = null
    if (settingsOpen) return
    // 等庭院入口回来，再还给实际入口。
    opener.focus({ preventScroll: true })
    if (document.activeElement !== opener) (pottingButton.current ?? stageRef.current)?.focus({ preventScroll: true })
  }, [pottingOpen, settingsOpen])

  useEffect(() => {
    if (!pottingOpen || view === 'potting' || chatOpen || settingsOpen || studioOpen) return
    setPottingOpen(false)
  }, [pottingOpen, view, chatOpen, settingsOpen, studioOpen])

  useEffect(() => {
    if (!homeHeaderAvailable) setPanelOpen(false)
  }, [homeHeaderAvailable])

  useEffect(() => {
    if (focusCardView !== 'kunpeng' || settingsVisible || studioOpen || sceneFailed) setSizePreview(null)
  }, [focusCardView, settingsVisible, studioOpen, sceneFailed])

  useLayoutEffect(() => {
    if (status === 'ready') sceneRef.current?.setProportions(sizePreview ?? savedSize)
  }, [status, sizePreview, savedSize])

  useLayoutEffect(() => {
    if (!proportionsAction || (focusCardView === 'kunpeng' && sceneReady)) return
    // Esc、场景和返回按钮都走同一条出口；只恢复原设置页，不重开设置首页。
    setProportionsAction(null)
    requestAnimationFrame(() => {
      if (proportionsAction.closest('.settings[data-open="true"][data-page="appearance"]')) {
        proportionsAction.focus({ preventScroll: true })
      }
    })
  }, [proportionsAction, focusCardView, sceneReady])

  useLayoutEffect(() => {
    const pending = focusAfterView.current
    focusAfterView.current = null
    if (!pending || !sceneControlsAvailable || chatOpen || shortcutsOpen || postcard) return
    // 卡片挂载、底栏按钮更名后再移动焦点，不抢走其它面板的焦点。
    if (pending === 'card' && view !== 'home' && !chromeHidden) {
      stageRef.current?.querySelector<HTMLButtonElement>('.focus-card .focus-close')?.focus({ preventScroll: true })
    } else if (view === 'home' && (pending === 'return' || pending === 'tea-return')) {
      const target = chromeHidden ? stageRef.current : pending === 'tea-return' ? teaButton.current : nearbyButton.current
      target?.focus({ preventScroll: true })
    }
  }, [view, sceneControlsAvailable, chromeHidden, chatOpen, shortcutsOpen, postcard])

  useLayoutEffect(() => {
    if (shortcutsOpen || !shortcutsReturnFocus.current) return
    const opener = shortcutsReturnFocus.current
    shortcutsReturnFocus.current = null
    if (settingsOpen || studioOpen || chatOpen || panelOpen || postcard) return
    opener.focus({ preventScroll: true })
    if (document.activeElement !== opener) {
      const fallback = homeHeaderAvailable ? shortcutsButton.current : stageRef.current
      fallback?.focus({ preventScroll: true })
    }
  }, [shortcutsOpen, settingsOpen, studioOpen, chatOpen, panelOpen, postcard, homeHeaderAvailable])

  // 浮层或纯画面模式接管操作时，结束屋内漫游并清空按住的键。
  useLayoutEffect(() => {
    if (exploring && explorationInterrupted) sceneRef.current?.setExploring(false)
  }, [exploring, explorationInterrupted])

  settingsRef.current = settings
  const { scene } = environment
  // 旧版本（或还没过一遍清洗的设置）里可能缺体型 / 表情等新字段：先补齐再用，界面和三维都拿到完整的档案。
  const profile = useMemo(() => sanitizePetProfile(settings?.petProfile), [settings?.petProfile])
  const petName = profile.name || CHARACTER_NAME
  const petPresent = onDesktop === false
  const chatIdentity = JSON.stringify([profile.model, profile.signature, profile.name, profile.species, profile.persona, profile.tone, profile.catchphrase])
  /** 自定义宠物名时，把文案模板里写死的「苔苔」换成它的名字。 */
  const withPetName = (text: string): string => (petName === CHARACTER_NAME ? text : text.split(CHARACTER_NAME).join(petName))
  const [garden, updateGarden] = useGarden()
  const [fishing, setFishing] = useState(false)
  const [catchNote, setCatchNote] = useState<string | null>(null)
  const [treeNote, setTreeNote] = useState<string | null>(null)
  const treeNoteTimer = useRef(0)
  // 信箱：记住上一次的信，离开信箱的收进旧信；节令小事件同一封只写一次。
  const prevLettersRef = useRef<Letter[] | null>(null)
  const archiveIdsRef = useRef<Set<string>>(new Set())
  const eventGuard = useRef<Set<string>>(new Set())
  const prevGrowthRef = useRef<number | null>(null)
  const prevCatchesRef = useRef<number | null>(null)
  const outfit = effectiveOutfit(garden, scene.season)
  const zone = environment.place?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  // 还没有真实的天气（没选城市 / 数据没到）时不写天气信，免得把默认的「晴天」收进旧信。
  const weatherReady = overrides.weather !== null || environment.live
  const letters = buildLetters(environment, garden, SEASON_NAME[scene.season], scene.days)
    .filter((letter) => letter.kind !== 'weather' || weatherReady)
    .map((letter) => ({ ...letter, title: withPetName(letter.title), body: withPetName(letter.body) }))
  // 以前的信：离开信箱的旧信和节令小事件，留底在院子状态里。
  const archivedLetters: Letter[] = garden.mail.archive.map((letter) => ({
    id: letter.id,
    title: withPetName(letter.title),
    date: letter.date,
    body: withPetName(letter.body),
    kind: letter.kind as Letter['kind'],
  }))
  const currentIds = new Set(letters.map((letter) => letter.id))
  // 装扮小记跟着穿戴走，不算「没读的信」，免得每换一身衣服信箱就亮红点。
  const unread =
    letters.reduce((count, letter) => (letter.kind === 'outfit' || garden.mail.read.includes(letter.id) ? count : count + 1), 0) +
    archivedLetters.reduce((count, letter) => (currentIds.has(letter.id) || garden.mail.read.includes(letter.id) ? count : count + 1), 0)
  const lampStyle = settings ? (settings.props === 'auto' ? themeFor(settings.theme).props : settings.props) : 'lantern'
  // 院里的花草按种下以后过了多少天慢慢长；四舍五入到千分位，免得小事频繁触发同步。
  const nature = Math.round(natureFor(garden, Date.now()) * 1000) / 1000

  // "减少动态" follows the system unless the user chose otherwise in the settings.
  const reduced = settings?.reduceMotion === 'on' || (settings?.reduceMotion !== 'off' && systemReduced)
  reducedRef.current = reduced
  // "减少透明" likewise: the sheets and capsules turn into solid surfaces instead of glass.
  const reduceTransparency = settings?.reduceTransparency === 'on' || (settings?.reduceTransparency !== 'off' && systemReducedTransparency)

  const dismissWelcome = useCallback((restoreFocus = false): void => {
    if (restoreFocus && welcomeGuide.current?.contains(document.activeElement)) {
      shortcutsButton.current?.focus({ preventScroll: true })
    }
    setWelcomeMode(null)
    if (welcomeMode === 'first') {
      try {
        localStorage.setItem(WELCOME_KEY, '1')
      } catch {
        // 存不了 localStorage 也没关系，这次先收起。
      }
    }
  }, [welcomeMode])

  const showWelcome = (): void => {
    if (!sceneReady) return
    settingsReturnFocus.current = null
    focusAfterView.current = null
    setBare(false)
    setHideUi(false)
    sceneRef.current?.setView('home')
    setSettingsOpen(false)
    setSettingsFocus(null)
    setWelcomeMode('replay')
  }

  useEffect(() => {
    const api = getApi()
    let active = true
    let receivedChange = false
    const receive = ({ visible }: { visible: boolean }): void => {
      if (!active || visible === onDesktopRef.current) return
      onDesktopRef.current = visible
      setOnDesktop(visible)
      setMoveError(null)
      if (visible) {
        lineSeq.current += 1
        window.clearTimeout(bubbleTimer.current)
        setBubble(null)
        if (document.activeElement === hitRef.current) petLocationButton.current?.focus({ preventScroll: true })
      }
    }
    const unsubscribe = api.onPet((state) => {
      receivedChange = true
      receive(state)
    })
    // 先订阅；迟到的初始快照不能覆盖较新的桌宠变更。
    void api.getPet().then((state) => {
      if (!receivedChange) receive(state)
    }).catch(() => {
      if (!receivedChange) receive({ visible: false })
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useLayoutEffect(() => {
    sceneRef.current?.setPetPresent(petPresent)
    if (sceneReady && petPresent && studioOpen) sceneRef.current?.setView('close')
  }, [status, sceneReady, petPresent, studioOpen])

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (): void => setSystemReduced(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-transparency: reduce)')
    const onChange = (): void => setSystemReducedTransparency(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  useLayoutEffect(() => {
    const stage = stageRef.current
    const controls = topRightRef.current
    if (!avoidPlaceCard || !stage || !controls) return
    // 给城市卡及其向下展开的搜索结果留出同一列。镜头移动时气泡仍用场景投影定位。
    const measure = (): void => {
      const inset = stage.getBoundingClientRect().right - controls.getBoundingClientRect().left
      stage.style.setProperty('--place-card-inset', `${inset}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    observer.observe(controls)
    return () => {
      observer.disconnect()
      stage.style.removeProperty('--place-card-inset')
    }
  }, [avoidPlaceCard])

  // 小院的环境音（默认关闭）：按此刻的天气、风力、昼夜与季节现合成，切到后台会自己安静下来。
  useEffect(() => {
    const ambience = createAmbience()
    ambienceRef.current = ambience
    if (import.meta.env.DEV) {
      ;(window as unknown as { __mellowAmbience?: () => unknown }).__mellowAmbience = () => ambience.debug()
    }
    return () => {
      ambience.dispose()
      ambienceRef.current = null
    }
  }, [])

  useEffect(() => {
    if (status !== 'ready' || !ambienceRef.current) return
    ambienceRef.current.update(
      { weather: scene.weather, strength: scene.strength ?? 'normal', wind: scene.wind ?? 'breeze', period: theme?.period ?? 'day', season: scene.season },
      settings?.sound ?? { enabled: false, volume: 0.5 },
    )
  }, [status, scene.weather, scene.strength, scene.wind, scene.season, theme?.period, settings?.sound?.enabled, settings?.sound?.volume])

  // 第一次来到小院：等场景准备好在左上角浮出一条欢迎小条，十一秒后自己收起；点一下别处也会收起来。
  useEffect(() => {
    if (status !== 'ready' || !sceneReady) return
    // 没有城市、问城市的卡片还没收起时先不叠欢迎小条：一次只说一件事。
    if (environment.place === null && !cardDismissed) return
    let seen = false
    try {
      seen = localStorage.getItem(WELCOME_KEY) === '1'
    } catch {
      seen = true
    }
    if (!seen) setWelcomeMode((current) => current ?? 'first')
  }, [status, sceneReady, environment.place, cardDismissed])

  useLayoutEffect(() => {
    if (replayVisible) welcomeGuide.current?.focus({ preventScroll: true })
    else if (welcomeMode === 'replay') setWelcomeMode(null)
  }, [replayVisible, welcomeMode])

  useEffect(() => {
    // 主动重看的内容不计时，以免读到一半或键盘操作时消失。
    if (welcomeMode !== 'first') return undefined
    const timer = window.setTimeout(dismissWelcome, 11000)
    return () => window.clearTimeout(timer)
  }, [welcomeMode, dismissWelcome])

  useEffect(() => {
    if (!welcomeMode) return undefined
    const onDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && welcomeGuide.current?.contains(event.target)) return
      dismissWelcome()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [welcomeMode, dismissWelcome])

  // The day the two met is written down once, and never changed.
  useEffect(() => {
    if (!settings || settings.firstOpenedAt !== null) return
    void getApi()
      .updateSettings({ firstOpenedAt: Date.now() })
      .then(setSettings)
  }, [settings, setSettings])

  useEffect(() => {
    const stage = stageRef.current
    const hit = hitRef.current
    if (!stage || !hit) return
    let lobby: LobbyScene | null = null
    try {
      // Development only: ?only=grass,clouds builds just those parts, to look at one on its own.
      const only = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('only')?.split(',') : undefined
      lobby = createLobbyScene(stage, hit, {
        isReducedMotion: () => reducedRef.current,
        onTheme: setTheme,
        onView: (next) => {
          // Esc 和卡片返回按钮共用场景切换；只在即将移除卡片内焦点时还焦点。
          const insideCard = stage.querySelector('.focus-card')?.contains(document.activeElement)
          if (next === 'home' && insideCard) focusAfterView.current = viewRef.current === 'tea' ? 'tea-return' : 'return'
          if (next === 'house' && viewRef.current === 'interior' && (insideCard || document.activeElement === stage)) focusAfterView.current = 'card'
          setView(next)
        },
        onTea: setTea,
        onExploring: setExploring,
        onHearth: setHearthLit,
        canOpenPotting: () => pottingAvailableRef.current,
        onPotting: () => openPotting(stageRef.current),
        onPottingExit: closePotting,
        onPottingPick: (index) => {
          setPottingSelected(index)
          stage.querySelector<HTMLButtonElement>(`.potting-pin[data-index="${index}"]`)?.focus({ preventScroll: true })
        },
        onPottingTool: (kind) => {
          const button = stage.querySelector<HTMLButtonElement>(kind === 'feed' ? '#potting-primary[data-mode="feed"]' : '#potting-water-shelf')
          if (!button) return
          if (button.getAttribute('aria-expanded') !== 'true') button.click()
          button.focus({ preventScroll: true })
        },
        only,
        onLoad: setSceneLoad,
      })
      sceneRef.current = lobby
      // The console handle may be set up by either development effect first, so each one creates it if it is missing.
      if (import.meta.env.DEV) {
        window.__mellow ??= { setOverride: () => undefined, scene: null }
        window.__mellow.scene = lobby
      }
      setStatus('ready')
    } catch (error) {
      console.error(error)
      setStatus('failed')
    }
    return () => {
      lobby?.dispose()
      sceneRef.current = null
    }
  }, [])

  useEffect(() => {
    if (status !== 'ready' || !sceneRef.current) return
    // Dragging the time slider must follow the hand; everything else eases into place. A change of
    // theme, props or night light only changes how things are painted, and is shown at once.
    const dragging = lastMinutes.current !== null && overrides.minutes !== null
    lastMinutes.current = overrides.minutes
    const { theme: _theme, props: _props, nightLight: _nightLight, mode: _mode, ...rest } = scene
    const look = `${scene.theme}|${scene.props}|${scene.nightLight}|${scene.mode}`
    const restKey = JSON.stringify(rest)
    const repaint = lastLook.current !== null && lastLook.current.look !== look && lastLook.current.rest === restKey
    lastLook.current = { look, rest: restKey }
    setTheme(sceneRef.current.setState(scene, { transition: !dragging && !repaint }))
  }, [status, scene, overrides.minutes])

  useEffect(() => {
    sceneRef.current?.refresh()
  }, [reduced])

  // 院子里的生长、装扮、灯、门、鱼和信都立刻交给场景去画。
  useEffect(() => {
    if (status !== 'ready') return
    sceneRef.current?.setGarden({
      growth: garden.tree.growth,
      outfit,
      lampMode: garden.lamp.mode,
      doorOpen: garden.doorOpen,
      fishFry: garden.pond.fry,
      unread,
      nature,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, garden.tree.growth, garden.lamp.mode, garden.doorOpen, garden.pond.fry, unread, nature, outfit.scarf, outfit.hat, outfit.flower, outfit.gloves, sceneReady])

  // 离开池塘时，把上一条钓鱼的消息收起来。
  useEffect(() => {
    if (view !== 'pond') setCatchNote(null)
  }, [view])

  // 离开小树时，把刚才照料它的那句反馈收起来。
  useEffect(() => {
    if (view !== 'tree') setTreeNote(null)
  }, [view])

  // 桌面宠物也穿院子里这一身。
  useEffect(() => {
    void getApi().setPetOutfit(outfit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outfit.scarf, outfit.hat, outfit.flower, outfit.gloves])

  useEffect(
    () => () => {
      window.clearTimeout(bubbleTimer.current)
      window.clearTimeout(noteTimer.current)
      window.clearTimeout(locateHintTimer.current)
      window.clearTimeout(treeNoteTimer.current)
    },
    [],
  )

  // 进入应用时若城市来自网络粗定位，或刚在应用里定位/保存了粗定位城市：提示几秒，然后自己隐去。
  useEffect(() => {
    const place = environment.place
    if (!place || place.source !== 'ip') {
      window.clearTimeout(locateHintTimer.current)
      setLocateHint(null)
      return
    }
    const key = `${place.latitude},${place.longitude},${place.source}`
    if (locateHintSeen.current === key) return
    locateHintSeen.current = key
    setLocateHint(`网络粗定位 · ${place.name}，可能有偏差`)
    window.clearTimeout(locateHintTimer.current)
    locateHintTimer.current = window.setTimeout(() => setLocateHint(null), 4800)
  }, [environment.place])

  useEffect(() => {
    if (import.meta.env.DEV) {
      window.__mellow ??= { setOverride: () => undefined, scene: null }
      window.__mellow.setOverride = setOverride
    }
  }, [setOverride])

  // 聊天和工坊盖住右侧时，把宠物移到左边露出来的区域。
  useEffect(() => {
    const apply = (): void => {
      const framePet = petPresent && (studioOpen || (chatOpen && view === 'close'))
      const inset = !framePet ? 0 : chatOpen ? Math.min(348, window.innerWidth - 32) + 16 : Math.min(444, window.innerWidth - 28) + 14
      sceneRef.current?.setStageInset(inset, { fitPet: framePet && chatOpen, petPreview: studioOpen })
    }
    apply()
    if (!studioOpen && !chatOpen) return undefined
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [studioOpen, chatOpen, petPresent, view])

  // Development only: URL parameters put the scene into a chosen state, so it can be checked in a
  // browser without clicking through the settings. For example ?season=winter&weather=snow&minutes=600&ui=0
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const params = new URLSearchParams(window.location.search)
    const patch: Partial<Overrides> = {}
    const season = params.get('season')
    if (season === 'spring' || season === 'summer' || season === 'autumn' || season === 'winter') patch.season = season
    const weather = params.get('weather')
    if (weather === 'sun' || weather === 'partly' || weather === 'cloud' || weather === 'fog' || weather === 'rain' || weather === 'snow') patch.weather = weather
    const minutes = Number(params.get('minutes'))
    if (params.has('minutes') && Number.isFinite(minutes)) patch.minutes = Math.min(1439, Math.max(0, Math.round(minutes)))
    const strength = params.get('strength')
    if (strength === 'light' || strength === 'normal' || strength === 'strong') patch.strength = strength
    const wind = params.get('wind')
    if (wind === 'calm' || wind === 'breeze' || wind === 'windy') patch.wind = wind
    const direction = Number(params.get('dir'))
    if (params.has('dir') && Number.isFinite(direction)) patch.windDirection = direction
    const latitude = Number(params.get('lat'))
    const longitude = Number(params.get('lon'))
    if (params.has('lat') && params.has('lon') && Number.isFinite(latitude) && Number.isFinite(longitude)) {
      patch.place = { latitude, longitude, timezone: params.get('tz') ?? 'Asia/Shanghai' }
    }
    if (Object.keys(patch).length > 0) setOverride(patch)
    if (params.get('ui') === '0') setBare(true)
  }, [setOverride])

  const say = (text: string, ms = 3200): void => {
    if (onDesktopRef.current !== false) return
    scheduledBubble.current = null
    setBubble(text)
    window.clearTimeout(bubbleTimer.current)
    bubbleTimer.current = window.setTimeout(() => { scheduledBubble.current = null; setBubble(null) }, ms)
  }

  useEffect(() => {
    const api = getApi()
    if (typeof window.mellow?.getPetNewsUnread !== 'function') return
    let live = true
    let changed = false
    const off = api.onPetNewsUnread((count) => { changed = true; setNewsUnread(count) })
    void api.getPetNewsUnread().then((count) => { if (live && !changed) setNewsUnread(count) }).catch(() => undefined)
    return () => { live = false; off() }
  }, [])

  const showNewsError = (): void => {
    window.clearTimeout(locateHintTimer.current)
    setLocateHint('没能打开资讯，请再试一次。')
    locateHintTimer.current = window.setTimeout(() => setLocateHint(null), 4800)
  }

  const careEnabled = settings?.petDoNotDisturb === false && Boolean(settings?.petCompanion.enabled && settings.petCompanion.care)
  const yardCareReady = careEnabled && sceneReady && homeHeaderAvailable && petPresent && !chatOpen && !panelOpen &&
    !shortcutsOpen && !postcard && welcomeMode === null
  useEffect(() => {
    void getApi().setYardCareAvailable?.(yardCareReady).catch(() => undefined)
    if (!yardCareReady && scheduledBubble.current !== null) {
      window.clearTimeout(bubbleTimer.current)
      scheduledBubble.current = null
      setBubble(null)
    }
  }, [yardCareReady])
  useEffect(() => getApi().onPetCompanionLine((line) => {
    if (!yardCareReady || line.kind !== 'care' || bubble || document.hidden || onDesktopRef.current !== false ||
      !petCompanionLineAllowed(line, sanitizePetCompanion(settingsRef.current?.petCompanion))) return
    // 不抢占聊天、现有互动气泡或设置；直接复用小院现有气泡。
    say(line.text, 7800)
    scheduledBubble.current = line.text
  }), [yardCareReady, bubble])

  /** 模型对话开着时请接口写一句；失败、超时或没开时用内置句子兜底。 */
  const sayAi = (kind: PetLineKind, facts: string, fallback: () => string, ms = 3200): void => {
    if (onDesktopRef.current !== false || chatOrigin.current !== null) return
    const model = modelConfigForScene(settingsRef.current ?? undefined, 'line')
    const seq = ++lineSeq.current
    if (!(model?.enabled && model.baseUrl.trim() !== '' && model.model.trim() !== '')) {
      say(fallback(), ms)
      return
    }
    // 模型三秒半还没回就先说内置句子，别让人干等；模型真的回了再换成它写的。
    let settled = false
    const slow = window.setTimeout(() => {
      if (!settled && seq === lineSeq.current) say(fallback(), ms)
    }, 3600)
    const finish = (text: string, isModel: boolean): void => {
      window.clearTimeout(slow)
      if (seq !== lineSeq.current) return
      if (isModel) {
        settled = true
        say(text, ms)
      } else if (!settled) {
        settled = true
        say(text, ms)
      }
    }
    void getApi()
      .generatePetLine({ kind, facts })
      .then((result) => finish(result.ok && result.text ? result.text : fallback(), Boolean(result.ok && result.text)))
      .catch(() => finish(fallback(), false))
  }

  /** The opening: once for each city and day, the sky runs from earlier today to where it is now. */
  useEffect(() => {
    const place = environment.place
    if (status !== 'ready' || !sceneRef.current || reduced || !place || environment.sunrise === null || environment.sunset === null || overrides.minutes !== null) return
    const key = dayKey(place)
    if (sessionStorage.getItem(OPENING_KEY) === key) return
    sessionStorage.setItem(OPENING_KEY, key)
    const span = openingSpan(environment.sunrise, environment.sunset, environment.clock)
    if (!span) return
    const now = new Date()
    const duration = span.to - span.from > 10 * 60 ? 4500 : 3500
    sceneRef.current.play('wave', { once: true })
    sceneRef.current.playOpening({
      sample: (minutes) => sampleSky(instantAtLocalMinutes(now, place.timezone, minutes), place),
      fromMinutes: span.from,
      toMinutes: span.to,
      duration,
    })
    setOpeningNote(span.note)
    // The note hides itself on its own timer. That timer must not hang on this effect's cleanup,
    // which runs whenever the clock ticks: a tick in between would cancel it and leave the note for good.
    window.clearTimeout(noteTimer.current)
    noteTimer.current = window.setTimeout(() => setOpeningNote(null), duration + 600)
  }, [status, reduced, environment.place, environment.sunrise, environment.sunset, environment.clock, overrides.minutes])

  /** When the weather itself changes, or the sun is about to go, the character says so. */
  useEffect(() => {
    if (status !== 'ready' || overrides.weather !== null) return
    const place = environment.place
    // Another city is another story: its weather is not a change from what was shown before.
    const placeKey = place ? `${place.latitude},${place.longitude}` : null
    if (placeKey !== lastPlace.current) {
      lastPlace.current = placeKey
      lastWeather.current = null
    }
    // Only weather the scene is really showing counts. Data too old to drive the scene is not a
    // change to anything, and neither is the clear sky the scene falls back to.
    if (environment.drivesScene) {
      const kind = scene.weather
      const previous = lastWeather.current
      lastWeather.current = kind
      if (previous !== null && previous !== kind) {
        const line = changeLine(previous as typeof kind, kind)
        if (line) {
          sceneRef.current?.play(kind === 'rain' || kind === 'snow' ? 'lookUp' : 'wait', { once: true })
          sayAi('weather', `天气刚刚变成了：${WEATHER_NAME[kind]}${place ? `，城市是${place.name}` : ''}。`, () => line, 3200)
          return
        }
      }
    } else {
      lastWeather.current = null
    }
    const left = environment.minutesToSunset
    if (place && left !== null && left <= 45 && left > 0 && sessionStorage.getItem(SUNSET_KEY) !== dayKey(place)) {
      sessionStorage.setItem(SUNSET_KEY, dayKey(place))
      sceneRef.current?.play('wait', { once: true })
      const minutes = Math.max(1, Math.round(left))
      sayAi('sunset', `${place.name}离日落还有大约 ${minutes} 分钟，太阳快要落下去了。`, () => '太阳快落下去了。', 3200)
    }
  }, [status, environment.drivesScene, environment.place, environment.minutesToSunset, scene.weather, overrides.weather])

  // ── 院子里的小事 ──────────────────────────────────────────────────────────
  const closeFocus = (): void => {
    sceneRef.current?.setView('home')
  }

  const saveProportions = async (value: IslandProportions): Promise<boolean> => {
    try {
      const next = await getApi().updateSettings({ islandProportions: value })
      setSettings(next)
      const saved = Boolean(next.islandProportions) && sameIslandProportions(value, sanitizeIslandProportions(next.islandProportions))
      if (saved) setSizePreview(null)
      return saved
    } catch {
      return false
    }
  }

  const sayTreeNote = (text: string, ms = 2600): void => {
    setTreeNote(text)
    window.clearTimeout(treeNoteTimer.current)
    treeNoteTimer.current = window.setTimeout(() => setTreeNote(null), ms)
  }

  const waterTree = (): void => {
    const now = Date.now()
    if (garden.tree.growth >= 100 || (garden.tree.wateredAt !== null && now - garden.tree.wateredAt < WATER_COOLDOWN)) return
    updateGarden((g) => ({ ...g, tree: { ...g.tree, growth: Math.min(100, g.tree.growth + WATER_GAIN), wateredAt: now, watered: g.tree.watered + 1 } }))
    sceneRef.current?.waterTree()
    sceneRef.current?.play('lookUp', { once: true })
    sayTreeNote('小树喝饱了水。')
  }

  const fertilizeTree = (): void => {
    const now = Date.now()
    if (garden.tree.growth >= 100 || (garden.tree.fertilizedAt !== null && now - garden.tree.fertilizedAt < FERTILIZE_COOLDOWN)) return
    updateGarden((g) => ({ ...g, tree: { ...g.tree, growth: Math.min(100, g.tree.growth + FERTILIZE_GAIN), fertilizedAt: now, fertilized: g.tree.fertilized + 1 } }))
    sceneRef.current?.fertilizeTree()
    sceneRef.current?.play('lookUp', { once: true })
    sayTreeNote('施了肥，土里暖烘烘的。')
  }

  const shakeTree = (): void => {
    const lobby = sceneRef.current
    if (!lobby) return
    const feedback = lobby.shakeTree()
    if (feedback === null) return
    lobby.play('wave', { once: true })
    sayTreeNote(TREE_SHAKE_NOTES[feedback])
  }

  const toggleDoor = (): void => {
    updateGarden((g) => ({ ...g, doorOpen: !g.doorOpen }))
  }

  const enterHouse = (): void => {
    focusAfterView.current = 'card'
    sceneRef.current?.setView('interior')
  }

  const leaveHouse = (): void => {
    sceneRef.current?.setView('house')
  }

  const setLampMode = (mode: GardenState['lamp']['mode']): void => {
    updateGarden((g) => g.lamp.mode === mode ? g : { ...g, lamp: { mode } })
  }

  const changeLampStyle = (): void => {
    if (!settings) return
    const current = settings.props === 'auto' ? themeFor(settings.theme).props : settings.props
    const next = current === 'lamp' ? 'lantern' : 'lamp'
    void getApi()
      .updateSettings({ props: next })
      .then((updated) => setSettings(updated))
  }

  const feedFish = (): void => {
    const now = Date.now()
    if (garden.pond.fedAt !== null && now - garden.pond.fedAt < FEED_COOLDOWN) return
    updateGarden((g) => ({ ...g, pond: { ...g.pond, fedAt: now } }))
    sceneRef.current?.feedPond()
    sceneRef.current?.play('lookUp', { once: true })
  }

  const releaseFry = (): void => {
    if (garden.pond.fry >= FRY_MAX) return
    updateGarden((g) => ({ ...g, pond: { ...g.pond, fry: Math.min(FRY_MAX, g.pond.fry + 1) } }))
    sceneRef.current?.splashPond()
    sceneRef.current?.play('wave', { once: true })
  }

  const goFishing = (): void => {
    const now = Date.now()
    if (fishing || (garden.pond.fishedAt !== null && now - garden.pond.fishedAt < FISH_COOLDOWN)) return
    setFishing(true)
    setCatchNote(null)
    sceneRef.current?.fishPond(() => {
      setFishing(false)
      setCatchNote('钓到一条小锦鲤，看了看，又轻轻放回池塘里了。')
      updateGarden((g) => ({ ...g, pond: { ...g.pond, fishedAt: Date.now(), catches: g.pond.catches + 1 } }))
      sceneRef.current?.play('jump', { once: true })
    })
  }

  const readLetter = (id: string): void => {
    updateGarden((g) => (g.mail.read.includes(id) ? g : { ...g, mail: { ...g.mail, read: [...g.mail.read, id].slice(-200) } }))
  }

  // ── 信箱的留底与节令小事件 ─────────────────────────────────────────────────
  archiveIdsRef.current = new Set(garden.mail.archive.map((letter) => letter.id))
  const eventSeen = (id: string): boolean => archiveIdsRef.current.has(id) || eventGuard.current.has(id)
  const pushEvents = (items: Letter[]): void => {
    const fresh = items.filter((item) => !eventGuard.current.has(item.id))
    if (fresh.length === 0) return
    for (const item of fresh) eventGuard.current.add(item.id)
    const at = Date.now()
    updateGarden((g) => archiveLetters(g, fresh, at))
  }

  // 天气、节气、小树长势变了，上一封信就离开信箱：把原文收进「以前的信」，还能回头再看。
  useEffect(() => {
    const prev = prevLettersRef.current
    prevLettersRef.current = letters
    if (!prev) return
    const ids = new Set(letters.map((letter) => letter.id))
    // 换装小记跟着穿戴走，每次换装都留一封太吵，不进旧信。
    const gone = prev.filter((letter) => !ids.has(letter.id) && letter.kind !== 'outfit')
    if (gone.length === 0) return
    const at = Date.now()
    updateGarden((g) => archiveLetters(g, gone, at))
  }, [letters, updateGarden])

  // 节气当天：一年一次的小事件，写一封节令信，苔苔打个招呼。
  const todayStamp = todayLabel(zone).stamp
  useEffect(() => {
    if (status !== 'ready') return
    const term = solarTermStage(new Date())
    if (!term.firstDay) return
    const label = todayLabel(zone)
    const letter = termEventLetter(term.name, label.year, label.date)
    if (eventSeen(letter.id)) return
    pushEvents([letter])
    sceneRef.current?.play('wave', { once: true })
    say(`今天${term.name}，信箱里多了一封信。`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, todayStamp, zone])

  // 初雪：这个冬天第一次真下雪时，写一封「今年的第一场雪」。
  useEffect(() => {
    if (status !== 'ready' || !environment.drivesScene || overrides.weather !== null || scene.weather !== 'snow') return
    const label = todayLabel(zone)
    const letter = firstSnowLetter(winterYear(label.year, label.month), label.date)
    if (eventSeen(letter.id)) return
    pushEvents([letter])
    sceneRef.current?.play('lookUp', { once: true })
    say('今年的第一场雪，信箱里多了一封信。')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, environment.drivesScene, overrides.weather, scene.weather, zone])

  // 小树第一次开花 / 结果：跨过门槛时写一封，读档跳变不算。
  const growth = garden.tree.growth
  useEffect(() => {
    const prev = prevGrowthRef.current
    prevGrowthRef.current = growth
    if (prev === null || status !== 'ready') return
    const label = todayLabel(zone)
    const events: Letter[] = []
    if (prev < 85 && growth >= 85) events.push(bloomLetter(label.date))
    if (prev < 93 && growth >= 93) events.push(fruitLetter(label.date))
    const fresh = events.filter((letter) => !eventSeen(letter.id))
    if (fresh.length === 0) return
    pushEvents(fresh)
    sceneRef.current?.play('wave', { once: true })
    say(fresh.some((letter) => letter.id === 'event-fruit') ? '小树结果了，信箱里多了一封信。' : '小树开花了，信箱里多了一封信。')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [growth, status, zone])

  // 第一次在池塘边钓到鱼：写一封「第一尾锦鲤」。
  const catches = garden.pond.catches
  useEffect(() => {
    const prev = prevCatchesRef.current
    prevCatchesRef.current = catches
    if (prev === null || status !== 'ready') return
    if (prev < 1 && catches >= 1) {
      const label = todayLabel(zone)
      const letter = firstCatchLetter(label.date)
      if (eventSeen(letter.id)) return
      pushEvents([letter])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catches, status, zone])

  const toggleOutfit = (item: OutfitItem): void => {
    updateGarden((g) => ({ ...g, outfit: { ...g.outfit, [item]: !outfit[item] } }))
    sceneRef.current?.play('jump', { once: true })
  }

  const greet = (): void => {
    if (onDesktopRef.current !== false) return
    sceneRef.current?.play('pat', { once: true })
    sayAi('pat', '主人刚轻轻摸了摸你。', () => reactionLine(Math.random, petVoice(profile)), 2800)
  }

  const movePet = async (toDesktop: boolean): Promise<void> => {
    if (movingPetRef.current || onDesktopRef.current === null || onDesktopRef.current === toDesktop) return
    movingPetRef.current = true
    setMovingPet(true)
    setMoveError(null)
    try {
      const api = getApi()
      const next = await (toDesktop ? api.showPet() : api.hidePet())
      if (next.visible !== toDesktop) throw new Error('宠物位置未改变')
    } catch {
      setMoveError(toDesktop ? '没能显示桌宠，请重试。' : '没能带回小院，请重试。')
    } finally {
      movingPetRef.current = false
      setMovingPet(false)
    }
  }

  const openPetChat = useCallback((): void => {
    chatOrigin.current ??= { view: viewRef.current, panorama: sceneRef.current?.getPanoramaFraming() ?? null }
    if (chatOrigin.current.view !== 'kunpeng') {
      setProportionsAction(null)
      setSettingsOpen(false)
    }
    setStudioOpen(false)
    setStudioModelOpen(false)
    setPanelOpen(false)
    setShortcutsOpen(false)
    setWelcomeMode(null)
    setPostcard(null)
    setBare(false)
    setHideUi(false)
    setChatOpen(true)
    lineSeq.current += 1
    setBubble(null)
    if (!sceneFailed && onDesktopRef.current === false) sceneRef.current?.setView('close')
  }, [sceneFailed])

  const closePetChat = useCallback((restoreFocus = true, destination?: 'home'): void => {
    const origin = chatOrigin.current
    chatOrigin.current = null
    setChatOpen(false)
    const previous = origin?.view ?? null
    const next = destination ?? (viewRef.current === 'close' || previous === 'kunpeng' ? previous : null)
    if (next === 'kunpeng' && origin?.panorama) sceneRef.current?.resumePanorama(origin.panorama)
    else if (next && next !== viewRef.current) sceneRef.current?.setView(next)
    if (restoreFocus) window.requestAnimationFrame(() => {
      const button = (next === 'potting' || (!destination && previous === 'potting'))
        ? stageRef.current?.querySelector<HTMLButtonElement>('.potting-chat') : chatButton.current
      button?.focus({ preventScroll: true })
    })
    if (destination && previous === 'potting') {
      pottingReturnFocus.current = null
      setPottingOpen(false)
    }
  }, [])

  const openSettings = useCallback((focus: 'city' | 'ai' | null, opener = document.activeElement): void => {
    if (proportionsAction && focus === null) {
      if (panoramaParked) closePetChat(false, 'home')
      else sceneRef.current?.setView('home')
      return
    }
    setProportionsAction(null)
    // 在页头和底栏退出交互之前记住入口。
    if (!settingsOpen || panoramaParked) {
      settingsReturnFocus.current = chatOpen && chatOrigin.current?.view === 'potting'
        ? stageRef.current?.querySelector<HTMLButtonElement>('.potting-chat') ?? null
        : opener instanceof HTMLElement ? opener : null
    }
    // 主动转到模型等设置，是离开编辑，而不是从聊天返回草稿。
    if (chatOpen) closePetChat(false, panoramaParked ? 'home' : undefined)
    setShortcutsOpen(false)
    if (studioOpen) sceneRef.current?.setView('home')
    setStudioOpen(false)
    setStudioModelOpen(false)
    // 同一个目的地也可能被再次请求，此时暂藏的设置页未必还在该页。
    setSettingsFocus(focus ? { target: focus } : null)
    setSettingsOpen(true)
    setPanelOpen(false)
  }, [chatOpen, closePetChat, panoramaParked, proportionsAction, settingsOpen, studioOpen])

  useEffect(() => {
    const api = getApi()
    let active = true
    const receive = (): void => {
      void api.takePetModelSettingsRequest().then((requested) => {
        if (!active || !requested) return
        openSettings('ai')
      }).catch(() => undefined)
    }
    const unsubscribe = api.onPetModelSettingsRequested(receive)
    receive()
    return () => {
      active = false
      unsubscribe()
    }
  }, [openSettings])

  const closeSettings = (): void => {
    const opener = settingsReturnFocus.current
    settingsReturnFocus.current = null
    setSettingsOpen(false)
    if (studioOpen) sceneRef.current?.setView('home')
    setStudioOpen(false)
    setStudioModelOpen(false)
    // 等页头恢复交互，再归还焦点。换城入口可能消失，近景页头也可能仍然隐藏。
    requestAnimationFrame(() => {
      const preferred = settingsFocus?.target === 'city' ? weatherButton.current ?? settingsButton.current : opener
      preferred?.focus({ preventScroll: true })
      if (!preferred || document.activeElement !== preferred || preferred === document.body || (sceneFailed && preferred === stageRef.current)) {
        const fallback = sceneFailed ? retrySceneButton.current
          : sceneVisible && viewRef.current === 'home' && !chromeHidden ? settingsButton.current : stageRef.current
        fallback?.focus({ preventScroll: true })
      }
    })
  }

  const openProportions = (opener: HTMLButtonElement): void => {
    if (!sceneReady) return
    setProportionsAction(opener)
    focusAfterView.current = 'card'
    setBare(false)
    setHideUi(false)
    sceneRef.current?.setView('kunpeng')
  }

  const updatePetProfile = (next: PetProfile): void => {
    void getApi()
      .updateSettings({ petProfile: next })
      .then(setSettings)
  }

  /** 我的档案：把当前这套设定存进设置（最多 6 套），或者删掉一套。 */
  const savePetProfile = async (next: PetProfile): Promise<boolean> => {
    const current = settingsRef.current?.pets ?? []
    if (current.length >= PET_SHELF_MAX) return false
    const id = `pet-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`
    const savedSettings = await getApi().updateSettings({ pets: [...current, { id, profile: next, savedAt: Date.now() }] })
    setSettings(savedSettings)
    // 写入失败时主进程可能正常返回旧设置，而不是抛错。
    return savedSettings.pets.some((pet) => pet.id === id)
  }

  const deletePetProfile = async (id: string): Promise<boolean> => {
    const current = settingsRef.current?.pets ?? []
    const savedSettings = await getApi().updateSettings({ pets: current.filter((pet) => pet.id !== id) })
    setSettings(savedSettings)
    return !savedSettings.pets.some((pet) => pet.id === id)
  }

  const restorePetProfile = async (pet: SavedPet, index: number): Promise<boolean> => {
    const current = settingsRef.current?.pets ?? []
    if (current.some((item) => item.id === pet.id)) return true
    if (current.length >= PET_SHELF_MAX || current.some((item) => samePetProfile(item.profile, pet.profile))) return false
    const pets = [...current]
    pets.splice(Math.min(index, pets.length), 0, pet)
    const savedSettings = await getApi().updateSettings({ pets })
    setSettings(savedSettings)
    return savedSettings.pets.some((item) => item.id === pet.id)
  }

  const restoreSettingsAction = (): void => {
    // 等设置页退出 inert，再回到刚才使用的按钮。
    requestAnimationFrame(() => settingsAction.current?.focus({ preventScroll: true }))
  }

  const openStudio = (opener: HTMLButtonElement): void => {
    settingsAction.current = opener
    if (chatOpen) closePetChat(false)
    setShortcutsOpen(false)
    setPanelOpen(false)
    setStudioOpen(true)
    if (!sceneFailed) sceneRef.current?.setView('close')
  }

  const closeStudio = (): void => {
    setStudioOpen(false)
    sceneRef.current?.setView('home')
    restoreSettingsAction()
  }

  const openModelSettingsFromStudio = (opener: HTMLButtonElement): void => {
    studioModelAction.current = opener
    setStudioModelOpen(true)
  }

  const backToStudio = (): void => {
    setStudioModelOpen(false)
    requestAnimationFrame(() => studioModelAction.current?.focus())
  }

  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      await getApi().refreshWeather()
    } finally {
      setRefreshing(false)
    }
  }

  /** A second tap makes it hop and say something true about right now. */
  const cheer = (): void => {
    if (onDesktopRef.current !== false) return
    sceneRef.current?.play('jump', { once: true })
    const term = solarTermStage(new Date())
    const context: LineContext = {
      snapshot: environment.snapshot,
      period: theme?.period ?? 'day',
      minutesToSunset: environment.minutesToSunset,
      days: scene.days,
      fresh: environment.status === 'ready',
      term: { name: term.name, firstDay: term.firstDay, day: term.day },
      moon: { phase: scene.moon.phase, up: scene.sky.moonAltitude > 0 },
    }
    sayAi('observe', lineContextFacts(context, environment.placeName), () => observationLine(context), 3800)
  }

  const showCard = (): void => {
    sessionStorage.removeItem(DISMISSED_KEY)
    setCardDismissed(false)
  }

  /** 此刻明信片：拍下院子这一帧，配上此刻成立的题字和小字，打开弹窗。 */
  const openPostcardFromSettings = (opener: HTMLButtonElement): boolean => {
    if (!sceneReady) return false
    const photo = sceneRef.current?.capture()
    if (!photo) return false
    settingsAction.current = opener
    setPanelOpen(false)
    const now = new Date()
    const place = environment.place
    const today = place ? localParts(now, place.timezone) : { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }
    const pad2 = (value: number): string => String(value).padStart(2, '0')
    const date = `${today.year}.${pad2(today.month)}.${pad2(today.day)}`
    const minutes = overrides.minutes ?? environment.clock
    const time = `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`
    const weather = overrides.weather ? WEATHER_NAME[scene.weather] : environment.conditionIsState ? null : environment.condition
    // 预览天气时没有对应的实时气温，就不写温度。
    const temperature = overrides.weather ? null : environment.temperature
    const meta = [environment.placeName, weather ? `${weather}${temperature ? ` ${temperature}` : ''}` : null, environment.solarTerm, time].filter((part): part is string => Boolean(part))
    const captions = captionLines({
      season: scene.season,
      weather: scene.weather,
      strength: scene.strength,
      period: theme?.period ?? 'day',
      termName: environment.termName ?? null,
      termFirstDay: environment.termFirstDay,
      days: scene.days,
    }).map(withPetName)
    setPostcard({ photo, captions, meta, date })
    return true
  }

  // Each text block takes its colour and halo from the backdrop measured under it.
  const ink = (name: 'top' | 'top-right' | 'bottom', value: Ink): Record<string, string> => {
    const light = value.tone === 'light'
    return {
      [`--${name}-ink`]: light ? 'var(--text-inverse)' : 'var(--text-primary)',
      [`--${name}-quiet`]: light ? 'var(--neutral-200)' : 'var(--text-secondary)',
      [`--${name}-halo-rgb`]: light ? '12,22,38' : '255,255,255',
      [`--${name}-halo`]: String(value.halo),
    }
  }
  const style = theme
    ? ({
        '--sky-top': theme.skyTop,
        '--sky-bottom': theme.skyBottom,
        '--ground': theme.ground,
        ...ink('top', theme.top),
        ...ink('top-right', theme.topRight),
        ...ink('bottom', theme.bottom),
      } as CSSProperties)
    : undefined
  const night = theme?.period === 'night'
  // The icon shows the weather the words describe, never the one being previewed in the scene.
  const reading = environment.snapshot ? mapWeather(environment.snapshot.code, environment.snapshot.windSpeed, { rainMm: environment.snapshot.rainMm, snowfallCm: environment.snapshot.snowfallCm }) : null

  const toggleShortcuts = (opener: HTMLElement | null): void => {
    if (shortcutsOpen) {
      setShortcutsOpen(false)
      return
    }
    shortcutsReturnFocus.current = opener ?? (homeHeaderAvailable ? shortcutsButton.current : stageRef.current)
    setPanelOpen(false)
    setShortcutsOpen(true)
  }

  // 键盘快捷键：H 收起界面、, 打开设置、? 打开快捷键、Esc 收起；⌘, / Ctrl+, 也可以打开设置。
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (chatOpen) {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          closePetChat()
        }
        return
      }
      if (settingsOpen || studioOpen || document.querySelector('dialog[open]')) return
      if (pottingOpen && event.key !== ',' && event.key !== '，') return
      if ((event.metaKey || event.ctrlKey) && (event.key === ',' || event.key === '，')) {
        event.preventDefault()
        openSettings(null)
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'h' || event.key === 'H') {
        if (sceneFailed) return
        setShortcutsOpen(false)
        if (panelOpen) setPanelOpen(false)
        if (panelOpen || target?.closest('.top, .bottom, .pet-hit, .focus-card, .bare-exit')) {
          stageRef.current?.focus({ preventScroll: true })
        }
        setHideUi((value) => !value)
        event.preventDefault()
      } else if (event.key === '?' || (event.shiftKey && event.key === '/')) {
        if (sceneFailed) return
        toggleShortcuts(target instanceof HTMLElement && target !== document.body ? target : null)
        event.preventDefault()
      } else if (event.key === ',') {
        setHideUi(false)
        openSettings(null)
        event.preventDefault()
      } else if (event.key === 'Escape') {
        if (shortcutsOpen && !event.defaultPrevented) {
          setShortcutsOpen(false)
          event.preventDefault()
        } else if (replayVisible && !event.defaultPrevented) {
          dismissWelcome(true)
          event.preventDefault()
        } else if (hideUi) {
          setHideUi(false)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [homeHeaderAvailable, hideUi, shortcutsOpen, settingsOpen, studioOpen, pottingOpen, chatOpen, panelOpen, openSettings, closePetChat, sceneFailed, replayVisible, dismissWelcome])

  const today = localParts(new Date(), zone)
  const weekday = ['日', '一', '二', '三', '四', '五', '六'][new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay()]
  // 日期行只写日期与星期：季节在右下角，地点与天气在天气卡里，各说一次。
  const dateLine = `${cnNumber(today.month)}月${cnNumber(today.day)}日 · 星期${weekday}`
  // 让拖动区和页头共用舞台层级，避免盖住「回到此刻」。
  // 舞台禁用时把拖动区留在外面；标题栏空白仍可拖动，也不带动院子镜头。
  const dragRegion = <div className="drag-region" data-no-orbit aria-hidden="true" />

  return (
    <div
      className={['app', reduced ? 'reduce-motion' : '', reduceTransparency ? 'reduce-transparency' : '', chromeHidden ? 'bare' : ''].filter(Boolean).join(' ')}
      data-settings={settingsVisible ? 'open' : 'closed'}
      data-studio={studioOpen ? 'open' : 'closed'}
      data-shortcuts={shortcutsOpen ? 'open' : 'closed'}
    >
      {stageInert && dragRegion}
      <main
        className="stage"
        ref={stageRef}
        tabIndex={sceneFailed || pottingShown ? -1 : 0}
        inert={stageInert}
        data-period={theme?.period}
        data-scene-failed={sceneFailed || undefined}
        style={style}
        onKeyDownCapture={(event) => {
          if (!panoramaParked || event.target !== event.currentTarget || event.key !== 'Home') return
          // 舞台 Home 和底栏返回都结束这次全景；不接管聊天输入框的行首键。
          event.preventDefault()
          event.stopPropagation()
          if (!proportionsAction && petPresent) focusAfterView.current = 'return'
          closePetChat(false, 'home')
        }}
        aria-label={sceneFailed ? `${APP_NAME} 首页，小院未能载入` : studioOpen
          ? petPresent ? `${petName}的三维预览，左右方向键调整视角，滚轮缩放，Home 键重置预览视角` : '捏宠工坊背景'
          : panoramaParked ? `三维舞台，左右方向键调整视角，滚轮缩放，Home 键${proportionsAction ? '返回庭院外观' : '回到院子'}，Esc 键收起聊天`
          : proportionsAction ? '鲲鹏全景，左右方向键调整视角，滚轮缩放，Esc 返回庭院外观'
          : pottingShown ? '盆栽小园三维场景，方向键或数字选盆，回车执行当前操作，Esc 返回'
          : exploring
            ? '屋内漫游：WASD 移动宠物，拖动鼠标旋转视角，Esc 结束漫游'
            : `${APP_NAME} 首页三维场景，左右方向键调整视角，滚轮缩放，${petPresent ? `双击院子靠近${petName}，` : ''}Home 键回到院落，H 键收起界面，? 键查看快捷键`}
      >
        {!stageInert && dragRegion}
        <button
          className="pet-hit"
          ref={hitRef}
          hidden={!petPresent || sceneFailed}
          disabled={!petPresent || sceneFailed}
          onClick={greet}
          onDoubleClick={cheer}
          onKeyDown={(event) => {
            // Enter pats it, as a click does; the space bar makes it hop and say something about now.
            if (event.key !== ' ') return
            event.preventDefault()
            cheer()
          }}
          aria-label={`摸摸${petName}；空格键让它跳一下，说说此刻`}
          aria-keyshortcuts="Enter Space"
        />
        <header className="top">
          <div className="left" inert={!homeHeaderAvailable}>
            <div className="brand" role="img" aria-label={APP_NAME} data-light={theme?.top.tone === 'light'}>
              <span className="brand-mark" aria-hidden="true" />
              <span className="brand-wordmark" aria-hidden="true" />
            </div>
            <div className="intro">
              <p className="intro-date">{dateLine}</p>
              <h1>你好，{petName}</h1>
              {!hasPlace && !sceneFailed && <p className="intro-now">{environment.now}</p>}
              <p className="opening-note" hidden={!openingNote}>
                {openingNote}
              </p>
              {!hasPlace && cardDismissed && !sceneFailed && (
                <button type="button" className="text-link" onClick={showCard}>
                  设置城市
                </button>
              )}
            </div>
            {(replayVisible || (welcomeMode === 'first' && homeHeaderAvailable && sceneReady)) && (
              <aside
                ref={welcomeGuide}
                className="welcome-guide"
                role="note"
                aria-labelledby="welcome-guide-title"
                aria-describedby="welcome-guide-text"
                data-replay={replayVisible || undefined}
                tabIndex={replayVisible ? -1 : undefined}
              >
                <p className="welcome-title" id="welcome-guide-title">欢迎来到 {APP_NAME} 的小院</p>
                <p className="welcome-text" id="welcome-guide-text">点点院子里的树、小屋、池塘、信箱和云海里的鲲鹏，它们都会回应你。不熟悉的话，可以先看看快捷键。</p>
                <div className="welcome-actions">
                  <button
                    type="button"
                    className="welcome-btn"
                    onClick={() => {
                      dismissWelcome()
                      toggleShortcuts(shortcutsButton.current)
                    }}
                  >
                    看看快捷键
                  </button>
                  <button type="button" className="welcome-btn is-primary" onClick={() => dismissWelcome(true)}>
                    知道了
                  </button>
                </div>
              </aside>
            )}
          </div>
          {environment.preview && !sceneFailed && !pottingShown && (
            <div className="preview-pill" inert={!sceneControlsAvailable}>
              <span role="status">{environment.preview}</span>
              <button
                type="button"
                onClick={(event) => {
                  setOverride({ minutes: null, season: null, weather: null })
                  if (event.detail === 0) stageRef.current?.focus({ preventScroll: true })
                }}
              >
                回到此刻
              </button>
            </div>
          )}
          <div className="top-right" ref={topRightRef} inert={!homeHeaderAvailable}>
            {hasPlace ? (
              <section
                className="weather"
                aria-label="天气"
                onBlur={(event) => {
                  const next = event.relatedTarget
                  if (panelOpen && next instanceof Node && !event.currentTarget.contains(next)) setPanelOpen(false)
                }}
              >
                <button
                  type="button"
                  className="weather-pill"
                  ref={weatherButton}
                  data-weather-trigger
                  aria-expanded={panelOpen}
                  aria-haspopup="dialog"
                  aria-controls={panelOpen ? 'weather-panel' : undefined}
                  aria-label={`${environment.placeName}，${environment.condition}${environment.temperature ? ` ${environment.temperature}` : ''}，查看天气与天象详情`}
                  title={environment.notice ?? environment.placeName ?? undefined}
                  onClick={() => {
                    setShortcutsOpen(false)
                    setPanelOpen((open) => !open)
                  }}
                >
                  {!environment.conditionIsState && reading && <WeatherIcon kind={reading.kind} night={environment.snapshot ? environment.snapshot.isDay === false : night} thunder={(environment.snapshot?.code ?? 0) >= 95} size={22} />}
                  {environment.temperature && <span className="temperature">{environment.temperature}</span>}
                  <span className="condition" data-state={environment.status}>
                    {environment.condition}
                  </span>
                  <span className="pill-sep" aria-hidden="true" />
                  <span className="city">{environment.placeName}</span>
                  <svg className="pill-chevron" viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3.6 6 8 10.4 12.4 6" />
                  </svg>
                </button>
                {environment.notice && (
                  <span className="notice-sr" role="status">
                    {environment.notice}
                  </span>
                )}
                <WeatherPanel
                  open={panelOpen}
                  refreshing={refreshing}
                  environment={environment}
                  onClose={(restoreFocus) => {
                    setPanelOpen(false)
                    if (restoreFocus) weatherButton.current?.focus({ preventScroll: true })
                  }}
                  onRefresh={() => void refresh()}
                  onChangePlace={() => openSettings('city')}
                />
              </section>
            ) : showPlaceCard ? (
              <PlaceCard
                place={environment.place}
                onPlace={setSettings}
                onDismiss={() => {
                  sessionStorage.setItem(DISMISSED_KEY, '1')
                  setCardDismissed(true)
                }}
              />
            ) : null}
            {typeof window.mellow?.openPetNews === 'function' && (
              <button type="button" className="settings-button news-trigger" aria-haspopup="dialog"
                aria-label={newsUnread ? `资讯，${newsUnread} 条未读` : '资讯'} title={newsUnread ? `资讯 · ${newsUnread} 条未读` : '资讯'}
                onClick={() => { void getApi().openPetNews().then((opened) => {
                  if (!opened) showNewsError()
                }).catch(showNewsError) }}>
                <IconNews size={19} />
                {newsUnread > 0 && <span className="news-count" aria-hidden="true">{newsUnread}</span>}
              </button>
            )}
            {!sceneFailed && (
              <button
                type="button"
                ref={shortcutsButton}
                className="settings-button help-button"
                data-shortcuts-trigger
                aria-label="键盘快捷键"
                aria-keyshortcuts="?"
                title="键盘快捷键 (?)"
                aria-expanded={shortcutsOpen}
                aria-controls="lobby-shortcuts"
                onClick={(event) => toggleShortcuts(event.currentTarget)}
              >
                <IconKeyboard size={19} />
              </button>
            )}
            <button
              type="button"
              ref={settingsButton}
              className="settings-button"
              data-settings-trigger
              aria-label="设置"
              aria-keyshortcuts=","
              aria-expanded={settingsOpen}
              onClick={(event) => openSettings(null, event.currentTarget)}
            >
              <IconGear size={19} />
            </button>
          </div>
        </header>
        <div className="locate-hint" role="status" aria-live="polite" data-show={!studioOpen && (moveError || locateHint) ? 'true' : 'false'}>
          {!studioOpen && (moveError ?? locateHint)}
        </div>
        <div className="bubble" role="status" hidden={!bubble || pottingShown} data-show={bubble && !pottingShown ? 'true' : 'false'} data-avoid-place-card={avoidPlaceCard || undefined} key={bubble ?? 'none'}>
          {bubble}
        </div>
        {!sceneFailed && focusCardView !== 'home' && focusCardView !== 'potting' && !studioOpen && (!chatOpen || panoramaParked) && (
          <FocusCard
            view={focusCardView}
            petName={petName}
            petPresent={petPresent}
            seasonName={SEASON_NAME[scene.season]}
            letters={letters}
            archived={archivedLetters}
            garden={garden}
            outfit={outfit}
            lampStyle={lampStyle}
            fishing={fishing}
            catchNote={catchNote}
            treeNote={treeNote}
            tea={tea}
            exploring={exploring}
            hearthLit={hearthLit}
            proportions={sizePreview ?? savedSize}
            savedProportions={savedSize}
            proportionsFromSettings={proportionsAction !== null}
            proportionsSuspended={panoramaParked}
            onPreviewProportions={setSizePreview}
            onSaveProportions={saveProportions}
            onTea={(action) => sceneRef.current?.actAtTea(action)}
            onExplore={() => {
              sceneRef.current?.setExploring(!exploring)
              if (petPresent && !exploring) stageRef.current?.focus({ preventScroll: true })
            }}
            onHearth={() => sceneRef.current?.toggleHearth()}
            onClose={closeFocus}
            onOutfit={toggleOutfit}
            onWater={waterTree}
            onFertilize={fertilizeTree}
            onShake={shakeTree}
            onToggleDoor={toggleDoor}
            onEnterHouse={enterHouse}
            onLeaveHouse={leaveHouse}
            onSetLampMode={setLampMode}
            onChangeLampStyle={changeLampStyle}
            onFeed={feedFish}
            onReleaseFry={releaseFry}
            onFish={goFishing}
            onReadLetter={readLetter}
          />
        )}
        {sceneFailed && (
          <div className="stage-recovery" data-no-orbit>
            {!chatOpen && !studioOpen && (
              <section className="stage-recovery-card" aria-labelledby="stage-recovery-title">
                <h2 id="stage-recovery-title">小院没能载入</h2>
                <p id="stage-recovery-detail">
                  {status === 'failed' && '暂时无法开启三维画面。'}重新载入不会清除设置或庭院记录。
                </p>
                <button type="button" className="action primary" ref={retrySceneButton}
                  aria-describedby="stage-recovery-detail" onClick={() => window.location.reload()}>
                  重新载入小院
                </button>
              </section>
            )}
          </div>
        )}
        <footer className="bottom" inert={!sceneControlsAvailable || pottingShown} data-potting-hidden={pottingShown || undefined}>
          <div className="identity">
            <span className="identity-mark" aria-hidden="true">
              <IconSprout size={17} />
            </span>
            <div className="identity-text">
              <strong>{petName}</strong>
              <span role="status" data-pet-location={onDesktop === null ? 'loading' : onDesktop ? 'desktop' : 'yard'}>
                {onDesktop === null ? '正在确认位置' : onDesktop ? '在桌面上' : sceneFailed ? '小院暂不可用' : petStatus(scene.weather)}
                {petPresent && scene.days > 0 ? ` · 相伴 ${scene.days + 1} 天` : ''}
              </span>
            </div>
            {!hasPlace && !sceneFailed && (
              <button type="button" className="text-link" onClick={(event) => openSettings(null, event.currentTarget)} aria-expanded={settingsOpen}>
                设置
              </button>
            )}
          </div>
          <div className="actions" role="group" aria-label={`和${petName}一起`}>
            {!sceneFailed && (
              <button className="action primary" aria-disabled={!petPresent} onClick={greet}>
                <IconHeart size={17} />
                <span>摸摸{petName}</span>
              </button>
            )}
            <button type="button" className="action" ref={chatButton} aria-controls="pet-chat" aria-expanded={chatOpen} onClick={chatOpen ? () => closePetChat() : openPetChat}>
              <IconChat size={17} />
              <span>聊聊天</span>
            </button>
            {!sceneFailed && (
              <button
                className="action"
                ref={nearbyButton}
                aria-disabled={!petPresent && focusCardView === 'home'}
                aria-label={proportionsAction ? '返回设置：庭院外观' : undefined}
                onClick={(event) => {
                  if (panoramaParked) {
                    closePetChat(false, 'home')
                    return
                  }
                  if (!sceneRef.current || (!petPresent && view === 'home')) return
                  // 键盘激活时直接进入卡片；鼠标点击保持原有操作节奏。
                  if (view === 'home' && event.detail === 0) focusAfterView.current = 'card'
                  sceneRef.current.setView(view === 'home' ? 'close' : 'home')
                }}
                aria-pressed={view === 'close'}
              >
                <IconEye size={17} />
                <span>{proportionsAction ? '返回设置' : focusCardView === 'home' ? '靠近看看' : '回到院子'}</span>
              </button>
            )}
            {!sceneFailed && view === 'home' && !panoramaParked && (
              <button type="button" className="action" ref={teaButton} disabled={!sceneReady} onClick={(event) => {
                if (event.detail === 0) focusAfterView.current = 'card'
                sceneRef.current?.setView('tea')
              }}>
                <IconTeacup size={17} />
                <span>茶座</span>
              </button>
            )}
            {sceneReady && !chatOpen && (view === 'home' || view === 'tree') && (
              <button type="button" className="action potting-entry" ref={pottingButton}
                onClick={(event) => openPotting(event.currentTarget)}>
                <IconSprout size={17} />
                <span>盆栽小园</span>
              </button>
            )}
            {(!sceneFailed || !onDesktop) && (
              <button type="button" className="action" ref={petLocationButton} data-pet-location-action
                aria-disabled={movingPet || onDesktop === null}
                aria-label={onDesktop ? '带回小院' : '显示桌宠'}
                title={onDesktop ? `让${petName}回到小院` : `让${petName}去桌面，小院保持打开`}
                onClick={() => void movePet(onDesktop !== true)}
              >
                <IconDock size={17} />
                <span>{movingPet ? '切换中…' : onDesktop ? '带回小院' : '显示桌宠'}</span>
              </button>
            )}
          </div>
          <div className="season">
            <strong>
              {SEASON_NAME[scene.season]}
              <span className="season-term">
                {environment.solarTerm}
                {night ? ` · ${moonPhaseName(scene.moon.phase)}` : ''}
              </span>
            </strong>
            <span>
              {environment.seasonNote === '季节 · 按月份' ? '' : `${environment.seasonNote} · `}
              {environment.localTime}
            </span>
          </div>
        </footer>
        {hideUi && !bare && !sceneFailed && (
          <button type="button" className="bare-exit" onClick={() => setHideUi(false)}>
            显示界面 · H
          </button>
        )}
        {sceneReady && <PottingView scene={sceneRef.current} open={pottingOpen} shown={pottingShown}
          selected={pottingSelected} onSelect={setPottingSelected} onClose={closePotting}
          onChat={openPetChat} onSettings={(opener) => openSettings(null, opener)} onTree={() => {
            pottingReturnFocus.current = null
            setPottingOpen(false)
            focusAfterView.current = 'card'
            sceneRef.current?.setView('tree')
          }} />}
        <div className="veil" data-ready={sceneVisible} aria-hidden={sceneVisible}>
          <div className="brand" role="img" aria-label={APP_NAME}>
            <span className="brand-mark" aria-hidden="true" />
            <span className="brand-wordmark" aria-hidden="true" />
          </div>
          <span className="veil-line" role="progressbar" aria-label="正在载入小院" />
        </div>
      </main>
      <PetChat
        key={chatIdentity}
        open={chatOpen}
        petName={petName}
        settings={settings ?? undefined}
        onSettings={setSettings}
        readReplies={settings?.petReadReplies}
        quiet={settings?.petDoNotDisturb}
        onClose={closePetChat}
        onOpenModelSettings={() => openSettings('ai', chatButton.current)}
        onAction={(action) => {
          if (!reducedRef.current) sceneRef.current?.play(action, { once: true })
        }}
      />
      {postcard && (
        <PostcardDialog
          photo={postcard.photo}
          captions={postcard.captions}
          meta={postcard.meta}
          date={postcard.date}
          onClose={() => {
            setPostcard(null)
            restoreSettingsAction()
          }}
        />
      )}
      <ShortcutsCard open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <PetStudioDialog
        open={studioOpen && !studioModelOpen}
        onClose={closeStudio}
        profile={profile}
        model={modelConfigForScene(settings ?? undefined, 'design')}
        modelDestination={aiDestination(settings ?? undefined, 'design')}
        outfit={outfit}
        reduced={reduced}
        sceneAvailability={sceneAvailability}
        petOnDesktop={onDesktop === true}
        movingPet={movingPet}
        moveError={moveError}
        onBringPetBack={() => void movePet(false)}
        onChangeProfile={updatePetProfile}
        onOutfit={toggleOutfit}
        onReact={() => sceneRef.current?.play('jump', { once: true })}
        onAction={(action) => sceneRef.current?.play(action, { once: true })}
        onOpenModelSettings={openModelSettingsFromStudio}
        savedPets={settings?.pets ?? []}
        onSavePet={savePetProfile}
        onDeletePet={deletePetProfile}
        onRestorePet={restorePetProfile}
      />
      <SettingsDialog
        open={settingsOpen}
        suspended={settingsSuspended}
        onBackToStudio={studioModelOpen ? backToStudio : undefined}
        onClose={closeSettings}
        focus={settingsFocus}
        settings={settings}
        onSettings={setSettings}
        overrides={overrides}
        onOverride={setOverride}
        clock={environment.clock}
        real={{ season: overrides.season ? null : SEASON_NAME[scene.season], weather: overrides.weather || environment.conditionIsState ? null : environment.condition }}
        sceneAvailability={sceneAvailability}
        onPostcard={openPostcardFromSettings}
        onOpenStudio={openStudio}
        onOpenProportions={openProportions}
        onShowWelcome={showWelcome}
      />
    </div>
  )
}
