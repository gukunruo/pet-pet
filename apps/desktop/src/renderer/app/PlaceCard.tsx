// 问城市的那张卡片。先给出一个提议和能核对的事实，用户点头才保存。
import { useEffect, useId, useRef, useState } from 'react'
import { locateErrorMessage } from '../../shared/open-meteo'
import type { CityCandidate, Place, Settings } from '../../shared/types'
import { localParts, sampleSky } from '../scene/astronomy'
import { mapWeather } from '../scene/weather'
import { getApi } from './bridge'
import { CityPicker } from './CityPicker'
import '../styles/place-card.css'

export interface PlaceCardProps {
  /** The saved city, or null. The card only shows while there is none. */
  place: Place | null
  /** Called after a city was chosen or located and saved, with the new settings. */
  onPlace(settings: Settings): void
  /** Called when the user dismisses the card for this session. */
  onDismiss(): void
}

type Step = 'ask' | 'locating' | 'proposal' | 'failed'

/** 用户拿来核对提议的事实：除了天气，都是本机算出来的。 */
interface Facts {
  /** 候选城市现在的当地时间，HH:mm。 */
  time: string
  /** 候选城市当地今天的日落，HH:mm；今天没有日落时为 null。 */
  sunset: string | null
  /** 候选城市的钟比这台电脑快（正）或慢（负）多少分钟；两边走得一样时为 null。 */
  ahead: number | null
}

type WeatherFact = { status: 'loading' } | { status: 'ready'; text: string } | { status: 'failed' }

const pad = (value: number): string => String(value).padStart(2, '0')
const hhmm = (minutes: number): string => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
/** 「1 小时」「2 小时 30 分」。 */
const gapText = (minutes: number): string => [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60].map((part, index) => (part > 0 ? `${part} ${index === 0 ? '小时' : '分'}` : '')).filter(Boolean).join(' ')

/**
 * 候选城市的事实。保存之前这里就要用到时区，所以时区读不出来的候选城市是应用用不了的：
 * 抛出的错误会让卡片走到失败状态，而不是让用户点「就是这里」之后什么也没发生。
 */
function factsFor(candidate: Place): Facts {
  const now = new Date()
  // 两座钟读的是同一瞬间：候选城市的墙上的时间和这台电脑的，相减就是钟差。
  const there = localParts(now, candidate.timezone)
  const here = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate(), hour: now.getHours(), minute: now.getMinutes() }
  const wall = (parts: typeof there): number => Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
  const ahead = Math.round((wall(there) - wall(here)) / 60_000)
  const sunsetMinutes = sampleSky(now, candidate).sunsetMinutes
  return {
    time: hhmm(there.hour * 60 + there.minute),
    sunset: sunsetMinutes === null ? null : hhmm(sunsetMinutes),
    ahead: ahead === 0 ? null : ahead,
  }
}

