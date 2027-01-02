import type { PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { images, type Material } from './data'
import { Icon } from './ui'

export type Point = { x: number; y: number }
export type Lens = { zoom: number; delta: Point }
export const original: Lens = { zoom: 1, delta: { x: 0, y: 0 } }
export const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
export function magnify(zoom: number): Lens {
  return { ...original, zoom: limit(zoom, 1, 3) }
}
export function track(e: PointerEvent<HTMLElement>, step: (x: number, y: number) => void) {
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

type LensProps = { lens: Lens; change: (lens: Lens) => void }
export function Zoom({ lens: { zoom }, change }: LensProps) {
  return (
    <div className="zoomset">
      <Icon label="Уменьшить" disabled={zoom <= 1} onClick={() => change(magnify(zoom - 0.25))}>
        <Minus />
      </Icon>
      <button className="zoomlabel" aria-label="Вернуть исходный масштаб" onClick={() => change(original)}>
        {Math.round(zoom * 100)}%
      </button>
      <Icon label="Увеличить" disabled={zoom >= 3} onClick={() => change(magnify(zoom + 0.25))}>
        <Plus />
      </Icon>
    </div>
  )
}
export function PictureView({
  item,
  lens: { zoom, delta },
  change,
  step,
  opacity = 100,
}: LensProps & { item: Material; step?: (delta: number) => void; opacity?: number }) {
  function pan(e: PointerEvent<HTMLDivElement>) {
    if (zoom <= 1) return
    const { clientWidth, clientHeight } = e.currentTarget
    const bound = (zoom - 1) / 2
    track(e, (x, y) =>
      change({
        zoom,
        delta: {
          x: limit(delta.x + x / clientWidth, -bound, bound),
          y: limit(delta.y + y / clientHeight, -bound, bound),
        },
      })
    )
  }
  return (
    <>
      <div
        className={'zoomarea ' + (zoom > 1 ? 'zoomed' : '')}
        onPointerDown={pan}
        onDoubleClick={() => change(magnify(zoom === 1 ? 2 : 1))}
        style={{ opacity: opacity / 100 }}
      >
        <img
          key={item.id}
          alt={item.title}
          src={images[item.picture]}
          draggable={false}
          style={{
            transform: 'translate(' + delta.x * 100 + '%,' + delta.y * 100 + '%) scale(' + zoom + ')',
          }}
        />
      </div>
      {step && (
        <>
          <Icon label="Предыдущее фото" onClick={() => step(-1)} className="prev">
            <ChevronLeft />
          </Icon>
          <Icon label="Следующее фото" onClick={() => step(1)} className="next">
            <ChevronRight />
          </Icon>
        </>
      )}
    </>
  )
}
