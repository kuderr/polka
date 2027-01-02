import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, LoaderCircle, ScanText, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from '../i18n'
import { resolveShortcut, withShortcut } from '../shortcuts'
import { IconButton } from '../ui'
import { regions, scan, type Recognize, type Scan, type Word } from './regions'
import './imageText.css'

export function useImageFind(
  recognize: Recognize | undefined,
  id: number,
  original: string,
  initial?: string,
  indexed?: Scan
) {
  const available = !!recognize && !!original
  const [open, show] = useState(!!initial && !!indexed?.words)
  const [local, setLocal] = useState<Scan>()
  const [query, type] = useState(initial ?? '')
  const [step, select] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const previous = useRef(false)
  const active = available && open
  const result =
    indexed?.words && indexed.original === original
      ? indexed
      : local?.original === original
        ? local
        : undefined

  useEffect(() => {
    if (!active) {
      setLocal(undefined)
      return
    }
    if (result) return
    let live = true
    void scan(recognize, id, original).then((value) => {
      if (live) setLocal(value)
    })
    return () => {
      live = false
    }
  }, [active, result, recognize, id, original])

  useLayoutEffect(() => {
    if (previous.current && !active) {
      // Another client can move the open picture to Trash. A later restore
      // must not reopen the finder and start a new one-off read on its own.
      if (open) close()
      trigger.current?.focus({ preventScroll: true })
    }
    previous.current = active
  }, [active, open])

  const hits = useMemo(
    () => (active && result?.words ? regions(result.words, query) : []),
    [active, result, query]
  )
  const index = hits.length ? step % hits.length : 0
  const move = (delta: number) => {
    if (hits.length) select((n) => (n + hits.length + delta) % hits.length)
  }
  function close() {
    show(false)
    setLocal(undefined)
    type('')
    select(0)
  }
  const status = !result
    ? tr('Распознаём на этом Mac…')
    : !result.words
      ? tr('Не удалось распознать текст')
      : !result.words.length
        ? tr('Текст не найден')
        : !query.trim()
          ? ''
          : hits.length
            ? tr('{index} из {total}', { index: index + 1, total: hits.length })
            : tr('Совпадений нет')
  const label = tr('Найти текст на снимке')
  return {
    active,
    hits,
    current: hits[index],
    close,
    // Share Find in view with the board. Only a loaded local picture can
    // handle it. Respect remaps, text composition and a nested menu's focus.
    onKeyDownCapture(event: React.KeyboardEvent<HTMLDivElement>) {
      if (
        !available ||
        !event.currentTarget.contains(event.target as Node) ||
        resolveShortcut(event.nativeEvent, 'boardSearch') !== 'boardFind'
      )
        return
      event.preventDefault()
      if (active) {
        field.current?.focus()
        field.current?.select()
      } else show(true)
    },
    trigger: available && !active && (
      <Button
        ref={trigger}
        size="sm"
        variant="ghost"
        aria-label={label}
        title={withShortcut(label, 'boardFind')}
        onClick={() => show(true)}
      >
        <ScanText />
        <span className="hidden sm:inline">{tr('Найти текст')}</span>
      </Button>
    ),
    bar: active && (
      <div className="image-find" role="search" aria-label={label}>
        <ScanText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={field}
          autoFocus
          aria-label={label}
          placeholder={tr('Найти на снимке')}
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            type(e.target.value)
            select(0)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
            e.preventDefault()
            move(e.shiftKey ? -1 : 1)
          }}
        />
        <span role="status" className="image-find-status">
          {!result && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
          <span className={!result ? 'sr-only' : undefined}>{status}</span>
        </span>
        {result && !result.words ? (
          <Button size="xs" variant="ghost" onClick={() => setLocal(undefined)}>
            {tr('Повторить')}
          </Button>
        ) : (
          <>
            <IconButton
              label={tr('Предыдущее совпадение')}
              disabled={hits.length < 2}
              onClick={() => move(-1)}
            >
              <ChevronUp />
            </IconButton>
            <IconButton label={tr('Следующее совпадение')} disabled={hits.length < 2} onClick={() => move(1)}>
              <ChevronDown />
            </IconButton>
          </>
        )}
        <IconButton label={tr('Закрыть поиск')} onClick={close}>
          <X />
        </IconButton>
      </div>
    ),
  }
}

// Match object-fit: contain exactly, including its letterbox space. The same
// viewBox scales with the original on zoom, resize and high-density displays.
export function ImageMatches({
  width,
  height,
  hits,
  current,
}: {
  width: number
  height: number
  hits: Word[]
  current?: Word
}) {
  if (!width || !height || !hits.length) return null
  return (
    <svg className="image-matches" aria-hidden viewBox={[0, 0, width, height].join(' ')}>
      {hits.map((word, i) => {
        const pad = Math.min(8, word.height * height * 0.18)
        return (
          <rect
            key={i}
            data-active={word === current}
            vectorEffect="non-scaling-stroke"
            x={word.x * width - pad}
            y={word.y * height - pad}
            width={word.width * width + pad * 2}
            height={word.height * height + pad * 2}
            rx={pad}
          />
        )
      })}
    </svg>
  )
}

export function useMatchZoom(actual: boolean, current: Word | undefined, width: number, height: number) {
  const viewer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = viewer.current
    const image = box?.querySelector('img')
    if (!actual || !current || !box || !image) return
    const center = () => {
      box.scrollLeft = (current.x + current.width / 2) * image.clientWidth - box.clientWidth / 2
      box.scrollTop = (current.y + current.height / 2) * image.clientHeight - box.clientHeight / 2
    }
    center()
    const observer = new ResizeObserver(center)
    observer.observe(box)
    observer.observe(image)
    return () => observer.disconnect()
  }, [actual, current, width, height])
  // A small screenshot may already be shown above 100%. Enlarge the match
  // to a readable height, keeping even a long label inside the viewport.
  const scale = current && height ? Math.min(4, Math.max(1, 44 / (height * current.height))) : 1
  const zoomWidth = current ? 'min(' + Math.round(width * scale) + 'px, ' + 66 / current.width + 'vw)' : width
  return { viewer, zoomWidth }
}
