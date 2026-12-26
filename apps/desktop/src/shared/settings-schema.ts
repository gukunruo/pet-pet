// Shape and validation of the saved settings. Shared so the main process and the browser stand-in agree.
import { sanitizeAiModels } from './ai-models'
import { DEFAULT_PET_COMPANION, sanitizePetCompanion } from './pet-companion'
import { DEFAULT_PET_PROFILE, sanitizePetProfile, sanitizeSavedPets } from './pet-profile'
import { DEFAULT_APP_ICON, isAppIconId } from './app-icon'
import { DEFAULT_ISLAND_PROPORTIONS, sanitizeIslandProportions } from './island-proportions'
import type { ModelConfig, PetPlacement, Place, PropSetId, Settings, SoundConfig, ThemeId } from './types'

export const DEFAULT_MODEL: ModelConfig = { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini', enabled: false }

export const DEFAULT_SETTINGS: Settings = {
  place: null,
  appIcon: DEFAULT_APP_ICON,
  nightLight: 'lantern',
  reduceMotion: 'system',
  reduceTransparency: 'system',
  sound: { enabled: false, volume: 0.5 },
  theme: 'clear',
  props: 'auto',
  mode: 'diorama',
  islandProportions: DEFAULT_ISLAND_PROPORTIONS,
  model: DEFAULT_MODEL,
  petReadReplies: false,
  petCompanion: DEFAULT_PET_COMPANION,
  petDisplay: 'single',
  petDoNotDisturb: false,
  petProfile: DEFAULT_PET_PROFILE,
  pets: [],
  fullscreen: false,
  pet: { x: null, y: null },
  firstOpenedAt: null,
}

export function validModel(value: unknown, current: ModelConfig = DEFAULT_MODEL): ModelConfig {
  if (!value || typeof value !== 'object') return { ...current }
  const v = value as Record<string, unknown>
  const baseUrl = typeof v.baseUrl === 'string' ? v.baseUrl.trim().slice(0, 300) : current.baseUrl
  const apiKey = typeof v.apiKey === 'string' ? v.apiKey.trim().slice(0, 600) : current.apiKey
  const model = typeof v.model === 'string' ? v.model.trim().slice(0, 120) : current.model
  const enabled = typeof v.enabled === 'boolean' ? v.enabled : current.enabled
  const speechModel = typeof v.speechModel === 'string' ? v.speechModel.trim().slice(0, 120) : current.speechModel
  const speechBaseUrl = typeof v.speechBaseUrl === 'string' ? v.speechBaseUrl.trim().slice(0, 300) : current.speechBaseUrl
  const speechApiKey = typeof v.speechApiKey === 'string' ? v.speechApiKey.trim().slice(0, 600) : current.speechApiKey
  return {
    baseUrl, apiKey, model, enabled,
    ...(speechModel ? { speechModel } : {}),
    ...(speechBaseUrl ? { speechBaseUrl } : {}),
    ...(speechBaseUrl && speechApiKey ? { speechApiKey } : {}),
  }
}

function validSound(value: unknown, current: SoundConfig): SoundConfig {
  if (!value || typeof value !== 'object') return { ...current }
  const v = value as Record<string, unknown>
  return {
    enabled: typeof v.enabled === 'boolean' ? v.enabled : current.enabled,
    volume: typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.round(Math.min(1, Math.max(0, v.volume)) * 100) / 100 : current.volume,
  }
}

const THEMES: ThemeId[] = ['clear', 'warm', 'season', 'pastel']
const PROP_SETS: PropSetId[] = ['auto', 'lantern', 'lamp', 'grove']

function validPet(value: unknown): PetPlacement {
  if (!value || typeof value !== 'object') return { x: null, y: null }
  const { x, y } = value as Record<string, unknown>
  const usable = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 100_000
  // Both coordinates or neither: half a position is no position.
  return usable(x) && usable(y) ? { x: Math.round(x), y: Math.round(y) } : { x: null, y: null }
}

export function validPlace(value: unknown): Place | null {
  if (!value || typeof value !== 'object') return null
  const place = value as Record<string, unknown>
  const { name, latitude, longitude, timezone } = place
  if (typeof name !== 'string' || !name) return null
  if (typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90) return null
  if (typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null
  if (typeof timezone !== 'string') return null
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone })
  } catch {
    return null
  }
  const source = place.source
  return {
    name,
    admin1: typeof place.admin1 === 'string' ? place.admin1 : undefined,
    country: typeof place.country === 'string' ? place.country : undefined,
    latitude,
    longitude,
    timezone,
    source: source === 'ip' || source === 'default' ? source : 'manual',
  }
}

/** Keep only well-formed values; anything else falls back to what was there before. */
export function mergeSettings(current: Settings, patch: Partial<Settings>): Settings {
  const next = { ...current }
  if ('place' in patch) next.place = validPlace(patch.place)
  if (isAppIconId(patch.appIcon)) next.appIcon = patch.appIcon
  if (patch.nightLight === 'natural' || patch.nightLight === 'lantern') next.nightLight = patch.nightLight
  if (patch.reduceMotion === 'system' || patch.reduceMotion === 'on' || patch.reduceMotion === 'off') next.reduceMotion = patch.reduceMotion
  if (patch.reduceTransparency === 'system' || patch.reduceTransparency === 'on' || patch.reduceTransparency === 'off') next.reduceTransparency = patch.reduceTransparency
  if ('sound' in patch) next.sound = validSound(patch.sound, current.sound)
  // A theme or a prop set from a newer version is not known here: keep the one in force.
  if (patch.theme !== undefined && THEMES.includes(patch.theme)) next.theme = patch.theme
  if (patch.props !== undefined && PROP_SETS.includes(patch.props)) next.props = patch.props
  if (patch.mode === 'diorama' || patch.mode === 'sandbox') next.mode = patch.mode
  if ('islandProportions' in patch) next.islandProportions = sanitizeIslandProportions(patch.islandProportions, current.islandProportions)
  if (!current.aiModels && 'model' in patch) next.model = validModel(patch.model, current.model)
  if ('aiModels' in patch) {
    const config = sanitizeAiModels(patch.aiModels)
    if (config) {
      next.aiModels = config
      next.model = DEFAULT_MODEL
    }
  }
  if (typeof patch.petReadReplies === 'boolean') next.petReadReplies = patch.petReadReplies
  if ('petCompanion' in patch) next.petCompanion = sanitizePetCompanion(patch.petCompanion, current.petCompanion)
  if (patch.petDisplay === 'single' || patch.petDisplay === 'multiple') next.petDisplay = patch.petDisplay
  if (typeof patch.petDoNotDisturb === 'boolean') next.petDoNotDisturb = patch.petDoNotDisturb
  if ('petProfile' in patch) next.petProfile = sanitizePetProfile(patch.petProfile, current.petProfile)
  if ('pets' in patch) next.pets = sanitizeSavedPets(patch.pets)
  if (typeof patch.fullscreen === 'boolean') next.fullscreen = patch.fullscreen
  if ('pet' in patch) next.pet = validPet(patch.pet)
  if ('firstOpenedAt' in patch) next.firstOpenedAt = typeof patch.firstOpenedAt === 'number' && Number.isFinite(patch.firstOpenedAt) ? patch.firstOpenedAt : null
  return next
}

export const samePlace = (a: Place | null, b: Place | null): boolean => a !== null && b !== null && a.latitude === b.latitude && a.longitude === b.longitude && a.timezone === b.timezone
