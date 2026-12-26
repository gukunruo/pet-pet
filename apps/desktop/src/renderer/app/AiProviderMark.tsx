import type { CSSProperties } from 'react'
import { providerName, type AiProvider } from '../../shared/ai-provider'
import { IconChat } from './icons'
import '../styles/ai-models.css'

import openai from '../assets/ai/openai.svg'
import anthropic from '../assets/ai/claude-color.svg'
import google from '../assets/ai/gemini-color.svg'
import deepseek from '../assets/ai/deepseek-color.svg'
import qwen from '../assets/ai/qwen-color.svg'
import zhipu from '../assets/ai/zhipu-color.svg'
import moonshot from '../assets/ai/kimi-color.svg'
import doubao from '../assets/ai/doubao-color.svg'
import minimax from '../assets/ai/minimax-color.svg'
import mistral from '../assets/ai/mistral-color.svg'
import meta from '../assets/ai/meta-color.svg'
import xai from '../assets/ai/xai.svg'
import ollama from '../assets/ai/ollama.svg'
import openrouter from '../assets/ai/openrouter-color.svg'
import groq from '../assets/ai/groq.svg'
import siliconcloud from '../assets/ai/siliconcloud-color.svg'
import cohere from '../assets/ai/cohere-color.svg'
import hunyuan from '../assets/ai/hunyuan-color.svg'
import baidu from '../assets/ai/baidu-color.svg'
import azure from '../assets/ai/azure-color.svg'
import bedrock from '../assets/ai/bedrock-color.svg'
import stepfun from '../assets/ai/stepfun-color.svg'
import xiaomimimo from '../assets/ai/xiaomimimo.svg'

const icons = { openai, anthropic, google, deepseek, qwen, zhipu, moonshot, doubao, minimax, mistral, meta, xai, ollama, openrouter, groq, siliconcloud, cohere, hunyuan, baidu, azure, bedrock, stepfun, xiaomimimo }
const mono = new Set<AiProvider>(['openai', 'xai', 'ollama', 'groq', 'xiaomimimo'])

export function AiProviderMark({ provider }: { provider: AiProvider }) {
  const url = provider === 'unknown' ? '' : icons[provider]
  return <span className="ai-provider-mark" data-provider={provider} role="img" aria-label={providerName(provider)} title={providerName(provider)}>
    {!url ? <IconChat size={16} /> : !mono.has(provider) ? <img src={url} alt="" /> :
      <span className="ai-provider-mono" style={{ '--ai-logo': 'url("' + url + '")' } as CSSProperties} />}
  </span>
}
