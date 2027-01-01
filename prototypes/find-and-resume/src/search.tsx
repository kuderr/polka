import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Folder,
  Globe2,
  Presentation,
  Search,
  X,
} from 'lucide-react'
import { byTitle, images, matches, places, project, root, words, type Material } from './data'
import { Arrows, Button, Dialog, Empty, Icon, Tags, useKey, useLab } from './ui'
function hits(value: string, tokens: string[]) {
  const str = byTitle(value)
  const result: { start: number; end: number }[] = []
  let pos = 0
  while (pos < str.length && tokens.length) {
    const next = tokens
      .map((w) => ({ w, at: str.indexOf(w, pos) }))
      .filter((r) => r.at >= 0)
      .sort((a, b) => a.at - b.at)[0]
    if (!next) break
    pos = next.at + next.w.length
    result.push({ start: next.at, end: pos })
  }
  return result
}
function Highlight({ text, tokens, at = -1 }: { text: string; tokens: string[]; at?: number }) {
  const all = hits(text, tokens)
  return (
    <>
      {all.map(({ start, end }, i) => (
        <span key={start}>
          {text.slice(all[i - 1]?.end || 0, start)}
          <mark className={at === i ? 'current' : ''}>{text.slice(start, end)}</mark>
        </span>
      ))}
      {text.slice(all.at(-1)?.end || 0)}
    </>
  )
}
function snippet(m: Material, terms: string[]) {
  const s = [m.intro, ...m.sections.flat(), m.source || ''].find((p) => hits(p, terms).length) || m.intro
  const i = hits(s, terms)[0]?.start || 0
  const start = i < 21 ? 0 : s.indexOf(' ', i - 21) + 1
  return (start ? '…' : '') + s.slice(start, start + 115)
}
export function SearchScene() {
  const { showBoard, materials: library } = useLab()
  const [query, update] = useState('туман')
  const [scope, setScope] = useState(root)
  const [open, more] = useState(false)
  const [address, showAddress] = useState(false)
  const [picked, select] = useState('fog')
  const [reset, bump] = useState(0)
  const [detail, show] = useState(false)
  const [hit, seek] = useState(0)
  const input = useRef<HTMLInputElement>(null),
    note = useRef<HTMLDivElement>(null),
    box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)
  const scopeButton = useRef<HTMLButtonElement>(null)
  const focusText = useRef(false)
  const lastPosition = useRef({ key: '', top: 0, width: 0, height: 0 })
  const f = library.filter((m) => matches(m, query))
  const results = f.filter((m) => scope === root || scope === m.folder)
  const item = results.find((m) => m.id === picked) || (results[0] as Material | undefined)
  const tokens = words(query)
  const folderHit = item && item.folder !== 'Входящие' && hits(item.folder, tokens).length > 0
  const parts = item ? [item.title, item.intro, ...item.sections.flat(), item.source || ''] : []
  const totals = parts.map((s) => hits(s, tokens).length)
  const count = totals.reduce((a, b) => a + b, 0)
  const mark = (n: number) => (
    <Highlight text={parts[n]} tokens={tokens} at={hit - totals.slice(0, n).reduce((a, b) => a + b, 0)} />
  )
  function move(delta: number) {
    if (count) seek((i) => (i + delta + count) % count)
  }
  function change(value: string) {
    update(value)
    select('')
    seek(0)
    show(false)
  }
  function setPlace(name: string) {
    setScope(name)
    select('')
    seek(0)
    show(false)
    more(false)
    input.current?.focus()
  }
  function choose(m: Material) {
    focusText.current = true
    select(m.id)
    seek(0)
    show(true)
    more(false)
    bump((n) => n + 1)
  }
  const returning = useRef(false)
  function back() {
    returning.current = true
    show(false)
  }
  useLayoutEffect(() => {
    if (!detail && returning.current) {
      returning.current = false
      box.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
    }
  }, [detail])
  useLayoutEffect(() => {
    const el = note.current
    if (!el) return
    if (focusText.current && detail) {
      focusText.current = false
      el.focus({ preventScroll: true })
    }
    const key = JSON.stringify([item?.id, hit, query, scope, reset])
    const intoView = () => {
      if (!el.clientHeight || !el.clientWidth) return
      const old = lastPosition.current
      if (old.key === key && old.width === el.clientWidth && old.height === el.clientHeight) {
        el.scrollTop = old.top
        return
      }
      const found = el.querySelector('mark.current')
      if (found) {
        const b = found.getBoundingClientRect(),
          r = el.getBoundingClientRect()
        const pos = b.top - r.top + el.scrollTop
        const section = found.closest('section')
        const heading = section ? section.getBoundingClientRect().top - r.top + el.scrollTop : 0
        el.scrollTop =
          pos < el.clientHeight * 0.56 ? 0 : pos - heading < el.clientHeight * 0.64 ? heading - 18 : pos - 42
      } else el.scrollTop = 0
      lastPosition.current = { key, top: el.scrollTop, width: el.clientWidth, height: el.clientHeight }
    }
    intoView()
    const observer = new ResizeObserver(intoView)
    observer.observe(el)
    document.fonts.ready.then(() => {
      if (note.current === el) intoView()
    })
    return () => observer.disconnect()
  }, [item?.id, hit, query, detail, scope, reset])
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => {
      if (!field.current?.contains(e.target as Node)) more(false)
    }
    window.addEventListener('pointerdown', out)
    return () => window.removeEventListener('pointerdown', out)
  }, [open])
  useKey((e) => {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
      e.preventDefault()
      input.current?.focus()
      input.current?.select()
      return
    }
    if (e.key === 'Escape') {
      if (open) {
        more(false)
        scopeButton.current?.focus()
      } else if (detail) back()
      else if (query) {
        change('')
        input.current?.focus()
      }
      return
    }
    const fromInput = e.target === input.current
    const inResults = e.target instanceof Element && box.current?.contains(e.target)
    if (e.key === 'Enter' && (fromInput || inResults) && item && (e.ctrlKey || e.metaKey) && item.source) {
      e.preventDefault()
      showAddress(true)
      return
    }
    if (e.altKey || e.metaKey || e.ctrlKey) return
    if (e.key === 'Enter' && fromInput && item) {
      e.preventDefault()
      choose(item)
      return
    }
    if (e.key === 'Enter' && e.target === note.current) {
      e.preventDefault()
      move(e.shiftKey ? -1 : 1)
      return
    }
    if (e.shiftKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    const step = e.key === 'ArrowDown' ? 1 : -1
    if (
      e.target === scopeButton.current ||
      (open && e.target instanceof Element && e.target.closest('.scopes'))
    ) {
      e.preventDefault()
      if (!open) more(true)
      const active = e.target
      requestAnimationFrame(() => {
        const buttons = Array.from(field.current?.querySelectorAll<HTMLButtonElement>('.scopes button') ?? [])
        const index = buttons.findIndex((b) => b === active)
        if (buttons.length)
          buttons[
            index < 0
              ? step === 1
                ? 0
                : buttons.length - 1
              : (index + step + buttons.length) % buttons.length
          ]?.focus()
      })
      return
    }
    if (!item || (!fromInput && !inResults) || open) return
    e.preventDefault()
    const rows = box.current?.querySelectorAll<HTMLButtonElement>('button')
    const ix = fromInput ? (step === 1 ? 0 : results.length - 1) : results.indexOf(item) + step
    if (ix < 0) input.current?.focus()
    else if (rows?.[ix]) {
      if (detail && matchMedia('(max-width:760px)').matches) show(false)
      const next = rows[ix]
      const focus = () => {
        next.focus({ preventScroll: true })
        next.scrollIntoView({ block: 'nearest' })
      }
      if (next.offsetWidth) focus()
      else requestAnimationFrame(focus)
    }
  })
  return (
    <div className={'panel find ' + (detail && item ? 'has-detail' : '')}>
      <header className="appbar findbar">
        <div className="brand">
          <img alt="" src={images.logo} />
          Polka
        </div>
        <ChevronRight size={14} className="crumbsep" />
        <div
          className="findbox"
          ref={field}
          onBlur={(e) => {
            if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) more(false)
          }}
        >
          <Search />
          <input
            aria-label="Поиск материалов"
            placeholder="Название, текст, адрес или #тег"
            value={query}
            ref={input}
            onChange={(e) => change(e.target.value)}
            onFocus={() => more(false)}
          />
          {query && (
            <Icon
              label="Очистить запрос"
              className="clear"
              onClick={() => {
                change('')
                input.current?.focus()
              }}
            >
              <X />
            </Icon>
          )}
          <button
            className="scope"
            ref={scopeButton}
            aria-expanded={open}
            title={scope}
            aria-label={'Область поиска · ' + scope}
            onClick={() => more(!open)}
          >
            {scope === root ? <Globe2 /> : <Folder />}
            <span>{scope}</span>
            <ChevronDown />
          </button>
          {open && (
            <div className="dropdown scopes">
              {[root, ...places].map((name) => (
                <button key={name} aria-pressed={name === scope} onClick={() => setPlace(name)}>
                  {name === root ? <Globe2 /> : <Folder />}
                  <span>{name}</span>
                  <small>{f.filter((m) => name === root || m.folder === name).length}</small>
                  {scope === name && <Check />}
                </button>
              ))}
            </div>
          )}
        </div>
        {item && (
          <Button className="primary desktopBoard" onClick={() => showBoard(item)}>
            <Presentation />
            На доску
          </Button>
        )}
      </header>
      {address && item?.source && (
        <Dialog title="Адрес источника" close={() => showAddress(false)}>
          <div className="bodypad sourceaddress">
            <strong>{item.title}</strong>
            <textarea
              data-start=""
              rows={4}
              readOnly
              aria-label="Адрес источника"
              value={item.source}
              onFocus={(e) => e.currentTarget.select()}
            />
            <p>Демо работает без сети. В Polka эта команда откроет источник.</p>
          </div>
        </Dialog>
      )}
      {!item ? (
        <Empty caption={f.length ? 'В «' + scope + '» совпадений нет' : 'Ничего не найдено'}>
          {f.length ? (
            <Button className="primary" onClick={() => setPlace(root)}>
              <Globe2 />
              Искать везде · {f.length}
            </Button>
          ) : (
            <Button
              onClick={() => {
                change('')
                input.current?.focus()
              }}
            >
              Сбросить поиск
            </Button>
          )}
        </Empty>
      ) : (
        <div className="findbody">
          <aside className="results">
            <div className="resulttitle">
              <h2>{query ? 'Результаты' : 'Материалы'}</h2>
              <span aria-live="polite">{results.length}</span>
            </div>
            <div className="resultlist scroll" ref={box}>
              {results.map((m) => (
                <button
                  key={m.id}
                  aria-pressed={m.id === item?.id}
                  onFocus={() => {
                    if (m.id !== item.id) {
                      select(m.id)
                      seek(0)
                    }
                  }}
                  onClick={() => choose(m)}
                >
                  <img alt="" src={images[m.picture]} />
                  <div>
                    <h3>
                      <Highlight text={m.title} tokens={tokens} />
                    </h3>
                    <span>
                      <Highlight text={snippet(m, tokens)} tokens={tokens} />
                    </span>
                    <small>
                      {m.type} · <Highlight text={m.folder} tokens={m.folder === 'Входящие' ? [] : tokens} />
                    </small>
                  </div>
                </button>
              ))}
            </div>
            <div className="resultfoot">
              {scope === root ? (
                <button
                  onClick={() => {
                    setPlace(project)
                  }}
                >
                  <Folder />
                  {project} <span>{f.filter((i) => i.folder === project).length}</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    setPlace(root)
                  }}
                >
                  <Globe2 />
                  {root}
                  <span>{f.length}</span>
                </button>
              )}
            </div>
          </aside>
          <article className="reading">
            <div className="readheader">
              <Icon className="backresults" label="К результатам" onClick={back}>
                <ArrowLeft />
              </Icon>
              <div className="path">
                <Folder />
                <span>
                  <Highlight text={item.folder} tokens={folderHit ? tokens : []} />
                </span>
                <ChevronRight />
                {item.type}
              </div>
              {count > 0 && <Arrows value={hit} count={count} onMove={move} />}
              <Button className="primary mobileBoard" onClick={() => showBoard(item)}>
                <Presentation />
                На доску
              </Button>
            </div>
            <div className="readcover">
              <img key={item.id} alt={item.title} src={images[item.picture]} />
            </div>
            <div className="paperheading">
              {folderHit && (
                <small className="foldermatch">
                  <Folder size={14} />
                  <Highlight text={item.folder} tokens={tokens} />
                </small>
              )}
              <h1>{mark(0)}</h1>
              <Tags m={item} />
            </div>
            <div
              className="notescroll scroll"
              ref={note}
              tabIndex={0}
              role="region"
              aria-label={'Текст · ' + item.title}
              onScroll={(e) => {
                if (e.currentTarget.clientHeight) lastPosition.current.top = e.currentTarget.scrollTop
              }}
            >
              <p>{mark(1)}</p>
              {item.sections.map(([head], i) => (
                <section key={head}>
                  <h3>{mark(2 + 2 * i)}</h3>
                  <p>{mark(3 + 2 * i)}</p>
                </section>
              ))}
              {item.source && (
                <button className="sourcefield" onClick={() => showAddress(true)}>
                  <ExternalLink size={15} />
                  <span>{mark(parts.length - 1)}</span>
                </button>
              )}
              <div className="noteend">{item.title}</div>
            </div>
          </article>
        </div>
      )}
    </div>
  )
}
