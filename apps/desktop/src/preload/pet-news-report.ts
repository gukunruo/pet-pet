import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { PET_NEWS_EDITION_SOURCE, PET_NEWS_INBOX_CHANGED, PET_NEWS_INBOX_GET, PET_NEWS_INBOX_READ, type PetNewsEnvelope, type PetNewsReportApi } from '../shared/pet-companion'

const api: PetNewsReportApi = {
  getInbox: () => ipcRenderer.invoke(PET_NEWS_INBOX_GET),
  onInbox(listener) {
    const receive = (_event: IpcRendererEvent, entries: PetNewsEnvelope[]): void => listener(entries)
    ipcRenderer.on(PET_NEWS_INBOX_CHANGED, receive)
    return () => ipcRenderer.removeListener(PET_NEWS_INBOX_CHANGED, receive)
  },
  markRead: (id) => ipcRenderer.invoke(PET_NEWS_INBOX_READ, id),
  openSource: (id, index) => ipcRenderer.invoke(PET_NEWS_EDITION_SOURCE, id, index),
}
contextBridge.exposeInMainWorld('petNews', api)
