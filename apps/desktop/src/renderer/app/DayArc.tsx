// A small arc of today's daylight: where the sun is between sunrise and sunset, in words and one dot.
interface Props {
  /** Minutes from local midnight, or null when the sun does not rise or set. */
  sunrise: number | null
  sunset: number | null
  /** 0..1 between sunrise and sunset, or null while the sun is below the horizon. */
  progress: number | null
  /** True when the sun stays up all day, false when it stays down, null on an ordinary day. */
  polar: boolean | null
  minutesToSunset: number | null
}

const WIDTH = 120
const HEIGHT = 26
const LEFT = 5
const RIGHT = WIDTH - 5
const BASE = 20
const PEAK = 5

const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

export function DayArc({ sunrise, sunset, progress, polar, minutesToSunset }: Props) {
  if (sunrise === null && sunset === null) {
    if (polar === null) return null
    return <span className="day-arc">{polar ? '极昼' : '极夜'}</span>
  }
  // Near the polar circles one of the two falls just after midnight. There is no arc to draw, only the times to tell.
  if (sunrise === null && sunset !== null) return <span className="day-arc">{`日落 ${hhmm(sunset)} · 日出在次日凌晨`}</span>
  if (sunset === null && sunrise !== null) return <span className="day-arc">{`日出 ${hhmm(sunrise)} · 日落在次日凌晨`}</span>
  if (sunrise === null || sunset === null) return null
  if (sunset <= sunrise) return <span className="day-arc">{`日落 ${hhmm(sunset)} · 日出 ${hhmm(sunrise)}`}</span>
  // A quadratic curve whose middle is PEAK; the dot sits on it at the sun's progress.
  const t = progress ?? 0
  const x = LEFT + (RIGHT - LEFT) * t
  const y = (1 - t) * (1 - t) * BASE + 2 * (1 - t) * t * (2 * PEAK - BASE) + t * t * BASE
  const soon = minutesToSunset !== null && minutesToSunset <= 60
  return (
    <span className="day-arc">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} aria-hidden="true">
        <path d={`M${LEFT} ${BASE} Q${WIDTH / 2} ${2 * PEAK - BASE} ${RIGHT} ${BASE}`} className="day-arc-line" />
        {progress !== null && <circle cx={x} cy={y} r={3.2} className="day-arc-sun" />}
      </svg>
      <span>
        日出 {hhmm(sunrise)} · 日落 {hhmm(sunset)}
        {soon ? ` · 还有 ${minutesToSunset} 分钟日落` : ''}
      </span>
    </span>
  )
}
