import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  Expand,
  Grid3x3,
  Pin,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { images, photos } from './data'
import { Button, Crumb, Icon, editing, modified, useKey, useLab } from './ui'
import { magnify, original, PictureView, Zoom } from './picture'
type Mode = 'grid' | 'quick'
export function Look() {
  const { pinned: pin, openReference, closeReference } = useLab()
  const [mode, view] = useState<Mode>('quick')
  const [index, select] = useState(0)
  const [chosen, setChosen] = useState<number[]>([])
  const [lens, setLens] = useState(original)
  const [glow, light] = useState(90)
  const [warmth, warm] = useState(0)
  const [guides, toggle] = useState(false)
  const gallery = useRef<HTMLDivElement>(null)
  const pinButton = useRef<HTMLButtonElement>(null)
  const previous = useRef<Mode | 'pin'>(mode)
  const m = photos[index]
  const big = mode === 'quick'
  function to(n: number) {
    select((n + photos.length) % photos.length)
    setLens(original)
  }
  function switchMode(next: Mode) {
    view(next)
    if (next === 'grid') setLens(original)
  }
  useLayoutEffect(() => {
    const next = pin ? 'pin' : mode
    if (previous.current === next) return
    if (!pin && big) {
      if (previous.current === 'pin') pinButton.current?.focus()
      else gallery.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
    }
    previous.current = next
  }, [mode, pin, big])
  useEffect(() => {
    if (pin) return
    if (mode === 'grid') gallery.current?.querySelector<HTMLButtonElement>('[data-current=true]')?.focus()
    else
      gallery.current
        ?.querySelector<HTMLButtonElement>('[aria-pressed=true]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [mode, index, pin])
  useKey((e) => {
    if (modified(e)) return
    if (pin) {
      if (e.key === 'Escape') closeReference()
      return
    }
    if (editing(e)) return
    if (e.key === 'Escape') {
      switchMode('grid')
      return
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      to(index + (e.key === 'ArrowLeft' ? -1 : 1))
    }
    if (
      mode === 'grid' &&
      (e.code === 'KeyX' ||
        (e.code === 'Space' && e.target instanceof Element && e.target.closest('.photogrid')))
    ) {
      e.preventDefault()
      if (!e.repeat) setChosen((a) => (a.includes(index) ? a.filter((id) => id !== index) : [...a, index]))
      return
    }
    if (e.code === 'KeyQ' && !e.shiftKey && !pin && !e.repeat) {
      e.preventDefault()
      switchMode(big ? 'grid' : 'quick')
    }
    if (e.key === 'Enter' && mode === 'grid' && !(e.target instanceof HTMLButtonElement)) switchMode('quick')
    if (mode !== 'grid' && ['+', '=', '-', '0'].includes(e.key))
      setLens(magnify(e.key === '0' ? 1 : lens.zoom + (e.key === '-' ? -0.25 : 0.25)))
  })
  if (pin)
    return (
      <div className="panel pinned">
        <Crumb
          end={
            <Button onClick={closeReference}>
              <ArrowLeft />
              Назад
            </Button>
          }
        >
          Референс
        </Crumb>
        <div className="workspace">
          <div className="simbar">
            <div className="row">
              <Scan />
              Горный склон <span> / Макет редактора</span>
            </div>
            <Icon label="Сетка" aria-pressed={guides} onClick={() => toggle(!guides)}>
              <Grid3x3 />
            </Icon>
          </div>
          <div className="canvas">
            <img
              alt="Эскиз сцены"
              src={images.morning}
              style={{ filter: 'brightness(' + glow + '%) sepia(' + warmth + '%)' }}
            />
            {guides && <div className="guides" />}
          </div>
          <div className="simcontrols">
            <SlidersHorizontal />
            <label>
              Яркость
              <input
                aria-label="Яркость сцены"
                value={glow}
                type="range"
                min="40"
                max="160"
                onChange={(e) => light(+e.target.value)}
              />
            </label>
            <label>
              Теплота
              <input
                aria-label="Теплота сцены"
                value={warmth}
                type="range"
                min="0"
                max="100"
                onChange={(e) => warm(+e.target.value)}
              />
            </label>
            <Icon
              label="Сбросить свет"
              onClick={() => {
                light(90)
                warm(0)
                toggle(false)
              }}
            >
              <RotateCcw />
            </Icon>
          </div>
        </div>
      </div>
    )
  return (
    <div className="panel look">
      <Crumb
        end={
          big ? (
            <>
              <button
                ref={pinButton}
                className="button primary"
                onClick={() => openReference({ item: m, lens })}
                title="Закрепить поверх · Shift+Q"
              >
                <Pin />
                Закрепить<span> поверх</span>
              </button>
              <Icon label="Закрыть просмотр" onClick={() => switchMode('grid')}>
                <X />
              </Icon>
            </>
          ) : (
            <Button className="primary" onClick={() => switchMode('quick')}>
              <Expand />
              Просмотреть
            </Button>
          )
        }
      >
        {big ? (
          <button className="ghostcrumb" onClick={() => switchMode('grid')}>
            Референсы
          </button>
        ) : (
          'Референсы'
        )}
        {big && (
          <>
            <ChevronRight />
            <span>Быстрый просмотр</span>
          </>
        )}
      </Crumb>
      {big ? (
        <div className="lightbox">
          <div className="photoarea">
            <PictureView item={m} lens={lens} change={setLens} step={(n) => to(index + n)} />
          </div>
          <div className="photofoot">
            <div>
              <h2 aria-live="polite">{m.title}</h2>
              <small>
                {index + 1} из {photos.length} · {m.folder}
              </small>
            </div>
            <Zoom lens={lens} change={setLens} />
          </div>
          <div className="filmstrip" ref={gallery}>
            {photos.map((row, i) => (
              <button key={row.id} aria-label={row.title} aria-pressed={i === index} onClick={() => to(i)}>
                <img alt="" src={images[row.picture]} />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="photolist scroll">
          <div className="spread">
            <h1>Референсы</h1>
            <span className="keyline">
              {chosen.length > 0 && <span>Выбрано · {chosen.length}</span>}
              <kbd>Q</kbd> Просмотр
            </span>
          </div>
          <div ref={gallery} className="photogrid">
            {photos.map((row, i) => (
              <button
                key={row.id}
                data-current={index === i}
                aria-pressed={chosen.includes(i)}
                onFocus={() => {
                  if (index !== i) to(i)
                }}
                onClick={() => {
                  to(i)
                  switchMode('quick')
                }}
              >
                <img src={images[row.picture]} alt="" />
                <span>{row.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
