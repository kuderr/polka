import { useEffect, useState } from 'react'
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
  findMaterial,
  images,
  plan,
  pref,
  savePref,
  scenes,
  setHash,
  type Material,
  type Scene,
} from './data'
import { Button, Icon, Dialog, Lab, type Notice, type Board } from './ui'
import { SearchScene } from './search'
import { Look } from './look'
import { Reader } from './reader'
import { Menus } from './menus'
import { Smart } from './smart'
import { Ocr } from './ocr'

const icons = [Search, BookOpen, Ellipsis, GalleryHorizontalEnd, ScanText, FolderSearch]
const demos = { search: SearchScene, reader: Reader, menu: Menus, look: Look, smart: Smart, ocr: Ocr }
const current = () => scenes.find((s) => s.id === location.hash.slice(1))?.id || 'search'
const defaultBoards: Board[] = [
  { name: 'Этюд леса', ids: ['morning'] },
  { name: 'Разбор освещения', ids: ['hall', 'shader'] },
  { name: 'Цвет и фактура', ids: ['sketch'] },
]
function App() {
  const [scene, setScene] = useState<Scene>(current)
  const [dark, setDark] = useState(() =>
    pref('theme') ? pref('theme') === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  )
  const [planOpen, setPlan] = useState(false)
  const [toast, setToast] = useState<Notice>()
  const [boards, setBoards] = useState<Board[]>(defaultBoards)
  const [request, ask] = useState<{ item: Material; skip?: boolean }>()
  const [rev, reset] = useState(0)
  const index = scenes.findIndex((s) => s.id === scene)
  const notify = (msg: string | Notice) => setToast(typeof msg === 'string' ? { label: msg } : msg)
  useEffect(() => {
    const f = () => {
      setScene(current())
      setToast(undefined)
      ask(undefined)
      setPlan(false)
    }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(undefined), 5400)
    return () => clearTimeout(id)
  }, [toast])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.title = 'Polka · ' + scenes[index].name
  }, [dark, index])
  function go(id: Scene) {
    setScene(id)
    setHash(id)
    setPlan(false)
    ask(undefined)
    setToast(undefined)
  }
  function restart() {
    if (scene === 'reader') savePref('place', '')
    if (scene === 'smart') savePref('rules', '')
    if (scene === 'search' || scene === 'menu') setBoards(defaultBoards)
    setToast(undefined)
    ask(undefined)
    reset((n) => n + 1)
  }
  const Component = demos[scene]
  const navNext = (by: number) => go(scenes[(index + by + scenes.length) % scenes.length].id)
  return (
    <Lab.Provider value={{ go, notify, boards, showBoard: (item, skip) => ask({ item, skip }) }}>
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
        <main className="window" key={scene + rev} aria-label={'Polka · ' + scenes[index].name}>
          <Component />
          {toast && (
            <div className="toast" role="status">
              <Check />
              <span>{toast.label}</span>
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
            <span className="digits">0{index + 1} / 06</span>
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
          <BoardDialog boards={boards} change={setBoards} request={request} close={() => ask(undefined)} />
        )}
      </div>
    </Lab.Provider>
  )
}

function BoardDialog({
  boards,
  change,
  request,
  close,
}: {
  boards: Board[]
  change: (b: Board[]) => void
  request: { item: Material; skip?: boolean }
  close: () => void
}) {
  const { item, skip } = request
  const [target, setTarget] = useState<string>()
  const [added, mark] = useState(false)
  const [created, createdHere] = useState(false)
  const [query, filter] = useState('')
  const [focus, choose] = useState(item.id)
  const picked = boards.find((b) => b.name === target)
  function open(b: Board, newBoard = false) {
    const has = b.ids.includes(item.id)
    const next = { ...b, ids: has ? b.ids : [...b.ids, item.id] }
    change(newBoard ? [...boards, next] : boards.map((row) => (row === b ? next : row)))
    setTarget(b.name)
    mark(!has)
    createdHere(newBoard)
  }
  const filtered = boards.filter((b) => b.name.toLowerCase().includes(query.trim().toLowerCase()))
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
                const m = findMaterial(id)
                return (
                  <button
                    key={id}
                    onClick={() => choose(id)}
                    aria-pressed={id === focus}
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
              {added ? 'Карточка добавлена' : 'Карточка уже на доске'}
            </div>
            {added && (
              <Button
                className="ghost"
                onClick={() => {
                  change(
                    created
                      ? boards.filter((b) => b !== picked)
                      : boards.map((b) =>
                          b === picked ? { ...b, ids: b.ids.filter((id) => id !== item.id) } : b
                        )
                  )
                  setTarget(undefined)
                  mark(false)
                  filter('')
                }}
              >
                Отменить
              </Button>
            )}
            <Button className="primary" onClick={close}>
              Назад
            </Button>
          </div>
        </>
      ) : (
        <div className="bodypad">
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
                    {b.name}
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
                  maxLength={54}
                  value={query}
                  onChange={(e) => filter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      if (filtered.length) open(filtered[0])
                      else if (query.trim()) open({ name: query.trim(), ids: [] }, true)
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
              {query.trim() && !boards.some((b) => b.name.toLowerCase() === query.trim().toLowerCase()) && (
                <button className="listrow" onClick={() => open({ name: query.trim(), ids: [] }, true)}>
                  <Plus />
                  Создать «{query.trim()}»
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
    'Поиск по тексту',
    'Показывать область, фрагмент и совпадения. Возвращать фокус и позицию после закрытия.',
    'search',
  ],
  [
    'Дальше',
    'Из поиска на доску',
    'Выбирать доску явно. Если материал там уже есть, показать его на месте.',
    'search',
  ],
  [
    'Дальше',
    'Продолжить чтение',
    'Запоминать страницу, масштаб и время локальных файлов на этом устройстве.',
    'reader',
  ],
  [
    'После обмена',
    'Меню карточки',
    'Сравнить частые действия и сгруппировать экспорт с учётом обмена и истории.',
    'menu',
  ],
  [
    'Отдельно',
    'Быстрый просмотр',
    'Q, стрелки и возврат к выделению. Пробел остаётся для выбора карточек.',
    'look',
  ],
  [
    'Отдельно',
    'Окно референса',
    'Проверить окно поверх приложений на каждом рабочем столе. Здесь смоделирована рабочая сцена.',
    'look',
  ],
  [
    'Эксперимент',
    'Текст на снимках',
    'Проверить качество и нагрузку локального распознавания. Здесь используется готовая разметка.',
    'ocr',
  ],
  [
    'Эксперимент',
    'Умные подборки',
    'Сначала проверить, какие запросы действительно повторяются. Хранить условия без копирования карточек.',
    'smart',
  ],
] as const
function Plan({ go, close }: { go: (id: Scene) => void; close: () => void }) {
  return (
    <Dialog title="План работы" close={close} className="plandialog">
      <div className="planlist">
        <p>
          Шесть сценариев на учебных материалах. Изменения остаются в демо. Выбери пункт, чтобы его
          попробовать.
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
        <button className="button primary" onClick={() => download('Polka-plan.md', plan)}>
          <FileDown />
          Скачать план (EN)
        </button>
      </div>
    </Dialog>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
