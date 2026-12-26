import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PET_CHAT_HISTORY_LIMIT, PET_CHAT_MAX_INPUT, modelUsable, type PetChatAction, type PetChatMessage } from '../../shared/ai'
import type { Settings } from '../../shared/types'
import { aiDestination, aiModelsFor, aiOptions, modelConfigForScene, modelForScene } from '../../shared/ai-models'
import { endpointDisplayName, providerForModel } from '../../shared/ai-provider'
import { AiProviderMark } from './AiProviderMark'
import { getApi } from './bridge'
import { voiceConfigFor } from '../../shared/pet-voice'
import { IconSpeaker, IconStop } from './icons'
import { usePetReplySpeech } from './usePetReplySpeech'
import { usePetVoice } from './usePetVoice'
import '../styles/pet-chat.css'

interface Props {
  open: boolean
  petName: string
  settings?: Settings
  onSettings(next: Settings): void
  readReplies?: boolean
  quiet?: boolean
  onClose(): void
  onOpenModelSettings(): void
  onAction(action: PetChatAction): void
}

const greeting: PetChatMessage = { role: 'assistant', content: '我在这儿。今天过得怎么样？' }

export function PetChat({ open, petName, settings, onSettings, readReplies = false, quiet = false, onClose, onOpenModelSettings, onAction }: Props) {
  const ai = aiModelsFor(settings)
  const model = modelConfigForScene(settings, 'chat')
  const entry = modelForScene(ai, 'chat')
  const options = aiOptions(ai, 'text')
  const destination = aiDestination(settings, 'chat')
  const speechDestination = aiDestination(settings, 'speech')
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState('')
  const switchBusy = useRef(false)
  const changeChatModel = async (choice: string) => {
    if (switchBusy.current) return
    switchBusy.current = true
    setSwitching(true)
    setSwitchError('')
    try { onSettings(await getApi().selectChatModel(choice)) }
    catch { setSwitchError('没有切换成功，请确认模型仍在设置里，然后重试。') }
    finally { switchBusy.current = false; setSwitching(false) }
  }
  const available = model?.enabled === true && modelUsable(model)
  const [history, setHistory] = useState<PetChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [failed, setFailed] = useState<{ message: string; error: string } | null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const provider = JSON.stringify([destination, model.apiKey])
  const providerRef = useRef(provider)
  const activeRequest = useRef<{ message: string } | null>(null)
  const mounted = useRef(false)
  const desktop = Boolean(window.mellow)
  const voiceAvailable = desktop && Boolean(voiceConfigFor(modelConfigForScene(settings, 'speech')))
  const voice = usePetVoice(open && voiceAvailable, speechDestination, (text) => {
    setDraft((previous) => (previous ? previous + '\n' + text : text).slice(0, PET_CHAT_MAX_INPUT))
    editor.current?.focus()
  })
  const recording = voice.phase === 'recording'
  const voiceBusy = voice.phase !== 'idle'
  const speech = usePetReplySpeech(open && !voiceBusy, readReplies && !quiet)
  const stopSpeech = speech.stop
  const playReply = useRef(speech.play)
  playReply.current = speech.play
  const openRef = useRef(open)
  openRef.current = open

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useLayoutEffect(() => {
    if (providerRef.current === provider) return
    providerRef.current = provider
    // 换服务时不把之前的对话自动发给新服务，但保留草稿和可重试的消息。
    const request = activeRequest.current
    activeRequest.current = null
    if (request) {
      setPending(null)
      setFailed({ message: request.message, error: '聊天模型已更换，可以用新模型重试这条消息。' })
    }
    setHistory([])
    stopSpeech()
  }, [provider, stopSpeech])

  useEffect(() => {
    if (open) (available || voiceAvailable ? editor.current : settingsButton.current)?.focus()
  }, [open, available, voiceAvailable])

  useEffect(() => {
    if (open && transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight
  }, [open, history, pending, failed, voice.phase, voice.error])

  const send = async (value: string, retry = false): Promise<void> => {
    const message = value.trim()
    if (!available || activeRequest.current || switchBusy.current || voiceBusy || !message) return
    if (speech.playing === greeting) stopSpeech()
    const request = { message }
    activeRequest.current = request
    setPending(message)
    setFailed(null)
    if (!retry) setDraft('')
    const user: PetChatMessage = { role: 'user', content: message }
    try {
      const result = await getApi().chatWithPet([...history.slice(-PET_CHAT_HISTORY_LIMIT), user], destination)
      if (!mounted.current || activeRequest.current !== request) return
      if (result.ok) {
        const reply: PetChatMessage = { role: 'assistant', content: result.text }
        setHistory((previous) => [...previous.slice(-58), user, reply])
        playReply.current(reply, true)
        if (result.action && openRef.current && document.visibilityState === 'visible') onAction(result.action)
      } else {
        setFailed({ message, error: result.error })
      }
    } catch {
      if (mounted.current && activeRequest.current === request) setFailed({ message, error: '这句话没发出去，稍后可以重试' })
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null
        if (mounted.current) setPending(null)
      }
    }
  }

  const lastUserText = pending ?? failed?.message
  const mergedDraft = failed ? (draft ? draft + '\n' + failed.message : failed.message) : null
  const canMergeDraft = mergedDraft !== null && mergedDraft.length <= PET_CHAT_MAX_INPUT
  const unavailableText = !modelUsable(model)
    ? '还不能发送消息。请先配置聊天模型，再点「测试接口」。'
    : '文字聊天未开启。请在设置中打开「启用 AI 对话与气泡」。'
  const audioButton = (message: PetChatMessage) => speech.supported && (
    <button
      type="button"
      className="pet-chat-speech"
      data-playing={speech.playing === message}
      disabled={voiceBusy}
      onClick={() => speech.play(message)}
    >
      {speech.playing === message ? <><IconStop size={14} />停止朗读</> :
        <><IconSpeaker size={14} />{message === greeting ? '试播问候' : '朗读'}</>}
    </button>
  )

  return (
    <aside
      id="pet-chat"
      className="pet-chat"
      hidden={!open}
      aria-labelledby="pet-chat-title"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        event.preventDefault()
        event.stopPropagation()
        if (voiceBusy) voice.cancel()
        else if (speech.playing) speech.stop()
        else onClose()
      }}
    >
      <header className="pet-chat-head">
        <h2 id="pet-chat-title">和{petName}聊聊天</h2>
        <button type="button" onClick={() => { voice.cancel(); speech.stop(); onClose() }}>收起</button>
      </header>
      {options.length > 0 && <div className="pet-chat-model">
        <label className="ai-select-wrap">
          {entry && <AiProviderMark provider={providerForModel(entry.endpoint.baseUrl, entry.model.name)} />}
          <select className="ai-select" aria-label="聊天模型" value={ai.routes.chat ?? ''} disabled={switching || voiceBusy}
            onChange={event => void changeChatModel(event.target.value)}>
            <option value="">{entry && !ai.routes.chat ? '默认 · ' + entry.model.name : '跟随默认模型'}</option>
            <option value="off">不使用 AI 聊天</option>
            {options.map(option => <option key={option.model.id} value={option.model.id}>{option.model.name} · {endpointDisplayName(option.endpoint)}</option>)}
          </select>
        </label>
        <button type="button" onClick={onOpenModelSettings}>模型设置</button>
      </div>}
      {switchError && <p className="pet-chat-note" role="alert">{switchError}</p>}
      <div ref={transcript} className="pet-chat-transcript" role="log" aria-label="聊天记录" tabIndex={0}>
        {!history.length && !lastUserText && (
          <div className="pet-chat-empty">
            <p>{greeting.content}</p>
            {audioButton(greeting)}
            {speech.error?.message === greeting && <div className="pet-chat-speech-error" role="status">{speech.error.text}</div>}
          </div>
        )}
        {history.map((message, index) => (
          <div className="pet-chat-turn" data-role={message.role} key={index}>
            <div className="pet-chat-turn-head">
              <span>{message.role === 'user' ? '你' : petName}</span>
              {message.role === 'assistant' && audioButton(message)}
            </div>
            <p>{message.content}</p>
            {speech.error?.message === message && <div className="pet-chat-speech-error" role="status">{speech.error.text}</div>}
          </div>
        ))}
        {lastUserText && (
          <div className="pet-chat-turn" data-role="user">
            <span>你</span>
            <p>{lastUserText}</p>
          </div>
        )}
        {pending && <p className="pet-chat-status">{petName}正在想怎么回你…</p>}
        {failed && (
          <div className="pet-chat-error">
            <p role="alert">{failed.error}</p>
            <button type="button" disabled={!available || voiceBusy || switching} onClick={() => void send(failed.message, true)}>重试</button>
            <button type="button" disabled={!canMergeDraft || voiceBusy} onClick={() => {
              if (!canMergeDraft) return
              setDraft(mergedDraft)
              setFailed(null)
              editor.current?.focus()
            }}>{draft ? '加入草稿' : '编辑原消息'}</button>
            {available && <button type="button" onClick={onOpenModelSettings}>检查模型</button>}
            {!canMergeDraft && <p className="pet-chat-note">合并后会超出字数上限。草稿已保留，仍可直接重试原消息。</p>}
          </div>
        )}
        {!available && (
          <div className="pet-chat-empty">
            <p>{unavailableText}</p>
            <button type="button" ref={settingsButton} onClick={onOpenModelSettings}>打开模型设置</button>
          </div>
        )}
      </div>
      <form className="pet-chat-compose" onSubmit={(event) => {
        event.preventDefault()
        void send(draft)
      }}>
        <label className="pet-chat-label" htmlFor="pet-chat-input">{available ? `想和${petName}说什么？` : '消息草稿'}</label>
        <textarea
          id="pet-chat-input"
          ref={editor}
          rows={2}
          maxLength={PET_CHAT_MAX_INPUT}
          value={draft}
          aria-describedby="pet-chat-hint"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (!available || event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
            event.preventDefault()
            void send(draft)
          }}
        />
        <div className="pet-chat-compose-row">
          <div className="pet-chat-voice">
            {voiceAvailable ? (
              <button
                type="button"
                className="pet-chat-mic"
                data-recording={recording}
                disabled={!recording && voiceBusy}
                aria-describedby="pet-chat-voice-note"
                onClick={() => {
                  if (recording) voice.stop()
                  else {
                    speech.stop()
                    void voice.start()
                  }
                }}
              >
                <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
                  <rect x="5.5" y="1.75" width="5" height="8" rx="2.5" />
                  <path d="M3.3 7.5a4.7 4.7 0 0 0 9.4 0M8 12.2v2.1m-2 0h4" />
                </svg>
                {recording ? '结束录音' : '录音'}
              </button>
            ) : desktop ? (
              <button type="button" aria-describedby="pet-chat-voice-note" onClick={onOpenModelSettings}>配置语音转写</button>
            ) : null}
            {voiceBusy && <button type="button" onClick={voice.cancel}>取消</button>}
          </div>
          <button type="submit" disabled={switching || !available || !draft.trim() || pending !== null || voiceBusy}>发送</button>
        </div>
        {voiceBusy && <p className="pet-chat-status" role="status">
          {recording ? '正在录音，最长 45 秒' : voice.phase === 'permission' ? '正在开启麦克风…' : '正在转成文字…'}
        </p>}
        {voice.error && <p className="pet-chat-error" role="alert">{voice.error}</p>}
        <p className="pet-chat-note" id="pet-chat-voice-note" data-voice-ready={voiceAvailable}>{voiceAvailable
          ? '录音送到转写服务，只填入草稿，不会自动发送。'
          : desktop ? '还未配置转写服务，可在输入框使用系统听写。' : '应用内录音仅在桌面客户端可用。'}</p>
        <p className="pet-chat-note" id="pet-chat-hint">{available ? 'Enter 发送 · Shift + Enter 换行' : '开启文字聊天后才能发送。'}{speech.supported && !readReplies ? ' · 回复可点按朗读' : ''}</p>
      </form>
    </aside>
  )
}
