// 天气和月相的小图标，全部用内联 SVG 画：任何尺寸下都清晰，颜色跟随旁边的文字。
// 所有形状都是同一种线宽的圆头线条，排成一行时像一套。
import { useId } from 'react'
import type { WeatherKind } from '../../shared/types'

const SUN = '#e8c35a'
const STROKE = 1.7

const num = (value: number): string => String(Math.round(value * 100) / 100)

/** 以 (cx, cy) 为中心的云，宽 16·s、高 10.3·s：两肩圆、顶更高、底是平的。 */
function cloud(cx: number, cy: number, s: number): string {
  const at = (x: number, y: number): string => `${num(cx + x * s)} ${num(cy + y * s)}`
  const r = (radius: number): string => num(radius * s)
  return `M${at(-4.25, 5.16)}A${r(3.75)} ${r(3.75)} 0 0 1 ${at(-4.25, -2.34)}A${r(5)} ${r(5)} 0 0 1 ${at(5.25, -0.34)}A${r(2.75)} ${r(2.75)} 0 0 1 ${at(5.25, 5.16)}Z`
}

/** 围绕 (cx, cy) 的八道光芒，从半径 r1 画到 r2。 */
function rays(cx: number, cy: number, r1: number, r2: number): string {
  let d = ''
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    d += `M${num(cx + cos * r1)} ${num(cy + sin * r1)}L${num(cx + cos * r2)} ${num(cy + sin * r2)}`
  }
  return d
}

/** 开口朝右上的月牙，以 (cx, cy) 为中心，半径 7.5·s。 */
function crescent(cx: number, cy: number, s: number): string {
  const at = (x: number, y: number): string => `${num(cx + x * s)} ${num(cy + y * s)}`
  return `M${at(-1.6, -7.33)}A${num(7.5 * s)} ${num(7.5 * s)} 0 1 0 ${at(7.33, 1.6)}A${num(6.4 * s)} ${num(6.4 * s)} 0 0 1 ${at(-1.6, -7.33)}Z`
}

/** (cx, cy) 处的一朵六角雪花。 */
function flake(cx: number, cy: number, radius: number): string {
  const dx = radius * 0.866
  const dy = radius * 0.5
  return `M${num(cx)} ${num(cy - radius)}V${num(cy + radius)}M${num(cx + dx)} ${num(cy - dy)}L${num(cx - dx)} ${num(cy + dy)}M${num(cx - dx)} ${num(cy - dy)}L${num(cx + dx)} ${num(cy + dy)}`
}

// 云下面有三个位置落雨雪；打雷时保留两侧两个，中间放一道闪电。
const BOLT = 'M13.4 14.9L10.2 19.1H12.1L10.9 22.6L14.3 18H12.3Z'
const RAIN = 'M8.7 16.6L7.4 20.6M12.7 16.6L11.4 20.6M16.7 16.6L15.4 20.6'
const RAIN_THUNDER = 'M8.2 16.6L6.9 20.6M17.2 16.6L15.9 20.6'
const SNOW = `${flake(6.8, 18.6, 1.5)}${flake(12, 18.6, 1.5)}${flake(17.2, 18.6, 1.5)}`
const SNOW_THUNDER = `${flake(6.2, 18.6, 1.5)}${flake(17.8, 18.6, 1.5)}`

/** WMO 代码 95 到 99 是雷暴，图标上会多一道闪电。 */
export function isThunderCode(code: number): boolean {
  return code >= 95 && code <= 99
}

export function WeatherIcon({ kind, night = false, thunder = false, size = 20 }: { kind: WeatherKind; night?: boolean; thunder?: boolean; size?: number }) {
  // 云后面的太阳或月亮按云的轮廓裁掉，这样图标放在任何底色上都成立。
  const clipId = useId().replace(/:/g, '')
  const frame = {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: STROKE,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  } as const

  if (kind === 'sun') {
    if (night) {
      return (
        <svg {...frame}>
          <path d={crescent(12, 12, 1)} />
        </svg>
      )
    }
    return (
      <svg {...frame}>
        <g stroke={SUN}>
          <circle cx={12} cy={12} r={4.2} fill={SUN} fillOpacity={0.2} />
          <path d={rays(12, 12, 7.3, 9.9)} />
        </g>
      </svg>
    )
  }

  if (kind === 'partly') {
    const body = cloud(13.4, 14.4, 0.8)
    return (
      <svg {...frame}>
        <clipPath id={clipId}>
          <path d={`M0 0H24V24H0Z${body}`} clipRule="evenodd" />
        </clipPath>
        <g clipPath={`url(#${clipId})`}>
          {night ? (
            <path d={crescent(9.2, 8.6, 0.6)} />
          ) : (
            <g stroke={SUN}>
              <circle cx={9.3} cy={9.6} r={3} fill={SUN} fillOpacity={0.2} />
              <path d={rays(9.3, 9.6, 4.7, 6.5)} />
            </g>
          )}
        </g>
        <path d={body} />
      </svg>
    )
  }

  if (kind === 'cloud') {
    return (
      <svg {...frame}>
        <path d={cloud(12, 12, 1.05)} />
      </svg>
    )
  }

  if (kind === 'fog') {
    return (
      <svg {...frame}>
        <path d={cloud(12, 8.8, 0.82)} />
        <path d="M4.5 16.4H19.5M7 19.8H17" />
      </svg>
    )
  }

  const stormy = thunder && (kind === 'rain' || kind === 'snow')
  return (
    <svg {...frame}>
      <path d={cloud(12, 8.5, 0.85)} />
      <path d={kind === 'snow' ? (stormy ? SNOW_THUNDER : SNOW) : stormy ? RAIN_THUNDER : RAIN} />
      {stormy && <path d={BOLT} fill="currentColor" stroke="none" />}
    </svg>
  )
}

export function MoonIcon({ phase, size = 16 }: { phase: number; size?: number }) {
  const p = ((phase % 1) + 1) % 1
  const r = 9
  const top = 12 - r
  const bottom = 12 + r
  // 明暗分界线是半个椭圆，宽度随月相变化：上下弦时为 0，新月和满月时等于半径。
  const k = Math.cos(p * 2 * Math.PI)
  // 盈月亮右边，亏月亮左边；分界线朝暗的一侧鼓出去，所以月牙是细的。
  const lit = p > 0.02 && p < 0.98 ? `M12 ${top}A${r} ${r} 0 0 ${p <= 0.5 ? 1 : 0} 12 ${bottom}A${num(Math.abs(k) * r)} ${r} 0 0 ${k > 0 ? 0 : 1} 12 ${top}Z` : null
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <circle cx={12} cy={12} r={r} fill="none" stroke="currentColor" strokeOpacity={0.3} strokeWidth={1.2} />
      {lit && <path d={lit} fill="#f2e4a8" stroke="#b79a48" strokeWidth={1.2} strokeLinejoin="round" />}
    </svg>
  )
}
