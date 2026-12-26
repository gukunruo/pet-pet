// Maps a WMO weather code and wind speed to what the lobby shows.
// Strength follows the code's own Light / Moderate / Heavy wording; precipitation amounts are not
// mixed in, because they use a different scale (see docs/design/mellow-app-m1.md).
import type { Strength, WeatherKind, WindLevel } from '../../shared/types'

interface CodeEntry {
  kind: WeatherKind
  strength: Strength
  label: string
}

const CODES: Record<number, CodeEntry> = {
  0: { kind: 'sun', strength: 'normal', label: '晴' },
  1: { kind: 'sun', strength: 'normal', label: '晴' },
  2: { kind: 'partly', strength: 'normal', label: '多云' },
  3: { kind: 'cloud', strength: 'normal', label: '阴' },
  45: { kind: 'fog', strength: 'normal', label: '雾' },
  48: { kind: 'fog', strength: 'normal', label: '雾凇' },
  51: { kind: 'rain', strength: 'light', label: '毛毛雨' },
  53: { kind: 'rain', strength: 'normal', label: '毛毛雨' },
  55: { kind: 'rain', strength: 'strong', label: '毛毛雨' },
  56: { kind: 'rain', strength: 'light', label: '冻毛毛雨' },
  57: { kind: 'rain', strength: 'strong', label: '冻毛毛雨' },
  61: { kind: 'rain', strength: 'light', label: '小雨' },
  63: { kind: 'rain', strength: 'normal', label: '中雨' },
  65: { kind: 'rain', strength: 'strong', label: '大雨' },
  66: { kind: 'rain', strength: 'light', label: '冻雨' },
  67: { kind: 'rain', strength: 'strong', label: '冻雨' },
  71: { kind: 'snow', strength: 'light', label: '小雪' },
  73: { kind: 'snow', strength: 'normal', label: '中雪' },
  75: { kind: 'snow', strength: 'strong', label: '大雪' },
  77: { kind: 'snow', strength: 'light', label: '米雪' },
  80: { kind: 'rain', strength: 'light', label: '阵雨' },
  81: { kind: 'rain', strength: 'normal', label: '阵雨' },
  82: { kind: 'rain', strength: 'strong', label: '强阵雨' },
  85: { kind: 'snow', strength: 'light', label: '阵雪' },
  86: { kind: 'snow', strength: 'strong', label: '强阵雪' },
  95: { kind: 'rain', strength: 'strong', label: '雷阵雨' },
  96: { kind: 'rain', strength: 'strong', label: '雷阵雨伴冰雹' },
  97: { kind: 'rain', strength: 'strong', label: '强雷阵雨' },
  99: { kind: 'rain', strength: 'strong', label: '强雷阵雨伴冰雹' },
}

export interface WeatherVisual {
  kind: WeatherKind
  strength: Strength
  wind: WindLevel
  /** Words for the weather area. */
  label: string
}

/** Beaufort 0-2 is calm, 3-4 a breeze, 5 and above is strong, on the 10 m wind speed the service reports. */
export function windLevel(kmh: number): WindLevel {
  if (kmh < 12) return 'calm'
  if (kmh < 29) return 'breeze'
  return 'windy'
}

/** Returns null for a code the table does not know; the caller then shows the weather as unavailable. */
export function mapWeather(code: number, windKmh: number, amounts?: { rainMm: number | null; snowfallCm: number | null }): WeatherVisual | null {
  const entry = CODES[code]
  if (!entry) return null
  const wind = windLevel(windKmh)
  const rain = amounts?.rainMm ?? 0
  // Snow is reported in centimetres of depth; 10 mm of snow is about 7 mm of water.
  const snowWater = (amounts?.snowfallCm ?? 0) * (10 / 7)
  if (rain > 0 && snowWater > 0) {
    // The code reports only one of the two; the amounts show when both are falling.
    return { kind: rain >= snowWater ? 'rain' : 'snow', strength: entry.strength, wind, label: '雨夹雪' }
  }
  return { kind: entry.kind, strength: entry.strength, wind, label: entry.label }
}
