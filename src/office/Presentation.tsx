import { memo, useLayoutEffect, useRef, useState } from 'react'
import { TextAlignStart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from '../i18n'
import type { Position } from '../readingPosition'
import { Hint } from '../ui'
import { PageReader } from '../PageReader'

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

type Props = {
  navigation: HTMLDivElement | null
  deck: Deck
  initial?: Position
  save: (position: Position) => void
}

export function Presentation({ navigation, deck, initial, save }: Props) {
  const { slides } = deck
  const pages = slides.length
  const start =
    initial && 'page' in initial && initial.pages === pages
      ? { ...initial, slide: true as const }
      : { page: 1, pages, zoom: 1, slide: true as const }
  const [text, showText] = useState(false)
  const description = tr('Текст слайда')
  const notes =
    deck.width >= deck.height && slides.some((slide) => slide.shapes.some((shape) => shape.lines.length))
  return (
    <div className="office-deck">
      <PageReader
        navigation={navigation}
        start={start}
        ratio={deck.height / deck.width}
        save={save}
        render={({ number, width }) => (
          <span
            className="office-frame"
            data-slide={number}
            aria-hidden={!width}
            role={width ? 'group' : undefined}
            aria-label={width ? tr('Слайд {page} из {pages}', { page: number, pages }) : undefined}
          >
            <Canvas slide={slides[number - 1]} deck={deck} />
          </span>
        )}
        tools={
          <Hint label={description}>
            <Button
              className="office-text-toggle"
              size="icon"
              variant={text ? 'secondary' : 'ghost'}
              aria-label={description}
              aria-pressed={text}
              onClick={() => showText(!text)}
            >
              <TextAlignStart />
            </Button>
          </Hint>
        }
        wrap={(viewport, page) => (
          <div className="office-stage" data-notes={notes}>
            <div className="office-viewport" inert={text}>
              {viewport}
            </div>
            <Transcript slide={slides[page - 1]} expanded={text} />
          </div>
        )}
      />
    </div>
  )
}

function Transcript({ slide, expanded }: { slide: Slide; expanded: boolean }) {
  const transcript = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (transcript.current) transcript.current.scrollTop = 0
  }, [slide])
  const lines = slide.shapes.flatMap((shape) => shape.lines)
  return (
    <div
      className="office-document"
      data-expanded={expanded}
      ref={transcript}
      role="region"
      tabIndex={0}
      aria-label={tr('Текст слайда')}
    >
      <article>
        {lines.length ? (
          lines.map((line, i) => <p key={i}>{line.bold ? <strong>{line.text}</strong> : line.text}</p>)
        ) : (
          <p>{tr('На слайде нет текста')}</p>
        )}
      </article>
    </div>
  )
}
