import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, History, PanelLeft, Pin, Plus, Search, SquarePlus, X } from 'lucide-react'
import { images, macStudy, matches, places, project, root } from './data'
import { Button, Dialog, Empty, Icon, useKey, useLab } from './ui'
import { limit, original, track, Zoom } from './picture'
import { Glyph, PlacePicker, type Place } from './place-picker'

const blank = (key: string) => ({ key, query: '', selected: '', lens: original })
type Tab = ReturnType<typeof blank>
type Open = 'here' | 'new' | 'background'
type Closed = { tab: Tab; position: number; offset: number }

// Tabs keep lightweight view state. Only the active destination renders its contents.
export function Places() {
  const { boards, materials, openReference } = useLab()
  const folders = [root, ...places].map((name) => ({
    key: 'shelf/' + name,
    name,
    board: false,
    items: materials.filter((m) => name === root || m.folder === name),
  }))
  const scenes = boards.map((b) => ({
    key: 'board/' + b.name,
    name: b.name,
    board: true,
    items: b.ids.flatMap((id) => materials.find((m) => m.id === id) ?? []),
  }))
  const all = [...folders, ...scenes]
  const find = (key: string) => all.find((p) => p.key === key)
  const first = 'shelf/' + project
  const [views, setViews] = useState<Tab[]>([blank(first)])
  const [history, remember] = useState([first])
  const [drawer, openDrawer] = useState(false)
  const [picking, pick] = useState(false)
  const [closed, setClosed] = useState<Closed[]>([])
  const tabs = views.filter((t) => find(t.key))
  if (!tabs.length) tabs.push(blank(first))
  const active = history.find((k) => tabs.some((t) => t.key === k)) ?? tabs[0].key
  const tab = tabs.find((t) => t.key === active)!
  const place = find(active)!
  const recent = closed.filter((c) => find(c.tab.key) && !tabs.some((t) => t.key === c.tab.key))
  const previous = recent.length ? find(recent[0].tab.key) : undefined
  const options = place.items.filter((m) => matches(m, tab.query))
  const selected = options.find((m) => m.id === tab.selected)
  const strip = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const offsets = useRef(new Map<string, number>())
  const focusTab = useRef(false)
  function update(patch: Partial<Tab>) {
    setViews(tabs.map((t) => (t === tab ? { ...t, ...patch } : t)))
  }
  function savePosition() {
    if (viewport.current) offsets.current.set(active, viewport.current.scrollTop)
  }
  function visit(key: string, mode: Open = 'here') {
    savePosition()
    const existing = tabs.some((t) => t.key === key)
    if (!existing) {
      setClosed(recent.filter((c) => c.tab.key !== key))
      if (mode === 'here') {
        offsets.current.delete(active)
        setViews(tabs.map((t) => (t.key === active ? blank(key) : t)))
      } else setViews([...tabs, blank(key)])
    }
    openDrawer(false)
    pick(false)
    if (mode === 'background' && !existing) return
    if (mode === 'new') focusTab.current = true
    remember([
      key,
      ...history.filter(
        (k) => k !== key && (existing || mode !== 'here' || k !== active) && tabs.some((t) => t.key === k)
      ),
    ])
  }
  function close(key: string, keyboard = false) {
    if (tabs.length === 1) return
    focusTab.current = keyboard
    const position = tabs.findIndex((t) => t.key === key)
    const offset = (key === active ? viewport.current?.scrollTop : undefined) ?? offsets.current.get(key) ?? 0
    setClosed([{ tab: tabs[position], position, offset }, ...recent].slice(0, 10))
    offsets.current.delete(key)
    setViews(tabs.filter((t) => t.key !== key))
    remember(history.filter((k) => k !== key))
  }
  function restore() {
    if (!previous) return
    savePosition()
    const [{ tab, position, offset }, ...rest] = recent
    const items = [...tabs]
    items.splice(position, 0, tab)
    offsets.current.set(tab.key, offset)
    setViews(items)
    remember([tab.key, ...history.filter((key) => key !== tab.key)])
    setClosed(rest)
    focusTab.current = true
    pick(false)
  }
  useLayoutEffect(() => {
    const button = strip.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')
    button?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (focusTab.current) {
      const target = button || heading.current
      target?.focus({ preventScroll: true })
      focusTab.current = false
    }
  }, [active, tabs.length, picking])
  useLayoutEffect(() => {
    if (viewport.current) viewport.current.scrollTop = offsets.current.get(active) ?? 0
  }, [active])
  function filter(query: string) {
    offsets.current.delete(active)
    viewport.current?.scrollTo(0, 0)
    update({ query, selected: '' })
  }
  function onTabKey(e: KeyboardEvent, key: string) {
    if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const index = tabs.findIndex((t) => t.key === key)
    if (e.key === 'Delete') {
      e.preventDefault()
      close(key, true)
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? tabs.length - 1
          : (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    focusTab.current = tabs[next].key !== active
    visit(tabs[next].key)
  }
  useKey((e) => {
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK' && search.current) {
      e.preventDefault()
      search.current.focus()
      search.current.select()
    }
    if (e.key === 'Escape') {
      if (e.target === search.current && tab.query) filter('')
      else if (selected) update({ selected: '' })
    }
  })
  function group(title: string, destinations: Place[]) {
    return (
      <>
        <h3>{title}</h3>
        {destinations.map((p) => {
          const opened = tabs.some((t) => t.key === p.key)
          return (
            <div key={p.key} className={'placerow' + (p.key === active ? ' current' : '')}>
              <button
                title={p.name}
                aria-current={p.key === active ? 'page' : undefined}
                onClick={(e) => visit(p.key, e.metaKey || e.ctrlKey ? 'background' : 'here')}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault()
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault()
                    visit(p.key, 'background')
                  }
                }}
                onKeyDown={(e) => {
                  if (!e.nativeEvent.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault()
                    visit(p.key, 'new')
                  }
                }}
              >
                <Glyph place={p} />
                <span>{p.name}</span>
              </button>
              {opened ? (
                <small>{p.items.length}</small>
              ) : (
                <Icon label={'Открыть в новой вкладке · ' + p.name} onClick={() => visit(p.key, 'new')}>
                  <SquarePlus />
                </Icon>
              )}
            </div>
          )
        })}
      </>
    )
  }
  const nav = (
    <nav aria-label="Папки и доски" className="placesnav scroll">
      {group('Папки', folders)}
      {group('Доски', scenes)}
    </nav>
  )
  const move = (x: number, y: number) =>
    update({ lens: { ...tab.lens, delta: { x: limit(x, -0.45, 0.45), y: limit(y, -0.45, 0.45) } } })
  const { zoom, delta } = tab.lens
  const pin = () => openReference(place.board ? { board: place.name, item: selected } : { item: selected })
  const controls = (
    <div className="tabtools">
      {previous && (
        <Icon
          data-place-action="restore"
          label="Вернуть закрытую вкладку"
          title={'Вернуть «' + previous.name + '»' + (macStudy ? ' · ⇧⌘T' : '')}
          aria-keyshortcuts={macStudy ? 'Meta+Shift+T' : undefined}
          onClick={restore}
        >
          <History />
        </Icon>
      )}
      <Icon
        data-place-action="new"
        label="Новая вкладка"
        aria-haspopup="dialog"
        title={macStudy ? 'Новая вкладка · ⌘T' : 'Новая вкладка'}
        aria-keyshortcuts={macStudy ? 'Meta+T' : undefined}
        onClick={() => pick(true)}
      >
        <Plus />
      </Icon>
    </div>
  )
  return (
    <div className="panel places">
      <aside className="placestree">
        <div className="brand">
          <img alt="" src={images.logo} />
          Polka
        </div>
        {nav}
      </aside>
      <div className="placebody">
        {tabs.length > 1 && (
          <div className="tabrail">
            <div className="placetabs" ref={strip} role="tablist" aria-label="Открытые места">
              {tabs.map(({ key }, i) => {
                const p = find(key)!
                return (
                  <div
                    key={key}
                    className={'placetab' + (active === key ? ' active' : '')}
                    role="presentation"
                  >
                    <button
                      type="button"
                      role="tab"
                      id={'location-' + i}
                      aria-selected={active === key}
                      aria-controls="place-panel"
                      tabIndex={active === key ? 0 : -1}
                      title={p.name}
                      onClick={() => visit(key)}
                      onKeyDown={(e) => onTabKey(e, key)}
                      onMouseDown={(e) => {
                        if (e.button === 1) e.preventDefault()
                      }}
                      onAuxClick={(e) => {
                        if (e.button === 1) {
                          e.preventDefault()
                          close(key)
                        }
                      }}
                    >
                      <Glyph place={p} />
                      <span>{p.name}</span>
                    </button>
                    <Icon
                      data-place-action={active === key ? 'close' : undefined}
                      label={'Закрыть вкладку · ' + p.name}
                      title={'Закрыть вкладку · ' + p.name + (active === key && macStudy ? ' · ⌘W' : '')}
                      aria-keyshortcuts={active === key && macStudy ? 'Meta+W' : undefined}
                      onClick={(e) => close(key, e.detail === 0)}
                    >
                      <X />
                    </Icon>
                  </div>
                )
              })}
            </div>
            {controls}
          </div>
        )}
        <section
          id="place-panel"
          className="placepanel"
          role={tabs.length > 1 ? 'tabpanel' : undefined}
          aria-label={place.name}
        >
          <header className="placebar">
            <Icon className="placemenu" label="Папки и доски" onClick={() => openDrawer(true)}>
              <PanelLeft />
            </Icon>
            <div className="placename">
              <h1 tabIndex={-1} ref={heading} title={place.name}>
                {place.name}
              </h1>
              <span>
                {place.board ? 'Доска' : 'Материалы'} · {options.length}
              </span>
            </div>
            {!place.board && (
              <label className="inputline">
                <Search />
                <input
                  ref={search}
                  value={tab.query}
                  onChange={(e) => filter(e.target.value)}
                  aria-label="Поиск в этой вкладке"
                  placeholder="Поиск"
                />
                {tab.query && (
                  <Icon
                    label="Очистить фильтр вкладки"
                    onClick={() => {
                      filter('')
                      search.current?.focus()
                    }}
                  >
                    <X />
                  </Icon>
                )}
              </label>
            )}
            {(place.board || selected) && (
              <Icon label={selected ? 'Закрепить выбранный материал' : 'Закрепить доску'} onClick={pin}>
                <Pin />
              </Icon>
            )}
            {tabs.length === 1 && controls}
          </header>
          {place.board ? (
            <div
              className="placecanvas"
              tabIndex={0}
              role="region"
              aria-label="Обзор доски"
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget || !e.key.startsWith('Arrow')) return
                e.preventDefault()
                move(
                  delta.x + (e.key === 'ArrowLeft' ? -0.06 : e.key === 'ArrowRight' ? 0.06 : 0),
                  delta.y + (e.key === 'ArrowUp' ? -0.06 : e.key === 'ArrowDown' ? 0.06 : 0)
                )
              }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button,.zoomset')) return
                const { clientWidth: w, clientHeight: h } = e.currentTarget
                track(e, (x, y) => move(delta.x + x / w, delta.y + y / h))
              }}
            >
              <div
                className="placecamera"
                style={{
                  transform: 'translate(' + delta.x * 100 + '%,' + delta.y * 100 + '%) scale(' + zoom + ')',
                }}
              >
                {options.map((m, i) => (
                  <button
                    key={m.id}
                    aria-pressed={m === selected}
                    title={m.title}
                    onClick={() => update({ selected: m === selected ? '' : m.id })}
                    style={{ transform: 'translateY(' + (i % 2 ? 7 : -7) + '%)' }}
                  >
                    <img src={images[m.picture]} alt="" />
                    <strong>{m.title}</strong>
                  </button>
                ))}
              </div>
              <Zoom lens={tab.lens} change={(lens) => update({ lens })} />
            </div>
          ) : (
            <div
              key={active}
              ref={viewport}
              className="placegrid scroll"
              onScroll={(e) => {
                if (e.currentTarget.clientHeight) offsets.current.set(active, e.currentTarget.scrollTop)
              }}
            >
              {options.map((m) => (
                <button
                  key={m.id}
                  aria-pressed={m === selected}
                  onClick={() => update({ selected: m === selected ? '' : m.id })}
                >
                  <div>
                    <img src={images[m.picture]} alt="" />
                    {m === selected && (
                      <span>
                        <Check />
                      </span>
                    )}
                  </div>
                  <strong>{m.title}</strong>
                  <small>
                    {m.type} · {m.folder}
                  </small>
                </button>
              ))}
              {!options.length && (
                <Empty caption="В этой вкладке ничего не найдено">
                  <Button onClick={() => filter('')}>Сбросить поиск</Button>
                </Empty>
              )}
            </div>
          )}
        </section>
      </div>
      {picking && (
        <PlacePicker
          places={all}
          open={tabs.map((t) => t.key)}
          active={active}
          previous={previous?.name}
          restore={restore}
          choose={(key) => visit(key, 'new')}
          cancel={() => pick(false)}
        />
      )}
      {drawer && (
        <Dialog title="Папки и доски" close={() => openDrawer(false)} className="placedrawer">
          {nav}
        </Dialog>
      )}
    </div>
  )
}
