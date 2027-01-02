import {
  ArrowRight,
  Copy,
  ExternalLink,
  LayoutGrid,
  Maximize2,
  Minus,
  MoveUpRight,
  PaintBucket,
  PenLine,
  Plus,
  Presentation,
  Redo2,
  Search,
  Square,
  SquareDashedMousePointer,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react'
import { tr } from '../i18n.ts'
import { shortcutLabel } from '../shortcuts.ts'
import type { Action, Actions } from '../ui'
import type { CanvasContext } from './Flow'
import type { Wire } from './scene'
import type { GraphActions } from './useGraph'

export function wireActions(g: GraphActions, wire: Wire): Action[] {
  return [
    {
      name: tr('Пунктир'),
      icon: <span className="dashed-sample" />,
      checked: !!wire.dashed,
      on: () => g.update({}, { dashed: !wire.dashed }),
    },
    {
      name: tr('Стрелка'),
      icon: wire.plain ? <Minus /> : <ArrowRight />,
      checked: !wire.plain,
      on: () => g.update({}, { plain: !wire.plain }),
    },
  ]
}

type SelectionCommands = {
  view: Action[]
  preview?: Action
  share: (item: number, node: string) => Actions
  detach?: (node: string, origin?: Element | null) => void
  ctx: CanvasContext
  source: (url: string) => void
  connect: (id: string) => void
  caption: (wire: Wire) => void
  background: () => void
  fit: () => void
}
export function selectionActions(g: GraphActions, ids: Set<string>, commands: SelectionCommands): Actions {
  const { ctx, source, connect, caption, fit } = commands
  const nodes = g.current.current.nodes.filter((n) => ids.has(n.id))
  const block = ids.size === 1 ? nodes[0]?.data.block : undefined
  const wire = !nodes.length && g.current.current.edges.find((e) => ids.has(e.id))?.data?.wire
  const actions: Actions = []
  if (!block && commands.preview) actions.push(commands.preview)
  if (block?.kind === 'card' && block.item) {
    const item = ctx.items.get(block.item)
    if (item && !item.trashed) {
      actions.push({
        name: tr('Открыть карточку'),
        icon: <PenLine />,
        shortcut: 'Enter',
        on: () => ctx.open(item.id, block.id),
      })
      if (commands.preview) actions.push(commands.preview)
      if (item.url)
        actions.push({ name: tr('Открыть источник'), icon: <ExternalLink />, on: () => source(item.url) })
      actions.push(...commands.share(item.id, block.id))
      if (commands.detach)
        actions.push({
          name: tr('Сделать независимой'),
          icon: <Copy />,
          on: (origin) => commands.detach?.(block.id, origin),
        })
    }
  } else if (block && block.kind !== 'ink') {
    actions.push({
      name: tr('Изменить текст'),
      icon: <PenLine />,
      shortcut: 'F2',
      on: () => g.edit(block.id),
    })
  }
  if (block && block.kind !== 'ink')
    actions.push({ name: tr('Начать связь'), icon: <MoveUpRight />, on: () => connect(block.id) })
  if (nodes.some((n) => g.isPhoto(n.data.block)))
    actions.push({ name: tr('Фон'), icon: <PaintBucket />, on: commands.background })
  if (wire) {
    if (ids.size === 1)
      actions.push({
        name: tr('Подписать связь'),
        icon: <PenLine />,
        shortcut: 'F2',
        on: () => caption(wire),
      })
    actions.push(...wireActions(g, wire))
  }
  actions.push(...commands.view)
  if (g.canDuplicate(nodes))
    actions.push({
      name: tr('Дублировать'),
      icon: <Copy />,
      shortcut: shortcutLabel('duplicate'),
      on: g.clone,
    })
  if (ids.size > 1) {
    if (nodes.length) actions.push({ name: tr('Вместить выделение'), icon: <Maximize2 />, on: fit })
    actions.push({ name: tr('Снять выделение'), icon: <X />, shortcut: 'Esc', on: () => g.select(new Set()) })
  }
  return [
    ...actions,
    'line',
    {
      name: tr('Убрать с доски'),
      icon: <Trash2 />,
      shortcut: shortcutLabel('remove'),
      warn: true,
      on: () => g.remove(ids),
    },
  ]
}

type CanvasCommands = {
  picker: (() => void) | null
  capture: () => void
  add: (kind: 'note' | 'text' | 'rect') => void
  selectAll: () => void
  fit: () => void
  find: () => void
  link?: () => void
}
export function canvasActions(
  g: GraphActions,
  { picker, capture, add, selectAll, fit, find, link }: CanvasCommands
): Actions {
  const hasNodes = !!g.current.current.nodes.length
  return [
    picker
      ? { name: tr('Добавить с полки'), icon: <LayoutGrid />, shortcut: shortcutLabel('picker'), on: picker }
      : { name: tr('Добавить материал'), icon: <Plus />, shortcut: shortcutLabel('add'), on: capture },
    { name: tr('Новый стикер'), icon: <StickyNote />, on: () => add('note') },
    link ? { name: tr('Ссылка на доску'), icon: <Presentation />, on: link } : false,
    { name: tr('Текст'), icon: <Type />, on: () => add('text') },
    { name: tr('Прямоугольник'), icon: <Square />, on: () => add('rect') },
    (hasNodes || g.canUndo || g.canRedo) && 'line',
    hasNodes && {
      name: tr('Поиск по доске'),
      icon: <Search />,
      shortcut: shortcutLabel('boardFind'),
      on: find,
    },
    hasNodes && {
      name: tr('Выделить всё'),
      icon: <SquareDashedMousePointer />,
      shortcut: shortcutLabel('selectAll'),
      on: selectAll,
    },
    hasNodes && { name: tr('Вместить доску'), icon: <Maximize2 />, shortcut: shortcutLabel('fit'), on: fit },
    g.canUndo && {
      name: tr('Отменить действие'),
      icon: <Undo2 />,
      shortcut: shortcutLabel('undo'),
      on: () => g.history(),
    },
    g.canRedo && {
      name: tr('Повторить действие'),
      icon: <Redo2 />,
      shortcut: shortcutLabel('redo'),
      on: () => g.history(true),
    },
  ]
}
