// 底部操作栏与标题用的小图标：统一的 1.6 笔画、圆头圆角，24 的格子。
import type { ReactNode } from 'react'

function Svg({ children, size = 18 }: { children: ReactNode; size?: number }): ReactNode {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

/** 摸摸：一颗被轻轻碰了一下的心。 */
export function IconHeart({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M12 20.2c-1.7-1.5-6.4-4.9-6.4-8.8a4.2 4.2 0 0 1 6.4-3.5 4.2 4.2 0 0 1 6.4 3.5c0 3.9-4.7 7.3-6.4 8.8Z" fill="currentColor" fillOpacity="0.16" />
      <path d="M18.6 3.4v2.4M17.4 4.6h2.4M4.6 15.8v1.8M3.7 16.7h1.8" />
    </Svg>
  )
}

/** 靠近看看：一只安静的眼睛。 */
export function IconEye({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M2.6 12s3.4-6 9.4-6 9.4 6 9.4 6-3.4 6-9.4 6-9.4-6-9.4-6Z" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" fillOpacity="0.18" />
    </Svg>
  )
}

export function IconChat({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M20.8 11.5a7.8 7.8 0 0 1-8.8 7.2 9.2 9.2 0 0 1-3.2-.6l-4.6 1.6 1.1-4A6.5 6.5 0 0 1 3.2 11c0-4 4-7.1 8.8-7.1s8.8 3.1 8.8 7.6Z" />
      <path d="M8 11.4h.01m4 0h.01m4 0h.01" strokeWidth="2" />
    </Svg>
  )
}

/** 资讯订阅：带标题和栏目的小报。 */
export function IconNews({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M5 4.5h12.8a1 1 0 0 1 1 1V17a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 17V5.5a1 1 0 0 1 1-1Zm13.8 3H21V17a2.5 2.5 0 0 1-2.5 2.5h-2.2M7.3 8.5h8.2m-2.8 3.5h2.8m-2.8 3.5h2.8" />
      <rect x="7.3" y="11.8" width="2.7" height="3.8" rx="0.5" />
    </Svg>
  )
}

/** 明信片：一张带邮票的小卡片。 */
export function IconPostcard({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <rect x="3" y="5.5" width="18" height="13" rx="2.4" />
      <path d="M7 10h5.5M7 13.6h3.6" />
      <rect x="15.4" y="8.4" width="2.9" height="3.4" rx="0.6" />
    </Svg>
  )
}

/** 桌宠：一只小家伙待在你桌面角落。 */
export function IconDock({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <rect x="3" y="4.6" width="18" height="14.8" rx="2.6" />
      <path d="M3 15.4h18" />
      <circle cx="16.6" cy="17.7" r="1.2" fill="currentColor" stroke="none" />
      <path d="M8 11.4c0-2 1.6-3.5 3.6-3.5s3.6 1.5 3.6 3.5" />
    </Svg>
  )
}

/** 应用图标设置：相互依偎的双宠。 */
export function IconAppIcon({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M11 17.2c-3.8.8-7.5-1-7.5-4.3V7l3.1 2 3-2v4.1m2.6 2.3a4.1 4.1 0 0 1 8.2 0v.4c0 2.3-1.6 3.6-4.1 3.6s-4.1-1.3-4.1-3.6Z" />
    </Svg>
  )
}

/** 设置：一只细细的齿轮。 */
export function IconGear({ size = 18 }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.1 14.6a1.6 1.6 0 0 0 .32 1.76l.06.06a1.94 1.94 0 1 1-2.74 2.74l-.06-.06a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.97 1.47V21a1.94 1.94 0 1 1-3.88 0v-.09a1.6 1.6 0 0 0-1.05-1.47 1.6 1.6 0 0 0-1.76.32l-.06.06a1.94 1.94 0 1 1-2.74-2.74l.06-.06a1.6 1.6 0 0 0 .32-1.76 1.6 1.6 0 0 0-1.47-.97H3a1.94 1.94 0 1 1 0-3.88h.09a1.6 1.6 0 0 0 1.47-1.05 1.6 1.6 0 0 0-.32-1.76l-.06-.06a1.94 1.94 0 1 1 2.74-2.74l.06.06a1.6 1.6 0 0 0 1.76.32h.08a1.6 1.6 0 0 0 .97-1.47V3a1.94 1.94 0 1 1 3.88 0v.09a1.6 1.6 0 0 0 .97 1.47 1.6 1.6 0 0 0 1.76-.32l.06-.06a1.94 1.94 0 1 1 2.74 2.74l-.06.06a1.6 1.6 0 0 0-.32 1.76v.08a1.6 1.6 0 0 0 1.47.97H21a1.94 1.94 0 1 1 0 3.88h-.09a1.6 1.6 0 0 0-1.47.97Z" />
    </Svg>
  )
}

