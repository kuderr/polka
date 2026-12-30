import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Circle,
  Copy,
  Diamond,
  Eraser,
  Hand,
  LayoutGrid,
  Maximize2,
  Minus,
  MousePointer2,
  MoveUpRight,
  PenLine,
  Pencil,
  Plus,
  Redo2,
  Search,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  X,
  Check,
  Minus as Line,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Hint, IconButton, Preview } from '../ui'
import { filterItems, source, cmdKey, type Item } from '../model'
import type { Store } from '../useLibrary'
import { fills, pens, tones, isShape, type Tone, type Tool, type Shape, type Wire } from './scene'
import type { GraphActions } from './useGraph'
import type { Shelf } from '../useShelf'
import { beginDrag } from '../drag'

export const tools: Partial<Record<string, Tool>> = {
  KeyV: 'select',
  KeyH: 'pan',
  KeyN: 'note',
  KeyT: 'text',
  KeyP: 'ink',
  KeyR: 'rect',
  KeyO: 'ellipse',
  KeyD: 'diamond',
  KeyC: 'connect',
  KeyE: 'erase',
}
export const icons: Record<Tool, ReactNode> = {
  select: <MousePointer2 />,
  pan: <Hand />,
  note: <StickyNote />,
  text: <Type />,
  ink: <Pencil />,
  rect: <Square />,
  ellipse: <Circle />,
  diamond: <Diamond />,
  connect: <MoveUpRight />,
  erase: <Eraser />,
}
export const toolNames: Record<Tool, string> = {
  select: 'Указатель',
  pan: 'Рука',
  note: 'Стикер',
  text: 'Текст',
  ink: 'Карандаш',
  rect: 'Прямоугольник',
  ellipse: 'Эллипс',
  diamond: 'Ромб',
  connect: 'Связь',
  erase: 'Ластик',
}
function ToolButton({
  name,
  shortcut,
  active,
  click,
  children,
  disabled,
}: {
  name: string
  shortcut?: string
  active?: boolean
  click: () => void
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <Hint label={name + (shortcut ? ' · ' + shortcut : '')}>
      <button
        className="board-action"
        aria-label={name}
        aria-pressed={active}
        disabled={disabled}
        onClick={click}
      >
        {children}
      </button>
    </Hint>
  )
}
function Palette({ colors, tone, choose }: { colors: Tone[]; tone: Tone; choose: (v: Tone) => void }) {
  return (
    <div className="palette">
      {colors.map((key) => (
        <Hint key={key} label={tones[key][0]}>
          <button
            style={{ backgroundColor: tones[key][1] }}
            aria-label={tones[key][0]}
            aria-pressed={tone === key}
            onClick={() => choose(key)}
          />
        </Hint>
      ))}
    </div>
  )
}
type Props = {
  tool: Tool
  choose: (v: Tool) => void
  insert: boolean
  toggle: () => void
  g: GraphActions
  tone: Tone
  color: (v: Tone) => void
  weight: number
  penSize: (n: number) => void
  fit: () => void
  zoom: number
  zoomBy: (k: number) => void
  caption: (e: Wire) => void
  connecting: string
}
export function Tools({
  tool,
  choose,
  insert,
  toggle,
  g,
  tone,
  color,
  weight,
  penSize,
  fit,
  zoom,
  zoomBy,
  caption,
  connecting,
}: Props) {
  const [shapes, pop] = useState(false)
  const [shape, pick] = useState<Shape>('rect')
  const nodes = g.graph.nodes.filter((n) => n.selected)
  const edges = g.graph.edges.filter((e) => e.selected)
  const wire = edges[0]?.data?.wire
  const block = nodes.find((n) => n.data.block.kind !== 'card')?.data.block
  const none = !nodes.length && !edges.length
  const editable = tool === 'select' && !g.editing && !none
  const canPaint = !!block || !!wire
  const current = editable ? block?.tone || wire?.tone || 'ink' : tone
  const setTone = (t: Tone) => {
    if (editable) g.update({ tone: t }, { tone: t })
    else color(t)
  }
  const pen =
    tool === 'ink' ||
    tool === 'text' ||
    tool === 'connect' ||
    (editable && (!!wire || block?.kind === 'ink' || block?.kind === 'text'))
  const appearance = editable ? canPaint : pen || isShape(tool) || tool === 'note'
  const toolButton = (v: Tool) => (
    <ToolButton
      key={v}
      name={toolNames[v]}
      shortcut={Object.keys(tools)
        .find((k) => tools[k] === v)
        ?.slice(-1)}
      active={tool === v && !insert}
      click={() => choose(v)}
    >
      {icons[v]}
    </ToolButton>
  )
  return (
    <>
      <div className="board-toolbar glass-bar" role="toolbar" aria-label="Инструменты доски">
        {toolButton('select')}
        {toolButton('pan')}
        <i />
        <ToolButton name="Добавить с полки" shortcut="A" active={insert} click={toggle}>
          <LayoutGrid />
        </ToolButton>
        {toolButton('note')}
        {toolButton('text')}
        <Popover open={shapes} onOpenChange={pop}>
          <PopoverTrigger asChild>
            <button
              aria-pressed={isShape(tool)}
              className="board-action shapes"
              title="Фигуры"
              aria-label="Фигуры"
            >
              {icons[isShape(tool) ? tool : shape]}
            </button>
          </PopoverTrigger>
          <PopoverContent className="board-shapes w-auto flex p-1" side="right" sideOffset={10}>
            {(['rect', 'ellipse', 'diamond'] as Shape[]).map((k) => (
              <ToolButton
                key={k}
                name={toolNames[k]}
                click={() => {
                  pop(false)
                  pick(k)
                  choose(k)
                }}
              >
                {icons[k]}
              </ToolButton>
            ))}
          </PopoverContent>
        </Popover>
        {toolButton('connect')}
        {toolButton('ink')}
        {toolButton('erase')}
      </div>
      <div className="board-history glass-bar">
        <ToolButton
          name="Отменить действие"
          shortcut={cmdKey() + ' Z'}
          click={() => g.history()}
          disabled={!g.canUndo}
        >
          <Undo2 />
        </ToolButton>
        <ToolButton
          name="Повторить действие"
          shortcut={cmdKey() + ' Shift Z'}
          click={() => g.history(true)}
          disabled={!g.canRedo}
        >
          <Redo2 />
        </ToolButton>
      </div>
      <div className="board-zoom glass-bar">
        <ToolButton name="Уменьшить" shortcut="−" click={() => zoomBy(-1)}>
          <Minus />
        </ToolButton>
        <button
          className="zoom-value"
          title="Вернуть масштаб 100%"
          aria-label={'Масштаб ' + Math.round(zoom * 100) + '%. Вернуть 100%'}
          onClick={() => zoomBy(0)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <ToolButton name="Увеличить" shortcut="+" click={() => zoomBy(1)}>
          <Plus />
        </ToolButton>
        <i />
        <ToolButton name="Вместить доску" shortcut="Shift 1" click={fit}>
          <Maximize2 />
        </ToolButton>
      </div>
      {(appearance || editable) && !insert && (
        <div className="board-options glass-bar">
          {appearance && <Palette colors={pen ? pens : fills} tone={current} choose={setTone} />}
          {tool === 'ink' && (
            <>
              <i />
              {[3, 6, 11].map((n) => (
                <ToolButton key={n} name={'Перо ' + n} active={weight === n} click={() => penSize(n)}>
                  <span className="pen-size" style={{ width: n + 1, height: n + 1 }} />
                </ToolButton>
              ))}
            </>
          )}
          {editable && wire && (
            <>
              <i />
              <ToolButton name="Подписать связь" click={() => caption(wire)}>
                <PenLine />
              </ToolButton>
              <ToolButton
                name="Пунктир"
                active={!!wire.dashed}
                click={() => g.update({}, { dashed: !wire.dashed })}
              >
                <span className="dashed-sample" />
              </ToolButton>
              <ToolButton
                name="Стрелка"
                active={!wire.plain}
                click={() => g.update({}, { plain: !wire.plain })}
              >
                {wire.plain ? <Line /> : <ArrowRight />}
              </ToolButton>
            </>
          )}
          {editable && (
            <>
              {block && <i />}
              {block && nodes.length === 1 && block.kind !== 'ink' && (
                <ToolButton name="Изменить текст" click={() => g.edit(block.id)}>
                  <PenLine />
                </ToolButton>
              )}
              {block && (
                <ToolButton name="Дублировать" shortcut={cmdKey() + ' D'} click={g.clone}>
                  <Copy />
                </ToolButton>
              )}
              <ToolButton name="Убрать с доски" shortcut="Delete" click={() => g.remove()}>
                <Trash2 />
              </ToolButton>
            </>
          )}
        </div>
      )}
      {tool === 'connect' && (
        <div className="board-hint">
          {connecting ? 'Теперь выбери второй блок' : 'Выбери два блока по очереди'}
        </div>
      )}
      {tool === 'erase' && <div className="board-hint">Нажми на объект, чтобы убрать его с доски</div>}
    </>
  )
}
export function ShelfPicker({
  s,
  shelf,
  placed,
  add,
  close,
}: {
  s: Store
  shelf: Shelf
  placed: Set<number>
  add: (ids: number[]) => void
  close: () => void
}) {
  const [query, search] = useState(''),
    [all, entire] = useState(false)
  const [checked, select] = useState<Set<number>>(new Set())
  const [count, limit] = useState(48)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (matchMedia('(pointer:fine)').matches) input.current?.focus({ preventScroll: true })
  }, [])
  const found = useMemo(() => {
    const from = all || !shelf.grid.length ? s.lib.items.filter((i) => !i.trashed) : shelf.grid
    return query ? filterItems(from, query, s.lib.folders) : from
  }, [s.lib.items, s.lib.folders, shelf.grid, query, all])
  function choose(i: Item) {
    if (placed.has(i.id)) {
      add([i.id])
      return
    }
    const next = new Set(checked)
    if (next.has(i.id)) next.delete(i.id)
    else next.add(i.id)
    select(next)
  }
  return (
    <aside
      className="board-picker glass-bar"
      aria-label="Материалы для доски"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
        if (e.key === 'Enter' && e.target === input.current && (checked.size || found.length)) {
          e.preventDefault()
          add(checked.size ? [...checked] : [found[0].id])
        }
      }}
    >
      <div className="board-picker-head">
        <strong>С полки</strong>
        <IconButton label="Закрыть материалы" className="size-7" onClick={close}>
          <X />
        </IconButton>
      </div>
      <div className="board-query">
        <Search />
        <Input
          ref={input}
          placeholder="Найти материал"
          aria-label="Найти материал"
          value={query}
          onChange={(e) => {
            search(e.target.value)
            limit(48)
          }}
        />
      </div>
      {shelf.scope !== 0 && !!shelf.grid.length && (
        <div className="picker-switch">
          <button aria-pressed={!all} onClick={() => entire(false)}>
            {shelf.scope === -1 ? 'Входящие' : 'Эта папка'}
          </button>
          <button aria-pressed={all} onClick={() => entire(true)}>
            Вся библиотека
          </button>
        </div>
      )}
      <div
        className="board-results"
        onScroll={(e) => {
          const box = e.currentTarget
          if (box.scrollTop + box.clientHeight > box.scrollHeight - 200 && found.length > count)
            limit((n) => n + 48)
        }}
      >
        {!found.length && (
          <span className="muted">{query ? 'Ничего не найдено' : 'На полке пока пусто'}</span>
        )}
        {found.slice(0, count).map((i) => (
          <button
            key={i.id}
            className="board-match"
            aria-pressed={checked.has(i.id)}
            title={placed.has(i.id) ? 'Показать на доске' : i.title}
            onClick={() => choose(i)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'copy'
              beginDrag(e.dataTransfer, 'board', checked.has(i.id) ? [...checked] : [i.id])
            }}
          >
            <Preview it={i} api={s.api} small />
            <span>
              <strong>{i.title}</strong>
              <small>{placed.has(i.id) ? 'На доске' : source(i)}</small>
            </span>
            {checked.has(i.id) ? <Check /> : placed.has(i.id) ? <Maximize2 /> : <Plus />}
          </button>
        ))}
      </div>
      {checked.size > 0 && <Button onClick={() => add([...checked])}>Разместить · {checked.size}</Button>}
    </aside>
  )
}
