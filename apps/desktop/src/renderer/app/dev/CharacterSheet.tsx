// 仅开发用：把角色的每个情绪、每一帧单独摆出来，方便只审画面本身。
//   ?sheet=<season>            spring | summer | autumn | winter
//   &cold=0..1 &snow=0..1      冬天有多冷、积了多厚的雪
//   &weather=rain|snow|...     正在下什么
//   &temp=<°C>                 气温
//   &period=night|dawn|day|dusk
//   &days=<n>                  相伴了多少天（头顶的小芽随它长大）
//   &mood=<mood>               只看一种情绪
//   &frame=<n>                 只看一帧（0 是这个动作停住不动时的样子）
//   &size=<px>                 每格的像素宽，默认 192
//   &face=lookX,lookY,blink    视线和眨眼
import { useEffect, useMemo, useRef } from 'react'
import type { Season } from '../../../shared/types'
import type { CharacterFace, CharacterLook, CharacterMood, CharacterSource } from '../../scene/character'

/** 一行最多摆 8 帧，帧数更多的情绪（待机）会折到下一行。 */
const COLUMNS = 8
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter']

function Cell({ character, look, mood, frame, face, size }: { character: CharacterSource; look: CharacterLook; mood: CharacterMood; frame: number; face: CharacterFace; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    character.setLook(look)
    ctx.clearRect(0, 0, character.width, character.height)
    character.draw(ctx, mood, frame, face)
  }, [character, look, mood, frame, face])
  return <canvas ref={ref} width={character.width} height={character.height} style={{ width: size, height: (size * character.height) / character.width, background: '#d3dccb' }} />
}

export function CharacterSheet({ character }: { character: CharacterSource }) {
  // 地址栏不会变，所以只在挂载时读一次；之后每一格拿到的是同一份 look 和 face。
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const number = (key: string, fallback: number): number => {
    const raw = params.get(key)
    const value = raw === null || raw === '' ? fallback : Number(raw)
    return Number.isFinite(value) ? value : fallback
  }
  const season = params.get('sheet') as Season
  const shown = SEASONS.includes(season) ? season : 'spring'
  const weather = params.get('weather') as CharacterLook['weather']
  const period = params.get('period') as CharacterLook['period']
  const look: CharacterLook = useMemo(
    () => ({
      season: shown,
      cold: number('cold', 1),
      snow: number('snow', 1),
      weather: weather ?? null,
      temperature: params.has('temp') ? number('temp', 0) : null,
      period: period ?? 'day',
      days: number('days', 0),
    }),
    [params],
  )
  const [lookX, lookY, blink] = (params.get('face') ?? '0,0,0').split(',').map(Number)
  const face: CharacterFace = useMemo(() => ({ lookX: lookX || 0, lookY: lookY || 0, blink: blink || 0 }), [params])
  const only = params.get('mood') as CharacterMood | null
  const moods = (only ? [only] : Object.keys(character.animations)) as CharacterMood[]
  const oneFrame = params.has('frame') ? Math.max(0, Math.round(number('frame', 0))) : null
  const size = number('size', 192)
  const label: React.CSSProperties = { font: '12px/1.3 system-ui, sans-serif', color: '#55605a' }
  const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: `repeat(${COLUMNS}, ${size}px)`, gap: 6 }
  const caption = `${look.season} · cold ${look.cold} · snow ${look.snow} · weather ${look.weather ?? '-'} · temp ${look.temperature ?? '-'} · ${look.period} · days ${look.days} · face ${face.lookX},${face.lookY},${face.blink}`
  // 只看一帧时把所有情绪排进同一张表：横着比较「停住不动」的样子。
  if (oneFrame !== null) {
    return (
      <div style={{ padding: 10, background: '#e9eeea', width: 'max-content' }}>
        <div style={{ ...label, marginBottom: 4 }}>{`${caption} · frame ${oneFrame} · ${moods.join(' ')}`}</div>
        <div style={grid}>
          {moods.map((mood) => (
            <Cell key={mood} character={character} look={look} mood={mood} frame={Math.min(oneFrame, character.animations[mood].frames - 1)} face={face} size={size} />
          ))}
        </div>
      </div>
    )
  }
  return (
    <div style={{ padding: 10, background: '#e9eeea', width: 'max-content' }}>
      <div style={{ ...label, marginBottom: 4 }}>{caption}</div>
      {moods.map((mood) => {
        const animation = character.animations[mood]
        return (
          <section key={mood}>
            <div style={{ ...label, fontWeight: 600, margin: '8px 0 3px' }}>{`${mood} · ${animation.frames} 帧 · ${animation.duration} ms`}</div>
            <div style={grid}>
              {Array.from({ length: animation.frames }, (_, frame) => (
                <Cell key={`${mood}-${frame}`} character={character} look={look} mood={mood} frame={frame} face={face} size={size} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
