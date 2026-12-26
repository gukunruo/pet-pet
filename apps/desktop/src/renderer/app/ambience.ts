// 小院的环境音：全部在浏览器里用 WebAudio 现合成，不加载音频文件、不联网。
// 默认关闭；打开后按此刻的天气、风力和昼夜自动混合风声、雨声、雪落声与安静的底噪；
// 应用切到后台会自己安静下来，回来再接着响。第一次创建要等用户的一次手势（点击/按键）
// 才能出声——这是浏览器的自动播放规则，Electron 里也一样。
import type { Period, Season, Strength, WeatherKind, WindLevel } from '../../shared/types'

export interface AmbienceScene {
  weather: WeatherKind
  strength: Strength
  wind: WindLevel
  period: Period
  season: Season
}

export interface AmbienceSettings {
  enabled: boolean
  volume: number
}

export interface AmbienceHandle {
  update(scene: AmbienceScene, settings: AmbienceSettings): void
  dispose(): void
  /** 仅调试：音频状态与各层的目标音量。 */
  debug(): { state: string; master: number; wind: number; rain: number; snow: number; hush: number; enabled: boolean }
}

interface Layer {
  gain: GainNode
  filter?: BiquadFilterNode
}

export function createAmbience(): AmbienceHandle {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let layers: { wind: Layer; rain: Layer; snow: Layer; hush: Layer } | null = null
  const nodes: AudioNode[] = []
  const sources: AudioScheduledSourceNode[] = []
  let enabled = false
  let volume = 0.5
  let sceneNow: AmbienceScene | null = null
  let hidden = typeof document !== 'undefined' && document.hidden
  let suspendTimer: number | null = null
  let lastError: string | null = null
  const targets = { wind: 0, rain: 0, snow: 0, hush: 0 }
  const lfos: OscillatorNode[] = []

  /** 生成两段循环噪声：白噪声（雨、雪）与低沉的棕噪声（风、底噪）。 */
  const makeNoise = (ac: AudioContext): { white: AudioBuffer; brown: AudioBuffer } => {
    const length = Math.floor(ac.sampleRate * 3)
    const white = ac.createBuffer(1, length, ac.sampleRate)
    const brown = ac.createBuffer(1, length, ac.sampleRate)
    const w = white.getChannelData(0)
    const b = brown.getChannelData(0)
    let seed = 20261222
    const next = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2147483648 - 1
    }
    let last = 0
    for (let i = 0; i < length; i++) {
      const v = next()
      w[i] = v * 0.6
      // 棕噪声：白噪声做一次漏积分，再把很低的频率慢慢拉回 0，免得直流漂移
      last = (last + 0.02 * v) / 1.02
      b[i] = last * 3.2
    }
    return { white, brown }
  }

  /** 把首尾的几十毫秒轻轻淡进淡出，循环处不会「嗒」一声。 */
  const fadeLoop = (buffer: AudioBuffer, fadeMs = 60): AudioBuffer => {
    const data = buffer.getChannelData(0)
    const n = Math.min(Math.floor(data.length / 2), Math.floor((buffer.sampleRate * fadeMs) / 1000))
    for (let i = 0; i < n; i++) {
      const k = i / n
      data[i] *= k
      data[data.length - 1 - i] *= k
    }
    return buffer
  }

  const build = (): void => {
    if (ctx) return
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) {
        lastError = 'no-audio'
        return
      }
      ctx = new Ctor()
      const buffers = makeNoise(ctx)
      fadeLoop(buffers.white)
      fadeLoop(buffers.brown)
      master = ctx.createGain()
      master.gain.value = 0
      master.connect(ctx.destination)

      const layer = (buffer: AudioBuffer, chain: { type: BiquadFilterType; freq: number; q: number }[]): Layer => {
        const src = ctx!.createBufferSource()
        src.buffer = buffer
        src.loop = true
        let node: AudioNode = src
        let filter: BiquadFilterNode | undefined
        for (const step of chain) {
          const f = ctx!.createBiquadFilter()
          f.type = step.type
          f.frequency.value = step.freq
          f.Q.value = step.q
          node.connect(f)
          node = f
          if (!filter) filter = f
          nodes.push(f)
        }
        const gain = ctx!.createGain()
        gain.gain.value = 0
        node.connect(gain)
        gain.connect(master!)
        src.start()
        nodes.push(gain)
        sources.push(src)
        return { gain, filter }
      }

      // 风：棕噪声过一道低宽的带通；一条很慢的 LFO 让滤波频率来回扫，像风一阵一阵的
      const wind = layer(buffers.brown, [{ type: 'bandpass', freq: 340, q: 0.5 }])
      if (wind.filter) {
        const lfo = ctx.createOscillator()
        lfo.frequency.value = 0.06
        const depth = ctx.createGain()
        depth.gain.value = 110
        lfo.connect(depth)
        depth.connect(wind.filter.frequency)
        lfo.start()
        lfos.push(lfo)
        nodes.push(depth)
      }
      // 雨：白噪声过一道高通再压一道低通，雨丝的声音沙沙的
      const rain = layer(buffers.white, [
        { type: 'highpass', freq: 1100, q: 0.4 },
        { type: 'lowpass', freq: 6200, q: 0.4 },
      ])
      // 雪：低通压得很低的白噪声，很轻很闷的落雪声
      const snow = layer(buffers.white, [{ type: 'lowpass', freq: 620, q: 0.3 }])
      // 底噪：很低的棕噪声，像远处的空气，让安静的时候也不是一片死寂
      const hush = layer(buffers.brown, [{ type: 'lowpass', freq: 240, q: 0.3 }])
      layers = { wind, rain, snow, hush }
    } catch {
      lastError = 'audio-failed'
      ctx = null
      master = null
      layers = null
    }
  }

  const computeTargets = (scene: AmbienceScene): void => {
    const strength = scene.strength === 'light' ? 0.55 : scene.strength === 'strong' ? 1.35 : 1
    const windLevel = scene.wind === 'calm' ? 0.35 : scene.wind === 'windy' ? 1.7 : 1
    let wind = 0.15 + windLevel * 0.11
    let rain = 0
    let snow = 0
    let hush = 0.16
    if (scene.weather === 'rain') {
      rain = 0.42 * strength
      wind *= 0.8
      hush = 0.12
    } else if (scene.weather === 'snow') {
      snow = 0.34 * Math.min(1.2, strength)
      wind *= 0.7
      hush = 0.14
    } else if (scene.weather === 'fog') {
      hush = 0.24
      wind *= 0.5
    } else if (scene.weather === 'cloud') {
      wind *= 0.85
      hush = 0.2
    } else if (scene.weather === 'sun') {
      wind *= 0.9
    }
    if (scene.period === 'night') {
      wind *= 0.72
      hush *= 1.1
    }
    if (scene.season === 'winter') wind *= 1.12
    targets.wind = wind
    targets.rain = rain
    targets.snow = snow
    targets.hush = hush
  }

  const apply = (): void => {
    if (!ctx || !master || !layers) return
    const active = enabled && !hidden && volume > 0.001 && !document.hidden
    const now = ctx.currentTime
    master.gain.setTargetAtTime(active ? volume : 0, now, active ? 0.3 : 0.22)
    const k = active ? 1 : 0
    layers.wind.gain.gain.setTargetAtTime(targets.wind * k, now, 0.6)
    layers.rain.gain.gain.setTargetAtTime(targets.rain * k, now, 0.45)
    layers.snow.gain.gain.setTargetAtTime(targets.snow * k, now, 0.7)
    layers.hush.gain.gain.setTargetAtTime(targets.hush * k, now, 0.8)
    if (!active) {
      if (suspendTimer === null && ctx.state === 'running') {
        suspendTimer = window.setTimeout(() => {
          suspendTimer = null
          if (ctx && ctx.state === 'running' && (!enabled || hidden)) void ctx.suspend()
        }, 900)
      }
    } else {
      if (suspendTimer !== null) {
        window.clearTimeout(suspendTimer)
        suspendTimer = null
      }
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    }
  }

  const onGesture = (): void => {
    if (enabled && !hidden && ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
  }
  const onVisibility = (): void => {
    hidden = document.hidden
    apply()
  }
  window.addEventListener('pointerdown', onGesture, true)
  window.addEventListener('keydown', onGesture, true)
  document.addEventListener('visibilitychange', onVisibility)

  return {
    update(scene: AmbienceScene, settings: AmbienceSettings): void {
      sceneNow = scene
      enabled = settings.enabled
      volume = Math.min(1, Math.max(0, Number.isFinite(settings.volume) ? settings.volume : 0.5))
      if (enabled && !ctx) build()
      if (sceneNow) computeTargets(sceneNow)
      apply()
    },
    dispose(): void {
      window.removeEventListener('pointerdown', onGesture, true)
      window.removeEventListener('keydown', onGesture, true)
      document.removeEventListener('visibilitychange', onVisibility)
      if (suspendTimer !== null) window.clearTimeout(suspendTimer)
      for (const src of sources) {
        try {
          src.stop()
        } catch {
          // 已经停过了
        }
      }
      for (const lfo of lfos) {
        try {
          lfo.stop()
        } catch {
          // 同上
        }
      }
      for (const node of nodes) {
        try {
          node.disconnect()
        } catch {
          // 已经断开了
        }
      }
      void ctx?.close().catch(() => undefined)
      ctx = null
      master = null
      layers = null
    },
    debug(): { state: string; master: number; wind: number; rain: number; snow: number; hush: number; enabled: boolean } {
      return {
        state: ctx ? ctx.state : lastError ?? 'idle',
        master: master ? Math.round(master.gain.value * 100) / 100 : 0,
        wind: targets.wind,
        rain: targets.rain,
        snow: targets.snow,
        hush: targets.hush,
        enabled,
      }
    },
  }
}
