import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ImagePlus,
  LibraryBig,
  LoaderCircle,
  LockKeyhole,
  LockKeyholeOpen,
  Maximize,
  Minus,
  Plus,
  Undo2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { explain, type Api } from '../api'
import { cachedPoster, filePoster, posterBudget, requestPoster } from '../posters'
import { anchorAt } from '../board/anchorPreview'
import type { BoardFile } from '../board/document'
import type { ReferenceCovers } from '../board/picture'
import { round, type Block, type Frame } from '../board/scene'
import { language, tr } from '../i18n'
import { isEditable, type BoardInfo, type Item, type Tag } from '../model'
import { isDark, watchTheme } from '../theme'
import { resolveShortcut, withShortcut } from '../shortcuts'
import { IconButton } from '../ui'
import { Picker } from './Picker'
import { position, useCamera } from './useCamera'
import { formats, useEdits, type BoardProps } from './useEdits'
import '../board/board.css'

export type Member = { block: Block; item: Item }
type Painting = { box?: Frame; crop?: Frame; error?: string }
type PaintProps = {
  api: Api
  file: BoardFile
  cards: Item[]
  tags?: Tag[]
  links?: BoardInfo[]
  locale: string
  recent?: number[]
  move?: Block
  viewport?: ReturnType<typeof useCamera>['viewport']
  report: (painting: Painting) => void
}

// The board is immediately usable before any PDF worker or video decoder
// runs. Share the existing 24-cover budget, reserving saved images first.
async function addPosters(
  api: Api,
  cards: Item[],
  covers: ReferenceCovers,
  signal: AbortSignal,
  repaint: () => Promise<void>
) {
  // Repaint in small batches without waiting for the slowest file. Keep a
  // single allowance across the batches, including any failed decodes.
  const seen = new Set(covers.keys())
  const pending: Promise<void>[] = []
  let bytes = posterBudget
  let added = false
  async function flush() {
    await Promise.allSettled(pending)
    pending.length = 0
    if (added && !signal.aborted) await repaint()
    added = false
  }
  for (const card of cards) {
    if (signal.aborted || seen.size >= 24) break
    const file = filePoster(card)
    if (!file || card.trashed) continue
    const key = 'file:' + file.hash
    if (seen.has(key)) continue
    if (!cachedPoster(api, file)) {
      const cost = Math.min(file.size, posterBudget)
      if (cost > bytes) continue
      bytes -= cost
    }
    seen.add(key)
    pending.push(
      requestPoster(api, file, signal).then(async (blob) => {
        if (!blob || signal.aborted) return
        const image = new Image()
        const url = URL.createObjectURL(blob)
        try {
          image.src = url
          await image.decode()
          if (signal.aborted) return
          covers.set(key, image)
          added = true
        } finally {
          URL.revokeObjectURL(url)
        }
      })
    )
    if (pending.length === 4) await flush()
  }
  if (pending.length) await flush()
}

