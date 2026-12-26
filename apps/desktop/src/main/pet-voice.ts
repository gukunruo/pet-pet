import { systemPreferences, type IpcMainInvokeEvent, type Session, type WebContents } from 'electron'
import { PET_CHAT_MAX_INPUT } from '../shared/ai'
import { PET_VOICE_MAX_BYTES, voiceConfigFor, type PetVoiceResult } from '../shared/pet-voice'
import type { ModelConfig } from '../shared/types'

export function registerMicrophonePermissions(session: Session, canRecord: (contents: WebContents) => boolean): void {
  session.setPermissionCheckHandler((contents, permission, _origin, details) =>
    Boolean(contents && canRecord(contents) && permission === 'media' && details.isMainFrame && details.mediaType === 'audio'))
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    const types = (details as Electron.MediaAccessPermissionRequest).mediaTypes
    callback(canRecord(contents) && permission === 'media' && details.isMainFrame && types?.length === 1 && types[0] === 'audio')
  })
}

export function isChatFrame(event: IpcMainInvokeEvent, chat?: WebContents): boolean {
  return Boolean(chat && event.sender === chat && event.senderFrame === chat.mainFrame)
}

export async function allowMicrophone(): Promise<boolean> {
  return process.platform !== 'darwin' || systemPreferences.askForMediaAccess('microphone')
}

export async function transcribePetVoice(config: ModelConfig, audio: unknown): Promise<PetVoiceResult> {
  const voice = voiceConfigFor(config)
  if (!voice) return { ok: false, error: '请先在「模型与语音」配置语音转写。' }
  if (!(audio instanceof Uint8Array) || audio.length < 4 || audio.length > PET_VOICE_MAX_BYTES ||
      audio[0] !== 0x1a || audio[1] !== 0x45 || audio[2] !== 0xdf || audio[3] !== 0xa3) {
    return { ok: false, error: '录音格式不符或文件过大，请重新录音。' }
  }

  try {
    const { url, model, apiKey } = voice
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|audio\/transcriptions)$/i, '') + '/audio/transcriptions'
    url.hash = ''
    const body = new FormData()
    body.set('model', model)
    body.set('file', new Blob([new Uint8Array(audio)], { type: 'audio/webm' }), 'pet-pet-voice.webm')
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (apiKey) headers.Authorization = 'Bearer ' + apiKey
    const signal = AbortSignal.timeout(35_000)
    const response = await fetch(url, { method: 'POST', headers, body, signal, redirect: 'error' })
    if (!response.ok) {
      const reason = response.status === 404 ? '请确认转写模型名称和服务的 /audio/transcriptions 接口' :
        response.status === 401 || response.status === 403 ? '请检查 API Key 是否有语音转写权限' :
        response.status === 429 ? '请求太频繁或额度不足' : '请稍后重试，或检查转写服务设置'
      return { ok: false, error: '语音转写失败（HTTP ' + response.status + '）。' + reason + '。' }
    }

    const result = await response.json() as { text?: unknown } | null
    const text = typeof result?.text === 'string' ? result.text.trim() : ''
    if (!text) return { ok: false, error: '没有听清这段录音，可以重新录一次。' }
    return { ok: true, text: text.slice(0, PET_CHAT_MAX_INPUT) }
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    return { ok: false, error: timedOut ? '语音转写超时，请再试一次。' : '无法读取语音转写结果，请检查接口与网络。' }
  }
}
