import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from 'react'
import { explain, type Api } from '../api'
import { cachedPoster, filePoster, posterBudget, requestPoster } from '../posters'
import type { ReferenceCovers } from '../board/picture'
import { anchorAt } from '../board/anchorPreview'
import type { BoardFile } from '../board/document'
import type { Block, Frame } from '../board/scene'
import { language, tr } from '../i18n'
import type { BoardInfo, Item, Tag } from '../model'
import { isDark, watchTheme } from '../theme'
import type { Catalog } from './catalog'
import '../board/board.css'

export type Member = { block: Block; item: Item }
type Painting = { box?: Frame; error?: string }
type PaintProps = {
  api: Api
  file: BoardFile
  cards: Item[]
  tags?: Tag[]
  links?: BoardInfo[]
  locale: string
  report: (painting: Painting) => void
}

// The board is immediately usable before any PDF worker or video decoder
// runs. Share the existing 24-cover budget, reserving saved images first.
async function addPosters(api: Api, cards: Item[], covers: ReferenceCovers, signal: AbortSignal) {
  const pending: Promise<void>[] = []
  let bytes = posterBudget
  let added = false
  for (const card of cards) {
    if (pending.length >= 4 || covers.size >= 24) break
    const file = filePoster(card)
    if (!file || card.trashed) continue
    const key = 'file:' + file.hash
    if (covers.has(key)) continue
    if (!cachedPoster(api, file)) {
      const cost = Math.min(file.size, posterBudget)
      if (cost > bytes) continue
      bytes -= cost
    }
    covers.set(key, null)
    pending.push(
      requestPoster(api, file, signal).then(async (blob) => {
        if (!blob || signal.aborted) return
        const image = new Image()
        const url = URL.createObjectURL(blob)
        try {
          image.src = url
          await image.decode()
          covers.set(key, image)
          added = true
        } finally {
          URL.revokeObjectURL(url)
        }
      })
    )
  }
  await Promise.allSettled(pending)
  return added
}

// Catalog deltas preserve unchanged card identities. An edit elsewhere in
// the library should not clear this canvas and fetch its covers again.
const Paint = memo(
  function Paint({ api, file, cards, tags, links, locale, report }: PaintProps) {
    const frame = useRef<HTMLDivElement>(null)
    const dark = useSyncExternalStore(watchTheme, isDark)
    useLayoutEffect(() => {
      report({})
      if (!file.scene.nodes.length) return
      const node = frame.current!
      let canvas = document.createElement('canvas')
      const controller = new AbortController()
      const { signal } = controller
      void import('../board/picture')
        .then(async ({ renderPicture }) => {
          if (signal.aborted) return
          const covers: ReferenceCovers = new Map()
          const paint = (target: HTMLCanvasElement) =>
            renderPicture(target, file, cards, api, node, tags, links, signal, true, covers)
          const box = await paint(canvas)
          if (signal.aborted) return
          node.replaceChildren(canvas)
          report({ box })
          if (!(await addPosters(api, cards, covers, signal)) || signal.aborted) return
          // Repeat the same draw order so overlapping cards, arrows and tags
          // remain in their original layers. Reuse all decoded saved covers.
          const complete = document.createElement('canvas')
          await paint(complete)
          if (signal.aborted) return
          node.replaceChildren(complete)
          canvas.width = canvas.height = 0
          canvas = complete
        })
        .catch((e) => {
          if (!signal.aborted) report({ error: explain(e) })
        })
      return () => {
        controller.abort()
        canvas.remove()
        canvas.width = canvas.height = 0
      }
    }, [api, file, cards, tags, links, locale, dark, report])
    return <div ref={frame} className="reference-paint" aria-hidden="true" />
  },
  (a, b) =>
    a.api === b.api &&
    a.file === b.file &&
    a.locale === b.locale &&
    a.report === b.report &&
    a.cards.length === b.cards.length &&
    a.cards.every((item, i) => item === b.cards[i]) &&
    a.tags?.length === b.tags?.length &&
    !a.tags?.some((t, i) => t.id !== b.tags![i].id || t.version !== b.tags![i].version) &&
    a.links?.length === b.links?.length &&
    !a.links?.some((l, i) => l.id !== b.links![i].id || l.name !== b.links![i].name)
)

export function Scene({
  lib,
  api,
  file,
  members,
  open,
  hidden,
}: Catalog & {
  file: BoardFile
  members: Member[]
  open: (member: Member) => void
  hidden: boolean
}) {
  const [{ box, error }, painted] = useState<Painting>({})
  const [hoverId, point] = useState<string>()
  const hover = hoverId && members.find(({ block }) => block.id === hoverId)
  const cards = useMemo(() => members.map(({ item }) => item), [members])
  const links = useMemo(() => {
    const ids = new Set(file.scene.nodes.flatMap((n) => (n.link ? [n.link.board] : [])))
    if (ids.size) return lib.boards?.filter((b) => ids.has(b.id))
  }, [file, lib.boards])
  function hit(event: MouseEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const location = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return anchorAt(members, location.x, location.y)
  }
  return (
    <div className="reference-scene" hidden={hidden} role="group" aria-label={file.name}>
      <Paint
        api={api}
        file={file}
        cards={cards}
        tags={file.scene.pins?.length ? lib.tags : undefined}
        links={links}
        locale={language()}
        report={painted}
      />
      {!box && (
        <p className="reference-empty" role="status">
          {error || (file.scene.nodes.length ? tr('Загрузка…') : tr('На доске пока ничего нет'))}
        </p>
      )}
      {box && (
        <svg
          viewBox={[box.x, box.y, box.width, box.height].join(' ')}
          aria-hidden="true"
          style={{ cursor: hover ? 'pointer' : undefined }}
          onClick={(e) => {
            const member = hit(e)
            if (member) {
              point(undefined)
              open(member)
            }
          }}
          onMouseMove={(e) => point(hit(e)?.block.id)}
          onMouseLeave={() => point(undefined)}
        >
          {hover && (
            <>
              <title>{hover.item.title}</title>
              <rect
                x={hover.block.x - 3}
                y={hover.block.y - 3}
                width={hover.block.w + 6}
                height={hover.block.h + 6}
                rx="4"
                fill="none"
                stroke="var(--action)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>
      )}
    </div>
  )
}
