import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Expand,
  GripHorizontal,
  Presentation,
  Search,
  X,
} from 'lucide-react'
import { byTitle, images, matches, photos, type Material, type Scene } from './data'
import { Icon, useLab, type Board, type PinRequest } from './ui'
import { limit, magnify, original, PictureView, track, Zoom, type Point } from './picture'

type Source = { board?: string; id?: string; album?: boolean }
type Option = { target: Source; title: string; subtitle: string; images: Material[] }
const tabs = ['Все', 'Доски', 'Материалы'] as const
const cardsOf = (board: Board, materials: Material[]) =>
  board.ids.flatMap((id) => materials.find((m) => m.id === id) ?? [])
function ReferencePicker({ active, select }: { active?: Source; select: (source: Source) => void }) {
  const { materials, boards } = useLab()
  const [query, filter] = useState('')
  const [tab, chooseTab] = useState<(typeof tabs)[number]>('Все')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const rows: Option[] = []
  if (tab !== 'Материалы')
    for (const b of boards) {
      if (!byTitle(b.name).includes(byTitle(query))) continue
      const cards = cardsOf(b, materials)
      if (cards.length)
        rows.push({
          target: { board: b.name },
          title: b.name,
          subtitle: 'Доска · ' + cards.length,
          images: cards.slice(0, 2),
        })
    }
  if (tab !== 'Доски')
    for (const m of materials) {
      if (!matches(m, query)) continue
      rows.push({ target: { id: m.id }, title: m.title, subtitle: m.type + ' · ' + m.folder, images: [m] })
    }
  const normalized = byTitle(query)
  if (normalized) {
    const rank = (row: Option) =>
      byTitle(row.title) === normalized ? 0 : byTitle(row.title).includes(normalized) ? 1 : 2
    rows.sort((a, b) => rank(a) - rank(b))
  }
  useLayoutEffect(() => {
    if (!matchMedia('(pointer:coarse)').matches) input.current?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0)
  }, [tab, query])
  function move(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    if (e.key === 'Enter' && e.target === input.current && rows[0]) {
      e.preventDefault()
      select(rows[0].target)
      return
    }
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    const options = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('.refrow') ?? [])
    if (!options.length) return
    e.preventDefault()
    const pos = options.findIndex((row) => row === e.target)
    if (e.key === 'ArrowUp' && pos === 0) input.current?.focus()
    else
      options[
        e.key === 'ArrowDown' ? (pos + 1) % options.length : pos < 0 ? options.length - 1 : pos - 1
      ]?.focus()
  }
  return (
    <div className="refpicker" onKeyDown={move}>
      <label className="inputline">
        <Search />
        <input
          ref={input}
          aria-label="Найти доску или материал"
          placeholder="Поиск по библиотеке"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        {query && (
          <Icon
            label="Очистить поиск в окне"
            onClick={() => {
              filter('')
              input.current?.focus()
            }}
          >
            <X />
          </Icon>
        )}
      </label>
      <div className="reftabs" role="group" aria-label="Что искать">
        {tabs.map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => {
              chooseTab(name)
              if (!matchMedia('(pointer:coarse)').matches) input.current?.focus()
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="reflist scroll" ref={list}>
        {rows.map(({ title, subtitle, images: covers, target }) => {
          const current = target.board
            ? active?.board === target.board
            : !active?.board && active?.id === target.id
          return (
            <button
              key={target.board ? 'board:' + target.board : target.id}
              className="refrow"
              aria-pressed={current}
              onClick={() => select(target)}
              title={title}
            >
              <div className="refthumb">
                {covers.map((m) => (
                  <img alt="" key={m.id} src={images[m.picture]} />
                ))}
              </div>
              <div>
                <strong>{title}</strong>
                <small>
                  {target.board && <Presentation />}
                  {subtitle}
                </small>
              </div>
              {current && <Check />}
            </button>
          )
        })}
        {!rows.length && (
          <div className="no-refs">
            <span role="status">Ничего не найдено</span>
            <button
              onClick={() => {
                if (tab === 'Все') filter('')
                else chooseTab('Все')
                input.current?.focus()
              }}
            >
              {tab === 'Все' ? 'Очистить запрос' : 'Искать во всей библиотеке'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export function ReferenceWindow({ request, scene }: { request?: PinRequest; scene: Scene }) {
  const { materials, boards, closeReference } = useLab()
  const [source, show] = useState<Source>()
  const [choosing, choose] = useState(false)
  const [lens, adjust] = useState(original)
  const [opacity, tint] = useState(100)
  const [point, setPoint] = useState<Point>()
  const [width, size] = useState(402)
  const [space, bounds] = useState({ w: 870, h: 520 })
  const stage = useRef<HTMLDivElement>(null)
  const handle = useRef<HTMLButtonElement>(null)
  const dragged = useRef(false)
  const board = source?.board ? boards.find((b) => b.name === source.board) : undefined
  const items = board ? cardsOf(board, materials) : source?.album ? photos : materials
  const current = items.findIndex((m) => m.id === source?.id)
  const item = current >= 0 ? items[current] : undefined
  const available = source?.board ? !!board && items.length > 0 : !!item
  const picker = choosing || !available
  const title = item?.title || board?.name || 'Библиотека'
  const panelWidth = Math.max(0, Math.min(Math.max(255, width), space.w - 20, (space.h - 94) * 1.6))
  const panelHeight = panelWidth / 1.6 + 74
  const maxX = Math.max(10, space.w - panelWidth - 10)
  const maxY = Math.max(10, space.h - panelHeight - 10)
  const px = limit(point?.x ?? space.w - panelWidth - 32, 10, maxX)
  const defaultTop = scene === 'look' ? 32 : scene === 'tabs' ? (space.w < 460 ? 174 : 148) : 82
  const py = limit(point?.y ?? defaultTop, 10, maxY)
  useLayoutEffect(() => {
    if (!request) return
    if (request.item || request.board) {
      show({ board: request.board, id: request.item?.id, album: !!request.lens })
      adjust(request.lens ?? original)
    }
    choose(false)
  }, [request])
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const measure = () => bounds({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [request, scene])
  useLayoutEffect(() => {
    if (request && !picker) handle.current?.focus({ preventScroll: true })
  }, [request, picker])
  if (!request) return null
  function select(next: Source) {
    show(next)
    choose(false)
    adjust(original)
    handle.current?.focus({ preventScroll: true })
  }
  function step(n: number) {
    if (!items.length) return
    const index = current < 0 ? (n > 0 ? 0 : items.length - 1) : (current + n + items.length) % items.length
    select({ ...source, id: items[index].id })
  }
  function togglePicker() {
    if (!available) closeReference()
    else choose(!picker)
  }
  function back() {
    if (picker) togglePicker()
    else if (board && item) select({ board: board.name })
    else closeReference()
  }
  function move(x: number, y: number) {
    setPoint({ x: limit(x, 10, maxX), y: limit(y, 10, maxY) })
  }
  function keys(e: KeyboardEvent) {
    // The background scene keeps its shortcuts only while it has focus.
    e.stopPropagation()
    if (e.defaultPrevented || e.nativeEvent.isComposing) return
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK') {
      e.preventDefault()
      if (picker) stage.current?.querySelector<HTMLInputElement>('.refpicker input')?.select()
      else choose(true)
      return
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'Escape') {
      e.preventDefault()
      back()
      return
    }
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return
    if (e.shiftKey && e.code === 'KeyQ') {
      e.preventDefault()
      if (!e.repeat) closeReference()
      return
    }
    if (e.target instanceof HTMLInputElement || picker) return
    if (e.shiftKey && e.key.startsWith('Arrow')) {
      e.preventDefault()
      move(
        px + (e.key === 'ArrowLeft' ? -20 : e.key === 'ArrowRight' ? 20 : 0),
        py + (e.key === 'ArrowUp' ? -20 : e.key === 'ArrowDown' ? 20 : 0)
      )
    } else if (e.key === 'ArrowDown' && e.target === handle.current) {
      e.preventDefault()
      choose(true)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      step(e.key === 'ArrowRight' ? 1 : -1)
    } else if (item && ['+', '=', '-', '0'].includes(e.key)) {
      e.preventDefault()
      adjust(magnify(e.key === '0' ? 1 : lens.zoom + (e.key === '-' ? -0.25 : 0.25)))
    }
  }
  return (
    <div ref={stage} className="refstage">
      <section
        className="refwindow"
        aria-label="Плавающий референс"
        onKeyDown={keys}
        style={{ width: panelWidth, height: panelHeight, left: px, top: py }}
      >
        <div className="dragbar">
          {board && item && !picker && (
            <Icon label="Вернуться к доске" onClick={() => select({ board: board.name })}>
              <ArrowLeft />
            </Icon>
          )}
          <button
            className="draghandle"
            ref={handle}
            aria-label={picker ? 'Закрыть выбор' : 'Выбрать доску или материал'}
            aria-expanded={picker}
            title={title + ' · Нажми для выбора, перетащи для перемещения'}
            onPointerDown={(e) => {
              dragged.current = false
              track(e, (x, y) => {
                if (!dragged.current && Math.hypot(x, y) < 4) return
                dragged.current = true
                move(px + x, py + y)
              })
            }}
            onClick={(e) => {
              if (e.detail === 0 || !dragged.current) togglePicker()
            }}
          >
            <GripHorizontal />
            <span aria-live="polite">{picker ? 'Библиотека' : title}</span>
            {picker ? <ChevronUp /> : <ChevronDown />}
          </button>
          {!picker && (
            <Icon
              label="Вернуть размер и положение"
              onClick={() => {
                setPoint(undefined)
                size(402)
                adjust(original)
                tint(100)
              }}
            >
              <Expand />
            </Icon>
          )}
          <Icon label="Открепить" title="Скрыть окно · Shift+Q" onClick={closeReference}>
            <X />
          </Icon>
        </div>
        {picker ? (
          <ReferencePicker active={source} select={select} />
        ) : (
          <>
            <div className="refcontent">
              {item ? (
                <PictureView
                  item={item}
                  lens={lens}
                  change={adjust}
                  step={items.length > 1 ? step : undefined}
                  opacity={opacity}
                />
              ) : (
                <div className="refboard scroll" style={{ opacity: opacity / 100 }} aria-label={board?.name}>
                  {items.map((card) => (
                    <button
                      key={card.id}
                      onClick={() => select({ ...source, id: card.id })}
                      title={card.title}
                    >
                      <img src={images[card.picture]} alt="" />
                      <span>{card.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="dragfoot">
              <label>
                <input
                  type="range"
                  min="15"
                  max="100"
                  step="1"
                  value={opacity}
                  aria-label="Непрозрачность"
                  onChange={(e) => tint(+e.target.value)}
                />
                <output>{opacity}%</output>
              </label>
              {item ? (
                <Zoom lens={lens} change={adjust} />
              ) : (
                <button className="browseboard" onClick={() => step(1)}>
                  Листать · {items.length}
                  <ArrowRight />
                </button>
              )}
              <button
                className="resize"
                aria-label="Размер окна"
                title="Перетащи угол или измени размер стрелками"
                onKeyDown={(e) => {
                  if (e.key.startsWith('Arrow') && !e.shiftKey) {
                    e.preventDefault()
                    size(
                      limit(
                        panelWidth + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 24 : -24),
                        255,
                        space.w - 20
                      )
                    )
                  }
                }}
                onPointerDown={(e) =>
                  track(e, (x, y) =>
                    size(
                      limit(panelWidth + (Math.abs(x) > Math.abs(y) ? x : y * 1.6), 255, space.w - px - 10)
                    )
                  )
                }
              />
            </div>
          </>
        )}
      </section>
    </div>
  )
}
