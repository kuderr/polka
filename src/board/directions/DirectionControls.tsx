import { useMemo, useRef, useState } from 'react'
import { Check, Eye, EyeOff, Map, Palette, Pin, Route, Settings2, X } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { tr } from '../../i18n.ts'
import { TagDot } from '../../TagControls'
import { withShortcut } from '../../shortcuts'
import { keepActiveFocus } from '../../MenuItems'
import type { Action } from '../../ui'
import type { Item } from '../../model'
import type { Store } from '../../useLibrary'
import type { BoardDocument } from '../document'
import type { GraphActions } from '../useGraph'
import type { BoardView } from '../useBoardView'
import { toneFor, type Block } from '../scene'
import { countMaterials, memberships, type Direction } from './projection'
import { DirectionDialogs, directionKeys, type Dialog } from './DirectionDialogs'
import './directions.css'

export { DirectionContext } from './DirectionBadges'

function Switcher({
  view,
  items,
  anchor,
  choose,
  show,
}: {
  view: BoardView
  items: ReadonlyMap<number, Item>
  anchor?: string
  choose: (tag?: number) => void
  show: (dialog: Dialog) => void
}) {
  const { direction, directions, marking, options, update } = view
  const active = direction?.tag.id
  function row(nodes: Block[], d?: Direction) {
    const { done, total } = countMaterials(nodes, items, marking?.isDone)
    const name = d?.tag.name ?? tr('Вся карта')
    const selected = active === d?.tag.id
    return (
      <button
        key={d?.tag.id ?? 0}
        className="direction-row"
        aria-label={name}
        aria-description={
          marking ? tr('Готово {done} из {total}', { done, total }) : tr('Материалы') + ' · ' + total
        }
        aria-pressed={selected}
        title={name}
        onClick={() => choose(d?.tag.id)}
      >
        {d ? <TagDot color={d.color} /> : <Map />}
        <bdi className="truncate">{name}</bdi>
        {selected && <Check className="direction-check" />}
        <span className="direction-count">
          {marking ? done + ' / ' : ''}
          {total}
        </span>
      </button>
    )
  }
  const manage = tr('Настроить направления')
  const colored = view.scene.edges.some((w) => toneFor('wire', w.tone) !== 'ink')
  return (
    <div onKeyDown={directionKeys}>
      <div className="direction-heading">
        <h3>{anchor ? tr('Все направления блока') : tr('Направления')}</h3>
        {!anchor && !!directions.length && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={manage}
            title={manage}
            onClick={() => show('manage')}
          >
            <Settings2 />
          </Button>
        )}
      </div>
      <div className="direction-list">
        {row(view.scene.nodes)}
        {directions.map((d) => (!anchor || d.area.nodes.has(anchor)) && row(d.scene.nodes, d))}
      </div>
      {!anchor && (
        <>
          {!directions.length && (
            <p className="direction-hint">{tr('Закрепи теги, чтобы переключаться между ветками карты.')}</p>
          )}
          <div className="direction-foot">
            {direction && (
              <button className="direction-row" onClick={() => update({ hide: !options.hide })}>
                {options.hide ? <Eye /> : <EyeOff />}
                {options.hide ? tr('Приглушить остальные') : tr('Скрыть остальные')}
              </button>
            )}
            <button className="direction-row" onClick={() => show('pin')}>
              <Pin />
              {tr('Закрепить тег')}
            </button>
            {colored && (
              <button className="direction-row" onClick={() => show('colors')}>
                <Palette />
                {tr('Создать направления по цветам')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export function useDirections(
  s: Store,
  doc: BoardDocument,
  g: GraphActions,
  view: BoardView,
  items: ReadonlyMap<number, Item>
) {
  const [menu, setMenu] = useState<{ anchor?: string }>()
  const [dialog, setDialog] = useState<Dialog>()
  const trigger = useRef<HTMLButtonElement>(null)
  const origin = useRef<HTMLButtonElement>(null)
  const { directions, direction } = view
  const active = direction?.tag.id
  const supported = !!s.lib.tags
  const change = useRef(view.setDirection)
  change.current = view.setDirection
  const byNode = useMemo(() => {
    const map = memberships(directions)
    if (!map.size) return map
    for (const n of view.scene.nodes) {
      if (n.kind !== 'card') continue
      const item = n.item && items.get(n.item)
      if (!item || item.trashed) map.delete(n.id)
    }
    return map
  }, [directions, view.scene.nodes, items])
  const badges = useMemo(
    () =>
      directions.length
        ? {
            byNode,
            active,
            choose: (id: number, anchor: string) => change.current(id, anchor),
            more: (anchor: string, button: HTMLButtonElement) => {
              origin.current = button
              setMenu({ anchor })
            },
          }
        : null,
    [byNode, active, directions.length]
  )
  function show(dialog: Dialog) {
    setMenu(undefined)
    setDialog(dialog)
  }
  const actions = (ids: Set<string>): Action[] =>
    !supported ||
    !ids.size ||
    (!directions.length &&
      !view.scene.nodes.some((n) => (n.common || n.tagIds?.length) && ids.has(n.id)) &&
      !view.scene.edges.some((w) => w.tagIds?.length && ids.has(w.id)))
      ? []
      : [
          {
            name: tr('Назначить направления'),
            icon: <Route />,
            on: () => show({ ids }),
          },
        ]
  const title = tr('Направления')
  const current = direction ? title + ' · ' + direction.tag.name : title
  return {
    badges,
    actions,
    open: () => {
      if (supported) setMenu({})
    },
    trigger: supported && (
      <Popover open={!!menu} onOpenChange={(open) => setMenu(open ? {} : undefined)}>
        <PopoverTrigger asChild>
          <button
            ref={trigger}
            className="board-action direction-trigger"
            aria-label={title}
            aria-description={direction?.tag.name}
            title={withShortcut(current, 'boardDirections')}
            data-active={active}
          >
            <Route />
            {direction && (
              <>
                <TagDot color={direction.color} />
                <bdi className="direction-label">{direction.tag.name}</bdi>
              </>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={title}
          align="end"
          sideOffset={10}
          collisionPadding={10}
          className="direction-switcher p-1.5"
          onCloseAutoFocus={(event) => {
            keepActiveFocus(event)
            const button = origin.current
            origin.current = null
            if (!event.defaultPrevented && button?.isConnected && !button.closest('[inert]')) {
              event.preventDefault()
              button.focus({ preventScroll: true })
            }
          }}
          onOpenAutoFocus={(e) => {
            const container = e.target as HTMLElement
            const selected = container.querySelector<HTMLButtonElement>('.direction-list [aria-pressed=true]')
            if (selected) {
              e.preventDefault()
              selected.focus()
            }
          }}
        >
          <Switcher
            view={view}
            items={items}
            anchor={menu?.anchor}
            choose={(tag) => {
              setMenu(undefined)
              view.setDirection(tag, menu?.anchor)
            }}
            show={show}
          />
        </PopoverContent>
      </Popover>
    ),
    panels: supported && (
      <>
        {direction && !view.focused && (
          <button
            type="button"
            className="direction-current glass-bar"
            aria-label={tr('Вся карта')}
            title={current}
            onClick={() => view.setDirection()}
          >
            <TagDot color={direction.color} />
            <bdi className="truncate">{direction.tag.name}</bdi>
            <X />
          </button>
        )}
        {direction && !direction.scene.nodes.length && !!view.scene.nodes.length && (
          <div className="direction-empty glass-bar" role="status">
            <span>{tr('На карте нет блоков с этим тегом.')}</span>
            <Button size="sm" variant="outline" onClick={() => view.setDirection()}>
              {tr('Вся карта')}
            </Button>
          </div>
        )}
        {dialog && (
          <DirectionDialogs
            dialog={dialog}
            s={s}
            doc={doc}
            g={g}
            directions={directions}
            items={items}
            trigger={trigger.current}
            close={() => setDialog(undefined)}
          />
        )}
      </>
    ),
  }
}
