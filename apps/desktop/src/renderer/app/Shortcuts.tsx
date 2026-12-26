// 键盘快捷键：设置里「键盘快捷键」页和首页右上角 ? 打开的浮层共用同一份列表。
import { useEffect, useRef, type ReactNode } from 'react'

export interface ShortcutItem {
  /** 一个按键组合里的每一颗键帽，例如 ['⌘', ',']。 */
  keys: string[]
  text: string
}

export interface ShortcutGroup {
  title: string
  items: ShortcutItem[]
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '院子',
    items: [
      { keys: ['←', '→'], text: '左右转动视角' },
      { keys: ['滚轮'], text: '拉近或拉远' },
      { keys: ['双击'], text: '靠近苔苔，或回到院子' },
      { keys: ['Home'], text: '回到院子' },
      { keys: ['Esc'], text: '回到院子，或关闭当前面板' },
      { keys: ['H'], text: '收起或显示界面' },
    ],
  },
  {
    title: '屋内漫游',
    items: [
      { keys: ['W A S D'], text: '在小屋里开启「自由探索」后，移动宠物' },
      { keys: ['拖动'], text: '转动跟随视角' },
      { keys: ['Esc'], text: '结束漫游；再按一次回到屋外' },
    ],
  },
  {
    title: '苔苔',
    items: [
      { keys: ['Enter'], text: '摸摸苔苔' },
      { keys: ['空格'], text: '让它跳一下，说说此刻' },
    ],
  },
  {
    title: '面板',
    items: [
      { keys: [','], text: '打开设置' },
      { keys: ['/'], text: '在设置里搜索' },
      { keys: ['?'], text: '显示或收起这份快捷键' },
    ],
  },
]

/** 一组一组的快捷键表：左边是键帽，右边是说明。 */
export function ShortcutList(): ReactNode {
  return (
    <div className="shortcut-list">
      {SHORTCUT_GROUPS.map((group) => (
        <section key={group.title} className="shortcut-group" aria-label={group.title}>
          <h3 className="shortcut-heading">{group.title}</h3>
          <dl className="shortcut-rows">
            {group.items.map((item) => (
              <div key={item.text} className="shortcut-row">
                <dt className="shortcut-keys">
                  {item.keys.map((key, index) => (
                    <span key={`${key}-${index}`}>
                      {index > 0 && <span className="shortcut-plus" aria-hidden="true">+</span>}
                      <kbd className="kbd">{key}</kbd>
                    </span>
                  ))}
                </dt>
                <dd className="shortcut-text">{item.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p className="shortcut-note">大多数事情也都可以直接用鼠标或触控板完成。</p>
    </div>
  )
}

export interface ShortcutsCardProps {
  open: boolean
  onClose(): void
}

/** 首页右上角 ? 打开的快捷键浮层：一块小玻璃，不挡院子，按 Esc 或再按 ? 收起。 */
export function ShortcutsCard({ open, onClose }: ShortcutsCardProps): ReactNode {
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true })
  }, [open])

  return (
    <aside id="lobby-shortcuts" className="shortcuts-card" role="dialog" aria-labelledby="lobby-shortcuts-title" aria-hidden={!open} data-open={open} inert={!open}>
      <header className="shortcuts-head">
        <h2 id="lobby-shortcuts-title">键盘快捷键</h2>
        <button ref={closeRef} type="button" className="shortcuts-close" aria-label="收起快捷键" onClick={onClose}>
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </header>
      <div className="shortcuts-scroll" role="region" aria-label="快捷键列表" tabIndex={0}>
        <ShortcutList />
      </div>
    </aside>
  )
}
