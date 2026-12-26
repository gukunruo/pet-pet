// The desktop pet as the app sees it: a second process that shows the pet window. The app starts
// that process when the pet is shown and stops it when the pet is hidden.
import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import type { OutfitState, WeatherState, WindowBounds } from '../shared/types'
import { HELPER_FLAG, HELPER_PREFIX, type HelperMessage, type MainMessage, type PetInit } from './pet-messages'
import type { SettingsStore } from './settings'

export interface PetHost {
  settings: SettingsStore
  updatePetPreferences(patch: Extract<HelperMessage, { type: 'pet-preferences' }>['patch']): void
  weather(): WeatherState
  /** 打开小院，不迁移桌宠。 */
  showLobby(): void
  openNews(): void
  showDesktopChat(bounds: WindowBounds): void
  quit(): void
  /** 院子里现在给苔苔穿的装扮（桌面宠物跟着穿同一身）。 */
  outfit(): OutfitState | null
}

export interface PetController {
  readonly visible: boolean
  show(): void
  hide(): Promise<void>
  /** Tell the pet to greet, or send it fresh settings and weather. */
  send(message: MainMessage): void
  onMessage(listener: (message: HelperMessage) => void): void
  onChange(listener: () => void): void
  /** Stop the pet's process, for when the app quits. */
  dispose(): void
}

export function createPet(host: PetHost): PetController {
  let child: ChildProcess | null = null
  let visible = false
  let finished: Promise<void> | null = null
  const listeners = new Set<() => void>()
  const messageListeners = new Set<(message: HelperMessage) => void>()
  const changed = (): void => listeners.forEach((listener) => listener())

  const start = (): void => {
    const init: PetInit = { settings: host.settings.get(), weather: host.weather(), pet: host.settings.get().pet, outfit: host.outfit() }
    const current = spawn(process.execPath, [app.getAppPath(), HELPER_FLAG], {
      stdio: ['pipe', 'pipe', 'inherit'],
      env: { ...process.env, MELLOW_PET_INIT: JSON.stringify(init) },
    })
    child = current
    finished = new Promise<void>((resolve) => {
      const onDone = (): void => {
        if (child === current) {
          child = null
          finished = null
          visible = false
          changed()
        }
        resolve()
      }
      current.once('exit', onDone)
      current.on('error', () => {
        // 启动失败没有 exit；若只是发送退出信号失败，窗口仍可能在。
        if (!current.pid) onDone()
      })
    })
    current.stdin?.on('error', () => undefined)
    // Decoding as a stream keeps a character that straddles two chunks from turning into garbage.
    current.stdout?.setEncoding('utf8')
    let buffer = ''
    current.stdout?.on('data', (chunk: string) => {
      if (child !== current || current.killed) return
      buffer += chunk
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        index = buffer.indexOf('\n')
        if (!line.startsWith(HELPER_PREFIX)) continue
        let message: HelperMessage
        try {
          message = JSON.parse(line.slice(HELPER_PREFIX.length)) as HelperMessage
        } catch {
          continue
        }
        if (message.type === 'open-lobby') host.showLobby()
        else if (message.type === 'open-news') host.openNews()
        else if (message.type === 'open-desktop-chat') host.showDesktopChat(message.bounds)
        else if (message.type === 'pet-preferences') host.updatePetPreferences(message.patch)
        else if (message.type === 'hide') void controller.hide()
        else if (message.type === 'quit') host.quit()
        else if (message.type === 'commit') host.settings.update({ pet: { x: message.x, y: message.y } })
        else if (message.type === 'reset') host.settings.update({ pet: { x: null, y: null } })
        else if (message.type === 'ready') controller.send({ type: 'command', command: 'hello' })
        messageListeners.forEach((listener) => listener(message))
      }
    })
  }

  const controller: PetController = {
    get visible() {
      return visible
    },
    show() {
      if (child) return
      start()
      // 先通知小院撤下角色，辅助进程准备好首帧后才会显示桌宠。
      visible = true
      changed()
    },
    async hide() {
      const pending = finished
      if (!child || (!child.killed && !child.kill())) return
      // 等桌宠窗口消失再把角色还给小院；同时防止连击启动第二个辅助进程。
      await pending
    },
    send(message) {
      child?.stdin?.write(`${JSON.stringify(message)}\n`)
    },
    onMessage(listener) {
      messageListeners.add(listener)
    },
    onChange(listener) {
      listeners.add(listener)
    },
    dispose() {
      const current = child
      child = null
      current?.kill()
    },
  }
  return controller
}