// Catalog deltas preserve unchanged card identities. An edit elsewhere in
// the library should not clear this canvas and fetch its covers again.
const Paint = memo(
  function Paint({ api, file, cards, tags, links, locale, recent, report, move, viewport }: PaintProps) {
    const frame = useRef<HTMLDivElement>(null)
    const dark = useSyncExternalStore(watchTheme, isDark)
    const covers = useRef<ReferenceCovers>(new Map())
    const original = useRef<Frame | undefined>(undefined)
    useLayoutEffect(() => {
      const node = frame.current!
      if (!file.scene.nodes.length) {
        node.replaceChildren()
        covers.current.clear()
        report({})
        return
      }
      let canvas = document.createElement('canvas')
      const controller = new AbortController()
      const { signal } = controller
      void import('../board/picture')
        .then(async ({ renderPicture }) => {
          if (signal.aborted) return
          // While dragging, redraw only the window-sized crop, with the
          // original camera and live connectors. No writes on pointer move.
          const scene = move
            ? { ...file.scene, nodes: file.scene.nodes.map((n) => (n.id === move.id ? move : n)) }
            : file.scene
          const cache = covers.current
          const paint = (target: HTMLCanvasElement) =>
            renderPicture(target, { ...file, scene }, cards, api, node, tags, links, signal, true, {
              covers: cache,
              recent,
              viewport,
            })
          const box = await paint(canvas)
          if (signal.aborted) return
          const old = node.firstElementChild
          node.replaceChildren(canvas)
          if (old instanceof HTMLCanvasElement) old.width = old.height = 0
          if (!move) original.current = box
          report({ box: original.current, crop: move ? box : undefined })
          if (move) return
          await addPosters(api, cards, cache, signal, async () => {
            // Preserve the layers of overlapping cards, arrows and tags.
            const next = document.createElement('canvas')
            await paint(next)
            if (signal.aborted) return
            node.replaceChildren(next)
            canvas.width = canvas.height = 0
            canvas = next
          })
        })
        .catch((e) => {
          if (!signal.aborted) report({ error: explain(e) })
        })
      return () => controller.abort()
    }, [api, file, cards, tags, links, locale, dark, recent, report, move, viewport])
    return <div ref={frame} className="reference-paint" aria-hidden="true" />
  },
  (a, b) =>
    a.api === b.api &&
    a.file === b.file &&
    a.recent === b.recent &&
    a.move === b.move &&
    a.viewport?.scale === b.viewport?.scale &&
    a.viewport?.box.x === b.viewport?.box.x &&
    a.viewport?.box.y === b.viewport?.box.y &&
    a.viewport?.box.width === b.viewport?.box.width &&
    a.viewport?.box.height === b.viewport?.box.height &&
    a.locale === b.locale &&
    a.report === b.report &&
    a.cards.length === b.cards.length &&
    a.cards.every((item, i) => item === b.cards[i]) &&
    a.tags?.length === b.tags?.length &&
    !a.tags?.some((t, i) => t.id !== b.tags![i].id || t.version !== b.tags![i].version) &&
    a.links?.length === b.links?.length &&
    !a.links?.some((l, i) => l.id !== b.links![i].id || l.name !== b.links![i].name)
)

type Drag = {
  pointer: number
  startX: number
  startY: number
  view: ReturnType<typeof useCamera>['view']
  member?: Member
  moving: boolean
  shifted: boolean
}

