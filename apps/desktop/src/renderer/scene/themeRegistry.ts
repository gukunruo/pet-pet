// Every colour scheme the settings offer, and the one to fall back to.
import type { ThemeId } from '../../shared/types'
import { pastelTheme } from './theme-pastel'
import { seasonTheme } from './theme-season'
import { warmTheme } from './theme-warm'
import { clearTheme, type Theme } from './themes'

const LIST: Theme[] = [clearTheme, warmTheme, seasonTheme, pastelTheme]

/** The themes in the order the settings list them. */
export const THEMES: readonly Theme[] = LIST

export const themeFor = (id: ThemeId): Theme => LIST.find((theme) => theme.id === id) ?? clearTheme
