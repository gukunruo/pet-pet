import palettes from './app-icon-palettes.json'

export type AppIconId = keyof typeof palettes
export const DEFAULT_APP_ICON: AppIconId = 'monochrome'
export const APP_ICON_IDS = Object.keys(palettes) as AppIconId[]

export function isAppIconId(value: unknown): value is AppIconId {
  return typeof value === 'string' && Object.hasOwn(palettes, value)
}

export function appIconName(id: AppIconId): string {
  return palettes[id].name
}

export function appIconFilename(id: AppIconId): string {
  return id === DEFAULT_APP_ICON ? 'icon.png' : `icon-${id}.png`
}
