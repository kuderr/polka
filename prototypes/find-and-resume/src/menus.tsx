import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUpToLine,
  Check,
  ChevronRight,
  ClipboardList,
  Copy,
  Download,
  Ellipsis,
  ExternalLink,
  FileDown,
  FileText,
  Fingerprint,
  Folder,
  FolderInput,
  Layers,
  Link2,
  Network,
  PenLine,
  Plus,
  Presentation,
  SquareCheck,
  Tags as Tag,
  Trash2,
  Undo2,
} from 'lucide-react'
import { byTitle, macStudy, download, findMaterial, images, places, tags } from './data'
import { Button, Crumb, Dialog, Tags, editing, modified, useKey, useLab } from './ui'
const variants = ['Группы', 'Частые', 'В 1.5.2']
const kind = ['Действия по смыслу', 'Быстрые действия', 'Меню 1.5.2']
const catalog = {
  source: ['Открыть источник', ExternalLink],
  detail: ['Открыть карточку', PenLine],
  used: ['Где используется', Network],
  tags: ['Теги', Tag],
  save: ['Сохранить как Markdown…', FileDown],
  short: ['Скопировать как Markdown', Copy],
  link: ['Скопировать ссылку на источник', Link2],
  agent: ['Скопировать ID для агента', Fingerprint],
  today: ['На сегодня', ClipboardList],
  board: ['На доску', Presentation],
  list: ['В другой список', Plus],
  move: ['Переместить', FolderInput],
  top: ['В начало', ArrowUpToLine],
  select: ['Выбрать', SquareCheck],
  trash: ['В корзину', Trash2],
  share: ['Копирование и экспорт', Copy],
  extra: ['Ещё действия', Ellipsis],
  full: ['Все действия', Layers],
} as const
type Key = keyof typeof catalog
type Sub = 'share' | 'extra' | 'full'
const all: Key[][] = [
  ['source', 'detail', 'used', 'tags'],
  ['save', 'short', 'link', 'agent'],
  ['today', 'board', 'list', 'move', 'top', 'select'],
  ['trash'],
]
const compact: Key[][] = [
  ['source', 'detail'],
  ['today', 'board', 'move', 'tags'],
  ['share', 'extra'],
  ['trash'],
]
const frequent: Key[][] = [['source', 'today', 'board', 'move', 'link'], ['full']]
const submenus: Record<Sub, Key[][]> = {
  share: [['link', 'short', 'save', 'agent']],
  extra: [['used', 'list', 'top', 'select']],
  full: all,
}
const shortcuts: Partial<Record<Key, string>> = { detail: 'I', today: '⇧ T', move: 'M', select: 'X' }
const readVar = () => {
  const v = Number(new URL(location.href).searchParams.get('v'))
  return Number.isInteger(v) && v > 0 && v <= 3 ? v - 1 : 0
}
export function Menus() {
  const { showBoard, notify } = useLab()
  const [index, select] = useState(readVar)
  const [turn, replay] = useState(0)
  const [submenu, expand] = useState<Sub>()
  const [opened, open] = useState(true)
  const [modal, show] = useState<Key>()
  const [today, toggle] = useState(false)
  const [trashed, remove] = useState(false)
  const [picked, pick] = useState(false)
  const [first, prioritize] = useState(false)
  const [list, setList] = useState('')
  const [tagged, include] = useState(false)
  const [source, update] = useState(findMaterial('hall'))
  const [edits, edit] = useState(source.tags)
  const [copy, setCopy] = useState(false)
  const focus = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const commands = submenu ? submenus[submenu] : [compact, frequent, all][index]
  const short = '[' + source.title + '](' + source.source + ')'
  const md =
    '# ' +
    source.title +
    '\n\n' +
    source.source +
    '\n\n' +
    (tagged && source.tags.length ? source.tags.map((t) => '#' + t).join(' ') + '\n\n' : '') +
    source.intro +
    '\n\n' +
    source.sections.map(([title, body]) => '## ' + title + '\n\n' + body).join('\n\n')
  function flip(n: number) {
    select(n)
    open(true)
    expand(undefined)
    remove(false)
    replay((v) => v + 1)
    const url = new URL(location.href)
    url.searchParams.set('v', String(n + 1))
    try {
      history.replaceState(null, '', url)
    } catch {}
  }
  useEffect(() => {
    if (opened && submenu) menu.current?.querySelector('button')?.focus()
  }, [submenu, opened])
  const close = () => {
    open(false)
    expand(undefined)
    focus.current?.focus()
  }
  function action(k: Key) {
    if (k === 'share' || k === 'extra' || k === 'full') {
      expand(k)
      return
    }
    close()
    if (k === 'board' || k === 'used') {
      showBoard(source, k === 'used')
      return
    }
    if (k === 'trash') {
      remove(true)
      notify({ label: 'Карточка в корзине', action: 'Отменить', onClick: () => remove(false) })
      return
    }
    if (k === 'today') {
      toggle(!today)
      notify(today ? 'Убрано из «На сегодня»' : 'Добавлено в «На сегодня»')
      return
    }
    if (k === 'top') {
      prioritize(true)
      notify('Карточка теперь первая в папке')
      return
    }
    if (k === 'select') {
      pick(!picked)
      return
    }
    if (k === 'tags') edit([...source.tags])
    setCopy(false)
    show(k)
  }
  function backToParent() {
    const old = submenu
    expand(undefined)
    requestAnimationFrame(() =>
      menu.current?.querySelector<HTMLButtonElement>('[data-key=' + old + ']')?.focus()
    )
  }
  useKey((e) => {
    if (modified(e) || editing(e)) return
    const number = Number(e.key)
    if (number >= 1 && number <= 3) {
      flip(number - 1)
      return
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      if (submenu) {
        if (e.key === 'ArrowLeft') backToParent()
        return
      }
      if (e.target instanceof HTMLButtonElement && menu.current?.contains(e.target)) {
        const key = e.target.dataset.key
        if (e.key === 'ArrowRight' && (key === 'share' || key === 'extra' || key === 'full')) expand(key)
        return
      }
      flip((index + (e.key === 'ArrowRight' ? 1 : -1) + variants.length) % variants.length)
      return
    }
    if (e.code === 'KeyR') {
      flip(index)
      return
    }
    if (e.key === 'Escape') {
      if (submenu) backToParent()
      else close()
      return
    }
    if (trashed || (e.repeat && !e.key.startsWith('Arrow'))) return
    if (e.key === 'F10' && e.shiftKey) {
      e.preventDefault()
      open(true)
      requestAnimationFrame(() => menu.current?.querySelector('button')?.focus())
      return
    }
    if (opened && menu.current && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      const rows = Array.from(menu.current.querySelectorAll('button'))
      const ix = rows.findIndex((b) => b === document.activeElement)
      const step = e.key === 'ArrowDown' ? 1 : -1
      rows[ix === -1 ? (step === 1 ? 0 : rows.length - 1) : (ix + step + rows.length) % rows.length]?.focus()
    }
    if (e.code === 'KeyT' && e.shiftKey) action('today')
    if (e.code === 'KeyM' && !e.shiftKey) action('move')
    if (e.code === 'KeyI') action('detail')
    if (e.code === 'KeyX') action('select')
  })
  const value =
    modal === 'short'
      ? short
      : modal === 'agent'
        ? 'polka:demo#card=3'
        : modal === 'link' || modal === 'source'
          ? source.source
          : md
  const endModal = () => {
    show(undefined)
    requestAnimationFrame(() => focus.current?.focus())
  }
  const manual = () => {
    setCopy(true)
    requestAnimationFrame(() => {
      const area = document.querySelector<HTMLTextAreaElement>('.clipboard')
      area?.focus()
      area?.select()
    })
  }
  const sheet = modal && ['link', 'source', 'short', 'agent', 'save'].includes(modal)
  return (
    <div className="panel menuex">
      <Crumb
        end={
          <span className="countlabel">
            {commands.flat().length}{' '}
            {commands.flat().length === 1 ? 'команда' : commands.flat().length < 5 ? 'команды' : 'команд'}
          </span>
        }
      >
        {kind[index]}
      </Crumb>
      <div className="menustage">
        {trashed ? (
          <div className="emptymenu">
            <Trash2 />
            <h3>Карточка в корзине</h3>
            <Button onClick={() => remove(false)}>
              <Undo2 />
              Вернуть на полку
            </Button>
          </div>
        ) : (
          <div className={'pair ' + (opened ? 'opened' : '')}>
            <article
              className={'menucard ' + (picked ? 'chosen' : '')}
              onContextMenu={(e) => {
                e.preventDefault()
                open(true)
                expand(undefined)
              }}
            >
              <button className="menuphoto" onClick={() => action('detail')} aria-label="Открыть материал">
                <img src={images.hall} alt="" />
              </button>
              <div className="cardcaption">
                <div>
                  <h3>{source.title}</h3>
                  <small>dev.epicgames.com</small>
                </div>
                <button
                  ref={focus}
                  className="icon"
                  aria-expanded={opened}
                  aria-label="Действия с карточкой"
                  onClick={() => {
                    open(!opened)
                    expand(undefined)
                  }}
                >
                  <Ellipsis />
                </button>
              </div>
              <Tags m={source} />
              <div className="materialstate">
                <Folder />
                {source.folder}
                {picked && <SquareCheck />}
                {today && <ClipboardList />}
                {first && <ArrowUpToLine />}
              </div>
            </article>
            {opened ? (
              <div key={index + '-' + submenu + '-' + turn} ref={menu} className="cardcommands scroll">
                {submenu && (
                  <button className="upmenu" onClick={backToParent}>
                    <ArrowLeft />
                    {catalog[submenu][0]}
                  </button>
                )}
                {commands.map((group, i) => (
                  <div key={i} className="commandgroup">
                    {group.map((k) => {
                      const [name, Symbol] = catalog[k]
                      const label =
                        k === 'today' && today
                          ? 'Убрать из «На сегодня»'
                          : k === 'select' && picked
                            ? 'Снять выделение'
                            : name
                      return (
                        <button
                          data-key={k}
                          key={k}
                          className={k === 'trash' ? 'danger' : ''}
                          onClick={() => action(k)}
                        >
                          <Symbol />
                          <span>{label}</span>
                          {k in submenus ? <ChevronRight /> : shortcuts[k] && <small>{shortcuts[k]}</small>}
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <Button onClick={() => open(true)}>
                <Ellipsis />
                Открыть меню
              </Button>
            )}
          </div>
        )}
      </div>
      <nav className="variants" aria-label="Варианты меню">
        {variants.map((label, n) => (
          <button key={label} aria-pressed={index === n} onClick={() => flip(n)}>
            {label}
          </button>
        ))}
      </nav>
      {modal && (
        <Dialog
          close={endModal}
          className="menudialog"
          title={modal === 'detail' ? source.title : catalog[modal][0]}
        >
          {modal === 'detail' && (
            <div className="bodypad sampledetail">
              <img src={images.hall} alt="" />
              <p>{source.intro}</p>
              {source.sections.map(([h, p]) => (
                <section key={h}>
                  <h3>{h}</h3>
                  <p>{p}</p>
                </section>
              ))}
              <Button onClick={() => show('save')}>
                <FileText />
                Сохранить как Markdown…
              </Button>
            </div>
          )}
          {sheet && (
            <>
              <div className="bodypad exportbody">
                {modal === 'source' && (
                  <>
                    <img src={images.hall} alt="" />
                    <p>Демо работает без сети. Адрес исходного материала</p>
                  </>
                )}
                {modal === 'save' && (
                  <>
                    <p>В документ войдёт вся заметка, включая личный текст. Проверь его перед отправкой.</p>
                    <label>
                      <input type="checkbox" checked={tagged} onChange={() => include(!tagged)} />
                      Включить теги
                    </label>
                  </>
                )}
                {modal === 'short' && <p>Только название и адрес источника.</p>}
                {modal === 'agent' && (
                  <p>Пример ссылки на карточку для агента. ID не даёт доступа к библиотеке.</p>
                )}
                <textarea
                  aria-label="Текст для копирования"
                  readOnly
                  onFocus={(e) => e.target.select()}
                  className="clipboard"
                  rows={modal === 'save' ? 8 : 3}
                  value={value}
                />
                {copy && <p role="status">Текст выделен. Скопируй его через ⌘C или Ctrl+C.</p>}
              </div>
              <div className="dialogactions">
                <Button onClick={manual}>
                  <Copy />
                  Выделить текст
                </Button>
                {modal === 'save' && !macStudy && (
                  <Button className="primary" onClick={() => download('Lumen.md', md)}>
                    <Download />
                    Сохранить .md
                  </Button>
                )}
              </div>
            </>
          )}
          {modal === 'tags' && (
            <>
              <div className="bodypad">
                {tags.map((t) => (
                  <button
                    key={t}
                    className="listrow"
                    onClick={() => edit(edits.includes(t) ? edits.filter((a) => a !== t) : [...edits, t])}
                  >
                    <Tag />
                    {t}
                    {edits.includes(t) && <Check />}
                  </button>
                ))}
              </div>
              <div className="dialogactions">
                <Button
                  className="primary"
                  onClick={() => {
                    update({ ...source, tags: edits })
                    endModal()
                  }}
                >
                  Сохранить
                </Button>
              </div>
            </>
          )}
          {modal === 'move' && (
            <div className="bodypad">
              {places.map((t) => (
                <button
                  className="listrow"
                  key={t}
                  onClick={() => {
                    update({ ...source, folder: t })
                    endModal()
                    notify('Теперь в папке «' + t + '»')
                  }}
                >
                  <Folder />
                  {t}
                  {byTitle(t) === byTitle(source.folder) && <Check />}
                </button>
              ))}
            </div>
          )}
          {modal === 'list' && (
            <div className="bodypad">
              {['Курс по свету', 'Разбор на выходных', 'Просмотреть позже'].map((t) => (
                <button
                  key={t}
                  className="listrow"
                  onClick={() => {
                    setList(t)
                    endModal()
                    notify('Добавлено в «' + t + '»')
                  }}
                >
                  <ClipboardList />
                  {t}
                  {list === t && <Check />}
                </button>
              ))}
            </div>
          )}
        </Dialog>
      )}
    </div>
  )
}
