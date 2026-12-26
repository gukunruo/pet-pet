import { modelConfigForScene } from '../shared/ai-models'
// The pet's own process. It shows the pet window and answers its page; everything that belongs to
// the app (settings, weather, the lobby, quitting) goes to the app's process as a message.
//
// Why a second process: on macOS a click on a window of an app that has been in front before
// brings that app to the front, even for a non-activating panel. A process that has never been in
// front does not react that way, so the pet lives in one (see docs/design/mellow-pet-window.md).
import { Menu, app, ipcMain, screen, session, type BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generatePetLine, sanitizeLineRequest } from '../shared/ai'
import { APP_NAME } from '../shared/brand'
import { CHARACTER_NAME } from '../shared/character'
import { DEFAULT_SETTINGS } from '../shared/settings-schema'
import { PET_NEWS_OPEN, petCompanionLineAllowed, sanitizePetCompanion } from '../shared/pet-companion'
import type { OutfitState, PetMotionInput, Settings, WeatherState } from '../shared/types'
import { HELPER_PREFIX, type HelperMessage, type MainMessage, type PetInit } from './pet-messages'
import { createPetWindow, petBounds } from './pet-window'
import { createPetMotion, parsePetMotion } from './pet-motion'
import { registerMicrophonePermissions } from './pet-voice'

