import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { APP_NAME } from '../shared/brand'

export function createPetNewsWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 520, height: 570, minWidth: 340, minHeight: 330, show: false,
    title: `${APP_NAME} · 资讯`,
    webPreferences: {
      preload: join(__dirname, '../preload/pet-news-report.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => { event.preventDefault() })
  return window
}

export async function loadPetNewsWindow(window: BrowserWindow): Promise<void> {
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) await window.loadURL(`${dev}/pet-news-report.html`)
  else await window.loadFile(join(__dirname, '../renderer/pet-news-report.html'))
}
