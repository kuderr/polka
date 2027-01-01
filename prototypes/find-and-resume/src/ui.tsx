import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useEffect,
  type ReactNode,
  type ButtonHTMLAttributes,
} from 'react'
import type { Lens } from './picture'
import { X, ChevronRight, ChevronLeft } from 'lucide-react'
import { images, type Scene, type Material } from './data'
export type Board = { name: string; ids: string[] }
export type Notice = { view?: () => void; label: string; action?: string; onClick?: () => void }
export type PinRequest = { item?: Material; board?: string; lens?: Lens }
export type AppConfig = {
  materials: Material[]
  addExample: (item: Material) => void
  pinned: boolean
  openReference: (r: PinRequest) => void
  closeReference: () => void
  go: (s: Scene) => void
  notify: (msg: string | Notice) => void
  showBoard: (m: Material, skip?: boolean) => void
  boards: Board[]
}
export const Lab = createContext<AppConfig>(null!)
export const useLab = () => useContext(Lab)
type B = ButtonHTMLAttributes<HTMLButtonElement>
export function Icon({ label, className = '', ...rest }: B & { label: string }) {
  return <button type="button" className={'icon ' + className} title={label} aria-label={label} {...rest} />
}
export function Button({ className = '', ...rest }: B) {
  return <button type="button" className={'button ' + className} {...rest} />
}
export function Crumb({ children, end, extra }: { children: ReactNode; end?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="appbar">
      <div className="brand">
        <img alt="" src={images.logo} />
        Polka
      </div>
      <ChevronRight className="crumbsep" size={14} />
      <div className="crumb">{children}</div>
      {extra}
      <div className="barend">{end}</div>
    </div>
  )
}
export function Dialog({
  title,
  children,
  close,
  className = '',
}: {
  title: string
  children: ReactNode
  close: () => void
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    const first = el.querySelector<HTMLElement>('[data-start]')
    if (first && !(first instanceof HTMLInputElement && matchMedia('(pointer:coarse)').matches)) first.focus()
    return () => {
      el.close()
    }
  }, [className])
  return (
    <dialog
      className={'dialog ' + className}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
        }
      }}
    >
      <header>
        <h2>{title}</h2>
        <Icon label="Закрыть" onClick={close}>
          <X />
        </Icon>
      </header>
      {children}
    </dialog>
  )
}
export function Arrows({
  value,
  count,
  onMove,
  label = 'совпадение',
}: {
  value: number
  count: number
  onMove: (d: number) => void
  label?: string
}) {
  return (
    <div className="arrows">
      <span aria-live="polite">
        {count ? value + 1 : 0} из {count}
      </span>
      <Icon disabled={count < 2} label={'Предыдущее ' + label} onClick={() => onMove(-1)}>
        <ChevronLeft />
      </Icon>
      <Icon disabled={count < 2} label={'Следующее ' + label} onClick={() => onMove(1)}>
        <ChevronRight />
      </Icon>
    </div>
  )
}
export function useKey(call: (e: KeyboardEvent) => void, dialog = false) {
  const fn = useRef(call)
  fn.current = call
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented || (!dialog && document.querySelector('dialog[open]'))) return
      fn.current(e)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [dialog])
}
export const editing = (e: KeyboardEvent) =>
  e.target instanceof HTMLElement &&
  (e.target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))
export const modified = (e: KeyboardEvent) => e.ctrlKey || e.altKey || e.metaKey
export function Empty({ children, caption }: { children: ReactNode; caption: string }) {
  return (
    <div className="empty">
      <h3>{caption}</h3>
      {children}
    </div>
  )
}
export function Tags({ m }: { m: Material }) {
  return (
    <div className="tags">
      {m.tags.map((t) => (
        <span key={t}>{t}</span>
      ))}
    </div>
  )
}