const CHANNEL = {
  settingsGet: 'mellow:settings:get',
  weatherGet: 'mellow:weather:get',
  weatherChanged: 'mellow:weather:changed',
  petBounds: 'mellow:pet:bounds',
  petDrive: 'mellow:pet:drive',
  petMotion: 'mellow:pet:motion',
  petPassthrough: 'mellow:pet:passthrough',
  petMenu: 'mellow:pet:menu',
  petOpenLobby: 'mellow:pet:open-lobby',
  petCommand: 'mellow:pet:command',
  petCompanionLine: 'mellow:pet:companion-line',
  petOutfit: 'mellow:pet:outfit',
  petOutfitGet: 'mellow:pet:outfit-get',
  petSettings: 'mellow:pet:settings',
  aiLine: 'mellow:ai:line',
} as const

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export async function runPetHelper(): Promise<void> {
  // No dock icon of its own: this process is only ever the pet, never the app the user works in.
  if (process.platform === 'darwin') app.setActivationPolicy('accessory')
  let init: PetInit = { settings: DEFAULT_SETTINGS, weather: { status: 'none', snapshot: null, message: null }, pet: { x: null, y: null }, outfit: null }
  try {
    init = JSON.parse(process.env.MELLOW_PET_INIT ?? '') as PetInit
  } catch {
    // Without a valid hand-over the pet starts with defaults and no weather.
  }
  let settings: Settings = init.settings
  let weather: WeatherState = init.weather
  let outfit: OutfitState | null = init.outfit ?? null
  await app.whenReady()

  // A smoke run can ask for a pet that is never put on screen, so that checking it does not disturb whoever is at the desk.
  const smokeOut = process.env.MELLOW_SMOKE_OUT
  const hidden = Boolean(smokeOut && process.env.MELLOW_SMOKE_HIDDEN)
  const window = createPetWindow({ hidden, name: settings.petProfile.name })
  const send = (message: HelperMessage): void => {
    process.stdout.write(`${HELPER_PREFIX}${JSON.stringify(message)}\n`)
  }
  process.stdout.on('error', () => undefined)

  let ignoring = true
  const motion = createPetMotion(
    window,
    () => settings,
    (state) => window.webContents.send(CHANNEL.petMotion, state),
    (point) => send(point ? { type: 'commit', x: point.x, y: point.y } : { type: 'reset' }),
  )
  let chatOpen = false
  let newsUnread = 0
  ipcMain.handle(PET_NEWS_OPEN, (event) => {
    if (event.sender !== window.webContents) return false
    send({ type: 'open-news' })
    return true
  })
  registerMicrophonePermissions(session.defaultSession, () => false)
  const refit = (): void => motion.refit()
  screen.on('display-added', refit)
  screen.on('display-removed', refit)
  screen.on('display-metrics-changed', refit)
  window.once('closed', () => {
    motion.dispose()
    screen.removeListener('display-added', refit)
    screen.removeListener('display-removed', refit)
    screen.removeListener('display-metrics-changed', refit)
  })

  ipcMain.handle(CHANNEL.settingsGet, () => settings)
  ipcMain.handle(CHANNEL.weatherGet, () => weather)
  ipcMain.handle(CHANNEL.petBounds, () => petBounds(window))
  ipcMain.handle(CHANNEL.petDrive, (event, value: unknown) => {
    const input = parsePetMotion(value)
    if (input && event.sender === window.webContents && (input.type !== 'walk' || !chatOpen)) motion.drive(input)
  })
  ipcMain.handle(CHANNEL.petPassthrough, (_event, ignore: unknown) => {
    if (typeof ignore !== 'boolean' || ignore === ignoring) return
    ignoring = ignore
    window.setIgnoreMouseEvents(ignore, { forward: true })
  })
  ipcMain.handle(CHANNEL.petMenu, () => {
    motion.stopWalk()
    const petName = settings.petProfile.name || CHARACTER_NAME
    Menu.buildFromTemplate([
      { label: `和${petName}聊聊天`, click: () => send({ type: 'open-desktop-chat', bounds: petBounds(window) }) },
      { label: newsUnread ? `资讯 · ${newsUnread} 条未读` : '资讯', click: () => send({ type: 'open-news' }) },
      { label: '打开小院', click: () => send({ type: 'open-lobby' }) },
      { label: `摸摸${petName}`, click: () => window.webContents.send(CHANNEL.petCommand, 'greet') },
      { type: 'separator' },
      {
        label: '勿扰模式',
        type: 'checkbox',
        checked: settings.petDoNotDisturb,
        click: (item) => send({ type: 'pet-preferences', patch: { petDoNotDisturb: item.checked } }),
      },
      {
        label: '活动屏幕',
        submenu: [
          { label: '当前屏幕', type: 'radio', checked: settings.petDisplay === 'single', click: () => send({ type: 'pet-preferences', patch: { petDisplay: 'single' } }) },
          { label: '多块屏幕', type: 'radio', checked: settings.petDisplay === 'multiple', click: () => send({ type: 'pet-preferences', patch: { petDisplay: 'multiple' } }) },
        ],
      },
      { label: '放回右下角', click: motion.reset },
      { label: '隐藏桌宠', click: () => send({ type: 'hide' }) },
      { type: 'separator' },
      { label: `退出 ${APP_NAME}`, click: () => send({ type: 'quit' }) },
    ]).popup({ window })
  })
  ipcMain.handle(CHANNEL.petOpenLobby, () => send({ type: 'open-lobby' }))
  ipcMain.handle(CHANNEL.petOutfitGet, () => outfit)
  ipcMain.handle(CHANNEL.aiLine, async (_event, request: unknown) => {
    const model = modelConfigForScene(settings, 'line')
    const req = sanitizeLineRequest(request)
    if (!req) return { ok: false, error: '对话请求格式不对' }
    if (settings.petDoNotDisturb && ['weather', 'wake', 'hello'].includes(req.kind)) return { ok: false, error: '桌宠勿扰模式已开启' }
    return generatePetLine(model, settings.petProfile, req)
  })

  // The app's process writes one JSON message per line.
  // Decoding as a stream keeps a character that straddles two chunks from turning into garbage.
  process.stdin.setEncoding('utf8')
  let buffer = ''
  process.stdin.on('data', (chunk: string) => {
    buffer += chunk
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index)
      buffer = buffer.slice(index + 1)
      index = buffer.indexOf('\n')
      let message: MainMessage
      try {
        message = JSON.parse(line) as MainMessage
      } catch {
        continue
      }
      if (message.type === 'state') {
        const previous = settings
        settings = message.settings
        if (settings.petDisplay !== previous.petDisplay) motion.refit(settings.petDisplay === 'single')
        if (settings.petDoNotDisturb || settings.reduceMotion === 'on') motion.stopWalk()
        weather = message.weather
        window.webContents.send(CHANNEL.weatherChanged, weather)
        window.webContents.send(CHANNEL.petSettings, settings)
      } else if (message.type === 'chat-visibility') {
        chatOpen = message.open
        window.webContents.send('mellow:pet:chat-visibility', chatOpen)
        if (chatOpen) motion.stopWalk()
      } else if (message.type === 'chat-action') {
        window.webContents.send('mellow:pet:chat-action', message.action)
      } else if (message.type === 'outfit') {
        outfit = message.outfit
        window.webContents.send(CHANNEL.petOutfit, outfit)
      } else if (message.type === 'command') {
        window.webContents.send(CHANNEL.petCommand, message.command)
      } else if (message.type === 'news-unread') {
        newsUnread = message.count
      } else if (message.type === 'companion-line') {
        if (chatOpen || settings.petDoNotDisturb || !petCompanionLineAllowed(message.line, sanitizePetCompanion(settings.petCompanion))) continue
        window.webContents.send(CHANNEL.petCompanionLine, message.line)
        if (smokeOut && hidden && process.env.MELLOW_SMOKE_NEWS_REPORT === '1' && message.line.kind === 'news') void (async () => {
          const hit = await window.webContents.executeJavaScript(`(async () => {
            // 简报需等并发的问候说完，测试该段时间确实没有抢占气泡。
            let sawCare = false
            for (let i = 0; i < 200; i++) {
              const bubble = document.querySelector('.pet-bubble')
              if (!bubble?.hidden && bubble?.textContent === '嗨，路过打个招呼。') sawCare = true
              const action = document.querySelector('.pet-news-open')
              if (action) {
                const { x, y, width, height } = action.getBoundingClientRect()
                const clientX = x + width / 2, clientY = y + height / 2
                window.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY }))
                return sawCare && document.elementFromPoint(clientX, clientY) === action
              }
              await new Promise(resolve => setTimeout(resolve, 50))
            }
            return false
          })()`)
          await delay(70)
          writeFileSync(join(smokeOut, 'desktop-news.json'), JSON.stringify({ hit, pointerWake: !ignoring }, null, 2))
          if (hit && !ignoring) {
            writeFileSync(join(smokeOut, 'desktop-news.png'), (await window.webContents.capturePage()).toPNG())
            await window.webContents.executeJavaScript("document.querySelector('.pet-news-open')?.click()")
          }
        })().catch((error: unknown) => send({ type: 'problem', message: error instanceof Error ? error.message : String(error) }))
      }
    }
  })
  // The app went away: so does the pet.
  process.stdin.on('end', () => app.quit())
  process.stdin.resume()

  window.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) send({ type: 'problem', message })
  })
  window.webContents.on('render-process-gone', (_event, details) => send({ type: 'problem', message: `pet render process gone: ${details.reason}` }))
  // macOS can take a panel off the screen when its process stops being the active one. The pet is
  // meant to be seen for as long as its process lives, so it is put back.
  let shown = false
  const keepShown = setInterval(() => {
    if (shown && !hidden && !window.isVisible()) window.showInactive()
  }, 500)
  window.on('closed', () => clearInterval(keepShown))

  // Put the pet on the desktop once its first frame exists. `ready-to-show` is the normal path; a
  // timer as well, so the pet still appears if that event never arrives for any reason.
  const reveal = (): void => {
    if (shown) return
    shown = true
    motion.place(init.pet)
    // Until the pet's own page says the pointer is on it, the mouse goes straight through.
    ignoring = true
    window.setIgnoreMouseEvents(true, { forward: true })
    if (!hidden) window.showInactive()
    send({ type: 'ready' })
    if (smokeOut) void (async () => {
      await runSmoke(window, smokeOut, { ignoring: () => ignoring, drive: motion.drive, reset: motion.reset, quiet: (value) => send({ type: 'pet-preferences', patch: { petDoNotDisturb: value } }) })
    })().catch((error: unknown) => send({ type: 'problem', message: error instanceof Error ? error.message : String(error) }))
  }
  window.once('ready-to-show', reveal)
  setTimeout(reveal, 1800)
  app.on('window-all-closed', () => app.quit())
}

