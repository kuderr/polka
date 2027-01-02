import { useBodyQuery } from '../useBodyQuery'
import { tr } from '../i18n.ts'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ChevronDown,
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
  Presentation,
  Redo2,
  Search,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  X,
  Check,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Hint, IconButton, Preview, SearchStatus, type Action } from '../ui'
import { source, type Item } from '../model'
import { shortcutLabel, withShortcut } from '../shortcuts.ts'
import type { Store } from '../useLibrary'
import { filterByTagQuery } from '../tags'
import { TagSuggestions } from '../TagControls'
import {
  fills,
  pens,
  toneNames,
  paintVariable,
  selectionPaint,
  usesPen,
  isShape,
  type Kind,
  type Tone,
  type Tool,
  type Shape,
  type Wire,
} from './scene'
import type { BoardView } from './useBoardView'
import { ViewOptions, FocusOptions, viewActions } from './ViewOptions'
import type { GraphActions } from './useGraph'
import type { Shelf } from '../useShelf'
import { beginDrag } from '../drag'
import { wireActions } from './actions'
import { imageBackground, type ImageBackground } from './images'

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
  get select() {
    return tr('Указатель')
  },
  get pan() {
    return tr('Рука')
  },
  get note() {
    return tr('Стикер')
  },
  get text() {
    return tr('Текст')
  },
  get ink() {
    return tr('Карандаш')
  },
  get rect() {
    return tr('Прямоугольник')
  },
  get ellipse() {
    return tr('Эллипс')
  },
  get diamond() {
    return tr('Ромб')
  },
  get connect() {
    return tr('Связь')
  },
  get erase() {
    return tr('Ластик')
  },
}
function ToolButton({
  name,
  tool,
  shortcut,
  active,
  click,
  children,
  disabled,
}: {
  name: string
  tool?: Tool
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
        data-tool={tool}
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
function BackgroundMenu({
  value,
  open,
  change,
  choose,
}: {
  value: ImageBackground | 'transparent' | 'mixed'
  open: boolean
  change: (open: boolean) => void
  choose: (color?: ImageBackground) => void
}) {
  const options = [
    ['transparent', tr('Прозрачный')],
    ['white', tr('Белый')],
    ['black', tr('Чёрный')],
  ] as const
  return (
    <DropdownMenu open={open} onOpenChange={change}>
      <DropdownMenuTrigger asChild>
        <button className="board-action board-background" aria-label={tr('Фон')}>
          <span className="board-swatch" data-color={value} />
          <span>{tr('Фон')}</span>
          <ChevronDown />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" sideOffset={10} aria-label={tr('Фон')}>
        <DropdownMenuRadioGroup value={value}>
          {options.map(([color, label]) => (
            <DropdownMenuRadioItem
              key={color}
              value={color}
              onSelect={() => choose(color === 'transparent' ? undefined : color)}
            >
              <span className="board-swatch" data-color={color} />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function Palette({ kind, tone, choose }: { kind: Kind | 'wire'; tone?: Tone; choose: (v: Tone) => void }) {
  const colors = usesPen(kind) ? pens : fills
  return (
    <div className="palette">
      {colors.map((key) => (
        <Hint key={key} label={toneNames[key]}>
          <button
            style={{ backgroundColor: 'var(' + paintVariable(kind, key) + ')' }}
            aria-label={toneNames[key]}
            aria-pressed={tone === key}
            onClick={() => choose(key)}
          />
        </Hint>
      ))}
    </div>
  )
}
type Props = {
  view: BoardView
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
  backgroundOpen: boolean
  showBackground: (open: boolean) => void
  find: () => void
  directions: ReactNode
  branches: ReactNode
  link?: () => void
  extras: Action[]
}
export function Tools({
  view,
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
  backgroundOpen,
  showBackground,
  find,
  directions,
  branches,
  link,
  extras,
}: Props) {
  const percent = zoom < 0.01 ? '<1' : Math.round(zoom * 100)
  const [shapes, pop] = useState(false)
  const [shape, pick] = useState<Shape>('rect')
  const nodes = view.graph.nodes.filter((n) => n.selected)
  const edges = view.graph.edges.filter((e) => e.selected)
  const wire = edges[0]?.data?.wire
  const block = nodes.find((n) => n.data.block.kind !== 'card')?.data.block
  const none = !nodes.length && !edges.length
  const editable = tool === 'select' && !g.editing && !none
  const photos = editable ? nodes.filter((n) => g.isPhoto(n.data.block)) : []
  const background = photos.length ? imageBackground(photos[0].data.block) : undefined
  let appearance: { kind: Kind | 'wire'; tone?: Tone } | undefined
  if (editable) {
    appearance = selectionPaint(
      nodes.map((n) => n.data.block),
      edges.map((e) => e.data!.wire)
    )
  } else if (tool !== 'select' && tool !== 'pan' && tool !== 'erase') {
    appearance = { kind: tool === 'connect' ? 'wire' : tool, tone }
  }
  const setTone = (t: Tone) => {
    if (editable) g.paint(t)
    else color(t)
  }
  const toolButton = (v: Tool) => (
    <ToolButton
      key={v}
      tool={v}
      name={toolNames[v]}
      shortcut={shortcutLabel(v)}
      active={tool === v && !insert}
      click={() => choose(v)}
    >
      {icons[v]}
    </ToolButton>
  )
  return (
    <>
      <div className="board-toolbar glass-bar" role="toolbar" aria-label={tr('Инструменты доски')}>
        {toolButton('select')}
        {toolButton('pan')}
        <i />
        <ToolButton
          name={tr('Добавить с полки')}
          shortcut={shortcutLabel('picker')}
          active={insert}
          click={toggle}
        >
          <LayoutGrid />
        </ToolButton>
        {link && (
          <ToolButton name={tr('Ссылка на доску')} click={link}>
            <Presentation />
          </ToolButton>
        )}
        {toolButton('note')}
        {toolButton('text')}
        <Popover open={shapes} onOpenChange={pop}>
          <PopoverTrigger asChild>
            <button
              aria-pressed={isShape(tool)}
              className="board-action shapes"
              title={tr('Фигуры')}
              aria-label={tr('Фигуры')}
            >
              {icons[isShape(tool) ? tool : shape]}
            </button>
          </PopoverTrigger>
          <PopoverContent className="board-shapes w-auto flex p-1" side="right" sideOffset={10}>
            {(['rect', 'ellipse', 'diamond'] as Shape[]).map((k) => (
              <ToolButton
                key={k}
                name={toolNames[k]}
                shortcut={shortcutLabel(k)}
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
      {!insert && <FocusOptions view={view} branches={branches} fit={fit} />}
      <div className="board-history glass-bar">
        <ToolButton name={tr('Поиск по доске')} shortcut={shortcutLabel('boardFind')} click={find}>
          <Search />
        </ToolButton>
        {directions}
        <ViewOptions view={view} />
        <i />
        <ToolButton
          name={tr('Отменить действие')}
          shortcut={shortcutLabel('undo')}
          click={() => g.history()}
          disabled={!g.canUndo}
        >
          <Undo2 />
        </ToolButton>
        <ToolButton
          name={tr('Повторить действие')}
          shortcut={shortcutLabel('redo')}
          click={() => g.history(true)}
          disabled={!g.canRedo}
        >
          <Redo2 />
        </ToolButton>
      </div>
      <div className="board-zoom glass-bar">
        <ToolButton name={tr('Уменьшить')} shortcut={shortcutLabel('zoomOut')} click={() => zoomBy(-1)}>
          <Minus />
        </ToolButton>
        <button
          className="zoom-value"
          title={withShortcut(tr('Вернуть масштаб 100%'), 'resetZoom')}
          aria-label={tr('Масштаб {zoom}%. Вернуть 100%', { zoom: percent })}
          onClick={() => zoomBy(0)}
        >
          {percent}%
        </button>
        <ToolButton name={tr('Увеличить')} shortcut={shortcutLabel('zoomIn')} click={() => zoomBy(1)}>
          <Plus />
        </ToolButton>
        <i />
        <ToolButton name={tr('Вместить доску')} shortcut={shortcutLabel('fit')} click={fit}>
          <Maximize2 />
        </ToolButton>
      </div>
      {(appearance || editable) && !insert && (
        <div className="board-options glass-bar">
          {editable && !view.focused && branches}
          {appearance && <Palette {...appearance} choose={setTone} />}
          {!!photos.length && (
            <BackgroundMenu
              value={
                photos.every((n) => imageBackground(n.data.block) === background)
                  ? (background ?? 'transparent')
                  : 'mixed'
              }
              open={backgroundOpen}
              change={showBackground}
              choose={g.background}
            />
          )}
          {tool === 'ink' && (
            <>
              <i />
              {[3, 6, 11].map((n) => (
                <ToolButton
                  key={n}
                  name={tr('Перо') + ' ' + n}
                  active={weight === n}
                  click={() => penSize(n)}
                >
                  <span className="pen-size" style={{ width: n + 1, height: n + 1 }} />
                </ToolButton>
              ))}
            </>
          )}
          {editable && wire && (
            <>
              <i />
              <ToolButton name={tr('Подписать связь')} click={() => caption(wire)}>
                <PenLine />
              </ToolButton>
              {wireActions(g, wire).map(({ name, icon, checked, on }) => (
                <ToolButton key={name} name={name} active={checked} click={on}>
                  {icon}
                </ToolButton>
              ))}
            </>
          )}
          {editable && (
            <>
              {block && <i />}
              {block && nodes.length === 1 && block.kind !== 'ink' && (
                <ToolButton name={tr('Изменить текст')} click={() => g.edit(block.id)}>
                  <PenLine />
                </ToolButton>
              )}
              {[...viewActions(view, g.selection()), ...extras].map((action) => (
                <ToolButton key={action.name} name={action.name} shortcut={action.shortcut} click={action.on}>
                  {action.icon}
                </ToolButton>
              ))}
              {g.canDuplicate(nodes) && (
                <ToolButton name={tr('Дублировать')} shortcut={shortcutLabel('duplicate')} click={g.clone}>
                  <Copy />
                </ToolButton>
              )}
              <ToolButton
                name={tr('Убрать с доски')}
                shortcut={shortcutLabel('remove')}
                click={() => g.remove()}
              >
                <Trash2 />
              </ToolButton>
            </>
          )}
        </div>
      )}
      {tool === 'connect' && (
        <div className="board-hint">
          {connecting ? tr('Теперь выбери второй блок') : tr('Выбери два блока по очереди')}
        </div>
      )}
      {tool === 'erase' && (
        <div className="board-hint">{tr('Нажми на объект или обведи его рамкой целиком')}</div>
      )}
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
  const bodies = useBodyQuery(s.api, s.lib, query)
  const found = useMemo(() => {
    const from = all || !shelf.grid.length ? s.lib.items.filter((i) => !i.trashed) : shelf.grid
    return query ? filterByTagQuery(from, query, s.lib, bodies.hits) : from
  }, [s.lib.items, s.lib.folders, s.lib.tags, shelf.grid, query, all, bodies.hits])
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
      aria-label={tr('Материалы для доски')}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.repeat)
          return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
        if (
          e.key === 'Enter' &&
          e.target === input.current &&
          (checked.size || (!bodies.pending && !bodies.error && found.length))
        ) {
          e.preventDefault()
          add(checked.size ? [...checked] : [found[0].id])
        }
      }}
    >
      <div className="board-picker-head">
        <strong>{tr('С полки')}</strong>
        <IconButton label={tr('Закрыть материалы')} className="size-7" onClick={close}>
          <X />
        </IconButton>
      </div>
      <div className="board-query">
        <Search />
        <Input
          ref={input}
          placeholder={tr('Найти материал')}
          aria-label={tr('Найти материал')}
          value={query}
          onChange={(e) => {
            search(e.target.value)
            limit(48)
          }}
        />
        <TagSuggestions
          query={query}
          input={input}
          tags={s.lib.tags}
          onSelect={(value) => {
            search(value)
            limit(48)
          }}
        />
      </div>
      {shelf.scope !== 0 && !!shelf.grid.length && (
        <div className="picker-switch">
          <button aria-pressed={!all} onClick={() => entire(false)}>
            {shelf.scope === -1 ? tr('Входящие') : tr('Эта папка')}
          </button>
          <button aria-pressed={all} onClick={() => entire(true)}>
            {tr('Вся библиотека')}
          </button>
        </div>
      )}
      <div
        className="board-results"
        aria-busy={bodies.pending}
        onScroll={(e) => {
          const box = e.currentTarget
          if (box.scrollTop + box.clientHeight > box.scrollHeight - 200 && found.length > count)
            limit((n) => n + 48)
        }}
      >
        {bodies.pending || bodies.error ? (
          <SearchStatus {...bodies} />
        ) : (
          !found.length && (
            <span className="muted">{query ? tr('Ничего не найдено') : tr('На полке пока пусто')}</span>
          )
        )}
        {found.slice(0, count).map((i) => (
          <button
            key={i.id}
            className="board-match"
            aria-pressed={checked.has(i.id)}
            title={placed.has(i.id) ? tr('Показать на доске') : i.title}
            onClick={() => choose(i)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'copy'
              beginDrag(e, 'board', checked.has(i.id) ? [...checked] : [i.id])
            }}
          >
            <Preview it={i} api={s.api} small />
            <span>
              <strong>{i.title}</strong>
              <small>{placed.has(i.id) ? tr('На доске') : source(i)}</small>
            </span>
            {checked.has(i.id) ? <Check /> : placed.has(i.id) ? <Maximize2 /> : <Plus />}
          </button>
        ))}
      </div>
      {checked.size > 0 && (
        <Button onClick={() => add([...checked])}>
          {tr('Разместить ·') + ' '}
          {checked.size}
        </Button>
      )}
    </aside>
  )
}
