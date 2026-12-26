import type { PetCompanionLine } from './pet-companion'
// The only way the renderer talks to the rest of the app. Implemented by the preload bridge in
// Electron and by a local stand-in when the renderer runs in a plain browser for development.
import type { PetVoiceResult } from './pet-voice'
import type { ModelTestResult, PetChatAction, PetChatMessage, PetChatResult, PetDesignRequest, PetDesignResult, PetLineRequest, PetLineResult } from './ai'
import type { CityCandidate, ModelConfig, OutfitState, PetCommand, PetMotionInput, PetMotionState, PetState, Place, Settings, WeatherSnapshot, WeatherState, WindowBounds } from './types'

/** What came of asking to save a postcard: written, the user closed the dialog, or it could not be written. */
export interface SavePostcardResult {
  ok: boolean
  canceled?: boolean
  path?: string
  error?: string
}

/** 把明信片图片放进系统剪贴板的结果。 */
export interface CopyPostcardResult {
  ok: boolean
  error?: string
}

export interface MellowApi {
  getSettings(): Promise<Settings>
  /** Merge a patch into the saved settings. Setting a place refreshes the weather. */
  updateSettings(patch: Partial<Settings>): Promise<Settings>
  getWeather(): Promise<WeatherState>
  refreshWeather(): Promise<WeatherState>
  /** Returns the matching cities, an empty list when there are none, or null when the search could not be made. */
  searchCities(query: string): Promise<CityCandidate[] | null>
  /** Locate the city of this machine's public IP address and save it as the place. */
  locateCity(): Promise<Settings>
  /** 按这台机器的公网地址判断城市，但不保存：先让用户核对。 */
  locateCandidate(): Promise<Place>
  /** 取某个城市此刻的天气，但不保存、不进缓存：给用户核对一个还没选定的城市用。 */
  previewWeather(place: Place): Promise<WeatherSnapshot>
  /** Open a web page in the user's browser. Only known sites are allowed. */
  openExternal(url: string): Promise<void>
  /** Ask where to save a postcard (a PNG data URL) and write it there. */
  savePostcard(dataUrl: string, suggestedName: string): Promise<SavePostcardResult>
  /** 把明信片（PNG data URL）复制到系统剪贴板，可以直接粘贴到聊天或文档里。 */
  copyPostcard(dataUrl: string): Promise<CopyPostcardResult>
  /** 把明信片写一份临时 PNG 并开始系统拖拽，拖到桌面或文件夹里就落成一张图片。 */
  dragPostcard(dataUrl: string, suggestedName: string): Promise<boolean>
  /** Subscribe to weather changes, for example when the background refresh finishes. Returns an unsubscribe. */
  onWeather(listener: (state: WeatherState) => void): () => void

  // The desktop pet. The lobby and the tray show and hide it; the pet window itself drives the rest.
  getPet(): Promise<PetState>
  /** Show the pet. The lobby steps aside so the pet is seen on the desktop. */
  showPet(): Promise<PetState>
  hidePet(): Promise<PetState>
  /** Subscribe to the pet being shown or hidden, from any of its entry points. */
  onPet(listener: (state: PetState) => void): () => void
  /** Where the pet window is on screen, for dragging. Only the pet window gets an answer. */
  getPetBounds(): Promise<WindowBounds | null>
  drivePet(input: PetMotionInput): Promise<void>
  onPetMotion(listener: (state: PetMotionState) => void): () => void
  /** Let the mouse through where nothing is drawn, or take it back. */
  setPetPassthrough(ignore: boolean): Promise<void>
  /** Open the pet's own menu at the pointer. */
  showPetMenu(): Promise<void>
  /** Bring the lobby back and hide the pet. */
  openLobby(): Promise<void>
  /** Subscribe to what the main process asks the pet to do. */
  onPetCommand(listener: (command: PetCommand) => void): () => void
  /** 主进程推送经过限频的关心或资讯。 */
  setYardCareAvailable(available: boolean): Promise<void>
  openPetNews(): Promise<boolean>
  getPetNewsUnread(): Promise<number>
  onPetNewsUnread(listener: (count: number) => void): () => void
  onPetCompanionLine(listener: (line: PetCompanionLine) => void): () => void
  /** 把院子里的装扮告诉桌面宠物（季节的默认值已经在大厅算好）。 */
  setPetOutfit(outfit: OutfitState): Promise<void>
  /** 桌面宠物读当前的装扮；还没有人告诉过它时为 null，先按季节自己穿。 */
  getPetOutfit(): Promise<OutfitState | null>
  /** 订阅装扮的变化。 */
  onPetOutfit(listener: (outfit: OutfitState | null) => void): () => void
  /** 订阅整个设置的推送（桌宠进程在设置变化时收到）。 */
  onPetSettings(listener: (settings: Settings) => void): () => void

  /** 测试模型接口：用给出的配置发一句最短的请求。 */
  testModel(config: ModelConfig): Promise<ModelTestResult>
  /** 请模型按当前情境为宠物写一句很短的话；失败时调用方退回内置句子。 */
  generatePetLine(request: PetLineRequest): Promise<PetLineResult>
  /** 用当前宠物的口吻接续一段文字对话。 */
  selectChatModel(choice: string): Promise<Settings>
  chatWithPet(messages: PetChatMessage[], destination: string): Promise<PetChatResult>
  /** 经用户操作申请录音权限，并把本次录音转为草稿。 */
  allowPetMicrophone(): Promise<boolean>
  transcribePetVoice(audio: Uint8Array, destination: string): Promise<PetVoiceResult>
  closeDesktopChat(): Promise<void>
  openDesktopChatSettings(): Promise<void>
  playDesktopChatAction(action: PetChatAction): Promise<void>
  onDesktopChatVisibility(listener: (open: boolean) => void): () => void
  onDesktopChatAction(listener: (action: PetChatAction) => void): () => void
  /** 桌宠请求打开模型设置，消费后不会在重载时重复打开。 */
  takePetModelSettingsRequest(): Promise<boolean>
  onPetModelSettingsRequested(listener: () => void): () => void
  /** 捏宠工坊：按用户的话调整宠物设定，返回新的档案与一句回复。 */
  designPet(request: PetDesignRequest, destination: string): Promise<PetDesignResult>
}