/** Drives the pet through its own page and writes what happened, for the app's smoke run. */
async function runSmoke(window: BrowserWindow, out: string, helpers: { ignoring: () => boolean; drive: (input: PetMotionInput) => void; reset: () => void; quiet: (value: boolean) => void }): Promise<void> {
  await delay(2500)
  const page = await window.webContents.executeJavaScript(`(() => {
    const canvas = document.querySelector('canvas')
    const painted = typeof window.__mellowPet?.painted === 'function' ? window.__mellowPet.painted() : 0
    const bubble = document.querySelector('.pet-bubble')
    return { size: [canvas.width, canvas.height], painted, silhouette: window.__mellowPet?.bounds(), feet: getComputedStyle(document.querySelector('.pet')).getPropertyValue('--pet-ground-y'), bubble: bubble.hidden ? null : bubble.textContent }
  })()`)
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'pet.png'), (await window.webContents.capturePage()).toPNG())
  const shown = { bounds: petBounds(window), ignoring: helpers.ignoring(), alwaysOnTop: window.isAlwaysOnTop(), focused: window.isFocused() }

  // The page's own handlers: a click must be patted, a small move must not drag, and a larger one must.
  // The click comes first, and the drag takes its time: the page counts taps by time, so the double
  // click at the end must be a run of its own.
  const drag = await window.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const canvas = document.querySelector('canvas')
    const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse', button: 0, clientX: 120, clientY: 200, screenX: x, screenY: y }))
    const before = await window.mellow.getPetBounds()
    fire('pointerdown', 600, 600)
    fire('pointerup', 600, 600)
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await sleep(200)
    const bubble = document.querySelector('.pet-bubble')
    const greeting = bubble.hidden ? null : bubble.textContent
    const clickMood = document.querySelector('.pet').dataset.mood
    fire('pointerdown', 500, 500)
    fire('pointermove', 503, 502)
    await sleep(150)
    const still = await window.mellow.getPetBounds()
    fire('pointermove', 380, 440)
    fire('pointerup', 380, 440)
    await sleep(800)
    const after = await window.mellow.getPetBounds()
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 3, clientY: 296 }))
    await sleep(200)
    return { before, still, after, greeting, clickMood }
  })()`)
  // The pointer in a transparent corner must go through; on the body it must not.
  const ignoringAfterCorner = helpers.ignoring()
  await window.webContents.executeJavaScript(`(() => {
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 120, clientY: 200 }))
  })()`)
  await delay(200)
  const ignoringAfterBody = helpers.ignoring()
  helpers.drive({ type: 'grab' })
  helpers.drive({ type: 'move', dx: -9000, dy: -9000 })
  const clamped = petBounds(window)
  helpers.reset()
  const reset = petBounds(window)
  const motion = await checkMotion(window, helpers.quiet)
  helpers.reset()
  writeFileSync(join(out, 'pet-report.json'), JSON.stringify({ page, shown, drag, ignoringAfterCorner, ignoringAfterBody, clamped, reset, motion }, null, 1))
  // 双击只跳一下、说一句，不移动窗口；最后用和右键菜单相同的桥打开小院。
  const doubleClick = await window.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const canvas = document.querySelector('canvas')
    const pet = document.querySelector('.pet')
    const bubble = document.querySelector('.pet-bubble')
    const before = await window.mellow.getPetBounds()
    // A real click comes with its press and release, which is what ends the drag before it.
    const fire = (type) => canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'mouse', button: 0, clientX: 120, clientY: 200, screenX: 600, screenY: 600 }))
    fire('pointerdown')
    fire('pointerup')
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))
    await sleep(250)
    const line = bubble.hidden ? null : bubble.textContent
    const mood = pet.dataset.mood
    await sleep(400)
    const after = await window.mellow.getPetBounds()
    return { line, mood, moved: before === null || after === null ? null : before.x !== after.x || before.y !== after.y }
  })()`)
  const alive = !window.isDestroyed()
  writeFileSync(join(out, 'pet-double-click.json'), JSON.stringify({ afterDoubleClick: doubleClick.line, mood: doubleClick.mood, moved: doubleClick.moved, alive }, null, 1))
  await window.webContents.executeJavaScript('window.mellow.openLobby()')
}

