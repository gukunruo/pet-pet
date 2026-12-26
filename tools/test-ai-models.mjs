// Node 22：node --test tools/test-ai-models.mjs。先在独立目录编译共享模块，不使用真实配置。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../apps/desktop/', import.meta.url))
const build = mkdtempSync(join(tmpdir(), 'pet-pet-ai-test-'))
after(() => rmSync(build, { recursive: true, force: true }))
execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--target', 'es2022',
  '--module', 'commonjs', '--skipLibCheck', '--resolveJsonModule', '--esModuleInterop', '--outDir', build, 'src/shared/ai-models.ts',
  'src/shared/ai-provider.ts', 'src/shared/settings-schema.ts'], { cwd: root, stdio: 'inherit' })
const load = createRequire(join(build, 'test.cjs'))
const { aiDestination, aiModelsFor, modelConfigForScene, patchChatRoute, sanitizeAiModels } = load('./ai-models.js')
const { providerForEndpoint, providerForModel } = load('./ai-provider.js')
const { chatCompletion } = load('./ai.js')
const { DEFAULT_SETTINGS, mergeSettings } = load('./settings-schema.js')
const { voiceConfigFor } = load('./pet-voice.js')

const a = { id: 'a', name: '网关 A', baseUrl: 'https://api.example.test/v1', apiKey: 'fixture-a',
  models: [{ id: 'chat-a', name: 'gpt-a', kind: 'text' }] }
const b = { id: 'b', name: '网关 B', baseUrl: 'https://other.example.test/v1', apiKey: 'fixture-b',
  models: [{ id: 'chat-b', name: 'deepseek-r1', kind: 'text' }, { id: 'whisper-b', name: 'whisper-b', kind: 'speech' }] }
const config = { enabled: true, endpoints: [a, b], routes: { default: 'chat-a', activity: 'chat-b', speech: 'whisper-b' } }

test('出厂占位不添加；保留旧文字接口、同站默认转写及独立转写凭据', () => {
  assert.deepEqual(aiModelsFor(DEFAULT_SETTINGS).endpoints, [])
  const old = mergeSettings(DEFAULT_SETTINGS, { model: { ...DEFAULT_SETTINGS.model, enabled: true, apiKey: 'old-a' } })
  assert.equal(modelConfigForScene(old, 'chat').apiKey, 'old-a')
  assert.equal(voiceConfigFor(modelConfigForScene(old, 'speech')).model, 'whisper-1')
  const separate = mergeSettings(old, { model: { ...old.model, speechModel: 'whisper-b', speechBaseUrl: b.baseUrl, speechApiKey: b.apiKey } })
  assert.equal(voiceConfigFor(modelConfigForScene(separate, 'speech')).apiKey, 'fixture-b')
  const withoutKey = mergeSettings(separate, { model: { ...separate.model, speechApiKey: '' } })
  assert.equal(voiceConfigFor(modelConfigForScene(withoutKey, 'speech')), null)
})

test('只切换聊天，不改默认、桌宠关心或录音；删除后不自动外发', () => {
  const saved = mergeSettings(DEFAULT_SETTINGS, { aiModels: config })
  const changed = mergeSettings(saved, { aiModels: patchChatRoute(saved, 'chat-b') })
  assert.equal(modelConfigForScene(changed, 'chat').apiKey, b.apiKey)
  assert.equal(modelConfigForScene(changed, 'design').model, 'gpt-a')
  assert.equal(modelConfigForScene(changed, 'activity').model, 'deepseek-r1')
  assert.equal(voiceConfigFor(modelConfigForScene(changed, 'speech')).model, 'whisper-b')
  assert.equal(patchChatRoute(changed, 'whisper-b'), undefined)
  const removed = mergeSettings(changed, { aiModels: { ...changed.aiModels, endpoints: [a] } })
  assert.deepEqual(removed.aiModels.routes, { default: 'chat-a', chat: 'off', activity: 'off', speech: 'off' })
  assert.equal(aiDestination(removed, 'chat'), '')
  assert.equal(modelConfigForScene(removed, 'design').model, 'gpt-a')
})

test('过滤重复 ID、错误协议、带 URL 凭据的地址及类型不符的路由', () => {
  const checked = sanitizeAiModels({ ...config, endpoints: [a, a, b, { ...b, id: 'c', baseUrl: 'file:///etc/a' },
    { ...b, id: 'd', baseUrl: 'https://user:secret@example.test' }],
  routes: { default: 'whisper-b', design: 'unknown', speech: 'chat-a' } })
  assert.equal(checked.endpoints.length, 2)
  assert.deepEqual(checked.routes, { default: 'off', design: 'off', speech: 'off' })
})

test('品牌按模型优先，按可信域名后备，不信任长得像厂商域名的地址', () => {
  assert.equal(providerForEndpoint('https://openrouter.ai/api/v1'), 'openrouter')
  assert.equal(providerForModel('https://openrouter.ai/api/v1', 'deepseek/deepseek-r1'), 'deepseek')
  assert.equal(providerForModel('https://company.test/v1', 'anthropic/claude-test'), 'anthropic')
  assert.equal(providerForEndpoint('https://not-openai.com/v1'), 'unknown')
  assert.equal(providerForEndpoint('https://api.openai.com.bad.test/v1'), 'unknown')
  assert.equal(providerForEndpoint('http://localhost:11434/v1'), 'ollama')
})

test('保留查询参数、阻断 HTTP 重定向，错误不回显 API Key', async () => {
  const previous = globalThis.fetch
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://api.example.test/v1/chat/completions?fixture=1')
      assert.equal(options.redirect, 'error')
      assert.equal(options.headers.Authorization, 'Bearer fixture-a')
      return new Response(JSON.stringify({ error: { message: 'error key=fixture-a' } }), { status: 400 })
    }
    const settings = mergeSettings(DEFAULT_SETTINGS, { aiModels: config })
    const model = modelConfigForScene(settings, 'chat')
    await assert.rejects(chatCompletion({ ...model, baseUrl: a.baseUrl + '?fixture=1' }, []),
      error => !error.message.includes('fixture-a') && error.message.includes('HTTP 400'))
  } finally {
    globalThis.fetch = previous
  }
})
