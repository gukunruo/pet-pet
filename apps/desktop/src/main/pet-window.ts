// The pet's window: frameless, transparent, above ordinary windows, never taking keyboard focus,
// and letting the mouse through wherever nothing is drawn. It stays out of full-screen apps.
import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { APP_NAME } from '../shared/brand'
import { CHARACTER_NAME } from '../shared/character'
import type { WindowBounds } from '../shared/types'

export const PET_SIZE = { width: 240, height: 300 }

export function petBounds(window: BrowserWindow): WindowBounds {
  const { x, y, width, height } = window.getBounds()
  return { x, y, width, height }
}

export function createPetWindow(options: { hidden?: boolean; name?: string } = {}): BrowserWindow {
  const created = new BrowserWindow({
    ...PET_SIZE,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // A pet that took keyboard focus would interrupt whatever the user is typing in. On macOS
    // "panel" adds the non-activating style, so a click on the pet does not bring its app forward.
    focusable: false,
    ...(process.platform === 'darwin' ? { type: 'panel' as const } : {}),
    show: false,
    title: `${APP_NAME} · ${options.name || CHARACTER_NAME}`,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
    // Always paint while hidden: ready-to-show only fires once a first frame exists, and the pet is
    // shown (inactive) from that event. Without this, a pet that is not a hidden smoke run never
    // reaches ready-to-show and never appears on the desktop.
    paintWhenInitiallyHidden: true,
  })
  created.setAlwaysOnTop(true, 'floating')
  // Follow the user across ordinary desktops, but stay out of full-screen apps. The process type
  // is left alone so the app keeps its dock icon.
  created.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true })
  created.setIgnoreMouseEvents(true, { forward: true })
  created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  created.webContents.on('will-navigate', (event, url) => {
    if (url !== created.webContents.getURL()) event.preventDefault()
  })
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void created.loadURL(`${devUrl}/pet.html`)
  } else {
    void created.loadFile(join(__dirname, '../renderer/pet.html'))
  }
  return created
}