/** 设置：三根滑杆，比齿轮安静。 */
export function IconSliders({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
      <circle cx="15" cy="7" r="1.8" />
      <circle cx="9" cy="12" r="1.8" />
      <circle cx="17" cy="17" r="1.8" />
    </Svg>
  )
}

/** 苔苔的小芽标记。 */
export function IconSprout({ size = 14 }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M12 20v-7" />
      <path d="M12 13.5c-3.6.2-6.2-1.7-6.8-5.2 3.7-.4 6.3 1.4 6.8 5.2ZM12 11.4c.5-3.2 2.7-4.8 6-4.6-.4 3.1-2.6 4.8-6 4.6Z" fill="currentColor" fillOpacity="0.18" />
    </Svg>
  )
}

/** 键盘：一排小键帽，用在「键盘快捷键」按钮上。 */
export function IconKeyboard({ size = 18 }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <rect x="2.6" y="6" width="18.8" height="12" rx="2.4" />
      <path d="M6.2 9.8h.01M9.4 9.8h.01M12.6 9.8h.01M15.8 9.8h.01M19 9.8h.01M7.4 13.2h.01M10.6 13.2h.01M13.8 13.2h.01M17 13.2h.01M9 15.9h6" />
    </Svg>
  )
}

/** 搜索：一只小放大镜。 */
export function IconSearch({ size = 16 }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <circle cx="10.8" cy="10.8" r="5.6" />
      <path d="m15 15 4 4" />
    </Svg>
  )
}

/** 一排小小的斜光，用在「今天的光」旁边。 */
export function IconDaylight({ size = 14 }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="3.6" />
      <path d="M12 3.4v2M12 18.6v2M3.4 12h2M18.6 12h2M5.9 5.9l1.4 1.4M16.7 16.7l1.4 1.4M18.1 5.9l-1.4 1.4M7.3 16.7l-1.4 1.4" />
    </Svg>
  )
}

export function IconPalette({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M12 3.2a8.8 8.8 0 1 0 0 17.6h1.2a2 2 0 0 0 1.4-3.4 1.4 1.4 0 0 1 1-2.4h1.7a3.5 3.5 0 0 0 3.5-3.5c0-4.7-4-8.3-8.8-8.3Z" />
      <path d="M7.2 12h.01m2-4h.01m4.2-.7h.01m3.4 3h.01" strokeWidth="2.5" />
    </Svg>
  )
}

export function IconCloudSun({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M8.2 11.4a4.1 4.1 0 1 1 7.6-2.1M11.7 2.7v1.1M5.9 5l.9.9m10.7-.9-.9.9M3.6 10h1.3" />
      <path d="M8 19.8a3.6 3.6 0 1 1 .7-7.1 4.9 4.9 0 0 1 9.1.8 3.2 3.2 0 1 1 .2 6.3Z" />
    </Svg>
  )
}

export function IconLandscape({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <rect x="3.2" y="4.5" width="17.6" height="15" rx="2.4" />
      <path d="m4 17 5.8-5.8 3.9 4 2.5-2.4 4.2 4.2" />
      <circle cx="15.7" cy="9" r="1.3" />
    </Svg>
  )
}

export function IconSpeaker({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M4 9h3.5l4.7-4v14l-4.7-4H4Zm11.6.3a4 4 0 0 1 0 5.4m2.6-8a7.6 7.6 0 0 1 0 10.6" />
    </Svg>
  )
}

export function IconStop({ size }: { size?: number }): ReactNode {
  return <Svg size={size}><rect x="6" y="6" width="12" height="12" rx="2" /></Svg>
}

export function IconAccessibility({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="7.6" r="1" fill="currentColor" stroke="none" />
      <path d="M7.8 10.5a13 13 0 0 0 8.4 0M12 11.2v2.5m-2.1 3.5 2.1-3.5 2.1 3.5" />
    </Svg>
  )
}

export function IconChevron({ size, back = false }: { size?: number; back?: boolean }): ReactNode {
  return <Svg size={size}><path d={back ? 'm14.5 5.5-6.5 6.5 6.5 6.5' : 'm9.5 5.5 6.5 6.5-6.5 6.5'} /></Svg>
}

export function IconClose({ size }: { size?: number }): ReactNode {
  return <Svg size={size}><path d="m6 6 12 12M18 6 6 18" /></Svg>
}

export function IconTeacup({ size }: { size?: number }): ReactNode {
  return (
    <Svg size={size}>
      <path d="M3 8.5h13v3a6.5 6.5 0 0 1-13 0Zm13 1h2.2a2.3 2.3 0 0 1 0 4.6h-2.5M3 20h16M8 2.8c-1.5 1.4 1.5 2.2 0 3.5m4-3.5c-1.5 1.4 1.5 2.2 0 3.5" />
    </Svg>
  )
}
