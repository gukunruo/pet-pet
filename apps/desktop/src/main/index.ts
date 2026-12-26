// Main process: the window, the tray, saved settings, the weather controller, the desktop pet and the IPC surface.
import { BrowserWindow, Menu, Tray, app, clipboard, dialog, ipcMain, nativeImage, session, shell, type IpcMainInvokeEvent } from 'electron'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chatWithPet, designPet, generatePetLine, sanitizeDesignRequest, sanitizeLineRequest, testModel } from '../shared/ai'
import { aiDestination, modelConfigForScene, patchChatRoute } from '../shared/ai-models'
import { appIconFilename, DEFAULT_APP_ICON, isAppIconId, type AppIconId } from '../shared/app-icon'
import { APP_NAME, POSTCARD_FILE_PREFIX } from '../shared/brand'
import { fetchWeather, locateByIp, locateErrorMessage, searchCities, weatherErrorMessage } from '../shared/open-meteo'
import { samePlace, validModel, validPlace } from '../shared/settings-schema'
import { PET_COMPANION_YARD_READY, PET_NEWS_EDITION_SOURCE, PET_NEWS_INBOX_CHANGED, PET_NEWS_INBOX_GET, PET_NEWS_INBOX_READ, PET_NEWS_OPEN, PET_NEWS_UNREAD_CHANGED, PET_NEWS_UNREAD_GET, type PetCompanionLine } from '../shared/pet-companion'
import { createPetNewsInbox } from './pet-news-inbox'
import { createPetNewsWindow, loadPetNewsWindow } from './pet-news-window'
import type { OutfitState, Settings, WeatherState, WindowBounds } from '../shared/types'
import { createPet, type PetController } from './pet'
import { watchPetActivity } from './pet-activity'
import { anchorDesktopChat, createDesktopChatWindow } from './pet-chat-window'
import { runPetHelper } from './pet-helper'
import { allowMicrophone, isChatFrame, registerMicrophonePermissions, transcribePetVoice } from './pet-voice'
import { HELPER_FLAG, type HelperMessage } from './pet-messages'
import { SettingsStore } from './settings'
import { WeatherController } from './weather-controller'

const CHANNEL = {
  settingsGet: 'mellow:settings:get',
  settingsUpdate: 'mellow:settings:update',
  weatherGet: 'mellow:weather:get',
  weatherRefresh: 'mellow:weather:refresh',
  weatherSearch: 'mellow:weather:search',
  weatherLocate: 'mellow:weather:locate',
  weatherLocateCandidate: 'mellow:weather:locate-candidate',
  weatherPreview: 'mellow:weather:preview',
  aiTest: 'mellow:ai:test',
  aiLine: 'mellow:ai:line',
  aiChat: 'mellow:ai:chat',
  aiDesign: 'mellow:ai:design',
  openExternal: 'mellow:app:open-external',
  savePostcard: 'mellow:app:save-postcard',
  copyPostcard: 'mellow:app:copy-postcard',
  dragPostcard: 'mellow:app:drag-postcard',
  weatherChanged: 'mellow:weather:changed',
  petGet: 'mellow:pet:get',
  petShow: 'mellow:pet:show',
  petHide: 'mellow:pet:hide',
  petChanged: 'mellow:pet:changed',
  petSettings: 'mellow:pet:settings',
  petOutfit: 'mellow:pet:outfit',
  petTakeModelSettingsRequest: 'mellow:pet:take-model-settings-request',
  petModelSettingsRequested: 'mellow:pet:model-settings-requested',
} as const

const EXTERNAL_HOSTS = new Set(['open-meteo.com', 'www.open-meteo.com'])

// Started with the pet's flag, this process is the pet and nothing else.
if (process.argv.includes(HELPER_FLAG)) {
  void runPetHelper()
} else {
  startApp()
}