export function PlaceCard({ place, onPlace, onDismiss }: PlaceCardProps) {
  const [step, setStep] = useState<Step>('ask')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [candidate, setCandidate] = useState<Place | null>(null)
  const [facts, setFacts] = useState<Facts | null>(null)
  const [weather, setWeather] = useState<WeatherFact>({ status: 'loading' })
  const [reason, setReason] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const titleId = useId()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const wasPickerOpen = useRef(false)
  // 卡片收起之后才回来的定位结果不算数。
  const attempt = useRef(0)
  useEffect(
    () => () => {
      attempt.current += 1
    },
    [],
  )

  // 候选城市的天气只用来给用户核对：不写设置，不进缓存。渲染进程不联网，这一步由主进程代取。
  useEffect(() => {
    if (!candidate) return
    let cancelled = false
    setWeather({ status: 'loading' })
    void getApi()
      .previewWeather(candidate)
      .then((snapshot) => {
        if (cancelled) return
        const visual = mapWeather(snapshot.code, snapshot.windSpeed, { rainMm: snapshot.rainMm, snowfallCm: snapshot.snowfallCm })
        setWeather(visual ? { status: 'ready', text: `现在 ${visual.label} ${Math.round(snapshot.temperature)}°` } : { status: 'failed' })
      })
      .catch(() => {
        if (!cancelled) setWeather({ status: 'failed' })
      })
    return () => {
      cancelled = true
    }
  }, [candidate])

  // 搜索框收起来之后，焦点回到打开它的那个按钮上：按 Esc 清空输入时，输入框自己也跟着没了。
  useEffect(() => {
    if (wasPickerOpen.current && !pickerOpen) toggleRef.current?.focus()
    wasPickerOpen.current = pickerOpen
  }, [pickerOpen])

  if (place) return null

  const locate = async (): Promise<void> => {
    const id = ++attempt.current
    setStep('locating')
    setSaveError(null)
    try {
      const found = await getApi().locateCandidate()
      if (attempt.current !== id) return
      const checked = factsFor(found)
      setCandidate(found)
      setFacts(checked)
      // 换一个状态就是换一套选择：之前展开的搜索框收起来，焦点回到新状态的主按钮上。
      setPickerOpen(false)
      setStep('proposal')
    } catch (error) {
      if (attempt.current !== id) return
      setReason(locateErrorMessage(error))
      setPickerOpen(false)
      setStep('failed')
    }
  }

  const save = async (next: Place): Promise<void> => {
    if (saving) return
    setSaving(true)
    setSaveError(null)
    try {
      const saved = await getApi().updateSettings({ place: next })
      // Settings that come back without the city mean it was not saved; the card stays for another try.
      if (saved.place?.name !== next.name) setSaveError('城市没有保存成功，请再试一次。')
      else onPlace(saved)
    } catch {
      setSaveError('城市没有保存成功，请再试一次。')
    } finally {
      setSaving(false)
    }
  }

  const choose = (found: CityCandidate): void => {
    void save({ ...found, source: 'manual' })
  }

  const asking = step === 'ask' || step === 'locating'
  const proposal = step === 'proposal' && candidate !== null && facts !== null
  const mismatch = facts !== null && facts.ahead !== null
  const weatherText = weather.status === 'ready' ? weather.text : weather.status === 'failed' ? '天气暂时取不到' : '正在核对天气…'
  return (
    <section className="place-card" aria-labelledby={titleId}>
      {asking && (
        <>
          <h2 id={titleId} className="place-card-title">
            想知道你在哪儿
          </h2>
          <p className="place-card-text">这样大厅里的天色、天气和日出日落才是真的。</p>
          <div className="place-card-actions">
            <button type="button" className="place-card-button is-primary" disabled={step === 'locating'} onClick={() => void locate()}>
              {step === 'locating' ? '正在判断…' : '按网络地址找'}
            </button>
            <button type="button" ref={toggleRef} className="place-card-button" aria-expanded={pickerOpen} onClick={() => setPickerOpen((open) => !open)}>
              我自己选
            </button>
            <button type="button" className="place-card-link" onClick={onDismiss}>
              先不用
            </button>
          </div>
          {pickerOpen && <CityPicker autoFocus onChoose={choose} onCleared={() => setPickerOpen(false)} />}
          <p className="place-card-note">只到城市级别，不申请定位权限。请求只会发给 ipwho.is 和 Open-Meteo。</p>
        </>
      )}

      {proposal && (
        <>
          <h2 id={titleId} className="place-card-title">
            看起来你在 {candidate.name}
          </h2>
          <p className="place-card-fact" role="status">
            {[`当地时间 ${facts.time}`, weatherText, facts.sunset === null ? null : `日落 ${facts.sunset}`]
              .filter((part): part is string => part !== null)
              .map((part, index) => (
                // 每一段都不拆开：折行时「日落」和它的时间不会分到两行。
                <span key={index}>
                  {index > 0 && ' · '}
                  {part}
                </span>
              ))}
          </p>
          {facts.ahead !== null && (
            <p className="place-card-warn">
              {candidate.name}现在是 {facts.time}，比你的电脑{facts.ahead > 0 ? '快' : '慢'} {gapText(facts.ahead)}
            </p>
          )}
          <div className="place-card-actions">
            <button
              type="button"
              autoFocus={!pickerOpen}
              className={mismatch ? 'place-card-button' : 'place-card-button is-primary'}
              disabled={saving}
              onClick={() => void save({ ...candidate, source: 'ip' })}
            >
              就是这里
            </button>
            <button
              type="button"
              ref={toggleRef}
              autoFocus={!pickerOpen && mismatch}
              className={mismatch ? 'place-card-button is-primary' : 'place-card-button'}
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((open) => !open)}
            >
              换一个
            </button>
          </div>
          {pickerOpen && <CityPicker autoFocus onChoose={choose} onCleared={() => setPickerOpen(false)} />}
          {saveError !== null && (
            <p className="place-card-warn" role="alert">
              {saveError}
            </p>
          )}
          <p className="place-card-note">按网络地址粗略判断，可能受网络出口影响。</p>
        </>
      )}

      {step === 'failed' && (
        <>
          <h2 id={titleId} className="place-card-title">
            没能找到你的城市
          </h2>
          <p className="place-card-reason" role="alert">
            {reason}
          </p>
          <div className="place-card-actions">
            <button type="button" className="place-card-button is-primary" onClick={() => void locate()}>
              再试一次
            </button>
            <button type="button" className="place-card-link" onClick={onDismiss}>
              先不用
            </button>
          </div>
          <CityPicker autoFocus onChoose={choose} />
        </>
      )}
    </section>
  )
}
