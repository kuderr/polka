import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CornerDownLeft, Folder, Inbox, Library, Presentation, Undo2, Search, X } from 'lucide-react'
import { byTitle, macStudy, root, type Material } from './data'
import { Dialog, Empty, Icon } from './ui'

export type Place = { key: string; name: string; board: boolean; items: Material[] }
export function Glyph({ place }: { place: Place }) {
  const Icon = place.board
    ? Presentation
    : place.name === root
      ? Library
      : place.name === 'Входящие'
        ? Inbox
        : Folder
  return <Icon />
}

const types = ['Все', 'Папки', 'Доски'] as const
type Picker = {
  places: Place[]
  open: string[]
  active: string
  previous?: string
  restore: () => void
  choose: (key: string) => void
  cancel: () => void
}

export function PlacePicker({ places, open, active, previous, restore, choose, cancel }: Picker) {
  const [query, filter] = useState('')
  const [type, group] = useState<(typeof types)[number]>('Все')
  const [index, highlight] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const term = byTitle(query)
  const rank = (p: Place) => (byTitle(p.name) === term ? 0 : byTitle(p.name).startsWith(term) ? 1 : 2)
  const rows = places
    .filter((p) => (type === 'Все' || p.board === (type === 'Доски')) && byTitle(p.name).includes(term))
    .sort((a, b) => rank(a) - rank(b) || Number(open.includes(a.key)) - Number(open.includes(b.key)))
  const selected = Math.min(index, rows.length - 1)
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [type, query])
  useLayoutEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected, query, type])
  function move(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !rows.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) choose(rows[selected].key)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      highlight((selected + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
    }
  }
  function update(value: string) {
    filter(value)
    highlight(0)
  }
  return (
    <Dialog title="Новая вкладка" close={cancel} className="placepicker">
      <div className="placefilter">
        <label className="inputline">
          <Search />
          <input
            data-start
            ref={input}
            role="combobox"
            aria-label="Найти папку или доску"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls={id}
            aria-activedescendant={selected >= 0 ? id + '-' + selected : undefined}
            placeholder="Найти папку или доску"
            value={query}
            onKeyDown={move}
            onChange={(e) => update(e.target.value)}
          />
          {query && (
            <Icon
              label="Очистить поиск мест"
              onClick={() => {
                update('')
                input.current?.focus()
              }}
            >
              <X />
            </Icon>
          )}
        </label>
        <div role="group" aria-label="Где искать" className="reftabs">
          {types.map((t) => (
            <button
              key={t}
              aria-pressed={t === type}
              onClick={() => {
                group(t)
                highlight(0)
                if (!matchMedia('(pointer:coarse)').matches) input.current?.focus()
              }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="placechoices scroll" ref={list} id={id} role="listbox" aria-label="Папки и доски">
        {rows.map((p, i) => (
          <button
            type="button"
            className="placechoice"
            role="option"
            aria-selected={i === selected}
            tabIndex={-1}
            key={p.key}
            id={id + '-' + i}
            title={p.name}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(p.key)}
          >
            <Glyph place={p} />
            <span>{p.name}</span>
            {open.includes(p.key) ? (
              <small>{p.key === active ? 'Текущая' : 'Уже открыта'}</small>
            ) : (
              <small>{p.items.length}</small>
            )}
            <CornerDownLeft aria-hidden="true" />
          </button>
        ))}
      </div>
      {!rows.length && (
        <div role="status">
          <Empty caption="Ничего не найдено">Попробуйте другое название</Empty>
        </div>
      )}
      {previous && (
        <button
          className="placeundo"
          data-place-action="restore"
          onClick={restore}
          title={'Вернуть вкладку · ' + previous}
        >
          <Undo2 />
          <span>Вернуть «{previous}»</span>
          {macStudy && <kbd>⇧⌘T</kbd>}
        </button>
      )}
    </Dialog>
  )
}
