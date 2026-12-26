// Access to the app's API: the preload bridge in Electron, a local stand-in in a plain browser.
import type { MellowApi } from '../../shared/api'
import { createLocalApi } from './localApi'

let local: MellowApi | null = null

export function getApi(): MellowApi {
  if (window.mellow) return window.mellow
  local ??= createLocalApi()
  return local
}
