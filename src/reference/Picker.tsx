import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, File, FileText, Globe2, Presentation, Search, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { filePoster } from '../posters'
import { FilePoster } from '../FilePoster'
import { boardCatalog } from '../boardCatalog'
import { cardWindow } from '../cardWindow'
import { language, tr } from '../i18n'
import { alias } from '../model'
import { shelfSearch } from '../shelfSearch'
import { IconButton, RemoteImage, SearchStatus } from '../ui'
import { useBodyQuery } from '../useBodyQuery'
import type { Pin } from './actions'
import { folderPath, type Catalog } from './catalog'

type Group = 'all' | 'board' | 'item'
const stride = 56

export function Picker({
  lib,
  api,
  current,
  add = false,
  choose,
  cancel,
}: Catalog & {
  current?: Pin
  add?: boolean
  choose: (target: Pin) => void
  cancel: () => void
}) {
  const [group, filter] = useState<Group>(add ? 'item' : 'all')
  const [text, search] = useState('')
  const [index, highlight] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [viewport, measure] = useState({ top: 0, height: innerHeight })
  const locale = language()
  const generation = lib.generation ?? lib.identity!
  const catalog = useMemo(
    () => boardCatalog(lib.boards ?? [], lib.folders, tr('Все материалы'), tr('Входящие'), locale),
    [lib.boards, lib.folders, locale]
  )
  const items = useMemo(
    () =>
      shelfSearch(
        lib.items.filter((item) => !item.trashed),
        lib
      ),
    [lib.items, lib.folders, lib.tags]
  )
  const body = useBodyQuery(api, lib, group === 'board' ? '' : text)
  const boards = useMemo(() => {
    if (group === 'item') return []
    const words = alias(text.trim()).split(/\s+/).filter(Boolean)
    return words.length ? catalog.filter((b) => words.every((w) => b.terms.includes(w))) : catalog
  }, [catalog, text, group])
  const cards = useMemo(
    () => (group === 'board' ? [] : items(text, body.hits)),
    [items, group, text, body.hits]
  )
  const count = boards.length + cards.length
  const active = Math.min(index, count - 1)
  const rows = cardWindow(count, 1, stride, viewport.height)
  const { start, end, before, after, overflow } = rows.range(viewport.top + rows.offset(viewport.top))
  const labels = { all: tr('Все'), board: tr('Доски'), item: tr('Материалы') }
  const placeholder = add ? tr('Найти материал') : tr('Найти доску или материал')

  useLayoutEffect(() => {
    const node = list.current!
    const update = () => measure({ top: node.scrollTop, height: node.clientHeight })
    const observer = new ResizeObserver(update)
    observer.observe(node)
    update()
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    list.current!.scrollTop = 0
    measure((v) => (v.top ? { ...v, top: 0 } : v))
    highlight(0)
  }, [text, group])
  function open(at: number) {
    if (at < 0 || at >= count) return
    choose(
      at < boards.length
        ? { kind: 'board', id: boards[at].board.id, generation }
        : { kind: 'item', id: cards[at - boards.length].id, generation }
    )
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (
      e.nativeEvent.isComposing ||
      e.nativeEvent.keyCode === 229 ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey
    )
      return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat && (!body.pending || active < boards.length)) open(active)
      return
    }
    if (!count || !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) return
    e.preventDefault()
    const node = list.current!
    const step = e.key.startsWith('Page') ? Math.max(1, Math.floor(node.clientHeight / stride)) : 1
    const next = Math.max(0, Math.min(count - 1, active + (e.key.endsWith('Up') ? -step : step)))
    highlight(next)
    const top = rows.positionFor(next, 0)
    if (top < node.scrollTop) node.scrollTop = top
    else if (top + stride > node.scrollTop + node.clientHeight)
      node.scrollTop = rows.positionFor(next, node.clientHeight - stride)
  }
  function row(at: number) {
    const board = boards[at]
    const item = board ? undefined : cards[at - boards.length]
    const name = board?.board.name ?? item!.title
    const path = board?.parent ?? folderPath(lib, item!.folder || -1)
    const kind = board ? 'board' : 'item'
    const id = board?.board.id ?? item!.id
    const Icon = board
      ? Presentation
      : item?.kind === 'link'
        ? Globe2
        : item?.kind === 'note'
          ? FileText
          : File
    const poster = item && filePoster(item)
    const selected = current?.kind === kind && current.id === id
    return (
      <button
        key={kind + id}
        id={'reference-' + at}
        type="button"
        className="reference-option"
        role="option"
        aria-selected={at === active}
        aria-posinset={at + 1}
        aria-setsize={count}
        aria-label={name}
        aria-description={labels[kind] + ' · ' + path}
        title={name + '\n' + path}
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => open(at)}
      >
        <div className={'reference-icon ' + kind}>
          {item?.cover ? (
            <RemoteImage key={item.cover} hash={item.cover} api={api} adaptive />
          ) : poster ? (
            <FilePoster file={poster} api={api}>
              <Icon />
            </FilePoster>
          ) : (
            <Icon />
          )}
        </div>
        <span className="reference-caption">
          <strong>{name}</strong>
          <small>{path}</small>
        </span>
        {selected && <Check />}
      </button>
    )
  }
  return (
    <section className="reference-picker" aria-label={tr('Окно референса')}>
      <div className="reference-search">
        <Search />
        <Input
          ref={field}
          autoFocus
          placeholder={placeholder}
          aria-label={placeholder}
          role="combobox"
          aria-controls="reference-results"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-activedescendant={active >= start && active < end ? 'reference-' + active : undefined}
          value={text}
          onChange={(e) => search(e.target.value)}
          onKeyDown={key}
        />
        <IconButton label={tr('Закрыть поиск')} onClick={cancel}>
          <X />
        </IconButton>
      </div>
      <div className="reference-filters" role="group" aria-label={tr('Поиск по всей библиотеке')}>
        {add ? (
          <strong>{tr('Добавить с полки')}</strong>
        ) : (
          (['all', 'board', 'item'] as const).map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={type === group}
              onClick={() => {
                filter(type)
                field.current?.focus()
              }}
            >
              {labels[type]}
            </button>
          ))
        )}
        <small role="status">{body.pending ? tr('Загрузка…') : count.toLocaleString(locale)}</small>
      </div>
      {body.error && <SearchStatus error={body.error} retry={body.retry} />}
      <div
        role="listbox"
        id="reference-results"
        aria-label={placeholder}
        ref={list}
        className="reference-results"
        onScroll={(e) => measure({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      >
        <div
          role="none"
          style={{
            paddingTop: before - rows.offset(viewport.top),
            paddingBottom: after - overflow + rows.offset(viewport.top),
          }}
        >
          {Array.from({ length: end - start }, (_, k) => row(start + k))}
        </div>
      </div>
      {!count && !body.pending && !body.error && (
        <p role="status" className="reference-empty">
          {tr('Ничего не найдено')}
        </p>
      )}
    </section>
  )
}
