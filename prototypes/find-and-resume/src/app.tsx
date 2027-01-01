import { Activity, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  FileDown,
  FolderSearch,
  GalleryHorizontalEnd,
  ListChecks,
  Moon,
  PanelTop,
  PanelsTopLeft,
  Pin,
  Plus,
  Presentation,
  RotateCcw,
  ScanText,
  Search,
  Sun,
  X,
} from 'lucide-react'
import {
  download,
  macStudy,
  library,
  images,
  plan,
  pref,
  savePref,
  scenes,
  setHash,
  type Material,
  type Scene,
} from './data'
import {
  Button,
  Icon,
  Dialog,
  Lab,
  editing,
  modified,
  useKey,
  useLab,
  type Notice,
  type Board,
  type PinRequest,
} from './ui'
import { ReferenceWindow } from './reference'
import { SearchScene } from './search'
import { Look } from './look'
import { Reader } from './reader'
import { Menus } from './menus'
import { Smart } from './smart'
import { Ocr } from './ocr'
import { Places } from './places'

const icons = [Search, BookOpen, Ellipsis, GalleryHorizontalEnd, ScanText, FolderSearch, PanelsTopLeft]
const demos = {
  search: SearchScene,
  reader: Reader,
  menu: Menus,
  look: Look,
  smart: Smart,
  ocr: Ocr,
  tabs: Places,
}
const current = () => scenes.find((s) => s.id === location.hash.slice(1))?.id || 'search'
const defaultBoards: Board[] = [
  { name: 'Этюд леса', ids: ['morning'] },
  { name: 'Разбор освещения', ids: ['hall', 'shader'] },
  { name: 'Цвет и фактура', ids: ['sketch'] },
]
type Placement = { item: Material; skip?: boolean; destination?: string }
function App() {
  const [scene, setScene] = useState<Scene>(current)
  const [dark, setDark] = useState(() =>
    pref('theme') ? pref('theme') === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  )
  const [materials, setMaterials] = useState(library)
  const [preview, pin] = useState<PinRequest>()
  const origin = useRef<HTMLElement | null>(null)
  function openReference(next: PinRequest) {
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    pin(next)
  }
  function closeReference() {
    pin(undefined)
  }
  useLayoutEffect(() => {
    if (preview) return
    const target = origin.current
    origin.current = null
    if (
      document.activeElement === document.body &&
      target?.isConnected &&
      target !== document.body &&
      target.offsetWidth &&
      !document.querySelector('dialog[open]')
    )
      target.focus({ preventScroll: true })
  }, [preview])
  const toggleReference = () => (preview ? closeReference() : openReference({}))
  useKey((e) => {
    if (e.code !== 'KeyQ' || !e.shiftKey || modified(e) || e.repeat || editing(e)) return
    e.preventDefault()
    toggleReference()
  })
  const [planOpen, setPlan] = useState(false)
  const [toast, setToast] = useState<Notice>()
  const [hovering, hover] = useState(false)
  const [focused, focus] = useState(false)
  const [boards, setBoards] = useState<Board[]>(defaultBoards)
  const [request, ask] = useState<Placement>()
  const [revisions, reset] = useState<Partial<Record<Scene, number>>>(() => ({ [scene]: 1 }))
  function visit(id: Scene) {
    setScene(id)
    reset((prev) => (prev[id] ? prev : { ...prev, [id]: 1 }))
    setToast(undefined)
    ask(undefined)
    setPlan(false)
  }
  const index = scenes.findIndex((s) => s.id === scene)
  const notify = (msg: string | Notice) => setToast(typeof msg === 'string' ? { label: msg } : msg)
  useEffect(() => {
    const f = () => visit(current())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  useEffect(() => {
    if (!toast) {
      hover(false)
      focus(false)
      return
    }
    if (hovering || focused || request || planOpen) return
    const id = setTimeout(() => setToast(undefined), toast.action ? 9000 : 5400)
    return () => clearTimeout(id)
  }, [toast, hovering, focused, request, planOpen])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.title = 'Polka · ' + scenes[index].name
  }, [dark, index])
  function go(id: Scene) {
    visit(id)
    setHash(id)
  }
  function restart() {
    if (scene === 'reader') savePref('place', '')
    if (scene === 'smart') savePref('rules', '')
    setToast(undefined)
    ask(undefined)
    reset((prev) => ({ ...prev, [scene]: (prev[scene] ?? 0) + 1 }))
  }
  function place(item: Material, board: Board, created: boolean) {
    const next = { ...board, ids: [...board.ids, item.id] }
    setBoards(created ? [...boards, next] : boards.map((b) => (b === board ? next : b)))
    ask(undefined)
    notify({
      label: 'На доске «' + board.name + '»',
      view: () => ask({ item, destination: board.name }),
      action: 'Отменить',
      onClick: () => {
        setBoards((current) =>
          created ? current.filter((b) => b !== next) : current.map((b) => (b === next ? board : b))
        )
        notify('Добавление отменено')
      },
    })
  }
  const navNext = (by: number) => go(scenes[(index + by + scenes.length) % scenes.length].id)
  return (
    <Lab.Provider
      value={{
        go,
        notify,
        boards,
        materials,
        addExample: (item) => setMaterials((prev) => [item, ...prev]),
        pinned: !!preview,
        openReference,
        closeReference,
        showBoard: (item, skip) => {
          setToast(undefined)
          ask({ item, skip })
        },
      }}
    >
      <div className={'lab lab-' + scene}>
        <header className="labhead">
          <div className="demomark">
            <PanelTop />
            <span>Демо</span>
          </div>
          <nav className="labtabs" aria-label="Сценарии">
            {scenes.map(({ id, name }, n) => {
              const Glyph = icons[n]
              return (
                <button key={id} onClick={() => go(id)} aria-current={scene === id ? 'page' : undefined}>
                  <Glyph />
                  {name}
                </button>
              )
            })}
          </nav>
          <div className="mobileNav">
            <strong>{scenes[index].name}</strong>
            <ChevronDown />
            <select aria-label="Сценарий" value={scene} onChange={(e) => go(e.target.value as Scene)}>
              {scenes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="labtools">
            <Icon
              className="reftrigger"
              label="Окно референса"
              title="Окно референса · Shift+Q"
              aria-keyshortcuts="Shift+Q"
              aria-pressed={!!preview}
              onClick={toggleReference}
            >
              <Pin />
            </Icon>
            <Icon
              className="themetoggle"
              label={dark ? 'Светлая тема' : 'Тёмная тема'}
              onClick={() => {
                setDark(!dark)
                savePref('theme', dark ? 'light' : 'dark')
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </Icon>
            <Button className="planbutton" onClick={() => setPlan(true)}>
              <ListChecks />
              План
            </Button>
          </div>
        </header>
        <main className="window" aria-label={'Polka · ' + scenes[index].name}>
          {scenes.map(({ id }) => {
            if (!revisions[id]) return null
            const Component = demos[id]
            return (
              <Activity key={id + revisions[id]} mode={id === scene ? 'visible' : 'hidden'}>
                <Component />
              </Activity>
            )
          })}
          <ReferenceWindow request={preview} scene={scene} />
          {toast && (
            <div
              className={toast.view ? 'toast placement' : 'toast'}
              role="status"
              onPointerEnter={(e) => hover(e.pointerType === 'mouse')}
              onPointerLeave={() => hover(false)}
              onFocus={() => focus(true)}
              onBlur={() => focus(false)}
            >
              <Check />
              <span>{toast.label}</span>
              {toast.view && <button onClick={toast.view}>Показать</button>}
              {toast.action && (
                <button
                  onClick={() => {
                    setToast(undefined)
                    toast.onClick?.()
                  }}
                >
                  {toast.action}
                </button>
              )}
              <Icon label="Скрыть уведомление" onClick={() => setToast(undefined)}>
                <X />
              </Icon>
            </div>
          )}
        </main>
        <footer className="labfoot">
          <div className="footguide">
            <span className="digits">
              0{index + 1} / 0{scenes.length}
            </span>
            <span>{scenes[index].hint}</span>
          </div>
          <div className="foottools">
            <Icon label="Сбросить этот сценарий" onClick={restart}>
              <RotateCcw />
            </Icon>
            <span />
            <Icon label="Предыдущий сценарий" onClick={() => navNext(-1)}>
              <ChevronLeft />
            </Icon>
            <Button className="ghost" aria-label="Следующий сценарий" onClick={() => navNext(1)}>
              {scenes[(index + 1) % scenes.length].name}
              <ChevronRight />
            </Button>
          </div>
        </footer>
        {planOpen && <Plan close={() => setPlan(false)} go={go} />}
        {request && (
          <BoardDialog boards={boards} place={place} request={request} close={() => ask(undefined)} />
        )}
      </div>
    </Lab.Provider>
  )
}

function BoardDialog({
  boards,
  place,
  request,
  close,
}: {
  boards: Board[]
  place: (item: Material, board: Board, created: boolean) => void
  request: Placement
  close: () => void
}) {
  const { materials } = useLab()
  const { item, skip } = request
  const [target, setTarget] = useState(request.destination)
  const [query, filter] = useState('')
  const [focus, choose] = useState(item.id)
  const list = useRef<HTMLDivElement>(null)
  const picked = boards.find((b) => b.name === target)
  function open(b: Board, newBoard = false) {
    if (b.ids.includes(item.id)) setTarget(b.name)
    else place(item, b, newBoard)
  }
  const normalized = query.trim().toLocaleLowerCase('ru')
  const filtered = boards.filter((b) => b.name.toLocaleLowerCase('ru').includes(normalized))
  const exact = filtered.find((b) => b.name.toLocaleLowerCase('ru') === normalized)
  function step(delta: number) {
    const choices = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('.listrow') ?? [])
    const i = choices.findIndex((b) => b === document.activeElement)
    if (i === 0 && delta === -1) list.current?.querySelector('input')?.focus()
    else choices[i < 0 ? (delta === 1 ? 0 : choices.length - 1) : (i + delta) % choices.length]?.focus()
  }
  return (
    <Dialog
      title={picked ? picked.name : skip ? 'Где используется' : 'На доску'}
      close={close}
      className={picked ? 'boarddialog' : 'boardchoices'}
    >
      {picked ? (
        <>
          <div className="boardstage">
            <div className="sampleboard">
              {picked.ids.map((id, n) => {
                const m = materials.find((row) => row.id === id)
                if (!m) return null
                return (
                  <button
                    key={id}
                    onClick={() => choose(id)}
                    aria-pressed={id === focus}
                    data-start={id === item.id ? '' : undefined}
                    style={{ transform: 'translateY(' + (n % 2 ? 18 : -12) + 'px)' }}
                  >
                    <img src={images[m.picture]} alt="" />
                    <strong>{m.title}</strong>
                  </button>
                )
              })}
            </div>
          </div>
          <div className="dialogactions">
            <div className="microcopy">
              <Check />
              Карточка уже на доске
            </div>
            <Button className="primary" onClick={close}>
              Готово
            </Button>
          </div>
        </>
      ) : (
        <div
          className="bodypad"
          ref={list}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              step(e.key === 'ArrowDown' ? 1 : -1)
            }
          }}
        >
          <div className="materialrow">
            <img alt="" src={images[item.picture]} />
            <div>
              <strong>{item.title}</strong>
              <small>
                {item.folder} · {item.type}
              </small>
            </div>
          </div>
          {skip ? (
            <>
              <h4>Доски</h4>
              {!boards.some((b) => b.ids.includes(item.id)) && (
                <p className="muted">Карточки пока нет на досках.</p>
              )}
              {boards
                .filter((b) => b.ids.includes(item.id))
                .map((b) => (
                  <button key={b.name} className="listrow" onClick={() => open(b)}>
                    <Presentation />
                    <span>{b.name}</span>
                    <ArrowRight />
                  </button>
                ))}
            </>
          ) : (
            <>
              <label className="inputline">
                <Search />
                <input
                  placeholder="Найти или создать доску"
                  aria-label="Название доски"
                  data-start=""
                  maxLength={54}
                  value={query}
                  onChange={(e) => filter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      if (exact) open(exact)
                      else step(1)
                    }
                  }}
                />
              </label>
              {filtered.map((b) => {
                const has = b.ids.includes(item.id)
                return (
                  <button className="listrow" key={b.name} onClick={() => open(b)}>
                    <Presentation />
                    <span>{b.name}</span>
                    <small>{has ? 'Показать' : 'Добавить'}</small>
                    {has ? <ArrowRight /> : <Plus />}
                  </button>
                )
              })}
              {query.trim() && !exact && (
                <button className="listrow" onClick={() => open({ name: query.trim(), ids: [] }, true)}>
                  <Plus />
                  <span>Создать «{query.trim()}»</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </Dialog>
  )
}
const roadmap = [
  [
    'Первый шаг',
    'Область поиска',
    'Показывать область поиска и переключать её между папкой и библиотекой, сохраняя запрос и теги.',
    'search',
  ],
  [
    'Первый шаг',
    'К нужному фрагменту',
    'Открывать карточку на совпадении, переходить между фрагментами и по Esc возвращаться к тому же результату.',
    'search',
  ],
  [
    'Дальше',
    'Из поиска на доску',
    'Выбрать доску для одной или нескольких карточек. Добавить только недостающие, сохранив выдачу и возможность отмены.',
    'search',
  ],
  [
    'Дальше',
    'Продолжить чтение',
    'В «Недавних» запоминать страницу и масштаб PDF, а для записи — время остановки. Возвращаться без автозапуска.',
    'reader',
  ],
  [
    'После обмена',
    'Меню карточки',
    'Сравнить варианты меню для ссылки, заметки и выделения. Сохранить доступ к копированию, экспорту и команде «Поделиться».',
    'menu',
  ],
  [
    'Отдельно',
    'Быстрый просмотр',
    'По Q открыть изображение из галереи. Листать стрелками, выбирать пробелом и возвращаться к прежней позиции.',
    'look',
  ],
  [
    'Отдельно',
    'Окно референса',
    'Выбирать доску или материал в одном окне поверх всех программ. В демо работает Shift+Q. Для системы нужно настраиваемое сочетание.',
    'look',
  ],
  [
    'Эксперимент',
    'Текст на снимках',
    'Находить слова и показывать их на снимке. В демо метки расставлены вручную. В Polka распознавание можно будет включить локально.',
    'ocr',
  ],
  [
    'Эксперимент',
    'Умные подборки',
    'Сохранять фильтры по тегам, типу и дате. Обновлять состав автоматически, оставляя исходные материалы на месте.',
    'smart',
  ],
  [
    'Эксперимент',
    'Вкладки папок и досок',
    'Открывать папку или доску через «+». Возвращать вкладку с запросом, выделением, прокруткой и масштабом. Обзор окон остаётся системным.',
    'tabs',
  ],
] as const
function Plan({ go, close }: { go: (id: Scene) => void; close: () => void }) {
  return (
    <Dialog title="План работы" close={close} className="plandialog">
      <div className="planlist">
        <p>
          Все десять функций входят в план. Ниже — что можно доделать в Polka. Выбери пункт, чтобы попробовать
          его на учебных материалах.
        </p>
        {roadmap.map(([phase, label, detail, id]) => (
          <button key={label} onClick={() => go(id)}>
            <small>{phase}</small>
            <div>
              <strong>{label}</strong>
              <span>{detail}</span>
            </div>
            <ChevronRight />
          </button>
        ))}
      </div>
      <div className="dialogactions">
        <span className="microcopy">Предложение для обсуждения</span>
        {!macStudy && (
          <button className="button primary" onClick={() => download('Polka-plan.md', plan)}>
            <FileDown />
            Скачать план (EN)
          </button>
        )}
      </div>
    </Dialog>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
