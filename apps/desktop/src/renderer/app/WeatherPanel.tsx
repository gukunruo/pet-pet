// 天气块后面的详情：未来一天的气温、今天的日月，以及数据从哪来。
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { HourlyForecast, WeatherSnapshot } from '../../shared/types'
import { localParts } from '../scene/astronomy'
import { DayArc } from './DayArc'
import { moonPhaseName } from './describe'
import type { Environment } from './useEnvironment'
import { MoonIcon } from './WeatherIcon'
import '../styles/weather-panel.css'

export interface WeatherPanelProps {
  open: boolean
  refreshing: boolean
  onClose(restoreFocus?: boolean): void
  environment: Environment
  onChangePlace?: () => void
  onRefresh(): void
}

const HOURS = 24
/** 标出时刻和气温的点：现在、之后每四小时，最后是终点。 */
const LABELLED = [0, 4, 8, 12, 16, 20, 23]
/** 降水概率达到这个值的时段，下面垫一条浅蓝。 */
const RAIN_CHANCE = 30
/** 一天里气温相差不到这么多度时，y 轴也按它来画：1° 的起伏不会占满整张图，像悬崖。 */
const MIN_SPAN = 6

// 折线画在一个固定比例的框里，宽度等于 320 面板的内容宽；窄面板里整体等比缩小一点，字和线仍然成比例。
const W = 284
const H = 120
const SIDE = 14
const TOP = 30
const BOTTOM = 74
const STRIP_TOP = 82
const STRIP_HEIGHT = 6
const HOUR_BASELINE = 103

const pad = (value: number): string => String(value).padStart(2, '0')
const clock = (minutes: number): string => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
const num = (value: number): string => String(Math.round(value * 10) / 10)
/** "2026-12-14T14:00" 读作 "14时"：足够短，并排的七个不会碰到。 */
const hourOf = (time: string): string => {
  const hour = /T(\d{2}):/.exec(time)?.[1]
  return hour ? `${hour}时` : time
}
const likelyRain = (hour: HourlyForecast): boolean => hour.precipitationProbability !== null && hour.precipitationProbability >= RAIN_CHANCE

function HourlyChart({ hourly }: { hourly: HourlyForecast[] }) {
  const hours = hourly.slice(0, HOURS)
  const temperatures = hours.map((hour) => hour.temperature)
  const low = Math.min(...temperatures)
  const high = Math.max(...temperatures)
  const step = hours.length > 1 ? (W - SIDE * 2) / (hours.length - 1) : 0
  const x = (index: number): number => SIDE + step * index
  // 上下补够 MIN_SPAN 再画；本来就有这么大起伏时什么也不补。
  const slack = Math.max(0, MIN_SPAN - (high - low)) / 2
  const y = (temperature: number): number => BOTTOM - ((temperature - (low - slack)) / (high - low + slack * 2)) * (BOTTOM - TOP)
  const labelled = LABELLED.filter((index) => index < hours.length)
  const end = hours.length - 1
  // 终点的时刻和气温贴着右边写；第一格属于「现在」，气温不重复（天气块里正写着）。
  const textX = (index: number): number => (index === end ? W : x(index))
  const anchor = (index: number): 'middle' | 'end' => (index === end ? 'end' : 'middle')
  // 第一个日期变了的时刻，就是跨过零点的那一格。
  const tomorrow = hours.findIndex((hour) => hour.time.slice(0, 10) !== hours[0].time.slice(0, 10))
  // 相邻的降水时段共用一条浅蓝，两端各多出半小时。
  const strips: { from: number; to: number }[] = []
  hours.forEach((hour, index) => {
    if (!likelyRain(hour)) return
    const last = strips[strips.length - 1]
    if (last && last.to === index - 1) last.to = index
    else strips.push({ from: index, to: index })
  })
  const reading = (index: number): string => `${index === 0 ? '现在' : hourOf(hours[index].time)} ${Math.round(hours[index].temperature)}°`
  const rain = strips.map((strip) => `${hourOf(hours[strip.from].time)} 到 ${hourOf(hours[strip.to].time)}`).join('、')
  const summary = `未来 ${hours.length} 小时气温：${labelled.map(reading).join('，')}${rain ? `；降水可能：${rain}` : ''}`
  return (
    <svg className="wp-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
      {strips.map((strip) => {
        const from = Math.max(0, x(strip.from) - step / 2)
        const to = Math.min(W, x(strip.to) + step / 2)
        return <rect key={strip.from} className="wp-chart-rain" x={num(from)} y={STRIP_TOP} width={num(Math.max(to - from, STRIP_HEIGHT))} height={STRIP_HEIGHT} rx={STRIP_HEIGHT / 2} />
      })}
      {/* 图例就在图上：浅蓝是什么，不用跑到面板底下去找。 */}
      {strips.length > 0 && (
        <g className="wp-chart-legend">
          <rect className="wp-chart-rain" x={0} y={3} width={12} height={4} rx={2} />
          <text x={17} y={9.5}>
            降水可能
          </text>
        </g>
      )}
      <line className="wp-chart-now" x1={SIDE} x2={SIDE} y1={TOP - 6} y2={STRIP_TOP - 3} />
      <polyline className="wp-chart-line" points={hours.map((hour, index) => `${num(x(index))} ${num(y(hour.temperature))}`).join(' ')} />
      {labelled.map((index) => (
        <g key={index}>
          <circle className="wp-chart-dot" cx={num(x(index))} cy={num(y(hours[index].temperature))} r={index === 0 ? 2.8 : 2.1} />
          {index > 0 && (
            <text className="wp-chart-temp" x={num(textX(index))} y={num(y(hours[index].temperature) - 8)} textAnchor={anchor(index)}>
              {Math.round(hours[index].temperature)}°
            </text>
          )}
          <text className={index === 0 ? 'wp-chart-hour is-now' : 'wp-chart-hour'} x={num(textX(index))} y={HOUR_BASELINE} textAnchor={anchor(index)}>
            {index === 0 ? '现在' : hourOf(hours[index].time)}
          </text>
        </g>
      ))}
      {/* 跨过零点的那一格在时刻下面标一句「明天」；这一格自己没有时刻时，它就落在前后两个时刻的正中间。 */}
      {tomorrow > 0 && (
        <text className="wp-chart-day" x={num(textX(tomorrow))} y={HOUR_BASELINE + 12} textAnchor={anchor(tomorrow)}>
          明天
        </text>
      )}
    </svg>
  )
}

