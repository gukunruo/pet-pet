// Preload: the one bridge between the renderer and the main process.
import { contextBridge, ipcRenderer } from 'electron'
import type { MellowApi } from '../shared/api'
import type { PetCommand, Settings, WeatherState } from '../shared/types'

const subscribe = <T>(channel: string, listener: (value: T) => void): (() => void) => {
  const handler = (_event: unknown, value: T): void => listener(value)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const api: MellowApi = {
  getSettings: () => ipcRenderer.invoke('mellow:settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('mellow:settings:update', patch),
  getWeather: () => ipcRenderer.invoke('mellow:weather:get'),
  refreshWeather: () => ipcRenderer.invoke('mellow:weather:refresh'),
  searchCities: (query) => ipcRenderer.invoke('mellow:weather:search', query),
  locateCity: () => ipcRenderer.invoke('mellow:weather:locate'),
  locateCandidate: () => ipcRenderer.invoke('mellow:weather:locate-candidate'),
  previewWeather: (place) => ipcRenderer.invoke('mellow:weather:preview', place),
  openExternal: (url) => ipcRenderer.invoke('mellow:app:open-external', url),
  savePostcard: (dataUrl, suggestedName) => ipcRenderer.invoke('mellow:app:save-postcard', dataUrl, suggestedName),
  copyPostcard: (dataUrl) => ipcRenderer.invoke('mellow:app:copy-postcard', dataUrl),
  dragPostcard: (dataUrl, suggestedName) => ipcRenderer.invoke('mellow:app:drag-postcard', dataUrl, suggestedName),
  onWeather: (listener) => subscribe<WeatherState>('mellow:weather:changed', listener),

  getPet: () => ipcRenderer.invoke('mellow:pet:get'),
  showPet: () => ipcRenderer.invoke('mellow:pet:show'),
  hidePet: () => ipcRenderer.invoke('mellow:pet:hide'),
  onPet: (listener) => subscribe('mellow:pet:changed', listener),
  getPetBounds: () => ipcRenderer.invoke('mellow:pet:bounds'),
  drivePet: (input) => ipcRenderer.invoke('mellow:pet:drive', input),
  onPetMotion: (listener) => subscribe('mellow:pet:motion', listener),
  setPetPassthrough: (ignore) => ipcRenderer.invoke('mellow:pet:passthrough', ignore),
  showPetMenu: () => ipcRenderer.invoke('mellow:pet:menu'),
  openLobby: () => ipcRenderer.invoke('mellow:pet:open-lobby'),
  onPetCommand: (listener) => subscribe<PetCommand>('mellow:pet:command', listener),
  setYardCareAvailable: (ready) => ipcRenderer.invoke('mellow:pet:companion-yard-ready', ready),
  openPetNews: () => ipcRenderer.invoke('mellow:pet:news-open'),
  getPetNewsUnread: () => ipcRenderer.invoke('mellow:pet:news-unread'),
  onPetNewsUnread: (listener) => subscribe('mellow:pet:news-unread-changed', listener),
  onPetCompanionLine: (listener) => subscribe('mellow:pet:companion-line', listener),
  setPetOutfit: (outfit) => ipcRenderer.invoke('mellow:pet:outfit', outfit),
  getPetOutfit: () => ipcRenderer.invoke('mellow:pet:outfit-get'),
  onPetOutfit: (listener) => subscribe('mellow:pet:outfit', listener),
  onPetSettings: (listener) => subscribe<Settings>('mellow:pet:settings', listener),

  testModel: (config) => ipcRenderer.invoke('mellow:ai:test', config),
  generatePetLine: (request) => ipcRenderer.invoke('mellow:ai:line', request),
  selectChatModel: (choice) => ipcRenderer.invoke('mellow:ai:select-chat', choice),
  chatWithPet: (messages, destination) => ipcRenderer.invoke('mellow:ai:chat', messages, destination),
  allowPetMicrophone: () => ipcRenderer.invoke('mellow:ai:microphone'),
  transcribePetVoice: (audio, destination) => ipcRenderer.invoke('mellow:ai:transcribe', audio, destination),
  closeDesktopChat: () => ipcRenderer.invoke('mellow:pet:chat-close'),
  openDesktopChatSettings: () => ipcRenderer.invoke('mellow:pet:chat-settings'),
  playDesktopChatAction: (action) => ipcRenderer.invoke('mellow:pet:chat-action', action),
  onDesktopChatVisibility: (listener) => subscribe('mellow:pet:chat-visibility', listener),
  onDesktopChatAction: (listener) => subscribe('mellow:pet:chat-action', listener),
  takePetModelSettingsRequest: () => ipcRenderer.invoke('mellow:pet:take-model-settings-request'),
  onPetModelSettingsRequested: (listener) => subscribe('mellow:pet:model-settings-requested', listener),
  designPet: (request, destination) => ipcRenderer.invoke('mellow:ai:design', request, destination),
}

contextBridge.exposeInMainWorld('mellow', api)
