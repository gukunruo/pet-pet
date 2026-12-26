// What the app and the pet's own process say to each other. The pet runs in a second process so
// that clicking it never brings the app to the front (see docs/design/mellow-pet-window.md).
import type { PetCompanionLine } from '../shared/pet-companion'
import type { PetChatAction } from '../shared/ai'
import type { OutfitState, PetDisplayMode, PetPlacement, Settings, WeatherState, WindowBounds } from '../shared/types'

/** Command-line flag that makes this process the pet instead of the app. */
export const HELPER_FLAG = '--pet-helper'
/** Lines the pet's process writes to its standard output that carry a message, not a log. */
export const HELPER_PREFIX = '@@PET@@'

export interface PetInit {
  settings: Settings
  weather: WeatherState
  /** Where the pet was left, or null for the default corner. */
  pet: PetPlacement
  /** 院子里现在给苔苔穿的装扮；没收到过时为 null（先按季节自己穿）。 */
  outfit: OutfitState | null
}

export type MainMessage =
  | { type: 'command'; command: 'hello' | 'greet' }
  | { type: 'news-unread'; count: number }
  | { type: 'companion-line'; line: PetCompanionLine }
  | { type: 'chat-visibility'; open: boolean }
  | { type: 'chat-action'; action: PetChatAction }
  | { type: 'state'; settings: Settings; weather: WeatherState }
  | { type: 'outfit'; outfit: OutfitState | null }

export type HelperMessage =
  /** The pet's page is on screen. */
  | { type: 'ready' }
  | { type: 'open-lobby' }
  | { type: 'open-news' }
  | { type: 'open-desktop-chat'; bounds: WindowBounds }
  | { type: 'pet-preferences'; patch: { petDisplay?: PetDisplayMode; petDoNotDisturb?: boolean } }
  | { type: 'hide' }
  | { type: 'quit' }
  /** The pet was dropped at this position. */
  | { type: 'commit'; x: number; y: number }
  /** The pet went back to the default corner. */
  | { type: 'reset' }
  /** A console error or a failed load in the pet's page. */
  | { type: 'problem'; message: string }