function startApp(): void {
  // A smoke run uses its own data folder so it never touches the user's settings or cache.
  const smokeOut = process.env.MELLOW_SMOKE_OUT
  // A smoke run can ask for a lobby that is never put on screen, so that checking it does not disturb whoever is at the desk.
  const smokeHidden = Boolean(smokeOut && process.env.MELLOW_SMOKE_HIDDEN)
  if (smokeHidden && process.platform === 'darwin') app.setActivationPolicy('accessory')
  let lobbyWanted = false
  let yardCareReady = false
  let petModelSettingsRequested = false
  // 旧开发版和打包版都由包名确定数据目录，沿用原目录以保留设置和庭院记录。
  app.setPath('userData', smokeOut
    ? (process.env.MELLOW_SMOKE_DATA || join(app.getPath('temp'), 'mellow-smoke'))
    : join(app.getPath('appData'), '@mellow', 'desktop'))
  const brandAssets = app.isPackaged ? join(process.resourcesPath, 'brand') : join(app.getAppPath(), 'build')
  const loadAppIcon = (id: AppIconId) => nativeImage.createFromPath(join(brandAssets, appIconFilename(id)))
  let appliedDockIcon: AppIconId | null = null

  const applyDockIcon = (id: AppIconId, image: Electron.NativeImage): void => {
    if (!app.dock || image.isEmpty()) return
    app.dock.setIcon(image)
    appliedDockIcon = id
  }

  let window: BrowserWindow | null = null
  let chatWindow: BrowserWindow | undefined
  let newsWindow: BrowserWindow | undefined
  let newsInbox: ReturnType<typeof createPetNewsInbox>
  let desktopChatOpen = false
  let desktopChatWanted = false
  let tray: Tray | null = null
  let pet: PetController
  let petActivity: ReturnType<typeof watchPetActivity> | undefined
  let quitting = false
  let settings: SettingsStore
  let weather: WeatherController
  /** 院子里给苔苔穿的装扮；大厅算出最终效果后发过来，桌面宠物照着穿。 */
  let petOutfit: OutfitState | null = null

  // Hiding a full-screen window where it is leaves an empty black space on macOS, so the lobby is
  // brought out of full screen first. That is the app's own doing and keeps the saved preference.
  let leaving: 'hide' | 'stay' | null = null
  /** 关闭按钮只收起小院，不影响桌宠。 */
  const putLobbyAway = (): void => {
    lobbyWanted = false
    if (!window || !window.isFullScreen()) {
      window?.hide()
      return
    }
    leaving = 'hide'
    window.setFullScreen(false)
    // Should the window never report that it left full screen, hide it anyway.
    setTimeout(() => {
      if (leaving !== 'hide') return
      leaving = null
      window?.hide()
    }, 1500)
  }

  const showLobby = (): void => {
    if (!window) window = createWindow()
    lobbyWanted = true
    if (smokeHidden) return
    // 小院还在退出全屏时收到打开请求，不让迟到的退出事件把它藏起来。
    if (leaving === 'hide') leaving = 'stay'
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }

  const isChatClient = (event: IpcMainInvokeEvent): boolean =>
    isChatFrame(event, window?.webContents) || isChatFrame(event, chatWindow?.webContents)

  const newsChanged = (): void => {
    const count = newsInbox.unread()
    window?.webContents.send(PET_NEWS_UNREAD_CHANGED, count)
    newsWindow?.webContents.send(PET_NEWS_INBOX_CHANGED, newsInbox.get())
    pet?.send({ type: 'news-unread', count })
  }

  let newsLoad: Promise<void> | undefined
  const openNews = async (): Promise<boolean> => {
    if (!newsWindow) {
      const created = createPetNewsWindow()
      newsWindow = created
      created.once('closed', () => {
        if (newsWindow === created) { newsWindow = undefined; newsLoad = undefined }
      })
      newsLoad = loadPetNewsWindow(created)
    }
    const target = newsWindow
    try {
      await newsLoad
      if (target.isDestroyed()) return false
      // 两个入口打开同一个阅读窗；不迁移宠物，也不自动弹出窗口。
      if (!smokeHidden) {
        if (target.isMinimized()) target.restore()
        target.show()
        target.focus()
      }
      return true
    } catch {
      if (!target.isDestroyed()) target.close()
      return false
    }
  }

  function deliverCompanion(line: PetCompanionLine): void {
    if (line.kind === 'news' && !newsInbox.add(line.edition)) return
    if (pet.visible) {
      if (!desktopChatOpen && !newsWindow?.isFocused()) pet.send({ type: 'companion-line', line })
    } else if (line.kind === 'care' && window?.isFocused()) {
      window.webContents.send('mellow:pet:companion-line', line)
    }
  }

  const setDesktopChatOpen = (open: boolean): void => {
    if (desktopChatOpen !== open) petActivity?.resetCare()
    desktopChatOpen = open
    chatWindow?.webContents.send('mellow:pet:chat-visibility', open)
    pet.send({ type: 'chat-visibility', open })
  }

  const showPetModelSettings = (): void => {
    petModelSettingsRequested = true
    // 回大厅调整模型时只隐藏聊天窗；草稿和失败消息留在原窗口内，不写入磁盘。
    desktopChatWanted = false
    if (chatWindow?.isVisible()) chatWindow.hide()
    if (desktopChatOpen) setDesktopChatOpen(false)
    showLobby()
    window?.webContents.send(CHANNEL.petModelSettingsRequested)
  }

  const showDesktopChat = (bounds: WindowBounds): void => {
    if (!pet.visible) return
    desktopChatWanted = true
    if (chatWindow) {
      anchorDesktopChat(chatWindow, bounds)
      setDesktopChatOpen(true)
      if (!smokeHidden) chatWindow.show()
      return
    }
    const created = createDesktopChatWindow()
    chatWindow = created
    anchorDesktopChat(created, bounds)
    created.once('ready-to-show', () => {
      if (!desktopChatWanted) return
      setDesktopChatOpen(true)
      if (!smokeHidden) created.show()
    })
    created.on('hide', () => setDesktopChatOpen(false))
    created.on('closed', () => {
      chatWindow = undefined
      desktopChatWanted = false
      setDesktopChatOpen(false)
    })
  }

  const showPet = (): void => {
    pet?.show()
  }

  const quit = (): void => {
    quitting = true
    app.quit()
  }

  const sendPetState = (): void => {
    pet?.send({ type: 'state', settings: settings.get(), weather: weather.getState() })
  }

  const updateSettings = (patch: Partial<Settings>): Settings => {
    const before = settings.get()
    const requestedIcon = patch.appIcon
    const dockImage = app.dock && isAppIconId(requestedIcon) && requestedIcon !== before.appIcon
      ? loadAppIcon(requestedIcon)
      : null
    if (dockImage?.isEmpty()) throw new Error('找不到所选的 Dock 图标资源')
    const next = settings.update(patch)
    if (dockImage && next.appIcon === requestedIcon) applyDockIcon(next.appIcon, dockImage)
    const placeChanged = before.place !== next.place && !samePlace(before.place, next.place)
    if (placeChanged) weather.placeChanged()
    if (placeChanged || before.petCompanion !== next.petCompanion || before.petDoNotDisturb !== next.petDoNotDisturb || before.model !== next.model || before.aiModels !== next.aiModels || before.petProfile !== next.petProfile) petActivity?.reset()
    sendPetState()
    chatWindow?.webContents.send(CHANNEL.petSettings, next)
    if (before.aiModels !== next.aiModels) window?.webContents.send(CHANNEL.petSettings, next)
    return next
  }

  const broadcastWeather = (state: WeatherState): void => {
    for (const target of BrowserWindow.getAllWindows()) target.webContents.send(CHANNEL.weatherChanged, state)
    sendPetState()
  }

  const openExternal = async (url: string): Promise<void> => {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return
    }
    if (parsed.protocol === 'https:' && EXTERNAL_HOSTS.has(parsed.hostname)) await shell.openExternal(parsed.href)
  }

  function createWindow(): BrowserWindow {
    // 启动期间只判定一次昼夜；原生窗口和两层遮罩都用这个结果。
    yardCareReady = false
    const hour = new Date().getHours()
    const launchTone = hour >= 6 && hour < 18 ? 'day' : 'night'
    const created = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 900,
      minHeight: 600,
      center: true,
      title: APP_NAME,
      icon: join(brandAssets, 'icon.png'),
      // 首次绘制 HTML 之前，底色与 tokens.css 的开屏黑白保持一致。
      backgroundColor: launchTone === 'day' ? '#ffffff' : '#000000',
      show: false,
      // The lobby is the whole window: no title bar.
      ...(process.platform === 'darwin' ? { titleBarStyle: 'hidden' as const, trafficLightPosition: { x: 18, y: 18 } } : {}),
      webPreferences: {
        preload: join(__dirname, '../preload/index.cjs'),
        contextIsolation: true,
        sandbox: true,
      },
    })
    // The lobby opens as an ordinary window (1280×820, centred) and stays that way. Full screen is
    // only ever the user's own doing through the green button; opening the panel again — from the
    // tray, the dock or a click on the pet — never pushes it back into full screen.
    created.once('ready-to-show', () => {
      if (smokeHidden || !lobbyWanted) return
      created.show()
    })
    created.on('leave-full-screen', () => {
      if (!leaving) return
      const mode = leaving
      leaving = null
      if (mode === 'hide') created.hide()
    })
    // Closing the window hides it; the tray brings it back and "退出" quits.
    created.on('close', (event) => {
      if (!quitting) {
        event.preventDefault()
        putLobbyAway()
      }
    })
    created.webContents.setWindowOpenHandler(({ url }) => {
      void openExternal(url)
      return { action: 'deny' }
    })
    // The lobby never navigates away from itself.
    created.webContents.on('will-navigate', (event, url) => {
      if (url !== created.webContents.getURL()) event.preventDefault()
    })
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl) {
      const url = new URL(devUrl)
      url.searchParams.set('launchTone', launchTone)
      void created.loadURL(url.href)
    } else {
      void created.loadFile(join(__dirname, '../renderer/index.html'), { query: { launchTone } })
    }
    return created
  }

  function refreshTray(): void {
    if (!tray) return
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `显示 ${APP_NAME}`, click: showLobby },
        { label: pet.visible ? '隐藏桌宠' : '显示桌宠', click: () => (pet.visible ? pet.hide() : showPet()) },
        { label: '刷新天气', click: () => void weather.refresh() },
        { type: 'separator' },
        { label: '退出', click: quit },
      ]),
    )
  }

  function createTray(): Tray {
    const isMac = process.platform === 'darwin'
    const icon = isMac
      ? nativeImage.createFromPath(join(brandAssets, 'tray.png'))
      : nativeImage.createFromPath(join(brandAssets, 'icon.png')).resize({ width: 20, height: 20 })
    if (isMac) icon.setTemplateImage(true)
    const created = new Tray(icon)
    created.setToolTip(APP_NAME)
    refreshTray()
    created.on('click', showLobby)
    return created
  }

  function registerIpc(): void {
    ipcMain.handle(CHANNEL.settingsGet, () => settings.get())
    ipcMain.handle(CHANNEL.settingsUpdate, (_event, patch: Partial<Settings>) => updateSettings(patch ?? {}))
    ipcMain.handle(PET_COMPANION_YARD_READY, (event, ready: unknown) => {
      if (!isChatFrame(event, window?.webContents)) return
      const next = ready === true
      if (next !== yardCareReady && !pet.visible) petActivity?.resetCare()
      yardCareReady = next
    })
    ipcMain.handle(PET_NEWS_OPEN, (event) => isChatFrame(event, window?.webContents) ? openNews() : false)
    ipcMain.handle(PET_NEWS_UNREAD_GET, (event) => isChatFrame(event, window?.webContents) ? newsInbox.unread() : 0)
    ipcMain.handle(PET_NEWS_INBOX_GET, (event) => isChatFrame(event, newsWindow?.webContents) ? newsInbox.get() : [])
    ipcMain.handle(PET_NEWS_INBOX_READ, (event, id: unknown) => {
      if (isChatFrame(event, newsWindow?.webContents)) newsInbox.markRead(id)
    })
    ipcMain.handle(PET_NEWS_EDITION_SOURCE, async (event, id: unknown, index: unknown) => {
      if (!isChatFrame(event, newsWindow?.webContents)) return false
      const url = newsInbox.source(id, index)
      if (!url) return false
      try { await shell.openExternal(url); return true } catch { return false }
    })
    ipcMain.handle(CHANNEL.weatherGet, () => weather.getState())
    ipcMain.handle(CHANNEL.weatherRefresh, () => weather.refresh())
    ipcMain.handle(CHANNEL.weatherSearch, async (_event, query: unknown) => {
      if (typeof query !== 'string') return []
      try {
        return await searchCities(query)
      } catch {
        // null 是「这次没问成」，空数组是「没有这个城市」：界面上的两句话不一样。
        return null
      }
    })
    ipcMain.handle(CHANNEL.weatherLocate, async () => {
      try {
        const place = await locateByIp()
        const next = settings.update({ place })
        weather.placeChanged()
        return next
      } catch (error) {
        throw new Error(locateErrorMessage(error))
      }
    })
    // 只是提议：渲染进程里用户点头之后才保存。
    ipcMain.handle(CHANNEL.weatherLocateCandidate, async () => {
      try {
        return await locateByIp()
      } catch (error) {
        throw new Error(locateErrorMessage(error))
      }
    })
    // 给用户核对一个还没选定的城市用：不写设置，不进缓存。渲染进程不联网，这一步只能在主进程做。
    ipcMain.handle(CHANNEL.weatherPreview, async (_event, place: unknown) => {
      const valid = validPlace(place)
      if (!valid) throw new Error('天气数据暂时无法解析')
      try {
        return await fetchWeather(valid, new Date())
      } catch (error) {
        throw new Error(weatherErrorMessage(error))
      }
    })
    ipcMain.handle(CHANNEL.openExternal, (_event, url: unknown) => (typeof url === 'string' ? openExternal(url) : undefined))
    // 模型 API：测试接口、写一句宠物的话、按对话调整宠物形象。网络请求都在主进程发，渲染进程不直接联网。
    ipcMain.handle(CHANNEL.aiTest, (event, config: unknown) =>
      isChatFrame(event, window?.webContents) ? testModel(validModel(config)) : { ok: false, error: '设置窗口无效。' })
    ipcMain.handle('mellow:ai:select-chat', (event, choice: unknown) => {
      if (!isChatClient(event)) throw new Error('聊天窗口无效。')
      const config = patchChatRoute(settings.get(), choice)
      if (!config) throw new Error('此模型已不可用。')
      const next = updateSettings({ aiModels: config })
      if ((next.aiModels?.routes.chat ?? '') !== choice) throw new Error('没有保存成功，请再试一次。')
      return next
    })
    ipcMain.handle(CHANNEL.aiLine, async (_event, request: unknown) => {
      const current = settings.get()
      const req = sanitizeLineRequest(request)
      if (!req) return { ok: false, error: '对话请求格式不对' }
      return generatePetLine(modelConfigForScene(current, 'line'), current.petProfile, req)
    })
    ipcMain.handle(CHANNEL.aiChat, (event, messages: unknown, destination: unknown) => {
      if (!isChatClient(event)) return { ok: false, error: '聊天窗口无效。' }
      const current = settings.get()
      if (destination !== aiDestination(current, 'chat')) return { ok: false, error: '聊天模型已更换，请核对后重试。' }
      return chatWithPet(modelConfigForScene(current, 'chat'), current.petProfile, messages)
    })
    ipcMain.handle('mellow:ai:microphone', (event) =>
      isChatClient(event) && allowMicrophone())
    ipcMain.handle('mellow:ai:transcribe', (event, audio: unknown, destination: unknown) => {
      if (!isChatClient(event)) return { ok: false, error: '语音转写窗无效。' }
      const current = settings.get()
      if (destination !== aiDestination(current, 'speech')) return { ok: false, error: '转写模型已更换，请重新录音。' }
      return transcribePetVoice(modelConfigForScene(current, 'speech'), audio)
    })
    ipcMain.handle('mellow:pet:chat-close', (event) => {
      if (!isChatFrame(event, chatWindow?.webContents)) return
      if (chatWindow?.isVisible()) chatWindow.hide()
      else setDesktopChatOpen(false)
    })
    ipcMain.handle('mellow:pet:chat-settings', (event) => {
      if (isChatFrame(event, chatWindow?.webContents)) showPetModelSettings()
    })
    ipcMain.handle('mellow:pet:chat-action', (event, action: unknown) => {
      if (!isChatFrame(event, chatWindow?.webContents)) return
      if (action === 'wave' || action === 'jump' || action === 'signature' || action === 'walk') {
        pet.send({ type: 'chat-action', action })
      }
    })
    ipcMain.handle(CHANNEL.petTakeModelSettingsRequest, ({ sender }) => {
      if (sender !== window?.webContents || !petModelSettingsRequested) return false
      petModelSettingsRequested = false
      return true
    })
    ipcMain.handle(CHANNEL.aiDesign, (event, request: unknown, destination: unknown) => {
      if (!isChatFrame(event, window?.webContents)) return { ok: false, error: '工坊窗口无效。' }
      const current = settings.get()
      if (destination !== aiDestination(current, 'design')) return { ok: false, error: '工坊模型已更换，请核对后重试。' }
      const req = sanitizeDesignRequest(request)
      if (!req) return { ok: false, error: '请先说说想要什么样的宠物' }
      return designPet(modelConfigForScene(current, 'design'), current.petProfile, req)
    })
    // The postcard is drawn in the renderer; the main process only asks where to put it and writes the bytes.
    ipcMain.handle(CHANNEL.savePostcard, async (_event, dataUrl: unknown, name: unknown) => {
      const match = typeof dataUrl === 'string' ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null
      if (!match) return { ok: false, canceled: false, error: '没有拿到要保存的图片。' }
      const fallback = `${POSTCARD_FILE_PREFIX}.png`
      const asked = typeof name === 'string' ? name.trim().slice(0, 100) : ''
      const safe = asked !== '' && !/[\\/:*?"<>|]/.test(asked) ? (asked.toLowerCase().endsWith('.png') ? asked : `${asked}.png`) : fallback
      const options = {
        title: '保存明信片',
        defaultPath: join(app.getPath('pictures'), safe),
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      }
      const result = window && !window.isDestroyed() ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { ok: false, canceled: true }
      try {
        writeFileSync(result.filePath, Buffer.from(match[1], 'base64'))
        return { ok: true, canceled: false, path: result.filePath }
      } catch {
        return { ok: false, canceled: false, error: '没有保存成功，请换个位置再试一次。' }
      }
    })
    // 把明信片复制到剪贴板：渲染进程画好 PNG data URL，这里只负责放进系统剪贴板。
    ipcMain.handle(CHANNEL.copyPostcard, (_event, dataUrl: unknown) => {
      const match = typeof dataUrl === 'string' ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null
      if (!match) return { ok: false, error: '没有拿到要复制的图片。' }
      try {
        clipboard.writeImage(nativeImage.createFromDataURL(dataUrl as string))
        return { ok: true }
      } catch {
        return { ok: false, error: '没有复制成功，请再试一次。' }
      }
    })
    // 把明信片拖出窗口：先写一份临时 PNG，再交给系统拖拽；拖到桌面或文件夹里就落成一张图片。
    ipcMain.handle(CHANNEL.dragPostcard, (event, dataUrl: unknown, name: unknown) => {
      const match = typeof dataUrl === 'string' ? /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null
      if (!match) return false
      const fallback = `${POSTCARD_FILE_PREFIX}.png`
      const asked = typeof name === 'string' ? name.trim().slice(0, 100) : ''
      const safe = asked !== '' && !/[\\/:*?"<>|]/.test(asked) ? (asked.toLowerCase().endsWith('.png') ? asked : `${asked}.png`) : fallback
      try {
        const dir = join(app.getPath('temp'), 'mellow-postcards')
        mkdirSync(dir, { recursive: true })
        const file = join(dir, safe)
        writeFileSync(file, Buffer.from(match[1], 'base64'))
        const full = nativeImage.createFromDataURL(dataUrl as string)
        const icon = full.resize({ width: 160 })
        event.sender.startDrag({ file, icon })
        return true
      } catch {
        return false
      }
    })
    // The lobby only shows and hides the pet; the pet's own process answers its page.
    ipcMain.handle(CHANNEL.petGet, () => ({ visible: pet.visible }))
    ipcMain.handle(CHANNEL.petShow, () => {
      showPet()
      return { visible: pet.visible }
    })
    ipcMain.handle(CHANNEL.petHide, async () => {
      await pet.hide()
      return { visible: pet.visible }
    })
    ipcMain.handle(CHANNEL.petOutfit, (_event, value: unknown) => {
      if (!value || typeof value !== 'object') return
      const v = value as Record<string, unknown>
      petOutfit = { scarf: v.scarf === true, hat: v.hat === true, flower: v.flower === true, gloves: v.gloves === true }
      pet?.send({ type: 'outfit', outfit: petOutfit })
    })
  }

  const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

  /** 固定素材只验证入口和读取回路，不访问真实资讯。 */
  async function smokeNews(target: BrowserWindow, out: string): Promise<void> {
    if (!process.env.MELLOW_SMOKE_DATA) throw new Error('资讯冒烟需要独立 MELLOW_SMOKE_DATA')
    let openedFromPet = false
    pet.onMessage((message) => { if (message.type === 'open-news') openedFromPet = true })
    const { petCompanion } = settings.get()
    updateSettings({ petDoNotDisturb: false, petCompanion: { ...petCompanion, enabled: true, care: true, newsTags: ['models'], newsFormat: 'report' } })
    const createdAt = Date.now()
    await delay(3800) // 等上一项桌宠双击的互动气泡结束。
    // 同轮先发问候再发简报，复现曾经只有入箱、没有桌面入口的情况。
    deliverCompanion({ kind: 'care', text: '嗨，路过打个招呼。' })
    deliverCompanion({
      kind: 'news', text: '资讯简报 · 大模型发布｜2 条更新',
      edition: { subscription: { kind: 'preset', id: 'models' }, label: '大模型发布', format: 'report', createdAt, articles: [
        { topic: 'ai', source: 'OpenAI', title: '测试原文一', summary: '这是一条固定测试素材，不是新闻。', url: 'https://openai.com/index/smoke-fixture-a', publishedAt: createdAt },
        { topic: 'ai', source: 'Google DeepMind', title: '测试原文二', summary: '这也是固定测试素材。', url: 'https://deepmind.google/blog/smoke-fixture-b', publishedAt: createdAt },
      ] },
    })
    for (let i = 0; i < 200 && !openedFromPet; i++) await delay(60)
    const first = newsWindow
    const button = await target.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 50; i++) {
        const button = document.querySelector('.news-trigger')
        if (button?.textContent === '1') { button.click(); return button.getAttribute('aria-label') }
        await new Promise(resolve => setTimeout(resolve, 40))
      }
      return null
    })()`)
    if (!await openNews() || !newsWindow) throw new Error('资讯冒烟未加载阅读窗')
    const reader = newsWindow
    const page = await reader.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
      for (let i = 0; i < 50 && !document.querySelector('.news-inbox-row'); i++) await sleep(40)
      const initial = (await window.petNews.getInbox())[0]
      document.querySelector('.news-inbox-row')?.click()
      for (let i = 0; i < 50 && (await window.petNews.getInbox())[0]?.unread; i++) await sleep(40)
      return { initialUnread: initial?.unread, title: document.querySelector('h1')?.textContent,
        articles: document.querySelectorAll('article').length, focused: document.activeElement?.tagName,
        blocked: !await window.petNews.openSource(${createdAt}, 999), restrictedBridge: !window.mellow,
        afterRead: (await window.petNews.getInbox())[0]?.unread }
    })()`)
    const afterRead = await target.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 50 && document.querySelector('.news-count'); i++) await new Promise(resolve => setTimeout(resolve, 40))
      return { ipc: await window.mellow.getPetNewsUnread(), badge: document.querySelector('.news-count')?.textContent ?? null }
    })()`)
    const result = { openedFromPet, button, reused: first === reader, hidden: !reader.isVisible(), page, afterRead }
    writeFileSync(join(out, 'pet-news-report.json'), JSON.stringify(result, null, 2))
    if (!openedFromPet || button !== '资讯，1 条未读' || first !== reader || reader.isVisible() ||
      !page.initialUnread || page.title !== '大模型发布' || page.articles !== 2 || page.focused !== 'H1' ||
      !page.blocked || !page.restrictedBridge || page.afterRead !== false || afterRead.ipc !== 0 || afterRead.badge !== null) {
      throw new Error('资讯冒烟：桌宠、小院或已读回路失败')
    }
    reader.close()
  }

  /** Shows the pet, lets its own process drive it through the page, and reports what happened. */
  async function smokePet(out: string): Promise<Record<string, unknown>> {
    const problems: string[] = []
    let openedFromDesktop = false
    pet.onMessage((message: HelperMessage) => {
      if (message.type === 'problem') problems.push(message.message)
      else if (message.type === 'open-lobby') openedFromDesktop = true
    })
    const target = window
    if (!target) return { problems: ['小院窗口未创建'] }
    const isLobbyOpen = (): boolean => smokeHidden ? lobbyWanted : target.isVisible()
    const readLocation = (desktop: boolean) => target.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 60; i++) {
        const location = document.querySelector('[data-pet-location]')?.dataset.petLocation
        const hit = document.querySelector('.pet-hit')
        const state = await window.mellow.getPet()
        const found = { location, desktop: state.visible, hit: Boolean(hit && !hit.disabled && getComputedStyle(hit).display !== 'none') }
        if (found.location === '${desktop ? 'desktop' : 'yard'}' && found.desktop === ${desktop} && found.hit !== ${desktop}) return found
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      return null
    })()`)
    const clickLocation = () => target.webContents.executeJavaScript(`document.querySelector('[data-pet-location-action]')?.click()`)
    const inYard = await readLocation(false)
    await clickLocation()
    const together = { location: await readLocation(true), lobbyOpen: isLobbyOpen() }
    target.close()
    const closedYardOnly = { desktop: pet.visible, lobbyOpen: isLobbyOpen() }

    const file = join(out, 'pet-report.json')
    const deadline = Date.now() + 20_000
    while (!openedFromDesktop && Date.now() < deadline) await delay(150)
    const afterDoubleClick = { petVisible: pet.visible, lobbyVisible: isLobbyOpen() }
    let helper: unknown = null
    try {
      helper = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      problems.push('the pet wrote no report')
    }
    let doubleClick: unknown = null
    try {
      doubleClick = JSON.parse(readFileSync(join(out, 'pet-double-click.json'), 'utf8'))
    } catch {
      problems.push('the pet wrote no double-click report')
    }
    if (smokeHidden && process.env.MELLOW_SMOKE_NEWS_REPORT === '1') {
      try { await smokeNews(target, out) }
      catch (error) { problems.push(error instanceof Error ? error.message : String(error)) }
    }
    // 不调用真实模型：用桌宠聊天窗自己的 IPC 检查设置往返和同窗草稿。
    const anchor = { x: 0, y: 0, width: 240, height: 300 }
    showDesktopChat(anchor)
    const originalChat = chatWindow
    let draftRestored = false
    let desktopWhileChecking = false
    if (originalChat) {
      await originalChat.webContents.executeJavaScript(`(async () => {
        for (let i = 0; i < 60; i++) {
          const input = document.querySelector('#pet-chat-input')
          if (input) {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, '未发送的测试草稿')
            input.dispatchEvent(new Event('input', { bubbles: true }))
            return
          }
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      })()`)
      await originalChat.webContents.executeJavaScript('window.mellow.openDesktopChatSettings()')
      desktopWhileChecking = pet.visible && isLobbyOpen() && !desktopChatOpen
      await target.webContents.executeJavaScript(`(async () => {
        for (let i = 0; i < 60; i++) {
          const drawer = document.querySelector('.settings[data-open="true"]')
          const done = drawer?.querySelector('.settings-done')
          if (done) { done.click(); return }
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      })()`)
      showDesktopChat(anchor)
      draftRestored = chatWindow === originalChat && await originalChat.webContents.executeJavaScript(`
        document.querySelector('#pet-chat-input')?.value === '未发送的测试草稿'
      `)
    }
    await clickLocation()
    const broughtBack = { location: await readLocation(false), lobbyOpen: isLobbyOpen() }
    const chat = { desktopWhileChecking, draftRestored, closedWhenPetReturned: originalChat?.isDestroyed() ?? false }
    if (!inYard) problems.push('小院初始角色状态错误')
    if (!together.location || !together.lobbyOpen) problems.push('显示桌宠时小院应保持打开且不显示角色')
    if (!closedYardOnly.desktop || closedYardOnly.lobbyOpen) problems.push('关闭小院时桌宠应保持独立')
    if (!openedFromDesktop || !afterDoubleClick.petVisible || !afterDoubleClick.lobbyVisible) problems.push('从桌宠打开小院不应迁移桌宠')
    if (!broughtBack.location || !broughtBack.lobbyOpen) problems.push('带回小院后应恢复角色且不关闭窗口')
    if (!chat.desktopWhileChecking || !chat.draftRestored || !chat.closedWhenPetReturned) problems.push('桌宠聊天设置往返或草稿保留异常')
    return { helper, doubleClick, afterDoubleClick, inYard, together, closedYardOnly, broughtBack, chat, problems }
  }

  /** Starts the app, lets the lobby settle, writes a screenshot and a short report, then quits. */
  async function runSmoke(target: BrowserWindow, out: string): Promise<void> {
    const problems: string[] = []
    const startupDockIcon = { saved: settings.get().appIcon, applied: appliedDockIcon }
    target.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) problems.push(message)
    })
    target.webContents.on('render-process-gone', (_event, details) => problems.push(`render process gone: ${details.reason}`))
    await delay(9000)
    const report = await target.webContents.executeJavaScript(
      `(() => { const text = (s) => document.querySelector(s)?.textContent ?? null; return { title: document.title, bridge: typeof window.mellow, canvas: !!document.querySelector('.lobby-canvas'), city: text('.city'), temperature: text('.temperature'), condition: text('.condition'), updated: text('.updated'), note: text('.stage-note'), period: document.querySelector('.stage')?.dataset.period ?? null } })()`,
    )
    const launch = await target.webContents.executeJavaScript(`(() => {
      const veil = document.querySelector('.veil')
      const style = veil && getComputedStyle(veil)
      return { tone: document.documentElement.dataset.launchTone, background: style?.backgroundColor, ink: style?.color, hidden: style?.visibility === 'hidden' }
    })()`)
    const launchTone = new URL(target.webContents.getURL()).searchParams.get('launchTone')
    const nativeBackground = target.getBackgroundColor().toLowerCase()
    const dayLaunch = launchTone === 'day'
    if ((launchTone !== 'day' && launchTone !== 'night') || launch.tone !== launchTone || !launch.hidden ||
      nativeBackground !== (dayLaunch ? '#ffffff' : '#000000') ||
      launch.background !== (dayLaunch ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)') ||
      launch.ink !== (dayLaunch ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')) {
      problems.push('原生窗口和开屏的配色或淡出异常：' + JSON.stringify({ launchTone, nativeBackground, launch }))
    }
    // The two calls the renderer makes for a city it has not chosen yet: both must work in a packaged app, where the page itself may not use the network.
    const ipc = await target.webContents.executeJavaScript(`(async () => {
      const out = {}
      try {
        const snapshot = await window.mellow.previewWeather({ name: '成都', latitude: 30.66667, longitude: 104.06667, timezone: 'Asia/Shanghai', source: 'manual' })
        out.preview = { code: snapshot.code, temperature: snapshot.temperature }
      } catch (error) {
        out.preview = String(error.message ?? error)
      }
      try {
        out.candidate = (await window.mellow.locateCandidate()).name
      } catch (error) {
        out.candidate = String(error.message ?? error)
      }
      return out
    })()`)
    // Saving, the way a person does it: open the settings, choose a theme and a set of props, search a city and pick it.
    // Every choice has to come back from the main process and be shown as saved.
    const saved = await target.webContents.executeJavaScript(`(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      const out = { problems: [] }
      const panel = () => document.querySelector('.settings')
      const status = () => { const s = document.querySelector('.settings-status'); return s ? s.dataset.tone + ':' + s.textContent.trim() : null }
      const choose = async (name, text) => {
        const box = document.querySelector('.settings [data-popup="' + name + '"]')
        const button = box?.querySelector('.popup-button')
        if (box && button) {
          button.click()
          await wait(150)
          const option = [...box.querySelectorAll('[role="option"]')].find((x) => x.textContent.trim() === text)
          option?.click()
          await wait(600)
          return box.querySelector('.popup-button')?.textContent.trim() ?? null
        }
        // 主题是一排色样：点选后读回 aria-checked 的那一张。
        const swatch = [...document.querySelectorAll('.settings [data-theme-option]')].find((x) => x.textContent.trim() === text)
        swatch?.click()
        await wait(600)
        return [...document.querySelectorAll('.settings [data-theme-option][aria-checked="true"]')].map((x) => x.textContent.trim()).find((x) => x === text) ?? null
      }
      try {
        document.querySelector('[data-settings-trigger]')?.click()
        await wait(500)
        out.open = panel()?.dataset.open === 'true'
        // 设置的第一页是四行类别，先点进「外观」。
        document.querySelector('.settings [data-pane="appearance"]')?.click()
        await wait(300)
        out.theme = await choose('theme', '暖润')
        out.themeStatus = status()
        out.props = await choose('props', '园灯')
        out.propsStatus = status()
        const kept = await window.mellow.getSettings()
        out.kept = { theme: kept.theme, props: kept.props }
        if (${process.platform === 'darwin'}) {
          document.querySelector('.settings .settings-back')?.click()
          await wait(300)
          document.querySelector('.settings [data-pane="app-icon"]')?.click()
          await wait(300)
          const nextIcon = kept.appIcon === 'dusk' ? 'mist' : 'dusk'
          document.querySelector('.settings input[name="app-icon"][value="' + nextIcon + '"]')?.click()
          await wait(500)
          out.appIcon = { requested: nextIcon, checked: document.querySelector('.settings input[name="app-icon"]:checked')?.value, saved: (await window.mellow.getSettings()).appIcon }
        }
        // 返回第一页，再点进「天气与城市」。
        document.querySelector('.settings .settings-back')?.click()
        await wait(300)
        document.querySelector('.settings [data-pane="place"]')?.click()
        await wait(300)
        const input = document.querySelector('.settings .city-picker-input')
        if (input) {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '成都')
          input.dispatchEvent(new Event('input', { bubbles: true }))
          await wait(3000)
          out.results = document.querySelectorAll('.settings .city-picker-option').length
          document.querySelector('.settings .city-picker-option')?.click()
          await wait(1500)
          out.cityStatus = status()
          out.city = (await window.mellow.getSettings()).place?.name ?? null
        }
      } catch (error) {
        out.problems.push('settings check threw: ' + String(error?.message ?? error))
      }
      return out
    })()`)
    if (!saved.open) saved.problems.push('the settings panel did not open')
    if (saved.theme !== '暖润' || saved.themeStatus?.startsWith('warn')) saved.problems.push('the theme was chosen but not saved: ' + saved.theme + ' / ' + saved.themeStatus)
    if (saved.props !== '园灯' || saved.propsStatus?.startsWith('warn')) saved.problems.push('the props were chosen but not saved: ' + saved.props + ' / ' + saved.propsStatus)
    if (saved.kept?.theme !== 'warm' || saved.kept?.props !== 'lamp') saved.problems.push('the main process did not keep the theme and props: ' + JSON.stringify(saved.kept))
    const dockIcon = { startup: startupDockIcon, changed: saved.appIcon, applied: appliedDockIcon }
    if (process.platform === 'darwin' && (
      dockIcon.startup.applied !== dockIcon.startup.saved || !saved.appIcon ||
      saved.appIcon.requested !== saved.appIcon.saved || saved.appIcon.checked !== saved.appIcon.saved ||
      appliedDockIcon !== saved.appIcon.saved
    )) saved.problems.push('Dock 图标未正确加载或切换：' + JSON.stringify(dockIcon))
    // No results means the search service could not be reached from here; that is reported, not failed.
    if (saved.results > 0 && (saved.city !== '成都' || saved.cityStatus?.startsWith('warn'))) saved.problems.push('the city was chosen but not saved: ' + saved.city + ' / ' + saved.cityStatus)
    problems.push(...saved.problems)
    const image = await target.webContents.capturePage()
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'window.png'), image.toPNG())
    await target.webContents.executeJavaScript(`document.querySelector('.settings-done')?.click()`)
    let petReport: Record<string, unknown>
    try {
      petReport = await smokePet(out)
    } catch (error) {
      petReport = { error: error instanceof Error ? error.message : String(error) }
    }
    writeFileSync(
      join(out, 'report.json'),
      JSON.stringify({ report, launch: { nativeBackground, ...launch }, ipc, saved, dockIcon, weather: weather.getState(), settings: settings.get(), problems, pet: petReport }, null, 1),
    )
    quitting = true
    app.quit()
  }

  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  app.on('second-instance', showLobby)
  void app.whenReady().then(() => {
    if (smokeOut) mkdirSync(app.getPath('userData'), { recursive: true })
    settings = new SettingsStore(app.getPath('userData'))
    newsInbox = createPetNewsInbox(app.getPath('userData'), newsChanged)
    if (process.env.MELLOW_SMOKE_SETTINGS) {
      try {
        settings.update(JSON.parse(process.env.MELLOW_SMOKE_SETTINGS) as Partial<Settings>)
      } catch {
        // A malformed seed only means the smoke run starts without a place.
      }
    }
    if (app.dock) {
      const id = settings.get().appIcon
      const image = loadAppIcon(id)
      if (image.isEmpty()) applyDockIcon(DEFAULT_APP_ICON, loadAppIcon(DEFAULT_APP_ICON))
      else applyDockIcon(id, image)
    }
    weather = new WeatherController(app.getPath('userData'), () => settings.get().place, broadcastWeather)
    registerMicrophonePermissions(session.defaultSession, (contents) => contents === window?.webContents || contents === chatWindow?.webContents)
    registerIpc()
    weather.start()
    pet = createPet({
      settings,
      updatePetPreferences: (patch) => {
        const next = updateSettings(patch)
        window?.webContents.send(CHANNEL.petSettings, next)
      },
      weather: () => weather.getState(),
      showLobby,
      openNews: () => { void openNews() },
      showDesktopChat,
      quit,
      outfit: () => petOutfit,
    })
    pet.onMessage((message) => { if (message.type === 'ready') pet.send({ type: 'news-unread', count: newsInbox.unread() }) })
    pet.onChange(() => {
      if (!pet.visible) chatWindow?.destroy()
      petActivity?.resetCare()
      refreshTray()
      for (const target of BrowserWindow.getAllWindows()) target.webContents.send(CHANNEL.petChanged, { visible: pet.visible })
    })
    if (!smokeOut) {
      petActivity = watchPetActivity(app.getPath('userData'), () => settings.get(),
        () => !newsWindow?.isFocused() && (pet.visible ? !desktopChatOpen : Boolean(yardCareReady && window?.isFocused())),
        () => weather.getState(), deliverCompanion)
    }
    tray = createTray()
    lobbyWanted = true
    window = createWindow()
    if (smokeOut) void runSmoke(window, smokeOut)
    app.on('activate', () => {
      if (!desktopChatOpen) showLobby()
    })
  })
  app.on('before-quit', () => {
    quitting = true
    weather?.stop()
    petActivity?.stop()
    pet?.dispose()
  })
  // The tray keeps the app alive after the window is hidden, on every platform.
  app.on('window-all-closed', () => undefined)
}
