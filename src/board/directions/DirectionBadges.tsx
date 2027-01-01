import { createContext, useContext } from 'react'
import { tr } from '../../i18n.ts'
import { TagDot } from '../../TagControls'
import type { Block } from '../scene'
import type { Direction } from './projection'

export const DirectionContext = createContext<{
  byNode: Map<string, Direction[]>
  active?: number
  choose: (id: number, anchor: string) => void
  more: (anchor: string, origin: HTMLButtonElement) => void
} | null>(null)

export function DirectionBadges({ block }: { block: Block }) {
  const ctx = useContext(DirectionContext)
  const directions = ctx?.byNode.get(block.id)
  if (!ctx || !directions || (!block.common && block.kind !== 'card' && !block.tagIds?.length)) return null
  const limit = block.w < 150 ? 1 : 2
  const shown = directions.slice(0, limit)
  if (ctx.active && directions.length > limit && !shown.some((d) => d.tag.id === ctx.active)) {
    const active = directions.find((d) => d.tag.id === ctx.active)
    if (active) shown[limit - 1] = active
  }
  const common = tr('Общий вход')
  return (
    <div
      className="direction-badges nodrag nopan"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') e.stopPropagation()
      }}
    >
      {block.common ? (
        <button
          className="tag-chip"
          title={common}
          aria-haspopup="dialog"
          onClick={(event) => ctx.more(block.id, event.currentTarget)}
        >
          <bdi>{common}</bdi>
        </button>
      ) : (
        <>
          {shown.map(({ tag, color }) => (
            <button
              key={tag.id}
              className="tag-chip"
              title={tag.name}
              aria-label={tr('Перейти к направлению «{name}»', { name: tag.name })}
              aria-pressed={ctx.active === tag.id}
              onClick={() => ctx.choose(tag.id, block.id)}
            >
              <TagDot color={color} />
              <bdi>{tag.name}</bdi>
            </button>
          ))}
          {directions.length > limit && (
            <button
              className="tag-chip direction-more"
              aria-haspopup="dialog"
              aria-label={tr('Все направления блока')}
              onClick={(event) => ctx.more(block.id, event.currentTarget)}
            >
              +{directions.length - limit}
            </button>
          )}
        </>
      )}
    </div>
  )
}
