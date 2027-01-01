import { createContext, useContext } from 'react'
import { ArrowUpRight, Crosshair, Presentation, Trash2 } from 'lucide-react'
import { tr } from '../i18n'
import type { Block } from './scene'
import type { BoardLinks } from './linkTypes'
import type { BoardInfo } from '../model'

export type LinkTarget = { board: BoardInfo; parent: string; trashed: boolean }
export const LinksContext = createContext<BoardLinks | null>(null)
export const LinkTargets = createContext<ReadonlyMap<number, LinkTarget>>(new Map())

export function LinkCard({ block }: { block: Block }) {
  const links = useContext(LinksContext)!
  const target = block.link!
  const entry = useContext(LinkTargets).get(target.board)
  const name = entry?.board.name ?? tr('Доска не найдена')
  const path = entry?.trashed ? tr('В корзине') : entry?.parent
  const label = target.node ? tr('К блоку') + ' · ' + target.node : tr('Вся доска')
  return (
    <div className="linked-board" data-unavailable={!entry || entry.trashed || undefined}>
      <div className="linked-heading">
        {entry?.trashed || !entry ? <Trash2 /> : <Presentation />}
        <span title={path}>{path}</span>
        <button
          type="button"
          className="nodrag nopan"
          aria-label={tr('Открыть ·') + ' ' + name}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            links.open(target)
          }}
        >
          <ArrowUpRight />
        </button>
      </div>
      <div className="linked-title">
        <strong title={name}>{name}</strong>
        {block.text && <span>{block.text}</span>}
      </div>
      <span className="linked-anchor" title={label}>
        {target.node && <Crosshair />}
        <span>{label}</span>
      </span>
    </div>
  )
}
