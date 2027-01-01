import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Expand,
  GripHorizontal,
  Grid3x3,
  Minus,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Scan,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { images, photos } from './data'
import { Button, Crumb, Icon, editing, modified, useKey } from './ui'

type Mode = 'grid' | 'quick' | 'pin'
type Point = { x: number; y: number }
const center = { x: 0, y: 0 }
const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
function track(e: PointerEvent<HTMLElement>, step: (x: number, y: number) => void) {
  if (e.button !== 0) return
  const host = e.currentTarget,
    ox = e.clientX,
    oy = e.clientY
  host.setPointerCapture(e.pointerId)
  const id = e.pointerId
  const move = (ev: globalThis.PointerEvent) => {
    if (
      ev.pointerId !== id ||
      !ev.buttons ||
      ev.clientX < 0 ||
      ev.clientY < 0 ||
      ev.clientX > innerWidth ||
      ev.clientY > innerHeight
    )
      return
    step(ev.clientX - ox, ev.clientY - oy)
  }
  const finish = () => {
    host.removeEventListener('pointermove', move)
    host.removeEventListener('lostpointercapture', finish)
    host.removeEventListener('pointercancel', finish)
    host.removeEventListener('pointerup', finish)
    window.removeEventListener('blur', finish)
    if (host.hasPointerCapture(id)) host.releasePointerCapture(id)
  }
  host.addEventListener('pointermove', move)
  host.addEventListener('lostpointercapture', finish)
  host.addEventListener('pointercancel', finish)
  host.addEventListener('pointerup', finish)
  window.addEventListener('blur', finish)
}
export function Look() {
  const [mode, view] = useState<Mode>('quick')
  const [index, select] = useState(0)
  const [chosen, setChosen] = useState<number[]>([])
  const [zoom, setZoom] = useState(1)
  const [delta, shift] = useState(center)
  const [opacity, tint] = useState(95)
  const [point, setPoint] = useState<Point>()
  const [width, size] = useState(402)
  const [space, bounds] = useState({ w: 870, h: 520 })
  const [glow, light] = useState(90)
  const [warmth, warm] = useState(0)
  const [guides, toggle] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const gallery = useRef<HTMLDivElement>(null)
  const m = photos[index]
  const pin = mode === 'pin'
  const big = mode === 'quick'
  const panelWidth = Math.min(Math.max(255, width), space.w - 20, Math.max(260, (space.h - 105) * 1.58))
  const panelHeight = panelWidth / 1.6 + 74
  const px = limit(point?.x ?? space.w - panelWidth - 32, 10, Math.max(10, space.w - panelWidth - 10))
  const py = limit(point?.y ?? 32, 10, Math.max(10, space.h - panelHeight - 10))
  function scale(n: number) {
    setZoom(limit(n, 1, 3))
    shift(center)
  }
  function to(n: number) {
    select((n + photos.length) % photos.length)
    scale(1)
  }
  function switchMode(next: Mode) {
    view(next)
    if (next !== 'pin') scale(1)
  }
  function movePin(x: number, y: number) {
    setPoint({ x: limit(x, 10, space.w - panelWidth - 10), y: limit(y, 10, space.h - panelHeight - 10) })
  }
  useLayoutEffect(() => {
    if (!pin || !stage.current) return
    const el = stage.current
    const measure = () => bounds({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [pin])
  useEffect(() => {
    if (mode === 'grid') gallery.current?.querySelector<HTMLButtonElement>('[data-current=true]')?.focus()
    if (mode === 'quick')
      gallery.current
        ?.querySelector<HTMLButtonElement>('[aria-pressed=true]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [mode, index])
  useKey((e) => {
    if (modified(e) || editing(e)) return
    if (e.key === 'Escape') {
      switchMode(pin ? 'quick' : 'grid')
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
      scale(e.key === '0' ? 1 : zoom + (e.key === '-' ? -0.25 : 0.25))
  })
  const zoomer = (
    <div className="zoomset">
      <Icon label="Уменьшить" disabled={zoom <= 1} onClick={() => scale(zoom - 0.25)}>
        <Minus />
      </Icon>
      <button className="zoomlabel" aria-label="Вернуть исходный масштаб" onClick={() => scale(1)}>
        {Math.round(zoom * 100)}%
      </button>
      <Icon label="Увеличить" disabled={zoom >= 3} onClick={() => scale(zoom + 0.25)}>
        <Plus />
      </Icon>
    </div>
  )
  function pan(e: PointerEvent<HTMLDivElement>) {
    if (zoom <= 1) return
    const w = (e.currentTarget.clientWidth * (zoom - 1)) / 2,
      h = (e.currentTarget.clientHeight * (zoom - 1)) / 2
    track(e, (x, y) => shift({ x: limit(delta.x + x, -w, w), y: limit(delta.y + y, -h, h) }))
  }
  const photo = (
    <div
      className={'zoomarea ' + (zoom > 1 ? 'zoomed' : '')}
      onPointerDown={pan}
      onDoubleClick={() => scale(zoom === 1 ? 2 : 1)}
      style={{ opacity: pin ? opacity / 100 : 1 }}
    >
      <img
        key={m.id}
        alt={m.title}
        src={images[m.picture]}
        draggable={false}
        style={{ transform: 'translate(' + delta.x + 'px,' + delta.y + 'px) scale(' + zoom + ')' }}
      />
    </div>
  )
  const arrows = (
    <>
      <Icon label="Предыдущее фото" onClick={() => to(index - 1)} className="prev">
        <ChevronLeft />
      </Icon>
      <Icon label="Следующее фото" onClick={() => to(index + 1)} className="next">
        <ChevronRight />
      </Icon>
    </>
  )
  if (pin)
    return (
      <div className="panel pinned">
        <Crumb
          end={
            <Button onClick={() => switchMode('quick')}>
              <ArrowLeft />К просмотру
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
          <div ref={stage} className="canvas">
            <img
              alt="Эскиз сцены"
              src={images[m.id === 'morning' ? 'forest' : 'morning']}
              style={{ filter: 'brightness(' + glow + '%) sepia(' + warmth + '%)' }}
            />
            {guides && <div className="guides" />}
            <section
              className="refwindow"
              aria-label="Плавающий референс"
              style={{ width: panelWidth, left: px, top: py }}
            >
              <div className="dragbar">
                <button
                  className="draghandle"
                  aria-label="Переместить референс"
                  title="Перетащи за заголовок или используй стрелки"
                  onKeyDown={(e) => {
                    if (e.key.startsWith('Arrow')) {
                      e.preventDefault()
                      movePin(
                        px + (e.key === 'ArrowLeft' ? -20 : e.key === 'ArrowRight' ? 20 : 0),
                        py + (e.key === 'ArrowUp' ? -20 : e.key === 'ArrowDown' ? 20 : 0)
                      )
                    }
                  }}
                  onPointerDown={(e) => track(e, (x, y) => movePin(px + x, py + y))}
                >
                  <GripHorizontal />
                  <span>{m.title}</span>
                </button>
                <Icon
                  label="Вернуть размер и положение"
                  onClick={() => {
                    setPoint(undefined)
                    size(402)
                    scale(1)
                    tint(95)
                  }}
                >
                  <Expand />
                </Icon>
                <Icon label="Открепить" onClick={() => switchMode('quick')}>
                  <PinOff />
                </Icon>
              </div>
              <div className="refcontent">
                {photo}
                {arrows}
              </div>
              <div className="dragfoot">
                <label>
                  <input
                    type="range"
                    min="15"
                    max="100"
                    step="1"
                    value={opacity}
                    aria-label="Непрозрачность"
                    onChange={(e) => tint(+e.target.value)}
                  />
                  <output>{opacity}%</output>
                </label>
                {zoomer}
                <button
                  className="resize"
                  aria-label="Размер окна"
                  title="Перетащи угол или измени размер стрелками"
                  onKeyDown={(e) => {
                    if (e.key.startsWith('Arrow')) {
                      e.preventDefault()
                      size(panelWidth + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 24 : -24))
                    }
                  }}
                  onPointerDown={(e) =>
                    track(e, (x, y) =>
                      size(
                        limit(panelWidth + (Math.abs(x) > Math.abs(y) ? x : y * 1.6), 255, space.w - px - 10)
                      )
                    )
                  }
                />
              </div>
            </section>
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
              <Button className="primary" onClick={() => switchMode('pin')}>
                <Pin />
                Закрепить<span> поверх</span>
              </Button>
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
            {photo}
            {arrows}
          </div>
          <div className="photofoot">
            <div>
              <h2 aria-live="polite">{m.title}</h2>
              <small>
                {index + 1} из {photos.length} · {m.folder}
              </small>
            </div>
            {zoomer}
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
