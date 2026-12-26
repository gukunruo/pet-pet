import { useEffect, useRef, useState } from 'react'
import { APP_NAME } from '../../shared/brand'
import { PET_VOICE_MAX_BYTES, PET_VOICE_MAX_MS, PET_VOICE_MIME } from '../../shared/pet-voice'
import { getApi } from './bridge'

type Phase = 'idle' | 'permission' | 'recording' | 'transcribing'

interface Recording {
  stream?: MediaStream
  recorder?: MediaRecorder
  timer?: number
}

function release(recording: Recording): void {
  window.clearTimeout(recording.timer)
  const recorder = recording.recorder
  if (recorder) {
    recorder.onstop = null
    recorder.ondataavailable = null
    recorder.onerror = null
    if (recorder.state !== 'inactive') recorder.stop()
  }
  recording.stream?.getTracks().forEach((track) => track.stop())
}

function captureError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return `麦克风权限未开启。请在系统设置中允许 ${APP_NAME} 使用麦克风。`
  if (error instanceof DOMException && error.name === 'NotFoundError') return '没有找到麦克风。接好麦克风后再试一次。'
  return '没能录到声音，请检查麦克风是否可用。'
}

export function usePetVoice(active: boolean, destination: string, onText: (text: string) => void) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState('')
  const current = useRef<Recording | null>(null)

  useEffect(() => () => {
    if (current.current) release(current.current)
    current.current = null
  }, [])

  const cancel = (): void => {
    if (current.current) release(current.current)
    current.current = null
    setPhase('idle')
    setError('')
  }

  useEffect(() => {
    cancel()
  }, [active, destination])

  const start = async (): Promise<void> => {
    if (!active || current.current) return
    setError('')
    if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported(PET_VOICE_MIME)) {
      setError(`当前环境无法录音，请使用 ${APP_NAME} 桌面应用。`)
      return
    }
    const recording: Recording = {}
    current.current = recording
    setPhase('permission')
    const fail = (message: string): void => {
      if (current.current !== recording) return
      cancel()
      setError(message)
    }

    try {
      if (!(await getApi().allowPetMicrophone())) {
        fail(`麦克风权限未开启。请在系统设置中允许 ${APP_NAME} 使用麦克风。`)
        return
      }
      if (current.current !== recording) return
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      recording.stream = stream
      if (current.current !== recording) {
        release(recording)
        return
      }

      const recorder = new MediaRecorder(stream, { mimeType: PET_VOICE_MIME, audioBitsPerSecond: 32_000 })
      recording.recorder = recorder
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = () => fail('录音中断了，请重新录一次。')
      recorder.onstop = async () => {
        release(recording)
        if (current.current !== recording) return
        const blob = new Blob(chunks, { type: PET_VOICE_MIME })
        if (blob.size === 0 || blob.size > PET_VOICE_MAX_BYTES) {
          fail('录音为空或过长，请重新录一次。')
          return
        }
        setPhase('transcribing')
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer())
          if (current.current !== recording) return
          const result = await getApi().transcribePetVoice(bytes, destination)
          if (current.current !== recording) return
          if (!result.ok) {
            fail(result.error)
            return
          }
          cancel()
          onText(result.text)
        } catch {
          fail('转写没有完成，请稍后再试。')
        }
      }
      recorder.start()
      setPhase('recording')
      recording.timer = window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop()
      }, PET_VOICE_MAX_MS)
    } catch (cause) {
      fail(captureError(cause))
    }
  }

  const stop = (): void => {
    const recorder = current.current?.recorder
    if (recorder?.state === 'recording') recorder.stop()
  }
  return { phase, error, start, stop, cancel }
}
