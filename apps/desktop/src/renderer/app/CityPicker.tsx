// 城市搜索，卡片和设置对话框共用。停下来才去问服务，结果是能直接选的按钮。
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { CityCandidate } from '../../shared/types'
import { getApi } from './bridge'

export interface CityPickerProps {
  onChoose(candidate: CityCandidate): void
  autoFocus?: boolean
  placeholder?: string
  /** Esc 清掉了输入之后调用：定位卡用它把搜索框收起来。 */
  onCleared?(): void
}

/** 少于这么多个字，还算不上一个城市名。 */
const MIN_QUERY = 2
/** 输入停下来多久才发搜索。 */
const QUIET_MS = 300

/** 地区和城市是同一个地方时不写两遍：成都和成都市。 */
const samePlace = (region: string, name: string): boolean => region === name || region === `${name}市` || region.startsWith(name)

export function CityPicker({ onChoose, autoFocus = false, placeholder = '输入城市名，例如 成都', onCleared }: CityPickerProps) {
  const [query, setQuery] = useState('')
  /** 没有东西可显示时为 null：字太少，或者搜索还在路上。 */
  const [results, setResults] = useState<CityCandidate[] | null>(null)
  /** 搜索没有问出结果：服务连不上，或者它自己出了错。 */
  const [failed, setFailed] = useState(false)
  const [searching, setSearching] = useState(false)
  /** 输入法正在组字：这时输入框里的字还不是最终要发出去的那几个。 */
  const [composing, setComposing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const listId = useId()

  // 每次输入都重新计时，停下来 300 毫秒才搜索。上一次的结果同时收起来：留在屏幕上，回车就可能选到已经
  // 和输入对不上的那一条。
  useEffect(() => {
    const text = query.trim()
    if (composing || text.length < MIN_QUERY) {
      setResults(null)
      setFailed(false)
      setSearching(false)
      return
    }
    let cancelled = false
    setResults(null)
    setFailed(false)
    setSearching(true)
    const timer = window.setTimeout(() => {
      void getApi()
        .searchCities(text)
        .then(
          (found) => {
            if (cancelled) return
            // 空的列表是「没有这个城市」；null 是「这次没问成」。两句话不一样。
            setResults(found ?? [])
            setFailed(found === null)
            setSearching(false)
          },
          () => {
            if (cancelled) return
            setResults([])
            setFailed(true)
            setSearching(false)
          },
        )
    }, QUIET_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query, composing])

  const options = results ?? []
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // 输入法选字时的回车和 Esc 属于输入法，不属于这里。
    if (composing || event.nativeEvent.isComposing) return
    const from = event.target as HTMLElement
    if (event.key === 'Escape') {
      // 有东西可清才拦下来清掉。输入框已经空了、列表也没有结果时什么都不拦：Esc 留给外层的对话框去关。
      if (query === '' && options.length === 0) return
      event.preventDefault()
      setQuery('')
      inputRef.current?.focus()
      onCleared?.()
      return
    }
    // 选哪一行只认两件事：点它，或者用方向键走到那一行再回车。在输入框里直接回车什么也不做：
    // 同名的城市有好几行，回车选中的那一行未必是用户想要的。
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    // 方向键在结果里移动；列表里没有东西时，上下键留给输入框自己。
    const buttons = Array.from(listRef.current?.querySelectorAll('button') ?? [])
    if (buttons.length === 0) return
    event.preventDefault()
    const next = buttons.indexOf(from as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1)
    if (next < 0) inputRef.current?.focus()
    else buttons[Math.min(next, buttons.length - 1)].focus()
  }

  const typed = query.trim()
  const status = searching
    ? '正在查找…'
    : !composing && typed.length === 1
      ? '至少输入两个字'
      : results === null
        ? ''
        : failed
          ? '暂时连不上搜索服务，稍后再试。'
          : options.length === 0
            ? '没有找到这个城市，换个写法试试。'
            : `找到 ${options.length} 个城市`
  return (
    <div className="city-picker" onKeyDown={onKeyDown}>
      <input
        ref={inputRef}
        className="city-picker-input"
        type="text"
        value={query}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label="搜索城市"
        aria-controls={options.length > 0 ? listId : undefined}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setQuery(event.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
      />
      {/* 有结果时这句话只给读屏软件听，画面上不占地方。 */}
      <p className={options.length > 0 ? 'city-picker-status is-silent' : 'city-picker-status'} role="status">
        {status}
      </p>
      {options.length > 0 && (
        <ul className="city-picker-results" id={listId} ref={listRef}>
          {options.map((candidate) => (
            <li key={`${candidate.latitude},${candidate.longitude}`}>
              <button type="button" className="city-picker-option" onClick={() => onChoose(candidate)}>
                <span className="city-picker-name">{candidate.name}</span>
                <span className="city-picker-region">
                  {[candidate.admin1, candidate.admin2 && !samePlace(candidate.admin2, candidate.name) ? candidate.admin2 : null, candidate.country].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
