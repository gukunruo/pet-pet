import { useCallback, useEffect, useRef, useState } from 'react'
import type { PetChatMessage } from '../../shared/ai'

interface PlayingReply {
  message: PetChatMessage
  automatic: boolean
  utterance: SpeechSynthesisUtterance
  startTimer: number
}

export function usePetReplySpeech(enabled: boolean, autoEnabled: boolean) {
  const supported = Boolean(window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function')
  const active = useRef<PlayingReply | null>(null)
  const [playing, setPlaying] = useState<PetChatMessage | null>(null)
  const [error, setError] = useState<{ message: PetChatMessage; text: string } | null>(null)

  const release = useCallback((cancel: boolean): void => {
    const current = active.current
    if (!current) return
    active.current = null
    window.clearTimeout(current.startTimer)
    current.utterance.onstart = null
    current.utterance.onend = null
    current.utterance.onerror = null
    if (cancel) window.speechSynthesis.cancel()
  }, [])

  const stop = useCallback((): void => {
    release(true)
    setPlaying(null)
  }, [release])

  useEffect(() => {
    if (!enabled || !supported) {
      stop()
      return
    }
    // 先让系统加载声线列表，用户可以直接点第一条回复。
    window.speechSynthesis.getVoices()
    const onVisibility = (): void => { if (document.hidden) stop() }
    window.addEventListener('blur', stop)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('blur', stop)
      document.removeEventListener('visibilitychange', onVisibility)
      release(true)
    }
  }, [enabled, supported, release, stop])

  useEffect(() => {
    if (!autoEnabled && active.current?.automatic) stop()
  }, [autoEnabled, stop])

  const play = (message: PetChatMessage, automatic = false): void => {
    if (!enabled || !supported || document.hidden) return
    if (automatic && (!autoEnabled || !document.hasFocus() || (active.current && !active.current.automatic))) return
    const isSameReply = active.current?.message === message
    stop()
    setError(null)
    if (isSameReply) return

    const engine = window.speechSynthesis
    const voices = engine.getVoices().filter((voice) => voice.localService)
    const chinese = voices.filter((voice) => /^zh(?:[-_]|$)/i.test(voice.lang))
    const voice = /\p{Script=Han}/u.test(message.content)
      ? chinese.find((voice) => /^zh[-_]cn$/i.test(voice.lang)) ?? chinese[0]
      : voices.find((voice) => /^en(?:[-_]|$)/i.test(voice.lang)) ?? chinese[0] ?? voices[0]
    if (!voice) {
      setError({ message, text: '系统暂时没有可用的朗读声线。可以在系统设置中添加声线后重试。' })
      return
    }

    const utterance = new SpeechSynthesisUtterance(message.content)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = 0.96
    const finish = (text?: string, cancel = false): void => {
      if (active.current?.utterance !== utterance) return
      release(cancel)
      setPlaying(null)
      if (text) setError({ message, text })
    }
    const startTimer = window.setTimeout(() => finish('朗读启动超时，可以再点一次。', true), 6000)
    active.current = { message, automatic, utterance, startTimer }
    setPlaying(message)
    utterance.onstart = () => window.clearTimeout(startTimer)
    utterance.onend = () => finish()
    utterance.onerror = (event) => finish(event.error === 'not-allowed'
      ? '点一下「朗读」即可播放这条回复。'
      : '这条回复暂时无法朗读，可以再试一次。')
    try {
      engine.speak(utterance)
    } catch {
      finish('这条回复暂时无法朗读，可以再试一次。', true)
    }
  }

  return { supported, playing, error, play, stop }
}
