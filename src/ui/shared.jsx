import React, { createContext, useContext, useEffect, useState, useRef } from 'react'
import {
  RefreshCw,
  ChevronRight,
  ChevronLeft,
  X,
  FileText,
  Upload,
  BookOpen,
  CalendarDays,
  Inbox,
  WandSparkles,
  Folder,
  GraduationCap,
  Bell,
  Settings,
  Plus,
  Search,
  Heart,
  MapPin,
  Gift,
  Clock,
  Send,
  Image,
  Info,
  ExternalLink,
  Check,
  Sparkles,
  Hourglass,
  PenTool,
  Palette,
  Sprout,
  Volleyball,
  ChevronDown,
  Paperclip,
  Download,
  ArrowLeft,
  CalendarCheck,
  EyeOff,
} from 'lucide-react'
import { ext, pdfPreview } from '../files.mjs'
export const icons = {
  RefreshCw,
  ChevronRight,
  ChevronLeft,
  X,
  FileText,
  Upload,
  BookOpen,
  CalendarDays,
  Inbox,
  WandSparkles,
  Folder,
  GraduationCap,
  Bell,
  Settings,
  Plus,
  Search,
  Heart,
  MapPin,
  Gift,
  Clock,
  Send,
  Image,
  Info,
  ExternalLink,
  Check,
  Sparkles,
  Hourglass,
  PenTool,
  Palette,
  Sprout,
  Volleyball,
  ChevronDown,
  Paperclip,
  Download,
  ArrowLeft,
  CalendarCheck,
  EyeOff,
}
export function I({ n, size = 20, ...p }) {
  const C = icons[n] || FileText
  return <C size={size} strokeWidth={1.8} {...p} />
}
export const Context = createContext()
export const useApp = () => useContext(Context)
export const formData = (e) => {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}
export function Button({ icon, children, kind = '', ...p }) {
  return (
    <button type="button" className={'button ' + kind} {...p}>
      {icon && <I n={icon} size={19} />}
      {children}
    </button>
  )
}
export function Field({ label, children, wide, ...p }) {
  return (
    <label className={wide ? 'wide' : ''}>
      {label}
      {children || <input autoComplete="off" {...p} />}
    </label>
  )
}
export function Panel({ title, actions, children, cls = '' }) {
  return (
    <section className={'panel ' + cls}>
      <header>
        <h2>{title}</h2>
        {actions}
      </header>
      {children}
    </section>
  )
}
export function Empty({ children }) {
  return <div className="empty">{children}</div>
}
export function FileButton({ children, onFiles, multi = false, accept, kind = '' }) {
  const ref = useRef(null)
  return (
    <>
      <input
        hidden
        ref={ref}
        type="file"
        multiple={multi}
        accept={accept}
        onChange={(e) => {
          const files = Array.from(e.target.files)
          e.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
      <Button kind={kind} icon="Upload" onClick={() => ref.current.click()}>
        {children}
      </Button>
    </>
  )
}
export function Popup({ children, title, large, drawer }) {
  const { back, msg, hoverEvent, hoverHide } = useApp(),
    ref = useRef()
  useEffect(() => {
    const old = document.activeElement
    ref.current?.showModal()
    return () => {
      old?.focus?.()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        back()
      }}
      className={
        (drawer ? 'drawer ' : '') +
        (large ? 'large ' : '') +
        (hoverEvent || hoverHide ? 'eventFocus' : '')
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
            back()
        }
      }}
    >
      <header className="sticky">
        <h2>{title}</h2>
        <Button aria-label="关闭" icon="X" onClick={back} />
      </header>
      {msg && (
        <div className="feedback" role="status">
          {msg}
        </div>
      )}
      <div className="modalbody">{children}</div>
    </dialog>
  )
}
export function Dot({ i }) {
  return <span className="dot" style={{ background: 'var(--c' + i + ')' }} />
}
export function Thumbnail({ item }) {
  const [url, set] = useState('')
  useEffect(() => {
    let link,
      closed = false
    set('')
    if (item?.hash && ['png', 'jpg', 'jpeg', 'webp'].includes(ext(item.name)))
      desktop
        .read(item.hash)
        .then((b) => {
          if (!closed) {
            link = URL.createObjectURL(new Blob([b]))
            set(link)
          }
        })
        .catch(() => {})
    return () => {
      closed = true
      if (link) URL.revokeObjectURL(link)
    }
  }, [item?.hash])
  return url ? (
    <img src={url} alt={item.name} />
  ) : (
    <div className="fileIcon">
      <I n="FileText" size={36} />
      <b>{ext(item?.name)?.toUpperCase() || '文件'}</b>
    </div>
  )
}
export function Preview({ item, page = 1 }) {
  const canvas = useRef(),
    [text, set] = useState(''),
    [missing, fail] = useState(false)
  const kind = ext(item.name)
  useEffect(() => {
    let ok = true
    desktop
      .read(item.hash)
      .then(async (b) => {
        if (!ok) return
        if (kind === 'pdf') await pdfPreview(item.hash, page, canvas.current)
        else if (['txt', 'md', 'csv', 'json'].includes(kind))
          set(new TextDecoder().decode(b.slice(0, 200000)))
        else if (!['jpg', 'png', 'webp', 'jpeg'].includes(kind))
          set(item.preview || '无内置预览，可导出后自行检查。')
      })
      .catch(() => fail(true))
    return () => {
      ok = false
    }
  }, [item.hash, page])
  return (
    <Popup title={item.name} large>
      <div className="preview">
        {missing ? (
          <p>文件缺失或无法预览，请核对备份或重新导入。</p>
        ) : kind === 'pdf' ? (
          <>
            <p>PDF 第 {page} 页</p>
            <canvas ref={canvas} />
          </>
        ) : text ? (
          <pre>{text}</pre>
        ) : (
          <Thumbnail item={item} />
        )}
      </div>
      <footer>
        <Button
          icon="Download"
          onClick={async () => desktop.exportFile(item.name, await desktop.read(item.hash))}
        >
          导出原件
        </Button>
      </footer>
    </Popup>
  )
}
export function Pair({ icon, label, children }) {
  return children ? (
    <div className="pair">
      <span>
        <I n={icon} />
        {label}
      </span>
      <b>{children}</b>
    </div>
  ) : null
}
export function Copy({ value }) {
  const [done, set] = useState(false)
  return (
    <Button
      kind="flat"
      disabled={!value}
      onClick={async () => {
        await desktop.copy(value)
        set(true)
      }}
    >
      {done ? '已复制' : '复制'}
    </Button>
  )
}
