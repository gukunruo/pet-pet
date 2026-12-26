import { useRef, useState, type ReactNode } from 'react'
import { isLocalEndpoint, modelUsable, type ModelTestResult } from '../../shared/ai'
import { AI_ENDPOINT_LIMIT, AI_MODEL_LIMIT, aiOptions, endpointModel, modelForScene, sanitizeAiModels, validAiAddress, type AiEndpoint, type AiModel, type AiModels, type AiScene } from '../../shared/ai-models'
import { endpointDisplayName, providerForEndpoint, providerForModel, providerName } from '../../shared/ai-provider'
import type { Settings } from '../../shared/types'
import { voiceConfigFor } from '../../shared/pet-voice'
import { AiProviderMark } from './AiProviderMark'
import { getApi } from './bridge'

interface Props {
  config: AiModels
  onPatch(values: Partial<Settings>, name: string, done?: string): Promise<boolean>
}
const scenes: { id: AiScene; label: string }[] = [
  { id: 'default', label: '默认文本模型' }, { id: 'chat', label: '宠物聊天' },
  { id: 'line', label: '互动气泡' }, { id: 'activity', label: '全天陪伴 · 关心' },
  { id: 'design', label: '捏宠工坊' }, { id: 'speech', label: '录音转写' },
]
const emptyEndpoint = (): AiEndpoint => ({
  id: crypto.randomUUID(), name: '', baseUrl: '', apiKey: '',
  models: [{ id: crypto.randomUUID(), name: '', kind: 'text' }],
})

