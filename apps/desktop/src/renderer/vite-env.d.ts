/// <reference types="vite/client" />
import type { MellowApi } from '../shared/api'
import type { LobbyScene } from './scene/lobby'
import type { Overrides } from './app/useEnvironment'

declare global {
  interface Window {
    /** The preload bridge, present only inside Electron. */
    mellow?: MellowApi
    /** Development only: drives the preview overrides from the console or a test script. */
    __mellow?: { setOverride(patch: Partial<Overrides>): void; scene: LobbyScene | null }
  }
}
