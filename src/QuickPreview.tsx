import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FileImage,
  LoaderCircle,
  Square,
  SquareCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  isDialogFocusTarget,
} from '@/components/ui/dialog'
import { tr } from './i18n'
import type { Api } from './api'
import { imageHash, loadImage } from './ImageViewer'
import { hasPreviewImage } from './imageMetrics'
import { keepActiveFocus } from './MenuItems'
import { isEditable, type Item } from './model'
import { resolveShortcut, withShortcut } from './shortcuts'
import { ModalVisible, RemoteImage, type Panel, type Show } from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'
import { focusedCard } from './useShelfKeys'
import './quickPreview.css'

type Target = Extract<Panel, { type: 'quickPreview' }>

function composing(e: KeyboardEvent) {
  return (
    e.isComposing ||
    e.keyCode === 229 ||
    e.key === 'Process' ||
    e.key === 'Dead' ||
    e.getModifierState('AltGraph')
  )
}

export function QuickPreview({
  target,
  s,
  shelf,
  close,
  show,
}: {
  target: Target
  s: Store
  shelf: Shelf
  close: () => void
  show: Show
}) {
  const visible = useContext(ModalVisible)
  const dialog = useRef<HTMLDivElement>(null)
  const board = target.board
  const doc = s.activeBoardDocument.current
  const file = board && doc?.key === board.key ? doc.file : undefined
  const sameView =
    target.api === s.api &&
    target.place === s.place &&
    (board
      ? shelf.onBoard &&
        file &&
        file.id === shelf.activeBoard &&
        (!file.id || shelf.boards.some((b) => b.id === file.id && b.version <= file.version))
      : !shelf.onBoard)
  // Board references can point outside the current folder. Keep the projected
  // block order, but always read current covers and availability from the catalog.
  const images = useMemo(
    () => (board ? board.photos(s.lib.items, s.lib.tags) : shelf.grid.filter(hasPreviewImage)),
    [board, s.lib.items, s.lib.tags, shelf.grid]
  )
  const [picked, pick] = useState<{ target: Target; id: number }>()
  const id = picked?.target === target ? picked.id : target.id
  const index = images.findIndex((item) => item.id === id)
  const item = sameView ? images[index] : undefined
  const last = useRef(0)
  useLayoutEffect(() => {
    if (!visible) return
    if (item) {
      last.current = index
      return
    }
    // If a second client removed the current image, land on a surviving
    // neighbor. Do not silently apply the next selection to a different card.
    close()
    const next = images[Math.min(last.current, images.length - 1)] ?? shelf.grid[0]
    if (sameView && !board && next) shelf.focusCard(next.id)
  }, [visible, item, index, sameView, images, shelf, board, close])

  function boardOrigin() {
    if (!board || !sameView || !target.origin) return null
    const current = item ?? images[Math.min(last.current, images.length - 1)]
    const node = current && board.blocks.get(current.id)
    const block =
      node &&
      target.origin.querySelector<HTMLElement>(
        '.react-flow__node[data-id="' + CSS.escape(node) + '"]:not(.outside-focus)'
      )
    return block || target.origin.querySelector<HTMLElement>('.react-flow')
  }

  function leave(detail = false) {
    if (!item || !visible) return
    if (board) {
      const node = board.blocks.get(item.id)
      if (detail && file && node)
        show({ type: 'detail', id: item.id, anchor: { board: file.id, node }, focusOrigin: boardOrigin() })
      else close()
      return
    }
    // Let the dialog focus its original button without moving even a partially
    // visible row. A new or unmounted target needs the virtual shelf instead.
    if (detail || !target.origin?.isConnected || focusedCard(target.origin) !== item.id)
      shelf.focusCard(item.id)
    if (detail) show({ type: 'detail', id: item.id })
    else close()
  }
  function go(position: number) {
    const next = images[position]
    if (!item || !next || !visible) return
    pick({ target, id: next.id })
    dialog.current?.focus({ preventScroll: true })
  }
  const start = Math.max(0, Math.min(index - 2, images.length - 5))
  const selected = s.selected.has(id)
  const position = tr('{index} из {total}', { index: index + 1, total: images.length })
  return (
    <Dialog
      open={visible}
      focusOrigin={board ? null : target.origin}
      onOpenChange={(open) => {
        if (!open) leave()
      }}
    >
      <DialogContent
        ref={dialog}
        className="quick-preview"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          dialog.current?.focus({ preventScroll: true })
        }}
        onCloseAutoFocus={(event) => {
          if (board) {
            keepActiveFocus(event)
            if (event.defaultPrevented || document.querySelector('[role=dialog][data-state=open]')) return
            const origin = boardOrigin()
            if (isDialogFocusTarget(origin)) {
              event.preventDefault()
              origin.focus({ preventScroll: true })
            }
            return
          }
          if (!item || item.id !== target.id) event.preventDefault()
        }}
        onEscapeKeyDown={(event) => {
          if (composing(event)) event.preventDefault()
        }}
        onKeyDownCapture={(event) => {
          const e = event.nativeEvent
          if (!item || composing(e) || e.defaultPrevented || isEditable(e.target)) return
          const action = resolveShortcut(e)
          const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
          // Tab delegates Enter and Space to the focused control. Browsing
          // returns focus to the dialog so the next key acts on the picture.
          const reading = e.target === dialog.current && plain
          if (action === 'quickPreview') leave()
          else if (action === 'openItem' || (reading && e.key === 'Enter')) {
            if (!e.repeat) leave(true)
          } else if (action === 'nextItem' || (plain && (e.key === 'ArrowRight' || e.key === 'ArrowDown')))
            go(index + 1)
          else if (action === 'previousItem' || (plain && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')))
            go(index - 1)
          else if (action === 'shelfSelect' || (reading && e.code === 'Space')) {
            if (!board && !e.repeat) shelf.mark(item.id)
          } else if (plain && e.key === 'Home') go(0)
          else if (plain && e.key === 'End') go(images.length - 1)
          else return
          event.preventDefault()
        }}
      >
        <DialogTitle className="sr-only">{tr('Быстрый просмотр')}</DialogTitle>
        <DialogDescription className="sr-only" aria-live="polite" aria-atomic="true">
          {item ? item.title + ' · ' + position : tr('Материал недоступен')}
        </DialogDescription>
        {item && (
          <>
            <PreviewImage
              key={[item.id, item.cover, imageHash(item)].join('-')}
              api={s.api}
              item={item}
              position={position}
              step={(offset) => go(index + offset)}
              close={() => leave()}
            />
            <div className="preview-controls" data-board={!!board}>
              {!board && (
                <Button
                  variant={selected ? 'default' : 'outline'}
                  aria-label={tr('Выбрать карточку')}
                  aria-pressed={selected}
                  aria-keyshortcuts="Space"
                  onClick={() => shelf.mark(id)}
                >
                  {selected ? <SquareCheck /> : <Square />}
                  {selected ? tr('Выбрано {count}', { count: s.selected.size }) : tr('Выбрать')}
                  <kbd aria-hidden="true">{tr('Пробел')}</kbd>
                </Button>
              )}
              <div className="preview-strip">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={tr('Предыдущее изображение')}
                  disabled={!index}
                  onClick={() => go(index - 1)}
                >
                  <ChevronLeft />
                </Button>
                {images.slice(start, start + 5).map((photo, i) => (
                  <button
                    className="preview-thumbnail"
                    key={photo.id}
                    aria-label={photo.title}
                    title={photo.title}
                    aria-current={photo.id === id}
                    onClick={() => go(start + i)}
                  >
                    {photo.cover ? (
                      <PreviewCover key={photo.cover} api={s.api} item={photo} />
                    ) : (
                      <FileImage />
                    )}
                    {!board && s.selected.has(photo.id) && (
                      <Check aria-label={tr('Выбрано {count}', { count: 1 })} />
                    )}
                  </button>
                ))}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={tr('Следующее изображение')}
                  disabled={index === images.length - 1}
                  onClick={() => go(index + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
              <Button variant="ghost" aria-keyshortcuts="Enter" onClick={() => leave(true)}>
                {tr('Открыть карточку')}
                <kbd aria-hidden="true">Enter</kbd>
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Reuse a decoded shelf or board tile. Its owner still revokes the
// URL on unmount. If a reflow wins that race, fetch a bounded cover as usual.
function PreviewCover({
  api,
  item,
  large = false,
  load = true,
}: {
  api: Api
  item: Item
  large?: boolean
  load?: boolean
}) {
  const [src, setSrc] = useState<string>()
  useLayoutEffect(() => {
    const tile = document.querySelector<HTMLImageElement>(
      `.material[data-itemid="${item.id}"] .preview img.remote, ` +
        `.live-card[data-cover-hash="${CSS.escape(item.cover)}"] .preview img.remote`
    )
    setSrc(tile?.complete && tile.naturalWidth ? tile.currentSrc : '')
  }, [api, item.id, item.cover])
  const alt = large ? item.title : ''
  if (src) return <img className="remote" src={src} alt={alt} draggable={false} onError={() => setSrc('')} />
  if (!load || src === undefined) return null
  return <RemoteImage api={api} hash={item.cover} alt={alt} large={large} adaptive={!large} />
}

// One keyed frame owns one original. A slow or broken original can still show
// the local cover. Never substitute an attachment for an older custom cover.
function PreviewImage({
  api,
  item,
  position,
  step,
  close,
}: {
  api: Api
  item: Item
  position: string
  step: (offset: number) => void
  close: () => void
}) {
  const hash = !item.originalCover && (item.manual ?? 0) & 2 ? item.cover : imageHash(item) || item.cover
  const [url, setUrl] = useState('')
  const [size, measure] = useState<{ width: number; height: number }>()
  const [attempt, retry] = useState(0)
  const [failed, fail] = useState(false)
  const [slow, wait] = useState(false)
  const [zoom, aim] = useState<{ x: number; y: number }>()
  const area = useRef<HTMLDivElement>(null)
  const swipe = useRef<{ x: number; y: number }>(undefined)
  useEffect(() => {
    const abort = new AbortController()
    let address = ''
    const delay = window.setTimeout(() => wait(true), 220)
    const timeout = window.setTimeout(() => {
      abort.abort()
      fail(true)
    }, 30000)
    void loadImage(api, hash, abort.signal)
      .then(({ blob }) => {
        if (abort.signal.aborted) return
        address = URL.createObjectURL(blob)
        setUrl(address)
      })
      .catch(() => {
        if (!abort.signal.aborted) fail(true)
      })
      .finally(() => window.clearTimeout(timeout))
    return () => {
      window.clearTimeout(delay)
      window.clearTimeout(timeout)
      abort.abort()
      if (address) URL.revokeObjectURL(address)
    }
  }, [api, hash, attempt])

  useLayoutEffect(() => {
    const box = area.current
    if (!zoom || !box || !size) return
    box.scrollLeft = zoom.x * size.width - box.clientWidth / 2
    box.scrollTop = zoom.y * size.height - box.clientHeight / 2
  }, [zoom, size])
  function toggle(e?: MouseEvent<HTMLButtonElement>) {
    if (!size) return
    if (zoom) return aim(undefined)
    if (!e?.detail) return aim({ x: 0.5, y: 0.5 })
    const rect = e.currentTarget.getBoundingClientRect()
    const scale = Math.min(rect.width / size.width, rect.height / size.height)
    aim({
      x: 0.5 + (e.clientX - rect.left - rect.width / 2) / (size.width * scale),
      y: 0.5 + (e.clientY - rect.top - rect.height / 2) / (size.height * scale),
    })
  }
  const label = zoom ? tr('Вписать в окно') : tr('Увеличить до 100%')
  // An ordinary cover may itself be the original. Keep its decoded tile in
  // view until the new frame loads, without fetching the same file twice.
  const separate = hash !== item.cover
  const cover = !size && item.cover && (separate || !failed)
  return (
    <>
      <div className="preview-heading">
        <div>
          <span>{position}</span>
          <strong dir="auto" title={item.title}>
            {item.title}
          </strong>
        </div>
        {size && (
          <span>
            {size.width} × {size.height}
          </span>
        )}
        <Button
          size="icon"
          variant="ghost"
          disabled={!size}
          title={label}
          aria-label={label}
          onClick={() => toggle()}
        >
          {zoom ? <ZoomOut /> : <ZoomIn />}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title={withShortcut(tr('Закрыть'), 'quickPreview')}
          aria-label={tr('Закрыть')}
          onClick={close}
        >
          <X />
        </Button>
      </div>
      <div
        className="preview-image"
        data-zoomed={!!zoom}
        onTouchStart={(e) => {
          const t = e.touches[0]
          swipe.current = !zoom && e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : undefined
        }}
        onTouchEnd={(e) => {
          const origin = swipe.current
          swipe.current = undefined
          if (!origin || zoom) return
          const t = e.changedTouches[0]
          const dx = t.clientX - origin.x
          if (Math.abs(dx) > Math.max(45, 1.5 * Math.abs(t.clientY - origin.y))) step(dx > 0 ? -1 : 1)
        }}
      >
        <div ref={area} className="image-viewer">
          {url && !failed && (
            <button disabled={!size} aria-label={label} className={zoom ? 'actual' : ''} onClick={toggle}>
              <img
                src={url}
                alt={item.title}
                draggable={false}
                style={zoom ? { width: size?.width } : undefined}
                onLoad={({ currentTarget: pic }) =>
                  measure({ width: pic.naturalWidth, height: pic.naturalHeight })
                }
                onError={() => fail(true)}
              />
            </button>
          )}
        </div>
        {cover && <PreviewCover api={api} item={item} large load={separate && (slow || failed)} />}
        {failed ? (
          <div className="preview-retry" role="alert">
            <span>{cover ? tr('Оригинал недоступен') : tr('Не удалось показать изображение')}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setUrl('')
                fail(false)
                retry(attempt + 1)
              }}
            >
              {tr('Повторить')}
            </Button>
          </div>
        ) : (
          !size &&
          slow && <LoaderCircle aria-label={tr('Загрузка…')} className="preview-loading animate-spin" />
        )}
      </div>
    </>
  )
}
