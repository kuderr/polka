import { Component, createRef, type ReactNode } from 'react'
import type { Item } from './model'
import type { Span } from './cardWindow'

export const reduced = () =>
  document.documentElement.classList.contains('reduce') ||
  matchMedia('(prefers-reduced-motion: reduce)').matches
const easing = 'cubic-bezier(.2,.82,.22,1)'
const animations = new WeakMap<HTMLElement, Animation>()
function play(el: HTMLElement, frames: Keyframe[], duration: number) {
  animations.get(el)?.cancel()
  const a = el.animate(frames, { duration, easing })
  animations.set(el, a)
  return a
}
type GridProps = {
  children: ReactNode
  items: Item[]
  list: boolean
  gallery: boolean
  gap?: number
  layout: string
  location: string
  viewport?: Span
}
type Snapshot = Map<number, { box: DOMRect; ghost?: HTMLElement; changed: boolean }>
const visible = (box: DOMRect) => box.top < window.innerHeight + 120 && box.bottom > -120
// Read all old positions before React commits, then animate only the on-screen cards.
// No observers, timers or layout reads while a drag is moving or a menu is open.
export class MotionGrid extends Component<GridProps, object, Snapshot | null> {
  root = createRef<HTMLDivElement>()
  getSnapshotBeforeUpdate(prev: GridProps): Snapshot | null {
    const { items, viewport, layout, list, location } = this.props
    if (
      !this.root.current ||
      location !== prev.location ||
      viewport?.start !== prev.viewport?.start ||
      list !== prev.list ||
      this.props.gallery ||
      prev.gallery ||
      reduced() ||
      !Element.prototype.animate
    )
      return null
    if (
      prev.layout === layout &&
      (items === prev.items ||
        (items.length === prev.items.length && items.every((it, k) => it === prev.items[k])))
    )
      return null
    const next = new Map(items.map((it) => [it.id, it]))
    const result: Snapshot = new Map()
    for (const [k, child] of Array.from(this.root.current.children).entries()) {
      const id = prev.items[k]?.id
      if (!id) continue
      const box = child.getBoundingClientRect()
      if (!visible(box)) continue
      const it = next.get(id),
        old = prev.items[k]
      const ghost = !it ? (child.cloneNode(true) as HTMLElement) : undefined
      result.set(id, {
        box,
        ghost,
        changed: !!it && (it.title !== old.title || it.body !== old.body || it.cover !== old.cover),
      })
    }
    return result
  }
  componentDidUpdate(_prev: GridProps, _old: object, before: Snapshot | null) {
    if (!before || !this.root.current) return
    const { items, list } = this.props
    const cards = Array.from(this.root.current.children) as HTMLElement[]
    for (const el of cards) animations.get(el)?.cancel()
    const boxes = cards.map((el) => el.getBoundingClientRect())
    cards.forEach((el, k) => {
      const box = boxes[k],
        old = before.get(items[k].id)
      if (!visible(box) || !box.width) return
      if (!old) {
        play(
          el,
          [
            { opacity: 0, transform: 'translateY(7px) scale(.978)' },
            { opacity: 1, transform: 'none' },
          ],
          210
        )
        return
      }
      const dx = old.box.left - box.left,
        dy = old.box.top - box.top,
        scale = old.box.width / box.width
      if (Math.abs(dx) + Math.abs(dy) > 0.5 || Math.abs(scale - 1) > 0.001) {
        play(
          el,
          [
            { transformOrigin: 'top left', transform: `translate3d(${dx}px,${dy}px,0) scale(${scale})` },
            { transformOrigin: 'top left', transform: 'none' },
          ],
          245
        )
      } else if (old.changed)
        play(
          el,
          [
            { opacity: 0.68, transform: 'scale(.985)' },
            { opacity: 1, transform: 'none' },
          ],
          200
        )
    })
    for (const { box, ghost } of before.values()) {
      if (!ghost) continue
      const container = document.createElement('div')
      container.className = list ? 'mat-list mat-exit' : 'mat-exit'
      container.inert = true
      container.setAttribute('aria-hidden', 'true')
      ghost.removeAttribute('data-itemid')
      ghost.className = 'leaving-card'
      ghost.querySelectorAll('.item-actions,.select-card,[id]').forEach((n) => n.remove())
      Object.assign(container.style, {
        position: 'fixed',
        left: box.left + 'px',
        top: box.top + 'px',
        width: box.width + 'px',
        height: box.height + 'px',
        pointerEvents: 'none',
        zIndex: '3',
      })
      container.append(ghost)
      document.body.append(container)
      const exit = play(
        container,
        [
          { opacity: 0.93, transform: 'none' },
          { opacity: 0, transform: 'scale(.93) translateY(3px)' },
        ],
        145
      )
      exit.onfinish = exit.oncancel = () => container.remove()
    }
  }
  render() {
    const { viewport, gallery, gap, list } = this.props
    const mode = gallery ? 'gallery' : list ? 'list' : 'grid'
    const spacers =
      viewport &&
      (viewport.overflow
        ? {
            paddingTop: `calc(${viewport.before}px - var(--shelf-shift, 0px))`,
            paddingBottom: `calc(${viewport.after - viewport.overflow}px + var(--shelf-shift, 0px))`,
          }
        : { paddingTop: viewport.before, paddingBottom: viewport.after })
    return (
      <div
        key={this.props.location + mode}
        ref={this.root}
        className={'mat-' + mode}
        data-windowed={this.props.viewport ? '' : undefined}
        style={gallery ? { ...spacers, rowGap: gap } : spacers}
      >
        {this.props.children}
      </div>
    )
  }
}
