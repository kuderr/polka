import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  Globe2,
  Presentation,
  Search,
  X,
} from 'lucide-react'
import { byTitle, images, library, matches, places, project, root, words, type Material } from './data'
import { Arrows, Button, Empty, Icon, Tags, editing, useKey, useLab } from './ui'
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
  const s = [m.intro, ...m.sections.flat()].find((p) => hits(p, terms).length) || m.intro
  const i = hits(s, terms)[0]?.start || 0
  const start = i < 21 ? 0 : s.indexOf(' ', i - 21) + 1
  return (start ? '…' : '') + s.slice(start, start + 115)
}
export function SearchScene() {
  const { showBoard } = useLab()
  const [query, update] = useState('туман')
  const [scope, setScope] = useState(root)
  const [open, more] = useState(false)
  const [picked, select] = useState('fog')
  const [reset, bump] = useState(0)
  const [detail, show] = useState(false)
  const [hit, seek] = useState(0)
  const input = useRef<HTMLInputElement>(null),
    note = useRef<HTMLDivElement>(null),
    box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)
  const f = library.filter((m) => matches(m, query))
  const results = f.filter((m) => scope === root || scope === m.folder)
  const item = results.find((m) => m.id === picked) || (results[0] as Material | undefined)
  const tokens = words(query)
  const parts = item ? [item.title, item.intro, ...item.sections.flat()] : []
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
  function choose(m: Material) {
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
    const intoView = () => {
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
      input.current?.select()
      return
    }
    if (e.key === 'Escape') {
      if (open) more(false)
      else if (detail) back()
      else if (query) change('')
      return
    }
    if (e.key === 'Enter' && e.target === input.current && item) {
      e.preventDefault()
      choose(item)
      input.current?.blur()
      return
    }
    if (
      !editing(e) &&
      e.key === 'Enter' &&
      (!(e.target instanceof HTMLButtonElement) || (e.target.closest('.resultlist') && detail))
    ) {
      e.preventDefault()
      move(e.shiftKey ? -1 : 1)
    }
    if (
      (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
      results.length &&
      item &&
      (!editing(e) || e.target === input.current)
    ) {
      if (open) return
      e.preventDefault()
      const ix = (results.indexOf(item) + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
      select(results[ix].id)
      seek(0)
      box.current?.querySelectorAll('button')[ix]?.scrollIntoView({ block: 'nearest' })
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
        <div className="findbox" ref={field}>
          <Search />
          <input
            aria-label="Поиск материалов"
            placeholder="Поиск по названию, заметке или #тегу"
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
            aria-expanded={open}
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
                <button
                  key={name}
                  onClick={() => {
                    setScope(name)
                    select('')
                    seek(0)
                    show(false)
                    more(false)
                    input.current?.focus()
                  }}
                >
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
      <div className="findbody">
        <aside className="results">
          <div className="resulttitle">
            <h2>{query ? 'Результаты' : 'Материалы'}</h2>
            <span aria-live="polite">{results.length}</span>
          </div>
          <div className="resultlist scroll" ref={box}>
            {results.map((m) => (
              <button key={m.id} aria-pressed={m.id === item?.id} onClick={() => choose(m)}>
                <img alt="" src={images[m.picture]} />
                <div>
                  <h3>{m.title}</h3>
                  <span>
                    <Highlight text={snippet(m, tokens)} tokens={tokens} />
                  </span>
                  <small>
                    {m.type} · {m.folder}
                  </small>
                </div>
              </button>
            ))}
          </div>
          {!results.length && (
            <Empty caption="Ничего не найдено">
              <Button
                onClick={() => {
                  change('туман')
                  setScope(root)
                }}
              >
                Вернуть пример
              </Button>
            </Empty>
          )}
          <div className="resultfoot">
            {scope === root ? (
              <button
                onClick={() => {
                  setScope(project)
                  select('')
                  seek(0)
                }}
              >
                <Folder />
                {project} <span>{f.filter((i) => i.folder === project).length}</span>
              </button>
            ) : (
              <button
                onClick={() => {
                  setScope(root)
                  seek(0)
                }}
              >
                <Globe2 />
                {root}
                <span>{f.length}</span>
              </button>
            )}
          </div>
        </aside>
        {item ? (
          <article className="reading">
            <div className="readheader">
              <Icon className="backresults" label="К результатам" onClick={back}>
                <ArrowLeft />
              </Icon>
              <div className="path">
                <Folder />
                <span>{item.folder}</span>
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
              <h1>{mark(0)}</h1>
              <Tags m={item} />
            </div>
            <div className="notescroll scroll" ref={note}>
              <p>{mark(1)}</p>
              {item.sections.map(([head], i) => (
                <section key={head}>
                  <h3>{mark(2 + 2 * i)}</h3>
                  <p>{mark(3 + 2 * i)}</p>
                </section>
              ))}
              <div className="noteend">{item.title}</div>
            </div>
          </article>
        ) : (
          <Empty caption="Попробуй другой запрос">
            <div className="row">
              {['туман', 'свет', '#Курс'].map((t) => (
                <Button
                  key={t}
                  onClick={() => {
                    change(t)
                    setScope(root)
                  }}
                >
                  {t}
                </Button>
              ))}
            </div>
          </Empty>
        )}
      </div>
    </div>
  )
}
