// 此刻的明信片：把刚拍到的一帧院子排成卡片，题字可以改写或换一句，保存成 PNG。
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { POSTCARD_FILE_PREFIX } from '../../shared/brand'
import { getApi } from './bridge'
import { IconChevron } from './icons'
import { DEFAULT_POSTCARD_OPTIONS, POSTCARD_FONTS, POSTCARD_TEMPLATES, drawPostcard, type PostcardContent, type PostcardFont, type PostcardTemplate } from './postcard'
import '../styles/postcard.css'

export interface PostcardDialogProps {
  /** 打开弹窗时拍下的那一帧（PNG data URL）。 */
  photo: string
  /** 此刻成立的几句题字。 */
  captions: string[]
  /** 地点与天气、节气、时刻。 */
  meta: string[]
  /** 「2026.12.18」 */
  date: string
  onClose(): void
}

type Status = { tone: 'ok' | 'warn'; text: string } | null
type ExportKind = 'save' | 'copy' | 'drag'

const EXPORT_FAILURES: Record<ExportKind, string> = {
  save: '没有保存成功，请再试一次。',
  copy: '没有复制成功，请再试一次。',
  drag: '这里没法把图片直接拖出去，可以点「复制图片」或「保存明信片」。',
}

export function PostcardDialog({ photo, captions, meta, date, onClose }: PostcardDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const exportLock = useRef(false)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [photoFailed, setPhotoFailed] = useState(false)
  const [caption, setCaption] = useState(captions[0] ?? '')
  const [index, setIndex] = useState(0)
  const [preview, setPreview] = useState<string | null>(null)
  const [status, setStatus] = useState<Status>(null)
  const [exporting, setExporting] = useState<ExportKind | null>(null)
  const [template, setTemplate] = useState<PostcardTemplate>(DEFAULT_POSTCARD_OPTIONS.template)
  const [font, setFont] = useState<PostcardFont>(DEFAULT_POSTCARD_OPTIONS.font)
  const [seal, setSeal] = useState(DEFAULT_POSTCARD_OPTIONS.seal)
  const titleId = useId()
  const fileName = `${POSTCARD_FILE_PREFIX}-${date.replace(/\./g, '-')}.png`
  const exportUnavailable = exporting !== null || preview === null || !caption.trim()
  const pendingText = exporting === 'save' ? '正在保存明信片…' : exporting === 'copy' ? '正在复制图片…' : ''
  const statusText = pendingText || status?.text || (preview !== null && !caption.trim() ? '写一句题字后就可以导出。' : '')

  // 画到画布上，再取成预览图。scale = 1 够预览用；保存时用 2 倍。
  const paint = useCallback(
    (text: string, scale: number): string | null => {
      if (!image) return null
      canvasRef.current ??= document.createElement('canvas')
      const content: PostcardContent = { photo: image, caption: text, meta, date, options: { template, font, seal } }
      drawPostcard(canvasRef.current, content, scale)
      return canvasRef.current.toDataURL('image/png')
    },
    [image, meta, date, template, font, seal],
  )

  // 进入页面就切到模态：焦点关在弹窗里，Esc 和点遮罩都能关。
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    const onCloseEvent = (): void => onClose()
    dialog.addEventListener('close', onCloseEvent)
    return () => {
      dialog.removeEventListener('close', onCloseEvent)
      if (dialog.open) dialog.close()
    }
    // 只在挂载 / 卸载时跑：onClose 由父组件每次渲染新建，不影响开关。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const nextImage = new Image()
    nextImage.onload = () => setImage(nextImage)
    nextImage.onerror = () => setPhotoFailed(true)
    nextImage.src = photo
    return () => {
      nextImage.onload = null
      nextImage.onerror = null
    }
  }, [photo])

  // 照片就绪时按当前版式和题字绘制，不用载入照片那一刻的旧编辑状态。
  useEffect(() => {
    setPreview(paint(caption, 1))
  }, [caption, paint])

  const nextCaption = (): void => {
    if (captions.length === 0) return
    const next = (index + 1) % captions.length
    setIndex(next)
    setCaption(captions[next])
    setStatus(null)
  }

  const pickTemplate = (value: PostcardTemplate): void => {
    setTemplate(value)
    setStatus(null)
  }

  const pickFont = (value: PostcardFont): void => {
    setFont(value)
    setStatus(null)
  }

  // 三个导出入口共用一把锁，同一轮点击或连续按键也只提交一次。
  const exportCard = async (kind: ExportKind): Promise<void> => {
    if (exportUnavailable || exportLock.current) return
    exportLock.current = true
    setExporting(kind)
    setStatus(null)
    try {
      // 预览可随窗口缩放，成片始终用 2 倍分辨率。
      const full = paint(caption.trim(), 2)
      if (!full) throw new Error('没有可导出的图片')
      const api = getApi()
      if (kind === 'drag') {
        if (!(await api.dragPostcard(full, fileName))) {
          setStatus({ tone: 'warn', text: EXPORT_FAILURES.drag })
        }
      } else if (kind === 'copy') {
        const result = await api.copyPostcard(full)
        setStatus(result.ok ? { tone: 'ok', text: '已复制，可以直接粘贴出去。' } : { tone: 'warn', text: result.error ?? EXPORT_FAILURES.copy })
      } else {
        const result = await api.savePostcard(full, fileName)
        if (result.ok) setStatus({ tone: 'ok', text: '已保存。' })
        else if (!result.canceled) setStatus({ tone: 'warn', text: result.error ?? EXPORT_FAILURES.save })
      }
    } catch {
      setStatus({ tone: 'warn', text: EXPORT_FAILURES[kind] })
    } finally {
      exportLock.current = false
      setExporting(null)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="postcard-dialog"
      aria-labelledby={titleId}
      onMouseDown={(event) => {
        // 点在遮罩上（dialog 自己，不在里面的卡片上）就关。
        if (event.target === dialogRef.current) dialogRef.current?.close()
      }}
    >
      <header className="postcard-head">
        <button type="button" className="postcard-back" onClick={() => dialogRef.current?.close()}>
          <IconChevron size={17} back />
          明信片与导览
        </button>
        <h2 id={titleId}>此刻的明信片</h2>
      </header>
      <div className="postcard-body">
        <div className="postcard-preview" data-ready={preview !== null}>
          {preview === null ? (
            <span role="status">{photoFailed ? '没能冲洗这张照片，请返回再生成一次。' : '正在冲洗…'}</span>
          ) : (
            <img
              className="postcard-photo"
              src={preview}
              alt="明信片预览"
              draggable={!exportUnavailable}
              onDragStart={(event) => {
                event.preventDefault()
                void exportCard('drag')
              }}
            />
          )}
        </div>
        <div className="postcard-controls">
          <div className="postcard-options">
            <div className="postcard-opt-row" role="radiogroup" aria-label="明信片版式">
              <span className="postcard-opt-label">版式</span>
              <div className="postcard-opts">
                {POSTCARD_TEMPLATES.map((item) => (
                  <button key={item.id} type="button" className="postcard-opt" role="radio" aria-checked={template === item.id} data-template={item.id} onClick={() => pickTemplate(item.id)}>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="postcard-opt-row">
              <span className="postcard-opt-label" id="postcard-font-label">
                题字
              </span>
              <div className="postcard-opts" role="radiogroup" aria-labelledby="postcard-font-label">
                {POSTCARD_FONTS.map((item) => (
                  <button key={item.id} type="button" className="postcard-opt" role="radio" aria-checked={font === item.id} data-font={item.id} onClick={() => pickFont(item.id)}>
                    {item.label}
                  </button>
                ))}
                <span className="postcard-opt-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="postcard-opt"
                  aria-pressed={seal}
                  data-seal-toggle
                  title="在明信片角落钤一枚「慢」字印章"
                  onClick={() => {
                    setSeal((value) => !value)
                    setStatus(null)
                  }}
                >
                  钤印
                </button>
              </div>
            </div>
            <p className="postcard-hint">可复制或保存图片；桌面版也可把预览拖到文件夹。</p>
          </div>
          <div className="postcard-caption">
            <div className="postcard-caption-head">
              <label htmlFor="postcard-caption-input">写一句</label>
              <button type="button" className="postcard-swap" onClick={nextCaption}>
                换一句
              </button>
            </div>
            <input
              id="postcard-caption-input"
              className="postcard-input"
              value={caption}
              maxLength={44}
              spellCheck={false}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                event.preventDefault()
                if (!event.repeat) void exportCard('save')
              }}
              onChange={(event) => {
                setCaption(event.target.value)
                setStatus(null)
              }}
            />
          </div>
        </div>
      </div>
      <footer className="postcard-foot">
        <p className="postcard-status" role="status" data-tone={status?.tone}>
          {statusText}
        </p>
        <div className="postcard-foot-actions">
          <button type="button" className="postcard-copy" onClick={() => void exportCard('copy')} aria-disabled={exportUnavailable}>
            复制图片
          </button>
          <button type="button" className="postcard-save" onClick={() => void exportCard('save')} aria-disabled={exportUnavailable}>
            保存明信片
          </button>
        </div>
      </footer>
    </dialog>
  )
}
