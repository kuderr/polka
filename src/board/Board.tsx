import { tr } from '../i18n.ts'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Check,
  ChevronDown,
  CloudAlert,
  Copy,
  Download,
  Grid3X3,
  LoaderCircle,
  PenLine,
  Plus,
  Presentation,
  Trash2,
} from 'lucide-react'
import { ReactFlowProvider } from '@xyflow/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { client, explain } from '../api'
import { Hint, Menu, Modal, type Show } from '../ui'
import type { Store } from '../useLibrary'
import type { Shelf } from '../useShelf'
import {
  BoardDocument,
  freshBoard,
  prepareBoardRecovery,
  uniqueName,
  type BoardFile,
  type CopyWarning,
} from './document'
import { Canvas } from './Canvas'
import '@xyflow/react/dist/style.css'
import './board.css'

export type BoardProps = { s: Store; shelf: Shelf; show: Show; blocked: boolean }
type Prompt = 'create' | 'rename' | 'copy' | 'delete' | 'reload'
const titles = {
  get create() {
    return tr('Новая доска')
  },
  get rename() {
    return tr('Переименовать доску')
  },
  get copy() {
    return tr('Сохранить копию')
  },
  get delete() {
    return tr('Удалить доску?')
  },
  get reload() {
    return tr('Открыть версию из библиотеки?')
  },
}
export default function Board(props: BoardProps) {
  const { s, shelf } = props
  const { activeBoard: id, scope, boards } = shelf
  const [doc, load] = useState<BoardDocument>()
  const [error, setError] = useState('')
  const [request, retry] = useState(0)
  const [busy, wait] = useState(true)
  const newest = boards.find((b) => b.id === id)?.version ?? 0
  const current = useRef<BoardDocument | null>(null)
  const loaded = useRef(-1)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    const save = () => current.current?.leave()
    const hide = () => {
      if (document.hidden) save()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', save)
    return () => {
      alive.current = false
      window.removeEventListener('pagehide', save)
      document.removeEventListener('visibilitychange', hide)
      save()
    }
  }, [])
  useEffect(() => {
    const last = current.current
    if (
      last &&
      request === loaded.current &&
      last.file.id === id &&
      (last.file.version >= newest || last.dirty)
    )
      return
    let disposed = false
    async function read() {
      if (last?.dirty) last.leave()
      try {
        wait(true)
        setError('')
        const file = id ? await s.api.rpc<BoardFile>('board', { id }) : freshBoard(scope)
        if (disposed || file.scope !== scope) return
        const local = new BoardDocument(s.api, s.lib.generation ?? s.lib.identity!, file, (f) => {
          if (alive.current && local === current.current && f.id !== id) shelf.chooseBoard(f.id)
          void s.refresh()
        })
        if (local.recover()) toast(tr('Открыт локальный черновик'))
        current.current = local
        loaded.current = request
        load(local)
      } catch (e) {
        if (!disposed) setError(explain(e))
      } finally {
        if (!disposed) wait(false)
      }
    }
    void read()
    return () => {
      disposed = true
    }
  }, [id, newest, scope, request, s.api])
  if (error)
    return (
      <div className="loading-board">
        <p>{error}</p>
        <Button variant="outline" onClick={() => retry((n) => n + 1)}>
          {tr('Повторить')}
        </Button>
      </div>
    )
  if (!doc || busy)
    return (
      <div className="loading-board">
        <LoaderCircle className="animate-spin" />
      </div>
    )
  return <Workspace key={doc.key} {...props} doc={doc} reload={() => retry((n) => n + 1)} />
}

