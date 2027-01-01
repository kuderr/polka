import { useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { tr } from '../i18n'
import type { Item } from '../model'
import { withShortcut } from '../shortcuts'
import { Hint } from '../ui'
import { neighbors } from './focus'
import type { BoardView } from './useBoardView'
import type { Block } from './scene'

type Step = 'previousNeighbor' | 'nextNeighbor'
export function useNeighbors(
  view: BoardView,
  selection: Set<string>,
  items: ReadonlyMap<number, Item>,
  reveal: (node: Block, closed?: Promise<void>) => void
) {
  const [menu, open] = useState<Step>()
  const chosen = useRef<(() => void) | undefined>(undefined)
  const root =
    selection.size === 1
      ? selection.values().next().value
      : !selection.size && view.roots?.size === 1
        ? view.roots.values().next().value
        : undefined
  const choices = useMemo(
    () => ({
      previousNeighbor: root ? neighbors(view.scope, root, true) : [],
      nextNeighbor: root ? neighbors(view.scope, root, false) : [],
    }),
    [root, view.scope]
  )
  function choose(node: Block, closed?: Promise<void>) {
    open(undefined)
    view.visitNeighbor(node.id)
    reveal(node, closed)
  }
  function go(step: Step) {
    const links = choices[step]
    if (links.length === 1) choose(links[0].node)
    else if (links.length) open(step)
    return !!links.length
  }
  function button(step: Step) {
    const prev = step === 'previousNeighbor'
    const title = prev ? tr('Предыдущий блок по связи') : tr('Следующий блок по связи')
    const hint = withShortcut(title, step)
    const icon = prev ? <ArrowLeft /> : <ArrowRight />
    const links = choices[step]
    if (links.length <= 1)
      return (
        <Hint label={hint}>
          <button
            type="button"
            className="board-action"
            aria-label={title}
            disabled={!links.length}
            onClick={() => go(step)}
          >
            {icon}
          </button>
        </Hint>
      )
    return (
      <DropdownMenu open={menu === step} onOpenChange={(value) => open(value ? step : undefined)}>
        <DropdownMenuTrigger asChild>
          <button type="button" className="board-action branch-trigger" title={hint} aria-label={title}>
            {icon}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className="board-branches"
          aria-label={title}
          collisionPadding={10}
          sideOffset={10}
          onCloseAutoFocus={(e) => {
            // A chosen branch owns focus after reveal. Escape still returns
            // to the trigger, and a newer user focus must not be overwritten.
            if (chosen.current) e.preventDefault()
            chosen.current?.()
            chosen.current = undefined
          }}
        >
          {links.map(({ node, label }) => {
            const item = node.item && items.get(node.item)
            const name =
              node.kind === 'card'
                ? item && !item.trashed
                  ? item.title
                  : tr('Материал недоступен')
                : node.text?.trim() || tr('Блок')
            return (
              <DropdownMenuItem
                key={node.id}
                onSelect={() => {
                  const closed = new Promise<void>((resolve) => {
                    chosen.current = resolve
                  })
                  choose(node, closed)
                }}
                textValue={name}
              >
                {icon}
                <span>
                  <bdi>{name}</bdi>
                  {label && (
                    <small>
                      <bdi>{label}</bdi>
                    </small>
                  )}
                </span>
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  const controls = !!(choices.previousNeighbor.length || choices.nextNeighbor.length) && (
    <>
      {button('previousNeighbor')}
      {button('nextNeighbor')}
      <i />
    </>
  )
  return { go, controls }
}
