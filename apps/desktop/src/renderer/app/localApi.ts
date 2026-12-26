import { aiDestination, modelConfigForScene, patchChatRoute } from '../../shared/ai-models'
// Stand-in for the preload bridge when the renderer runs in a plain browser for development.
// Settings live in localStorage and weather is fetched straight from the service.
import type { MellowApi } from '../../shared/api'
import { POSTCARD_FILE_PREFIX } from '../../shared/brand'
import { chatWithPet, designPet, generatePetLine, sanitizeDesignRequest, sanitizeLineRequest, testModel } from '../../shared/ai'
import { fetchWeather, locateByIp, locateErrorMessage, searchCities, weatherErrorMessage } from '../../shared/open-meteo'
import { DEFAULT_SETTINGS, mergeSettings, samePlace } from '../../shared/settings-schema'
import type { PetState, Place, Settings, WeatherSnapshot, WeatherState } from '../../shared/types'

const STORAGE_KEY = 'mellow.dev.settings'
const REFRESH_MS = 15 * 60_000
const FRESH_MS = 30 * 60_000

export function createLocalApi(): MellowApi {
  let settings = DEFAULT_SETTINGS
  try {
    settings = mergeSettings(DEFAULT_SETTINGS, JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'))
  } catch {
    // Unreadable storage: start from the defaults.
  }
  let weather: WeatherState = { status: 'none', snapshot: null, message: null }
  let inFlight: { place: Place; token: object } | null = null
  let pending: Promise<void> | null = null
  const listeners = new Set<(state: WeatherState) => void>()
  const petListeners = new Set<(state: PetState) => void>()
  let pet: PetState = { visible: false }
  const emit = (): void => listeners.forEach((listener) => listener(weather))
  const describe = (snapshot: WeatherSnapshot): WeatherState =>
    Date.now() - snapshot.fetchedAt <= FRESH_MS ? { status: 'ready', snapshot, message: null } : { status: 'stale', snapshot, message: '天气数据已过期' }

  const tick = async (force = false): Promise<void> => {
    const place = settings.place
    if (!place) {
      weather = { status: 'none', snapshot: null, message: null }
      emit()
      return
    }
    const cached = weather.snapshot && samePlace(weather.snapshot.place, place) ? weather.snapshot : null
    if (cached && !force && Date.now() - cached.fetchedAt < REFRESH_MS) {
      weather = describe(cached)
      emit()
      return
    }
    if (!cached) {
      weather = { status: 'loading', snapshot: null, message: null }
      emit()
    }
    // A request for another city says nothing about this one: it is left to finish alone.
    if (inFlight && !samePlace(inFlight.place, place)) {
      inFlight = null
      pending = null
    }
    if (inFlight) return pending ?? undefined
    pending = request(place, cached)
    return pending
  }
  /** Fetch the weather for `place` and publish it, unless the place changed while the request was on its way. */
  const request = async (place: Place, cached: WeatherSnapshot | null): Promise<void> => {
    const token = {}
    inFlight = { place, token }
    try {
      const snapshot = await fetchWeather(place, new Date())
      if (samePlace(place, settings.place)) weather = describe(snapshot)
    } catch (error) {
      if (samePlace(place, settings.place)) {
        const reason = weatherErrorMessage(error)
        weather = cached ? { status: 'stale', snapshot: cached, message: reason } : { status: 'error', snapshot: null, message: reason }
      }
    } finally {
      // A request that has been replaced must not clear the one that replaced it.
      if (inFlight?.token === token) {
        inFlight = null
        pending = null
      }
    }
    emit()
  }
  const save = (): void => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // Storage is optional for the stand-in.
    }
  }

  window.setInterval(() => void tick(), REFRESH_MS)
  void tick()

  return {
    getSettings: async () => settings,
    updateSettings: async (patch) => {
      const before = settings.place
      settings = mergeSettings(settings, patch)
      save()
      if (!samePlace(before, settings.place)) void tick()
      return settings
    },
    getWeather: async () => weather,
    refreshWeather: async () => {
      await tick(true)
      return weather
    },
    searchCities: (query) => searchCities(query).catch(() => null),
    locateCity: async () => {
      const place = await locateByIp()
      settings = mergeSettings(settings, { place })
      save()
      void tick()
      return settings
    },
    // 和主进程一样：只是提议；失败时抛出的也是应用里那三句话之一。
    locateCandidate: async () => {
      try {
        return await locateByIp()
      } catch (error) {
        throw new Error(locateErrorMessage(error))
      }
    },
    previewWeather: (place) => fetchWeather(place, new Date()),
    openExternal: async (url) => {
      window.open(url, '_blank', 'noopener')
    },
    // In a plain browser there is no save dialog: the card is downloaded to the browser's download folder.
    savePostcard: async (dataUrl, name) => {
      try {
        const link = document.createElement('a')
        link.href = dataUrl
        link.download = name === '' ? `${POSTCARD_FILE_PREFIX}.png` : name
        document.body.appendChild(link)
        link.click()
        link.remove()
        return { ok: true, canceled: false }
      } catch {
        return { ok: false, canceled: false, error: '没有保存成功，请再试一次。' }
      }
    },
    // 浏览器里试着放进剪贴板；不支持 ClipboardItem 的浏览器会给出提示。
    copyPostcard: async (dataUrl) => {
      try {
        const clipboardApi = navigator.clipboard as Clipboard & { write?: (items: unknown[]) => Promise<void> } | undefined
        const Item = (globalThis as { ClipboardItem?: new (items: Record<string, Blob>) => unknown }).ClipboardItem
        if (!clipboardApi?.write || !Item) return { ok: false, error: '这个浏览器里不能复制图片，保存成文件试试。' }
        const blob = await (await fetch(dataUrl)).blob()
        await clipboardApi.write([new Item({ 'image/png': blob })])
        return { ok: true }
      } catch {
        return { ok: false, error: '没有复制成功，保存成文件试试。' }
      }
    },
    // 浏览器预览里不能拖出文件到桌面。
    dragPostcard: async () => false,
    onWeather: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    // In a plain browser there is no second window: the pet page can be looked at, not moved.
    getPet: async () => pet,
    showPet: async () => {
      pet = { visible: true }
      petListeners.forEach((listener) => listener(pet))
      return pet
    },
    hidePet: async () => {
      pet = { visible: false }
      petListeners.forEach((listener) => listener(pet))
      return pet
    },
    onPet: (listener) => {
      petListeners.add(listener)
      return () => {
        petListeners.delete(listener)
      }
    },
    getPetBounds: async () => ({ x: 0, y: 0, width: 240, height: 300 }),
    drivePet: async () => undefined,
    onPetMotion: () => () => undefined,
    setPetPassthrough: async () => undefined,
    showPetMenu: async () => undefined,
    openLobby: async () => undefined,
    onPetCommand: () => () => undefined,
    setYardCareAvailable: async () => undefined,
    openPetNews: async () => false,
    getPetNewsUnread: async () => 0,
    onPetNewsUnread: () => () => undefined,
    onPetCompanionLine: () => () => undefined,
    setPetOutfit: async () => undefined,
    getPetOutfit: async () => null,
    onPetOutfit: () => () => undefined,
    onPetSettings: () => () => undefined,

    testModel: (config) => testModel(config),
    generatePetLine: async (request) => {
      const req = sanitizeLineRequest(request)
      if (!req) return { ok: false, error: '对话请求格式不对' }
      return generatePetLine(modelConfigForScene(settings, 'line'), settings.petProfile, req)
    },
    selectChatModel: async (choice) => {
      const aiModels = patchChatRoute(settings, choice)
      if (!aiModels) throw new Error('此模型已不可用。')
      settings = mergeSettings(settings, { aiModels })
      save()
      return settings
    },
    chatWithPet: async (messages, destination) => destination !== aiDestination(settings, 'chat')
      ? { ok: false, error: '聊天模型已更换，请核对后重试。' }
      : chatWithPet(modelConfigForScene(settings, 'chat'), settings.petProfile, messages),
    allowPetMicrophone: async () => false,
    transcribePetVoice: async () => ({ ok: false, error: '请在桌面应用中使用语音转写。' }),
    closeDesktopChat: async () => undefined,
    openDesktopChatSettings: async () => undefined,
    playDesktopChatAction: async () => undefined,
    onDesktopChatVisibility: () => () => undefined,
    onDesktopChatAction: () => () => undefined,
    takePetModelSettingsRequest: async () => false,
    onPetModelSettingsRequested: () => () => undefined,
    designPet: async (request, destination) => {
      if (destination !== aiDestination(settings, 'design')) return { ok: false, error: '工坊模型已更换，请核对后重试。' }
      const req = sanitizeDesignRequest(request)
      if (!req) return { ok: false, error: '请先说说想要什么样的宠物' }
      return designPet(modelConfigForScene(settings, 'design'), settings.petProfile, req)
    },
  }
}
