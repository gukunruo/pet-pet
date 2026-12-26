import type { CareModel } from '../app/potting'
// 大厅场景与 React 界面共用的类型。
import type { NightLight, OutfitItem, OutfitState, PetProfile, PropSetId, SceneMode, Season, Strength, ThemeId, WeatherKind, WindLevel } from '../../shared/types'
import type { IslandProportions } from '../../shared/island-proportions'
import type { TreeBurstKind } from './diorama/atmosphere'
import type { CharacterAction } from './diorama/character'
import type { SkySample } from './daylight'
import type { StageTheme } from './palette'

export interface LobbyState {
  /** 选定地点在当前显示时刻的日月位置。 */
  sky: SkySample
  moon: { fraction: number; phase: number }
  weather: WeatherKind
  strength: Strength
  wind: WindLevel
  /** 风从哪里吹来，以正北为零度顺时针计。 */
  windDirection: number | null
  season: Season
  /** 该纬度的冬季寒冷程度，0..1。 */
  cold: number
  /** 气温（摄氏度），未知时为 null。 */
  temperature: number | null
  nightLight: NightLight
  /** 配色主题。 */
  theme: ThemeId
  /** 庭院摆设，`auto` 跟随主题。 */
  props: PropSetId
  /** 微缩庭院或方块沙盒。 */
  mode: SceneMode
  /** 宠物的名字、性格与外形设定。 */
  petProfile: PetProfile
  /** 相伴天数。 */
  days: number
}

export interface Ink {
  tone: 'dark' | 'light'
  /** 文字光晕强度，0..1，用于在中间色调的背景上保持可读性。 */
  halo: number
}

export interface LobbyTheme extends StageTheme {
  /** 根据渲染画面取样的左上角文字配色。 */
  top: Ink
  /** 右上角文字配色，黄昏时天空两侧明暗可能不同。 */
  topRight: Ink
  /** 根据渲染画面取样的底部文字配色。 */
  bottom: Ink
}

/** 镜头看向哪里：整个院子、苔苔的特写、院里的某样东西，或者小屋里面。 */
export type LobbyView = 'home' | 'close' | 'tree' | 'house' | 'mailbox' | 'lamp' | 'pond' | 'tea' | 'interior' | 'kunpeng' | 'potting'

/** 盆栽只给场景需要画的状态，不把交易和档案下放到渲染循环。 */
export interface PottingAppearance {
  pots: ({ plant: string; stage: 'sprout' | 'leaf' | 'mature'; wet: boolean; ready: boolean } | null)[]
  active: boolean
  expanded: boolean
  resting: boolean
  night: boolean
  boosted: boolean
  preview: CareModel | null
  effect: { model: CareModel; index: number; id: number } | null
  trip: { target: number; batch: number; kind: 'snail' | 'snail-water'; arrive: () => void } | null
}

export type TeaAction = 'sit' | 'stand' | 'pour' | 'drink'
export interface TeaStatus {
  seated: boolean
  cup: 'empty' | 'full' | 'sipped'
  action: TeaAction | null
}

export type { OutfitItem, OutfitState } from '../../shared/types'

/** 院子里的生长与状态，由界面算好再交给场景去画。 */
export interface GardenVisuals {
  /** 0..100 */
  growth: number
  outfit: OutfitState
  lampMode: 'auto' | 'on' | 'off'
  doorOpen: boolean
  /** 额外放了几尾鱼苗（0..3）。 */
  fishFry: number
  /** 信箱里未读的信。 */
  unread: number
  /** 院里花草长到哪了：0 刚种下，1 长满（大约三周）。 */
  nature: number
}

export type TreeShakeFeedback = TreeBurstKind | 'sapling' | 'shake'

/** 全景里的观察角度与相对默认距离，供临时切走后恢复。 */
export interface PanoramaFraming {
  orbit: number
  distanceRatio: number
}

export interface LobbyScene {
  /** 更新场景环境并返回界面配色。默认平滑过渡，可通过 `transition` 关闭。 */
  setState(state: LobbyState, options?: { transition?: boolean }): LobbyTheme
  /** 播放角色动作，单次动作播完后回到待机。 */
  play(mood: CharacterAction, options?: { once?: boolean }): void
  /** 播放天色开场，从指定时刻过渡到另一时刻，再继续当前状态。 */
  playOpening(input: { sample: (minutes: number) => SkySample; fromMinutes: number; toMinutes: number; duration: number }): void
  /** 将镜头移到庭院、苔苔、院内物件、小屋内部或鲲鹏。 */
  setView(view: LobbyView): void
  getPanoramaFraming(): PanoramaFraming | null
  resumePanorama(framing: PanoramaFraming): void
  setPetPresent(present: boolean): void
  /** 仅改庭院和鲲鹏的尺寸，不重新加载模型或重置巡游。 */
  setProportions(proportions: IslandProportions): void
  setPotting(appearance: PottingAppearance): void
  actAtTea(action: TeaAction): void
  setExploring(enabled: boolean): void
  toggleHearth(): void
  /** 薄片遮住右侧 `inset` 像素时将画面主体移到左边。工坊预览保留镜头操作，暂停庭院热区导航。 */
  setStageInset(inset: number, options?: { fitPet?: boolean; petPreview?: boolean }): void
  /** 院子里可以动手的东西：小树、装扮、路灯、房门、鱼、信箱。 */
  setGarden(garden: GardenVisuals): void
  /** 浇水、施肥之后的一小阵光点。 */
  pulseTree(): void
  /** 浇水：从树冠上方落下一阵水珠。 */
  waterTree(): void
  /** 施肥：树根周围升起一圈暖金色的小光点。 */
  fertilizeTree(): void
  /** 摇树并返回本次反馈；小树尚未就绪时返回 null。 */
  shakeTree(): TreeShakeFeedback | null
  /** 喂鱼：池塘起涟漪，鱼游得欢一点。 */
  feedPond(): void
  /** 放鱼苗：水面点开一圈涟漪。 */
  splashPond(): void
  /** 抛竿钓鱼，鱼上钩时回调。 */
  fishPond(onCatch: () => void): void
  /** 截取当前 WebGL 帧为 PNG 数据 URL，供明信片使用，不含界面。 */
  capture(): string | null
  resize(): void
  /** 重新读取减少动态设置。 */
  refresh(): void
  dispose(): void
  /** 返回当前场景状态，供开发调试。 */
  debug(): Record<string, unknown>
}

export interface LobbyOptions {
  /** 是否关闭动画，默认跟随系统的减少动态设置。 */
  isReducedMotion?: () => boolean
  /** 场景变化导致界面文字配色更新时调用。 */
  onTheme?: (theme: LobbyTheme) => void
  /** 场景内操作切换镜头时调用。 */
  onView?: (view: LobbyView) => void
  canOpenPotting?: () => boolean
  onPotting?: () => void
  onPottingExit?: () => void
  onPottingPick?: (index: number) => void
  onPottingTool?: (kind: 'water' | 'feed') => void
  onTea?: (status: TeaStatus) => void
  onExploring?: (enabled: boolean) => void
  onHearth?: (lit: boolean) => void
  /** 开发时只显示指定的场景部件。 */
  only?: string[]
  /** 3D 模型加载结束时通知结果；加载失败不等于场景可以拍摄。 */
  onLoad?: (result: 'ready' | 'failed') => void
}