/** 在真正的桌宠窗体里检查释放轨迹、抓停、走动与勿扰的设置回路。 */
async function checkMotion(window: BrowserWindow, quiet: (value: boolean) => void): Promise<unknown> {
  const flight = await window.webContents.executeJavaScript(`(async () => {
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const api = window.mellow
    const canvas = document.querySelector('canvas')
    const fire = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 9, pointerType: 'mouse', button: 0,
      clientX: 120, clientY: 190, screenX: x, screenY: y,
    }))
    const states = []
    const detach = api.onPetMotion((state) => states.push(state))
    const silhouette = () => window.__mellowPet?.bounds()
    const poses = {}
    const before = await api.getPetBounds()
    try {
      poses.idle = silhouette()
      fire('pointerdown', 500, 500)
      fire('pointermove', 380, 265)
      await sleep(180)
      const held = await api.getPetBounds()
      poses.held = silhouette()
      fire('pointerup', 380, 265)
      await sleep(160)
      const falling = await api.getPetBounds()
      poses.falling = silhouette()
      await sleep(800)
      const landed = await api.getPetBounds()
      poses.landed = silhouette()
      // 先抬起、停顿，再用几次连续的指针位移向右甩，测拖拽采样与回弹。
      fire('pointerdown', 500, 500)
      fire('pointermove', 589, 260)
      await sleep(140)
      fire('pointermove', 602, 260)
      await sleep(22)
      fire('pointermove', 614, 260)
      await sleep(18)
      fire('pointerup', 619, 260)
      await sleep(175)
      const bounced = await api.getPetBounds()
      poses.bounced = silhouette()
      await api.drivePet({ type: 'grab' })
      const caught = await api.getPetBounds()
      await sleep(140)
      const stopped = await api.getPetBounds()
      await api.drivePet({ type: 'cancel' })
      await api.drivePet({ type: 'reduced', value: true })
      await api.drivePet({ type: 'grab' })
      await api.drivePet({ type: 'release', dx: -30, dy: -40, vx: 900, vy: -120 })
      const reducedStart = await api.getPetBounds()
      await sleep(200)
      const reducedEnd = await api.getPetBounds()
      await api.drivePet({ type: 'reduced', value: false })
      return { before, held, falling, landed, bounced, caught, stopped, reducedStart, reducedEnd, states, poses }
    } finally {
      detach()
    }
  })()`)
  const walk = await window.webContents.executeJavaScript(`(async () => {
    const api = window.mellow
    await api.drivePet({ type: 'grab' })
    const here = await api.getPetBounds()
    const floor = ${Number((flight as { before: { y: number } }).before.y)}
    await api.drivePet({ type: 'move', dx: 0, dy: floor - here.y })
    await api.drivePet({ type: 'cancel' })
    const start = await api.getPetBounds()
    await api.drivePet({ type: 'walk' })
    await new Promise((resolve) => setTimeout(resolve, 330))
    return { start, walking: await api.getPetBounds(), pose: window.__mellowPet?.state() }
  })()`)
  quiet(true)
  try {
    const stopped = await window.webContents.executeJavaScript(`(async () => {
      const api = window.mellow
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      for (let i = 0; i < 20 && !(await api.getSettings()).petDoNotDisturb; i++) await sleep(30)
      const before = await api.getPetBounds()
      await api.drivePet({ type: 'walk' })
      const auto = window.__mellowPet?.auto('signature')
      await sleep(240)
      return { before, after: await api.getPetBounds(), auto, enabled: (await api.getSettings()).petDoNotDisturb }
    })()`)
    return { flight, walk, quiet: stopped }
  } finally {
    quiet(false)
  }
}