export function ModelSettings({ config, onPatch }: Props): ReactNode {
  const [draft, setDraft] = useState<AiEndpoint | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const addEntry = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const working = useRef(false)
  const texts = aiOptions(config, 'text')
  const speech = aiOptions(config, 'speech')
  const commit = async (next: AiModels, done?: string): Promise<boolean> => {
    if (working.current) return false
    working.current = true
    setBusy(true)
    try {
      return await onPatch({ aiModels: sanitizeAiModels(next)! }, 'AI 配置', done)
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  const edit = (endpoint: AiEndpoint) => {
    setError('')
    setConfirmDelete(false)
    setDraft(endpoint)
  }
  const finish = (id?: string) => {
    setDraft(null)
    setConfirmDelete(false)
    setError('')
    requestAnimationFrame(() => {
      const row = id ? list.current?.querySelector<HTMLButtonElement>('[data-endpoint="' + id + '"]') : null
      ;(row ?? addEntry.current)?.focus()
    })
  }
  const existing = config.endpoints.find(endpoint => endpoint.id === draft?.id)
  const save = async (value: AiEndpoint) => {
    const baseUrl = value.baseUrl.trim()
    if (!validAiAddress(baseUrl)) return setError('请输入有效接口地址，以 https:// 或 http:// 开头，不要在地址里写用户名或密码。')
    const models = value.models.filter(model => model.name.trim()).map(model => {
      const before = existing?.models.find(old => old.id === model.id)
      const name = model.name.trim()
      const replaced = before && (before.name !== name || before.kind !== model.kind || existing?.baseUrl !== baseUrl)
      return { ...model, name, id: replaced ? crypto.randomUUID() : model.id }
    })
    if (new Set(models.map(model => model.kind + ':' + model.name)).size !== models.length) {
      return setError('同一个接口的同类模型不能重名。')
    }
    const endpoint = { ...value, baseUrl, models }
    const endpoints = existing ? config.endpoints.map(entry => entry.id === existing.id ? endpoint : entry) : [...config.endpoints, endpoint]
    const next = sanitizeAiModels({ ...config, endpoints })!
    const disabled = scenes.some(({ id }) => next.routes[id] === 'off' && config.routes[id] && config.routes[id] !== 'off')
    if (await commit(next, disabled ? '接口已保存。已停用受影响的场景，请重新选择模型。' : '已保存接口。')) finish(value.id)
  }

  return <>
    <div className="block ai-block">
      <p className="block-title">接口与模型</p>
      <div className="group" ref={list}>
        {config.endpoints.map(endpoint => <button key={endpoint.id} className="row row-action ai-endpoint" type="button"
          data-endpoint={endpoint.id} disabled={busy || Boolean(draft)} onClick={() => edit(endpoint)}>
          <AiProviderMark provider={providerForEndpoint(endpoint.baseUrl)} />
          <span className="ai-endpoint-copy"><strong>{endpointDisplayName(endpoint)}</strong><small>{endpoint.models.length ? endpoint.models.map(model => model.name).join(' · ') : '还未添加模型'}</small></span>
          <span className="ai-muted">编辑</span>
        </button>)}
        <button ref={addEntry} className="row row-action" type="button" disabled={busy || Boolean(draft) || config.endpoints.length >= AI_ENDPOINT_LIMIT}
          onClick={() => edit(emptyEndpoint())}>添加接口</button>
      </div>
      <p className="group-footer">每个地址用自己的 Key，可添加多个模型。图标按地址和模型 ID 本地识别，不代表实际协议兼容；请填写支持 OpenAI 兼容接口的地址。Key 保存在本机设置文件中。</p>
    </div>

    {!draft && <div className="block ai-block">
      <p className="block-title">按场景用模型</p>
      <section className="group" aria-label="按场景用模型">
        <div className="row">
          <span className="row-label" id="ai-enabled-label">启用 AI 对话与气泡</span>
          <button className="switch" role="switch" type="button" aria-checked={config.enabled} aria-labelledby="ai-enabled-label"
            disabled={busy || Boolean(draft) || (!texts.length && !config.enabled)} onClick={() => void commit({ ...config, enabled: !config.enabled })}><span className="switch-knob" /></button>
        </div>
        {scenes.map(({ id, label }) => {
          const choice = config.routes[id] ?? (id === 'default' || id === 'speech' ? 'off' : '')
          const selected = modelForScene(config, id)
          const choices = id === 'speech' ? speech : texts
          return <label className="row ai-route" key={id}>
            <span className="row-label">{label}</span>
            <span className="ai-select-wrap">
              {selected && <AiProviderMark provider={providerForModel(selected.endpoint.baseUrl, selected.model.name)} />}
              <select aria-label={label} className="settings-input ai-select" value={choice} disabled={busy || Boolean(draft) || !choices.length}
                onChange={event => {
                  const routes = { ...config.routes }
                  if (event.target.value) routes[id] = event.target.value
                  else delete routes[id]
                  void commit({ ...config, routes })
                }}>
                {id !== 'default' && id !== 'speech' && <option value="">跟随默认</option>}
                <option value="off">{id === 'default' ? '不设默认' : '不使用 AI'}</option>
                {choices.map(({ endpoint, model }) => <option value={model.id} key={model.id}>
                  {model.name} · {endpointDisplayName(endpoint)}
                </option>)}
              </select>
            </span>
          </label>
        })}
      </section>
      <p className="group-footer">先添加接口，再选择模型。未指定的文本场景跟随默认；聊天窗口切换只改「宠物聊天」。工坊和录音由你主动发起，独立于上面的开关；录音只转成草稿，不会自动发出。</p>
    </div>}

    {draft && <EndpointEditor draft={draft} existing={existing} busy={busy} error={error} confirmingDelete={confirmDelete}
      onChange={value => {setDraft(value); setError(''); setConfirmDelete(false)}}
      onSave={() => void save(draft)}
      onCancel={() => finish(existing?.id)}
      onDelete={() => {
        if (!confirmDelete) { setConfirmDelete(true); return }
        void commit({ ...config, endpoints: config.endpoints.filter(endpoint => endpoint.id !== draft.id) }, '已删除接口。使用它的场景已停用。')
          .then(saved => {if (saved) finish()})
      }} />}
  </>
}

interface EditorProps {
  draft: AiEndpoint
  existing?: AiEndpoint
  busy: boolean
  error: string
  confirmingDelete: boolean
  onChange(value: AiEndpoint): void
  onSave(): void
  onCancel(): void
  onDelete(): void
}

function EndpointEditor({ draft, existing, busy, error, confirmingDelete, onChange, onSave, onCancel, onDelete }: EditorProps) {
  const [checking, setChecking] = useState('')
  const [result, setResult] = useState<{ id: string; value: ModelTestResult } | null>(null)
  const change = (next: AiEndpoint) => { setResult(null); onChange(next) }
  const changeModel = (id: string, patch: Partial<AiModel>) =>
    change({ ...draft, models: draft.models.map(model => model.id === id ? { ...model, ...patch } : model) })
  const check = async (model: AiModel) => {
    setChecking(model.id)
    setResult(null)
    try {
      setResult({ id: model.id, value: await getApi().testModel(endpointModel(draft, { ...model, name: model.name.trim() })) })
    } catch {
      setResult({ id: model.id, value: { ok: false, error: '测试没发出去，请检查应用或网络。' } })
    } finally { setChecking('') }
  }
  const locked = busy || Boolean(checking)
  const recognized = providerForEndpoint(draft.baseUrl)
  const local = isLocalEndpoint(draft.baseUrl)
  return <form className="block ai-block ai-editor" aria-label={existing ? '编辑接口' : '新增接口'} onSubmit={event => {event.preventDefault(); if (!locked) onSave()}}>
    <p className="block-title">{existing ? '编辑接口' : '新增接口'}</p>
    <fieldset className="group" disabled={locked}>
      <label className="row row-field">
        <span className="row-label">备注名称</span>
        <input className="settings-input" value={draft.name} maxLength={48} placeholder="选填，例如公司网关" autoComplete="off"
          onChange={event => change({ ...draft, name: event.target.value })} />
      </label>
      <label className="row row-field">
        <span className="row-label">接口地址</span>
        <input className="settings-input" autoFocus value={draft.baseUrl} maxLength={300} placeholder="https://api.openai.com/v1"
          inputMode="url" spellCheck={false} autoComplete="off"
          onChange={event => {
            // 更改已保存接口的目的地址时，不把旧接口的凭据复制过去。
            const baseUrl = event.target.value
            change({ ...draft, baseUrl, apiKey: existing && draft.apiKey === existing.apiKey && baseUrl.trim() !== existing.baseUrl ? '' : draft.apiKey })
          }} />
        {recognized !== 'unknown' && <AiProviderMark provider={recognized} />}
      </label>
      <label className="row row-field">
        <span className="row-label">API Key</span>
        <input className="settings-input" type="password" value={draft.apiKey} maxLength={600} autoComplete="off"
          placeholder={local ? '本地接口可留空' : '用于这个接口，不与其他接口共用'}
          onChange={event => change({ ...draft, apiKey: event.target.value })} />
      </label>
    </fieldset>
    <p className="group-footer">地址或模型 ID 更改后，原来指向它的场景会停用，需要重新选择。模型 ID 须与服务端提供的一致。</p>
    <fieldset className="group ai-edit-models" disabled={locked}>
      <legend className="block-title">接口下的模型</legend>
      {draft.models.map((model, i) => {
        const provider = providerForModel(draft.baseUrl, model.name)
        return <div className="row ai-edit-model" key={model.id}>
          <div className="ai-edit-line">
            <AiProviderMark provider={provider} />
            <input aria-label={'模型 ID ' + (i + 1)} className="settings-input" placeholder="例如 deepseek-chat" maxLength={120}
              autoComplete="off" spellCheck={false} value={model.name} onChange={event => changeModel(model.id, { name: event.target.value })} />
          </div>
          <div className="ai-model-controls">
            <select className="settings-input ai-select" aria-label={'模型用途 ' + (i + 1)} value={model.kind}
              onChange={event => changeModel(model.id, { kind: event.target.value === 'speech' ? 'speech' : 'text' })}>
              <option value="text">文本对话</option><option value="speech">录音转写</option>
            </select>
            {model.kind === 'text' &&
              <button className="btn" type="button" aria-label={'测试模型 ' + (i + 1)}
                disabled={!validAiAddress(draft.baseUrl) || !modelUsable(endpointModel(draft, model))}
                onClick={() => void check(model)}>{checking === model.id ? '测试中…' : '测试'}</button>}
            <button className="btn" type="button" aria-label={'移除模型 ' + (i + 1)}
              onClick={() => change({ ...draft, models: draft.models.filter(item => item.id !== model.id) })}>移除</button>
          </div>
          {model.kind === 'speech' && <small className="ai-muted">{voiceConfigFor(endpointModel(draft, model)) ? '保存后到聊天里试录' : '需要 /audio/transcriptions 接口及有效凭据'}</small>}
          {result?.id === model.id && <p className="ai-test-feedback" role="status" data-tone={result.value.ok ? 'ok' : 'warn'}>
            {result.value.ok ? '连接成功 · ' + result.value.latencyMs + ' 毫秒' : result.value.error ?? '连接失败'}
          </p>}
        </div>
      })}
      <button className="row row-action" type="button" disabled={draft.models.length >= AI_MODEL_LIMIT}
        onClick={() => change({ ...draft, models: [...draft.models, { id: crypto.randomUUID(), kind: 'text', name: '' }] })}>添加模型</button>
    </fieldset>
    <div className="ai-editor-actions">
      <button className="btn is-accent" type="submit" disabled={locked}>保存接口</button>
      <button className="btn" type="button" disabled={locked} onClick={onCancel}>取消</button>
      {existing && <button className="btn is-destructive" type="button" disabled={locked} onClick={onDelete}>{confirmingDelete ? '确认删除' : '删除接口'}</button>}
    </div>
    {validAiAddress(draft.baseUrl) && draft.baseUrl.trim().toLowerCase().startsWith('http:') && !local &&
      <p className="group-footer" role="note">此接口未使用 HTTPS；请求和 Key 可能以明文传输。</p>}
    {recognized !== 'unknown' && <p className="group-footer">识别到的服务商：{providerName(recognized)}。</p>}
    {(error || confirmingDelete) && <p className="group-footer ai-test-feedback" data-tone="warn" role="alert">
      {error || '删除会移除这个地址、Key 和全部模型；原来使用它的场景不会自动改用其他服务。'}
    </p>}
  </form>
}
