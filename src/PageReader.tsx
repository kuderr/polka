import { createPortal } from 'react-dom'
import { tr } from './i18n.ts'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ChevronLeft, ChevronRight, Minus, PanelLeft, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Hint, IconButton } from './ui'
import { pageTrack } from './pdfLayout'
import type { Page } from './readingPosition'
import './pdf.css'

type RenderPage = (props: {
  number: number
  width?: number
  measure?: (page: number, ratio: number) => void
  busy?: (working: boolean) => void
}) => ReactNode

type Props = {
  navigation: HTMLDivElement | null
  start: Page
  ratio: number
  render: RenderPage
  save: (position: Page) => void
  tools?: ReactNode
  wrap?: (viewport: ReactNode, page: number) => ReactNode
}

function PageNumber({
  page,
  pages,
  move,
  label,
}: {
  page: number
  pages: number
  move: (n: number) => void
  label: string
}) {
  const [editing, edit] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)
  const done = () => {
    returning.current = true
    edit(false)
  }
  useLayoutEffect(() => {
    if (!editing && returning.current) {
      returning.current = false
      button.current?.focus({ preventScroll: true })
    }
  }, [editing])
  return editing ? (
    <input
      autoFocus
      className="pdf-number"
      aria-label={label}
      inputMode="numeric"
      enterKeyHint="go"
      defaultValue={page}
      maxLength={String(pages).length}
      onFocus={(e) => e.target.select()}
      onBlur={() => edit(false)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === 'Escape') done()
        if (e.key !== 'Enter') return
        e.preventDefault()
        const n = Number(e.currentTarget.value)
        if (!/^\d+$/.test(e.currentTarget.value) || n < 1 || n > pages) {
          e.currentTarget.setAttribute('aria-invalid', 'true')
          e.currentTarget.select()
          return
        }
        move(n)
        done()
      }}
      onChange={(e) => e.currentTarget.removeAttribute('aria-invalid')}
    />
  ) : (
    <button ref={button} className="pdf-number" title={label} onClick={() => edit(true)} aria-live="polite">
      {page} / {pages}
    </button>
  )
}

function useViewport() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, set] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const box = ref.current!
    const read = () => {
      const width = box.clientWidth,
        height = box.clientHeight
      set((prev) => (prev.width === width && prev.height === height ? prev : { width, height }))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  return { ref, ...size }
}

function Thumbnails({
  pages,
  slides,
  render,
  page,
  ratio,
  choose,
}: {
  pages: number
  slides: boolean
  render: RenderPage
  page: number
  ratio: number
  choose: (number: number) => void
}) {
  const { ref, width, height } = useViewport()
  const prefix = useId()
  const stride = Math.round(Math.max(42, Math.min(135, (width - 26) * ratio))) + 34
  const track = useMemo(() => pageTrack(pages, height, stride, undefined, false), [pages, height, stride])
  const [scroll, set] = useState(0)
  useLayoutEffect(() => {
    if (!height) return
    const el = ref.current!
    const y = track.position(page)
    if (y < el.scrollTop || y + stride > el.scrollTop + height)
      el.scrollTop = Math.max(0, y - (height - stride) / 2)
    set(el.scrollTop)
  }, [track, page, height, stride, ref])
  const { first, last, shift } = track.locate(scroll)
  const shown = Array.from({ length: last - first + 1 }, (_, i) => i + first)
  if (page < first || page > last) shown.push(page)
  return (
    <div
      className="pdf-thumbnails"
      ref={ref}
      tabIndex={0}
      role="listbox"
      aria-label={slides ? tr('Миниатюры слайдов') : tr('Миниатюры страниц')}
      aria-activedescendant={prefix + '-' + page}
      onScroll={(e) => set(e.currentTarget.scrollTop)}
    >
      <div style={{ height: track.height }} className="pdf-track">
        {shown.map((n) => (
          <button
            type="button"
            key={n}
            role="option"
            tabIndex={-1}
            id={prefix + '-' + n}
            aria-selected={n === page}
            aria-current={n === page ? 'page' : undefined}
            aria-posinset={n}
            aria-setsize={pages}
            aria-label={
              slides ? tr('Слайд {page} из {pages}', { page: n, pages }) : tr('Страница {page}', { page: n })
            }
            style={{ top: track.top(n) - shift, height: stride }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              ref.current?.focus({ preventScroll: true })
              choose(n)
            }}
          >
            <span>{render({ number: n })}</span>
            {n}
          </button>
        ))}
      </div>
    </div>
  )
}