/** 数据是这座城市当地哪一刻的："18:30"；不是今天的话带上日期。 */
function dataClock(snapshot: WeatherSnapshot | null): string {
  if (!snapshot) return ''
  const reported = snapshot.observedAt ? new Date(snapshot.observedAt) : null
  const instant = reported && Number.isFinite(reported.getTime()) ? reported : new Date(snapshot.fetchedAt)
  const zone = snapshot.place.timezone
  const parts = localParts(instant, zone)
  const today = localParts(new Date(), zone)
  const time = clock(parts.hour * 60 + parts.minute)
  return parts.year === today.year && parts.month === today.month && parts.day === today.day ? time : `${parts.month} 月 ${parts.day} 日 ${time}`
}

export function WeatherPanel({ open, refreshing, onClose, environment, onRefresh, onChangePlace }: WeatherPanelProps) {
  const panel = useRef<HTMLDivElement>(null)
  // 监听器会活过多次渲染，所以读最新的回调，而不是每次渲染都重新挂一遍。
  const close = useRef(onClose)
  close.current = onClose
  const [fading, setFading] = useState(false)

  // 内容比面板高、而且还没滚到底时，底边渐隐：被截到的那一行是淡出去的，不是在句子中间断掉。
  const measure = (): void => {
    const node = panel.current
    setFading(node !== null && node.scrollHeight > node.clientHeight + 1 && node.scrollTop + node.clientHeight < node.scrollHeight - 1)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Element) || panel.current?.contains(target)) return
      // 天气块自己负责开关面板；在这里关掉只会让它的点击又把面板打开。
      if (target.closest('[data-weather-trigger]')) return
      close.current()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      // 盖在面板上面的对话框自己处理 Esc。
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      event.preventDefault()
      close.current(true)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    // 面板的高度跟着窗口走，窗口变了要重新量。
    window.addEventListener('resize', measure)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', measure)
    }
  }, [open])

  useLayoutEffect(measure)
  useLayoutEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true })
  }, [open])

  if (!open) return null
  const { status, snapshot } = environment
  const loading = status === 'loading' || status === 'none'
  const busy = loading || refreshing
  const hourly = snapshot?.hourly ?? []
  const nowDetails = [environment.details.apparent, environment.details.humidity, environment.details.wind].filter(Boolean).join(' · ')

  return (
    <div className={fading ? 'weather-panel is-fading' : 'weather-panel'} id="weather-panel" role="dialog" aria-label="天气与天象详情" tabIndex={0} ref={panel} onScroll={measure}>
      {loading && <p className="wp-state" role="status">正在获取天气…</p>}
      {status === 'error' && (
        <p className="wp-state">{environment.notice ?? '这次的天气数据读不出来'}</p>
      )}
      {(status === 'ready' || status === 'stale') && (
        <>
          {status === 'stale' && <p className="wp-notice">数据来自 {dataClock(snapshot)} · 非最新</p>}
          {(nowDetails || environment.updated) && (
            <section>
              <h3>此刻</h3>
              {nowDetails && <p className="wp-now">{nowDetails}</p>}
              {environment.updated && <p className="wp-updated">{environment.updated}</p>}
            </section>
          )}
          {hourly.length > 0 && (
            <section>
              <h3>未来 {Math.min(hourly.length, HOURS)} 小时</h3>
              <HourlyChart hourly={hourly} />
            </section>
          )}
          <section>
            <h3>天象</h3>
            <div className="wp-arc">
              <DayArc sunrise={environment.sunrise} sunset={environment.sunset} progress={environment.sunProgress} polar={environment.polar} minutesToSunset={environment.minutesToSunset} />
            </div>
            <dl className="wp-sky">
              <div>
                <dt>月相</dt>
                <dd>
                  <MoonIcon phase={environment.moon.phase} size={16} />
                  {moonPhaseName(environment.moon.phase)}
                </dd>
              </div>
            </dl>
          </section>
          <section className="wp-notes">
            <h3>数据说明</h3>
            <p>天气数据来自 Open-Meteo，每 15 分钟更新</p>
            <p>日出日落按经纬度计算；画面里的太阳是示意，不是真实方位</p>
          </section>
        </>
      )}
      <div className="wp-actions">
        {onChangePlace && (
          <button type="button" onClick={onChangePlace}>
            不是这里？
          </button>
        )}
        {/* 请求完成时复用同一个按钮，让键盘焦点留在原位。 */}
        <button
          type="button"
          aria-disabled={busy}
          onClick={() => {
            if (!busy) onRefresh()
          }}
        >
          {refreshing ? '刷新中…' : status === 'error' ? '重试' : '刷新'}
        </button>
      </div>
    </div>
  )
}