function Workspace({
  doc,
  s,
  shelf,
  show,
  blocked,
  reload,
}: BoardProps & { doc: BoardDocument; reload: () => void }) {
  const state = useSyncExternalStore(doc.subscribe, doc.getSnapshot)
  const { boards, scope } = shelf
  const [prompt, ask] = useState<Prompt>()
  const [warning, setWarning] = useState<CopyWarning>()
  const [name, setName] = useState('')
  const [busy, wait] = useState(false)
  const [snap, setSnap] = useState(() => localStorage.getItem('polka.snap') === '1')
  const [exporting, setExport] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const conflict = state.phase === 'conflict' || state.phase === 'failed'
  function modal(p: Prompt) {
    setWarning(undefined)
    setName(
      p === 'rename'
        ? state.name
        : uniqueName(p === 'copy' ? state.name.slice(0, 77) + ' ' + tr('· копия') : tr('Доска'), boards)
    )
    ask(p)
  }
  async function submit() {
    if (!prompt || busy) return
    wait(true)
    try {
      const title = name.trim()
      if (prompt === 'reload') {
        doc.discard()
        await s.refresh()
        reload()
      } else if (prompt === 'delete') {
        if (!(await doc.flush())) return
        await s.api.rpc('deleteBoard', { id: doc.file.id, version: doc.file.version })
        doc.discard()
        await s.refresh()
        shelf.chooseBoard(boards.find((b) => b.id !== doc.file.id)?.id ?? 0)
        toast.success(tr('Доска удалена. Материалы остались на полке.'))
      } else if (prompt === 'rename') {
        if (!(await doc.rename(title))) return
      } else if (prompt === 'copy') {
        if (!title) return
        const latest = conflict || s.offline ? await s.api.state() : s.lib
        const recovery = prepareBoardRecovery(doc.file, s.lib, latest)
        if (recovery?.warning && recovery.warning.key !== warning?.key) {
          setWarning(recovery.warning)
          return
        }
        const saved = await doc.copy(
          title,
          new Set(latest.items.map((i) => i.id)),
          recovery && { ...recovery, api: client(s.api.conn, recovery.generation) }
        )
        if (recovery) {
          // Close the editor before unpausing generation changes in useLibrary.
          ask(undefined)
          shelf.visit(saved)
          await s.refresh(undefined, true)
          return
        }
        await s.refresh()
        shelf.chooseBoard(saved.id)
      } else {
        if (!title || !(await doc.flush())) return
        const saved = await s.api.rpc<{ id: number }>('saveBoard', freshBoard(scope, title))
        await s.refresh()
        shelf.chooseBoard(saved.id)
      }
      ask(undefined)
    } catch (error) {
      toast.error(explain(error))
      await s.refresh()
    } finally {
      wait(false)
    }
  }
  async function picture() {
    if (exporting) return
    setExport(true)
    await s.run(
      async () => {
        const { savePicture } = await import('./picture')
        if (!frame.current) return false
        return savePicture(doc.file, s.lib.items, s.api, frame.current)
      },
      (ok) => {
        if (ok) toast.success(tr('Доска сохранена в PNG'))
      }
    )
    setExport(false)
  }
  const status =
    state.phase === 'pending' || state.phase === 'saving'
      ? tr('Сохранение…')
      : state.id
        ? tr('Все изменения сохранены')
        : tr('Сохранится после первого действия')
  const confirm = prompt === 'delete' || prompt === 'reload'
  return (
    <div ref={frame} className="board-frame" data-unsaved={state.phase === 'ready' ? undefined : true}>
      <div className="board-name glass-bar">
        <Menu
          items={[
            ...boards.map((b) => ({
              name: b.name,
              icon: <Presentation />,
              checked: b.id === state.id,
              on: () => shelf.chooseBoard(b.id),
            })),
            !!boards.length && 'line',
            { name: tr('Новая доска'), icon: <Plus />, on: () => modal('create') },
          ]}
        >
          <Button
            size="sm"
            variant="ghost"
            aria-label={tr('Выбрать доску ·') + ' ' + state.name}
            className="board-chooser"
          >
            <span className="truncate">{state.name}</span>
            <ChevronDown />
          </Button>
        </Menu>
        <Menu
          label={tr('Действия с доской')}
          className="size-8"
          items={[
            { name: tr('Переименовать'), icon: <PenLine />, on: () => modal('rename') },
            { name: tr('Создать копию'), icon: <Copy />, on: () => modal('copy') },
            {
              name: tr('Сохранить в PNG'),
              icon: <Download />,
              on: () => void picture(),
              disabled: exporting,
            },
            'line',
            {
              name: tr('Привязка к сетке'),
              checked: snap,
              icon: <Grid3X3 />,
              on: () => {
                setSnap(!snap)
                localStorage.setItem('polka.snap', snap ? '0' : '1')
              },
            },
            !!state.id && 'line',
            !!state.id && {
              name: tr('Удалить доску'),
              icon: <Trash2 />,
              warn: true,
              on: () => modal('delete'),
            },
          ]}
        />
        <Hint label={conflict ? state.reason : status}>
          <span role="status" className="save-badge" aria-label={conflict ? state.reason : status}>
            {conflict ? (
              <CloudAlert />
            ) : state.phase !== 'ready' || exporting ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              <Check />
            )}
          </span>
        </Hint>
      </div>
      {conflict && (
        <div role="alert" className="board-conflict glass-bar">
          <span>{state.reason}</span>
          {state.phase === 'failed' && (
            <Button size="sm" variant="outline" onClick={() => void doc.flush()}>
              {tr('Повторить')}
            </Button>
          )}
          <Button size="sm" onClick={() => modal('copy')}>
            {tr('Сохранить копию')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => modal('reload')}>
            {tr('Открыть из библиотеки')}
          </Button>
        </div>
      )}
      <ReactFlowProvider>
        <Canvas doc={doc} shelf={shelf} s={s} show={show} snap={snap} blocked={!!prompt || blocked} />
      </ReactFlowProvider>
      {prompt && (
        <Modal
          title={titles[prompt]}
          close={() => {
            if (!busy) ask(undefined)
          }}
          width="sm:max-w-sm"
        >
          <form
            className="grid gap-5"
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
          >
            {confirm ? (
              <p className="muted">
                {prompt === 'delete'
                  ? tr(
                      'Рисунки, связи и заметки на доске «{name}» будут удалены. Карточки останутся в библиотеке.',
                      { name: state.name }
                    )
                  : tr('Местные изменения на этой доске будут потеряны. Сначала можно сохранить копию.')}
              </p>
            ) : (
              <Input
                autoFocus
                required
                aria-label={tr('Название доски')}
                maxLength={96}
                value={name}
                onFocus={(e) => e.target.select()}
                onChange={(e) => setName(e.target.value)}
              />
            )}
            {prompt === 'copy' && warning && (
              <div role="alert" className="muted grid gap-2">
                {warning.cards && (
                  <p>
                    {tr(
                      'Для некоторых карточек нет точного совпадения. В копии их заголовки станут заметками, а связи сохранятся.'
                    )}
                  </p>
                )}
                {warning.moved && (
                  <p>{tr('Исходная папка изменилась. Копия появится в разделе «Все материалы».')}</p>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" disabled={busy} onClick={() => ask(undefined)} variant="outline">
                {tr('Отмена')}
              </Button>
              <Button
                type="submit"
                variant={confirm ? 'destructive' : 'default'}
                disabled={busy || (!confirm && !name.trim())}
              >
                {prompt === 'delete'
                  ? tr('Удалить')
                  : prompt === 'reload'
                    ? tr('Открыть')
                    : prompt === 'create'
                      ? tr('Создать')
                      : tr('Сохранить')}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
