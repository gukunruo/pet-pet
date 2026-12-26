import { BrowserWindow, screen, type Rectangle } from 'electron'
import { join } from 'node:path'
import { APP_NAME } from '../shared/brand'

export function anchorDesktopChat(chat: BrowserWindow, pet: Rectangle): void {
  const area = screen.getDisplayMatching(pet).workArea
  const gap = 10
  const width = Math.min(352, area.width)
  const height = Math.min(430, area.height)
  const left = pet.x - width - gap
  const right = pet.x + pet.width + gap
  const x = left >= area.x ? left : right
  const y = pet.y + pet.height - height
  chat.setBounds({
    x: Math.max(area.x, Math.min(area.x + area.width - width, x)),
    y: Math.max(area.y, Math.min(area.y + area.height - height, y)),
    width,
    height,
  })
}

/** 独立可聚焦文本窗，桌宠的透明窗继续保持不抢键盘。 */
export function createDesktopChatWindow(): BrowserWindow {
  const chat = new BrowserWindow({
    show: false,
    frame: false,
    title: `${APP_NAME} · 桌宠聊天`,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    fullscreenable: false,
    minimizable: false,
    maximizable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  })
  chat.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false, skipTransformProcessType: true })
  chat.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  chat.webContents.on('will-navigate', (event, url) => {
    if (url !== chat.webContents.getURL()) event.preventDefault()
  })
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) void chat.loadURL(devUrl + '/desktop-chat.html')
  else void chat.loadFile(join(__dirname, '../renderer/desktop-chat.html'))
  return chat
}