// Both formats use the same scrolling, keyboard controls and local bookmarks.
// A page renderer receives a width for main pages, and just a number for thumbnails.
export function PageReader({ navigation, start, ratio, render, save, tools, wrap }: Props) {
  const pages = start.pages
  const slides = start.slide === true
  const { ref, width, height } = useViewport()
  const [rail, toggle] = useState<boolean>()
  const [large, resize] = useState(() => window.matchMedia('(min-width: 720px)').matches)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 720px)')
    const update = () => {
      resize(query.matches)
      toggle(undefined)
    }
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const visible = pages > 1 && (rail ?? large)
  const [size, setZoom] = useState(start.zoom)
  const [working, busy] = useState(!slides)
  const [ratios, record] = useState(new Map<number, number>())
  const measure = useCallback(
    (number: number, value: number) => {
      if (!Number.isFinite(value) || value === ratio) return
      record((last) => (last.get(number) === value ? last : new Map(last).set(number, value)))
    },
    [ratio]
  )
  const paper = Math.max(1, Math.floor((width - 20) * size))
  const track = useMemo(() => {
    const stride = (value: number) => Math.max(112, Math.min(paper * 3, Math.round(paper * value))) + 12
    const changes = new Map<number, number>()
    for (const [number, value] of ratios) changes.set(number, stride(value))
    return pageTrack(pages, height, stride(ratio), changes)
  }, [pages, height, paper, ratio, ratios])
  const [view, setView] = useState(() => track.locate(track.position(start.page, start.offset)))
  const page = view.page
  const location = useRef(start)
  const left = useRef(0)
  const timer = useRef<number>(undefined)
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    save(location.current)
  }, [save])
  useEffect(() => {
    const hide = () => {
      if (document.hidden) flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hide)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
      flush()
    }
  }, [flush])
  const read = useCallback(
    (immediate = false) => {
      const el = ref.current!
      // Changing window height can clamp scrollTop before ResizeObserver
      // reports the new viewport. Don't turn that into a different bookmark.
      if (el.clientWidth !== width || el.clientHeight !== height) return
      const next = track.locate(el.scrollTop)
      setView((prev) =>
        prev.first === next.first &&
        prev.last === next.last &&
        prev.page === next.page &&
        prev.shift === next.shift
          ? prev
          : next
      )
      left.current = el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth)
      location.current = {
        page: next.page,
        pages,
        ...(slides ? { slide: true as const } : {}),
        zoom: size,
        offset: Number(next.offset.toFixed(5)),
      }
      if (immediate) flush()
      else {
        clearTimeout(timer.current)
        timer.current = window.setTimeout(flush, 150)
      }
    },
    [ref, track, pages, size, flush, width, height, slides]
  )
  const zoom = (value: number) => {
    // Sample pending scroll before changing the layout. Commit both changes
    // even if the reader closes before a new scrollbar is measured.
    read()
    location.current = { ...location.current, zoom: value }
    flush()
    setZoom(value)
  }
  const move = useCallback(
    (target: number) => {
      const n = Math.max(1, Math.min(pages, target))
      location.current = { ...location.current, page: n, offset: 0 }
      ref.current!.scrollTop = track.position(n)
      read(true)
    },
    [pages, track, ref, read]
  )
  useLayoutEffect(() => {
    if (!width || !height) return
    const el = ref.current!
    const here = location.current
    el.scrollTop = track.position(here.page, here.offset)
    el.scrollLeft = left.current * (el.scrollWidth - el.clientWidth)
    read(true)
  }, [width, height, ref, track, read])
  // The dialog initially focuses Back. Page from there too, without stealing
  // focus when the first render completes or interfering with text editing.
  useEffect(() => {
    const dialog = ref.current?.closest<HTMLElement>('[role=dialog]')
    if (!dialog) return
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.target instanceof HTMLInputElement
      )
        return
      const thumb = e.target instanceof Element && e.target.closest('.pdf-thumbnails')
      const current = location.current.page
      if (e.key === 'ArrowRight' || (thumb && e.key === 'ArrowDown') || (slides && e.key === 'PageDown'))
        move(current + 1)
      else if (e.key === 'ArrowLeft' || (thumb && e.key === 'ArrowUp') || (slides && e.key === 'PageUp'))
        move(current - 1)
      else if (e.key === 'Home') move(1)
      else if (e.key === 'End') move(pages)
      else if (!thumb && (e.key === 'PageDown' || e.key === 'PageUp')) {
        const el = ref.current!
        const distance = Math.round(el.clientHeight * 0.9)
        el.scrollTop += e.key === 'PageDown' ? distance : -distance
        // A newly measured neighbor can change the track before the scroll
        // event arrives. Anchor the key's destination synchronously.
        read()
      } else if (thumb && (e.key === 'Enter' || e.code === 'Space')) move(current)
      else return
      e.preventDefault()
    }
    dialog.addEventListener('keydown', key)
    return () => dialog.removeEventListener('keydown', key)
  }, [pages, move, ref, read, slides])
  const viewport = (
    <div
      ref={ref}
      className="pdf-page"
      tabIndex={0}
      role="region"
      aria-label={slides ? tr('Слайды') : tr('Страница PDF')}
      aria-busy={working}
      onScroll={() => read()}
    >
      <div className="pdf-track" style={{ width: Math.max(paper + 20, width), height: track.height }}>
        {width > 0 &&
          Array.from({ length: view.last - view.first + 1 }, (_, i) => {
            const n = i + view.first
            return (
              <div
                className="pdf-paper"
                key={n}
                style={{
                  top: track.top(n) - view.shift + 6,
                  width: paper,
                  height: track.size(n) - 12,
                }}
              >
                {render({ number: n, width, measure, busy: n === page ? busy : undefined })}
              </div>
            )
          })}
      </div>
    </div>
  )
  return (
    <div className="pdf-reader">
      {pages > 1 && (
        <Hint label={slides ? tr('Миниатюры слайдов') : tr('Миниатюры страниц')}>
          <Button
            className="pdf-toggle"
            variant="ghost"
            size="icon"
            aria-pressed={visible}
            aria-label={slides ? tr('Миниатюры слайдов') : tr('Миниатюры страниц')}
            onClick={() => {
              read()
              toggle(!visible)
            }}
          >
            <PanelLeft />
          </Button>
        </Hint>
      )}
      {tools}
      {navigation &&
        createPortal(
          <div className="pdf-toolbar">
            <div>
              <IconButton
                label={slides ? tr('Предыдущий слайд') : tr('Предыдущая страница')}
                onClick={() => move(page - 1)}
                disabled={page <= 1}
              >
                <ChevronLeft />
              </IconButton>
              <PageNumber
                page={page}
                pages={pages}
                move={move}
                label={slides ? tr('Номер слайда') : tr('Номер страницы')}
              />
              <IconButton
                label={slides ? tr('Следующий слайд') : tr('Следующая страница')}
                onClick={() => move(page + 1)}
                disabled={page >= pages}
              >
                <ChevronRight />
              </IconButton>
            </div>
            <div>
              <IconButton label={tr('Уменьшить')} onClick={() => zoom(size - 0.25)} disabled={size <= 0.75}>
                <Minus />
              </IconButton>
              <span>{Math.round(size * 100)}%</span>
              <IconButton label={tr('Увеличить')} onClick={() => zoom(size + 0.25)} disabled={size >= 1.75}>
                <Plus />
              </IconButton>
            </div>
          </div>,
          navigation
        )}
      <div className="pdf-view">
        {visible && (
          <Thumbnails
            pages={pages}
            slides={slides}
            render={render}
            page={page}
            ratio={ratio}
            choose={(n) => {
              move(n)
              if (!large) {
                toggle(false)
                ref.current?.focus({ preventScroll: true })
              }
            }}
          />
        )}
        {wrap ? wrap(viewport, page) : viewport}
      </div>
    </div>
  )
}
