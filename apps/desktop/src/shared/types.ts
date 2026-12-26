import type { PetCompanionPreferences } from './pet-companion'
import type { AiModels } from './ai-models'
// Types shared by the main process, the preload bridge and the renderer.
import type { PetProfile, SavedPet } from './pet-profile'
import type { AppIconId } from './app-icon'
import type { IslandProportions } from './island-proportions'

export type { PetProfile, SavedPet } from './pet-profile'
export type WeatherKind = 'sun' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow'
export type WindLevel = 'calm' | 'breeze' | 'windy'
export type Strength = 'light' | 'normal' | 'strong'
export type Season = 'spring' | 'summer' | 'autumn' | 'winter'
export type NightLight = 'natural' | 'lantern'
export type Period = 'night' | 'dawn' | 'day' | 'dusk'
export type ReduceMotion = 'system' | 'on' | 'off'
/** A colour scheme for the lobby. `clear` is the one the app opens with. */
export type ThemeId = 'clear' | 'warm' | 'season' | 'pastel'
/** What stands in the garden beside the character. `auto` follows the theme. */
export type PropSetId = 'auto' | 'lantern' | 'lamp' | 'grove'
/** How the garden is built: the sculpted 3D diorama, or a blocky voxel sandbox. */
export type SceneMode = 'diorama' | 'sandbox'
/** 环境音设置：默认关闭，音量 0–1。 */
export interface SoundConfig {
  enabled: boolean
  volume: number
}

export interface Place {
  name: string
  admin1?: string
  country?: string
  latitude: number
  longitude: number
  /** IANA time zone, for example Asia/Shanghai. */
  timezone: string
  source: 'manual' | 'ip' | 'default'
}

export interface HourlyForecast {
  /** Wall-clock time of the place, ISO without offset, for example "2026-12-14T11:00". */
  time: string
  temperature: number
  /** WMO weather code. */
  code: number
  /** Chance of precipitation in percent, or null when the service does not report it. */
  precipitationProbability: number | null
}

export interface DailyForecast {
  /** Local date, for example "2026-12-14". */
  date: string
  code: number
  max: number
  min: number
  uvIndex: number | null
  precipitationProbability: number | null
}

export interface WeatherSnapshot {
  place: Place
  /** When this client fetched the data, in epoch milliseconds. */
  fetchedAt: number
  /** Observation time reported by the service, ISO string, or null when unknown. */
  observedAt: string | null
  /** WMO weather code. */
  code: number
  temperature: number
  /** Wind speed at 10 m in km/h. */
  windSpeed: number
  windDirection: number | null
  isDay: boolean | null
  /** Preceding-hour rain and showers in millimetres, when the service reports them. */
  rainMm: number | null
  /** Preceding-hour snowfall in centimetres, when the service reports it. */
  snowfallCm: number | null
  /** What the temperature feels like in °C, or null when the service does not report it. */
  apparentTemperature: number | null
  /** Relative humidity in percent. */
  humidity: number | null
  /** Wind gusts at 10 m in km/h. */
  windGusts: number | null
  /** The next hours, starting with the hour of the current reading. */
  hourly: HourlyForecast[]
  /** Today and the days after it. */
  daily: DailyForecast[]
}

export type WeatherStatus = 'none' | 'loading' | 'ready' | 'stale' | 'error'

export interface WeatherState {
  status: WeatherStatus
  snapshot: WeatherSnapshot | null
  /** User-facing reason when status is error, stale or none. */
  message: string | null
}

/** Where the desktop pet was left, in screen coordinates. Null means "the default corner". */
export interface PetPlacement {
  x: number | null
  y: number | null
}

/** 模型 API 配置：任何兼容 OpenAI /chat/completions 的接口都可以。 */
export interface ModelConfig {
  /** 接口基地址，例如 https://api.openai.com/v1；也接受完整的 .../chat/completions。 */
  baseUrl: string
  /** 留空则不发 Authorization 头（本地 Ollama 之类）。 */
  apiKey: string
  model: string
  /** 留空时仅官方 OpenAI 地址自动使用默认转写模型。 */
  speechModel?: string
  speechBaseUrl?: string
  speechApiKey?: string
  /** 打开后，宠物的应答与提醒会请模型来写；失败时自动退回内置句子。 */
  enabled: boolean
}

export interface Settings {
  place: Place | null
  /** macOS 运行时显示的 Dock 图标。 */
  appIcon: AppIconId
  nightLight: NightLight
  reduceMotion: ReduceMotion
  /** 减少透明：玻璃面板换成不透明的实色底；跟随系统 / 开 / 关。 */
  reduceTransparency: ReduceMotion
  /** 环境音：风声、雨声、雪落声的小合成，默认关闭。 */
  sound: SoundConfig
  /** The lobby's colour scheme. The season, weather and time of day still come from real data. */
  theme: ThemeId
  /** What stands in the garden, or `auto` to follow the theme. */
  props: PropSetId
  /** 3D diorama or blocky sandbox. */
  mode: SceneMode
  /** 庭院和鲲鹏各自相对于默认构图的百分比。 */
  islandProportions: IslandProportions
  /** 仅兼容旧档案；新的设置保存在 aiModels。 */
  model: ModelConfig
  aiModels?: AiModels
  /** 聊天窗口在前台时自动朗读新回复。 */
  petReadReplies: boolean
  /** 全天主动陪伴；旧版深夜关心不作为新的联网授权。 */
  petCompanion: PetCompanionPreferences
  /** 桌宠在当前屏幕或多块相邻屏幕活动。 */
  petDisplay: PetDisplayMode
  petDoNotDisturb: boolean
  /** 宠物的名字、性格与外形设定（默认是原版苔苔）。 */
  petProfile: PetProfile
  /** 「我的档案」：保存下来的几套宠物设定，可以在捏宠工坊里随时切换。 */
  pets: SavedPet[]
  /** Whether the window opens full screen. It follows the last time the user left or entered full screen. */
  fullscreen: boolean
  pet: PetPlacement
  /** When the app was first opened, in epoch milliseconds, or null until it has been recorded. */
  firstOpenedAt: number | null
}

export type PetDisplayMode = 'single' | 'multiple'

export type PetMotionInput =
  | { type: 'grab' | 'cancel' | 'walk' }
  | { type: 'move'; dx: number; dy: number }
  | { type: 'release'; dx: number; dy: number; vx: number; vy: number }
  | { type: 'reduced'; value: boolean }

export type PetMotionState =
  | { type: 'idle' | 'land' }
  | { type: 'air'; vx: number }
  | { type: 'walk'; direction: -1 | 1; duration: number }

export interface PetState {
  visible: boolean
}

/** 苔苔能穿戴的几件：围巾、草帽、头花、手套。 */
export type OutfitItem = 'scarf' | 'hat' | 'flower' | 'gloves'

/** 最终生效的装扮；桌面宠物也穿同一身。 */
export type OutfitState = Record<OutfitItem, boolean>

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

/** What the main process asks the pet window to do. */
export type PetCommand = 'hello' | 'greet'

export interface CityCandidate {
  name: string
  admin1?: string
  /** The prefecture, county or district inside admin1; shown when it is not the city itself. */
  admin2?: string
  country?: string
  latitude: number
  longitude: number
  timezone: string
  /** The service's own kind of place, for example "PPLC" for a national capital. */
  featureCode?: string
  population?: number
}
