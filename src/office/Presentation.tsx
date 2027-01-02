import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight, TextAlignStart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from '../i18n'
import type { Position } from '../readingPosition'
import { Hint, IconButton } from '../ui'

type Line = {
  text: string
  size: number
  bold: boolean
  italic: boolean
  serif: boolean
  color: string | null
  align: 'left' | 'center' | 'right'
}
type Shape = {
  bounds: [number, number, number, number]
  inset: number[]
  angle: number
  fill: string | null
  image: number | null
  oval: boolean
  anchor: 'start' | 'center' | 'end'
  lines: Line[]
}
type Slide = { background: string | null; image: number | null; shapes: Shape[] }
export type Deck = { kind: 'slides'; width: number; height: number; slides: Slide[]; images: string[] }

function contrast(hex: string) {
  const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16)
  return channel(1) * 0.299 + channel(3) * 0.587 + channel(5) * 0.114 < 137 ? '#fff' : '#171717'
}

const Canvas = memo(function Canvas({ deck, slide }: { deck: Deck; slide: Slide }) {
  const { width, height, images } = deck
  const background = slide.background ?? '#ffffff'
  return (
    <span
      className="office-canvas"
      style={{
        backgroundColor: background,
        aspectRatio: String(width / height),
        width: 'min(100cqw, ' + (width / height) * 100 + 'cqh)',
      }}
    >
      {slide.image !== null && <img alt="" src={images[slide.image]} loading="lazy" />}
      {slide.shapes.map((shape, i) => {
        const [x, y, w, h] = shape.bounds
        return (
          <span
            className="office-shape"
            key={i}
            style={{
              left: (100 * x) / width + '%',
              top: (100 * y) / height + '%',
              width: (100 * w) / width + '%',
              height: (100 * h) / height + '%',
              padding: shape.inset.map((value) => (100 * value) / width + 'cqw').join(' '),
              transform: shape.angle ? 'rotate(' + shape.angle + 'deg)' : undefined,
              backgroundColor: shape.fill ?? undefined,
              borderRadius: shape.oval ? '50%' : undefined,
              color: contrast(shape.fill ?? background),
              justifyContent: shape.anchor,
            }}
          >
            {shape.image !== null && <img alt="" src={images[shape.image]} loading="lazy" />}
            {shape.lines.map((line, j) => (
              <span
                key={j}
                style={{
                  fontSize: (100 * line.size) / width + 'cqw',
                  fontWeight: line.bold ? 700 : 400,
                  fontFamily: line.serif ? 'Georgia, serif' : undefined,
                  fontStyle: line.italic ? 'italic' : undefined,
                  textAlign: line.align,
                  color: line.color ?? undefined,
                }}
              >
                {line.text}
              </span>
            ))}
          </span>
        )
      })}
    </span>
  )
})

type Props = { deck: Deck; initial?: Position; save: (position: Position) => void }

export function Presentation({ deck, initial, save }: Props) {
  const { slides } = deck
  const count = slides.length
  const [page, setPage] = useState(
    initial && 'page' in initial && initial.pages === count ? initial.page - 1 : 0
  )
  const [text, showText] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const active = useRef(page)
  const measuredHeight = useRef(0)
  const label = (index: number) => tr('Слайд {page} из {pages}', { page: index + 1, pages: count })
  function go(index: number) {
    const next = Math.max(0, Math.min(count - 1, index))
    setPage(next)
    active.current = next
    const node = viewport.current
    if (node) node.scrollTop = (node.children[next] as HTMLElement).offsetTop
  }

  useLayoutEffect(() => {
    const node = viewport.current!
    const fit = () => {
      measuredHeight.current = node.scrollHeight
      node.scrollTop = (node.children[active.current] as HTMLElement).offsetTop
    }
    fit()
    node.focus({ preventScroll: true })
    const observer = new ResizeObserver(fit)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const list = strip.current!
    const thumb = list.children[page] as HTMLButtonElement
    const reveal = () => {
      const offset = thumb.offsetLeft
      if (offset < list.scrollLeft || offset + thumb.offsetWidth > list.scrollLeft + list.clientWidth)
        list.scrollLeft = offset - (list.clientWidth - thumb.offsetWidth) / 2
    }
    reveal()
    if (list.contains(document.activeElement)) thumb.focus({ preventScroll: true })
    if (transcript.current) transcript.current.scrollTop = 0
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => observer.disconnect()
  }, [page])
  useEffect(() => {
    save({ page: page + 1, pages: count, zoom: 1, slide: true })
  }, [page, count, save])

  function navigate(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? count - 1
          : ['ArrowRight', 'PageDown'].includes(event.key)
            ? page + 1
            : ['ArrowLeft', 'PageUp'].includes(event.key)
              ? page - 1
              : undefined
    if (next === undefined) return
    event.preventDefault()
    go(next)
  }

  const lines = slides[page].shapes.flatMap((shape) => shape.lines)
  const description = tr('Текст слайда')
  return (
    <div className="office-deck" onKeyDown={navigate}>
      <div
        className="office-stage"
        data-notes={
          deck.width >= deck.height &&
          slides.some((slide) => slide.shapes.some((shape) => shape.lines.length))
        }
      >
        <div
          className="office-viewport"
          ref={viewport}
          role="region"
          tabIndex={0}
          aria-label={tr('Слайды')}
          inert={text}
          onScroll={(event) => {
            const node = event.currentTarget
            // A resize can emit a scroll with the old offset before the
            // ResizeObserver gets a chance to realign the current slide.
            if (!node.clientHeight || node.scrollHeight !== measuredHeight.current) return
            const next = Math.max(
              0,
              Math.min(count - 1, Math.round((node.scrollTop * count) / node.scrollHeight))
            )
            active.current = next
            setPage(next)
          }}
        >
          {slides.map((slide, i) => (
            <div className="office-frame" key={i} role="group" aria-label={label(i)}>
              <Canvas slide={slide} deck={deck} />
            </div>
          ))}
        </div>
        <div
          className="office-document"
          data-expanded={text}
          ref={transcript}
          role="region"
          tabIndex={0}
          aria-label={description}
        >
          <article>
            {lines.length ? (
              lines.map((line, i) => <p key={i}>{line.bold ? <strong>{line.text}</strong> : line.text}</p>)
            ) : (
              <p>{tr('На слайде нет текста')}</p>
            )}
          </article>
        </div>
      </div>
      <div className="office-controls">
        <output aria-label={label(page)}>
          {page + 1} / {count}
        </output>
        <div className="office-turn">
          <IconButton label={tr('Предыдущий слайд')} disabled={!page} onClick={() => go(page - 1)}>
            <ChevronLeft />
          </IconButton>
          <div className="office-strip" ref={strip}>
            {slides.map((slide, i) => (
              <button
                type="button"
                key={i}
                aria-label={label(i)}
                aria-current={page === i ? 'page' : undefined}
                tabIndex={page === i ? 0 : -1}
                onClick={() => go(i)}
              >
                <span aria-hidden>
                  <Canvas slide={slide} deck={deck} />
                </span>
              </button>
            ))}
          </div>
          <IconButton
            label={tr('Следующий слайд')}
            disabled={page === count - 1}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </IconButton>
        </div>
        <Hint label={description}>
          <Button
            size="icon"
            variant={text ? 'secondary' : 'ghost'}
            aria-label={description}
            aria-pressed={text}
            onClick={() => showText(!text)}
          >
            <TextAlignStart />
          </Button>
        </Hint>
      </div>
    </div>
  )
}