export function Scene(
  props: BoardProps & {
    members: Member[]
    open: (member: Member) => void
    hidden: boolean
    tools: HTMLDivElement | null
    scale: HTMLDivElement | null
  }
) {
  const { api, file, members, lib, open, hidden, tools, scale } = props
  const [{ box, crop, error }, painted] = useState<Painting>({})
  const [hoverId, point] = useState<string>()
  const [adding, add] = useState(false)
  const [space, hand] = useState(false)
  const [panning, grab] = useState(false)
  const [dropping, drop] = useState(false)
  const [moving, move] = useState<Block>()
  const drag = useRef<Drag | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLDialogElement>(null)
  const camera = useCamera(box, file.scene.nodes, !hidden && !adding && !moving && !panning)
  const edits = useEdits(props, camera.reveal)
  const hover = hoverId ? members.find(({ block }) => block.id === hoverId) : undefined
  const outline = moving || (!space && !panning && hover?.block)
  const cards = useMemo(() => members.map(({ item }) => item), [members])
  const links = useMemo(() => {
    const ids = new Set(file.scene.nodes.flatMap((n) => (n.link ? [n.link.board] : [])))
    if (ids.size) return lib.boards?.filter((b) => ids.has(b.id))
  }, [file, lib.boards])
  function focus() {
    camera.surface.current?.focus({ preventScroll: true })
  }
  function hit(event: PointerEvent) {
    const { x, y } = camera.point(event)
    return box && anchorAt(members, x, y)
  }
  function cancel() {
    drag.current = null
    move(undefined)
    grab(false)
    point(undefined)
  }
  function start(e: PointerEvent<SVGSVGElement>) {
    if (drag.current || !e.isPrimary || (e.button !== 0 && e.button !== 1)) return
    e.preventDefault()
    focus()
    const member = !space && !e.button ? hit(e) : undefined
    const moving = !!member && edits.editing
    drag.current = {
      pointer: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      view: camera.view,
      member,
      moving,
      shifted: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (!member) grab(true)
  }
  function track(e: PointerEvent<SVGSVGElement>) {
    const gesture = drag.current
    if (!gesture) return point(hit(e)?.block.id)
    if (gesture.pointer !== e.pointerId) return
    const { startX, startY, view, member } = gesture
    const dx = e.clientX - startX,
      dy = e.clientY - startY
    if (!gesture.shifted && Math.hypot(dx, dy) < 4) return
    gesture.shifted = true
    if (gesture.moving && member) {
      const b = member.block
      move({ ...b, x: round(b.x + dx / view.zoom), y: round(b.y + dy / view.zoom) })
      // Preserve the entry camera when this drag changes the board bounds.
      camera.pan(view)
    } else {
      grab(true)
      camera.pan({ ...view, x: view.x + dx, y: view.y + dy })
    }
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    const gesture = drag.current
    if (gesture?.pointer !== e.pointerId) return
    drag.current = null
    grab(false)
    point(undefined)
    const { member, shifted } = gesture
    if (!member) return
    if (!shifted) return open(member)
    if (moving && edits.editing && gesture.moving) {
      const { id, x, y } = member.block
      if (x !== moving.x || y !== moving.y) {
        void edits.run({ id, from: { x, y }, to: { x: moving.x, y: moving.y } })
        return
      }
    }
    move(undefined)
  }
  useLayoutEffect(() => {
    cancel()
    hand(false)
    drop(false)
  }, [file.version, edits.unlocked, hidden, adding])
  useLayoutEffect(() => {
    if (!edits.busy && !drag.current) move(undefined)
  }, [edits.busy])
  useLayoutEffect(() => {
    if (adding) {
      picker.current?.showModal()
      picker.current?.querySelector('input')?.focus()
    }
  }, [adding])
  useEffect(() => {
    if (hidden || adding) return
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || isEditable(e.target)) return
      if (e.key === 'Escape' && drag.current) {
        e.preventDefault()
        cancel()
        return
      }
      if (
        e.code === 'Space' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(e.target instanceof Element && e.target.closest('button'))
      ) {
        e.preventDefault()
        hand(true)
        return
      }
      if (drag.current) return
      const action = resolveShortcut(e)
      if (action === 'fit') camera.fit()
      else if (action === 'resetZoom') camera.zoom(0)
      else if (action === 'zoomIn') camera.zoom(1)
      else if (action === 'zoomOut') camera.zoom(-1)
      else if (action === 'undo' && edits.canUndo) void edits.run('undo')
      else if (action === 'redo' && edits.canRedo) void edits.run('redo')
      else if (action === 'picker' && edits.editing) add(true)
      else return
      e.preventDefault()
    }
    function up(e: KeyboardEvent) {
      if (e.code === 'Space') hand(false)
    }
    function blur() {
      hand(false)
      if (drag.current) cancel()
    }
    function files(e: DragEvent) {
      e.preventDefault()
      if (!e.dataTransfer?.types.includes('Files')) return
      e.dataTransfer.dropEffect = edits.editing ? 'copy' : 'none'
      drop(true)
    }
    function leave(e: DragEvent) {
      if (!e.relatedTarget) drop(false)
    }
    function accept(e: DragEvent) {
      e.preventDefault()
      drop(false)
      if (edits.editing && e.dataTransfer?.files.length)
        void edits.run({ files: Array.from(e.dataTransfer.files), point: camera.point(e) })
    }
    function paste(e: ClipboardEvent) {
      if (e.defaultPrevented || isEditable(e.target) || !e.clipboardData?.files.length) return
      e.preventDefault()
      if (edits.editing) void edits.run({ files: Array.from(e.clipboardData.files), point: camera.point() })
      else if (!edits.unlocked) edits.tell(tr('Разблокируй доску, чтобы добавить изображения'))
    }
    const controller = new AbortController()
    const { signal } = controller
    document.addEventListener('keydown', key, { signal, capture: true })
    document.addEventListener('keyup', up, { signal })
    window.addEventListener('blur', blur, { signal })
    document.addEventListener('dragover', files, { signal })
    document.addEventListener('dragleave', leave, { signal })
    document.addEventListener('drop', accept, { signal })
    document.addEventListener('paste', paste, { signal })
    return () => controller.abort()
  })
  const zoom = Math.round(camera.view.zoom * 100)
  const region = crop || box
  const message = dropping
    ? edits.unlocked
      ? tr('Добавить на доску')
      : tr('Разблокируй доску, чтобы добавить изображения')
    : edits.message
  return (
    <div
      className="reference-scene"
      ref={camera.surface}
      hidden={hidden}
      role="group"
      aria-label={file.name}
      tabIndex={0}
      aria-busy={edits.busy}
      data-editing={edits.unlocked || undefined}
      data-drop={dropping || undefined}
    >
      <div className="reference-region" style={region ? position(camera.view, region) : undefined}>
        <Paint
          api={api}
          file={file}
          cards={cards}
          recent={members.length > 24 ? edits.recent : undefined}
          tags={file.scene.pins?.length ? lib.tags : undefined}
          links={links}
          locale={language()}
          move={moving}
          viewport={moving ? camera.viewport : undefined}
          report={painted}
        />
      </div>
      {!box && (
        <p className="reference-empty" role="status">
          {error ||
            (file.scene.nodes.length
              ? tr('Загрузка…')
              : edits.unlocked
                ? tr('Перетащи или вставь изображения')
                : tr('На доске пока ничего нет'))}
        </p>
      )}
      <svg
        viewBox={camera.viewBox}
        preserveAspectRatio="none"
        aria-hidden="true"
        style={{
          cursor:
            moving || panning ? 'grabbing' : space || !hover ? 'grab' : edits.editing ? 'move' : 'pointer',
        }}
        onPointerDown={start}
        onPointerMove={track}
        onPointerUp={finish}
        onLostPointerCapture={(e) => {
          if (drag.current?.pointer === e.pointerId) cancel()
        }}
        onPointerCancel={cancel}
        onPointerLeave={() => point(undefined)}
      >
        {outline && (
          <>
            {hover && <title>{hover.item.title}</title>}
            <rect
              x={outline.x - 3}
              y={outline.y - 3}
              width={outline.w + 6}
              height={outline.h + 6}
              rx="4"
              fill="none"
              stroke="var(--action)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
      </svg>
      {message && (
        <div role="status" className="reference-message">
          {message}
        </div>
      )}
      {tools &&
        !hidden &&
        createPortal(
          <>
            {edits.unlocked && (
              <>
                <IconButton
                  label={tr('Добавить изображение')}
                  disabled={edits.busy}
                  onClick={() => input.current?.click()}
                >
                  <ImagePlus />
                </IconButton>
                <IconButton label={tr('Добавить с полки')} disabled={edits.busy} onClick={() => add(true)}>
                  <LibraryBig />
                </IconButton>
                <IconButton
                  label={edits.saving ? tr('Сохраняю…') : tr('Отменить действие')}
                  disabled={!edits.canUndo}
                  onClick={() => void edits.run('undo')}
                >
                  {edits.saving ? <LoaderCircle className="animate-spin" /> : <Undo2 />}
                </IconButton>
              </>
            )}
            <IconButton
              label={tr('Вместить доску')}
              onClick={() => {
                camera.fit()
                focus()
              }}
            >
              <Maximize />
            </IconButton>
            {lib.boardPlacement && (
              <IconButton
                label={edits.unlocked ? tr('Заблокировать доску') : tr('Разблокировать доску')}
                className={edits.unlocked ? 'reference-unlocked' : undefined}
                disabled={edits.busy}
                onClick={() => {
                  edits.toggle()
                  focus()
                }}
              >
                {edits.unlocked ? <LockKeyholeOpen /> : <LockKeyhole />}
              </IconButton>
            )}
          </>,
          tools
        )}
      {scale &&
        !hidden &&
        createPortal(
          <>
            <IconButton label={tr('Уменьшить')} onClick={() => camera.zoom(-1)}>
              <Minus />
            </IconButton>
            <Button
              size="sm"
              variant="ghost"
              title={withShortcut(tr('Вернуть масштаб 100%'), 'resetZoom')}
              aria-label={tr('Масштаб {zoom}%. Вернуть 100%', { zoom })}
              onClick={() => camera.zoom(0)}
            >
              {zoom}%
            </Button>
            <IconButton label={tr('Увеличить')} onClick={() => camera.zoom(1)}>
              <Plus />
            </IconButton>
          </>,
          scale
        )}
      {edits.unlocked && (
        <input
          ref={input}
          hidden
          type="file"
          multiple
          accept={formats}
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? [])
            e.currentTarget.value = ''
            if (files.length) void edits.run({ files, point: camera.point() })
          }}
        />
      )}
      {adding && (
        <dialog
          ref={picker}
          className="reference-add"
          aria-label={tr('Добавить с полки')}
          onCancel={() => add(false)}
        >
          <Picker
            api={api}
            lib={lib}
            add
            cancel={() => add(false)}
            choose={(pin) => {
              add(false)
              if (pin.kind === 'item') void edits.run({ item: pin.id, point: camera.point() })
            }}
          />
        </dialog>
      )}
    </div>
  )
}
