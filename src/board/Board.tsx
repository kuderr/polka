import { referenceAction } from '../reference/actions'
import { tr } from '../i18n.ts'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, CloudAlert, Copy, Download, Grid3X3, LoaderCircle, PenLine } from 'lucide-react'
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
import { boardAction } from '../share/board'
import { Canvas } from './Canvas'
import { UnavailableBoard, useLinkedBoards } from './BoardLinks'
import { activeTrail } from './links'
import { BoardSwitcher } from '../BoardDirectory'
import { trashBoardAction } from '../TrashBoard'
import { moveBoardAction } from '../TreeMove'
import '@xyflow/react/dist/style.css'
import './board.css'
import './boardLinks.css'

export type BoardProps = { s: Store; shelf: Shelf; show: Show; blocked: boolean; findLibrary?: () => void }
type Prompt = 'create' | 'rename' | 'copy' | 'reload'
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
  const trail = activeTrail(s.lib, id, shelf.boardTrail.current)
  const moved = trail && !newest && s.lib.boards?.find((b) => b.id === id)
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
    if (trail && !newest && !last?.dirty) {
      if (moved) shelf.visit(moved, 0, trail)
      return
    }
    if (
      last &&
      request === loaded.current &&
      last.file.id === id &&
      (last.file.version >= newest || last.dirty)
    ) {
      // A quick return to the last document cancels the intervening read.
      setError('')
      wait(false)
      return
    }
    const controller = new AbortController()
    let disposed = false
    async function read() {
      if (last?.dirty) last.leave()
      try {
        wait(true)
        setError('')
        const cached = trail?.file
        const file =
          cached && cached.id === id && cached.version >= newest
            ? cached
            : id
              ? await s.api.rpc<BoardFile>('board', { id }, controller.signal)
              : freshBoard(scope)
        if (disposed) return
        if (file.id !== id || file.scope !== scope) throw Error(tr('Доска изменилась в другом окне'))
        let creating = !id
        const local = new BoardDocument(s.api, s.lib.generation ?? s.lib.identity!, file, (f) => {
          if (alive.current && local === current.current && creating && f.id) {
            creating = false
            shelf.savedBoard(f.id)
          }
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
      controller.abort()
    }
  }, [id, newest, scope, request, s.api, moved])
  if (error || (trail && !newest && !doc?.dirty))
    return <UnavailableBoard s={s} shelf={shelf} retry={() => retry((n) => n + 1)} error={error} />
  if (!doc || busy || (id && doc.file.id !== id))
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
  findLibrary,
  reload,
}: BoardProps & { doc: BoardDocument; reload: () => void }) {
  const state = useSyncExternalStore(doc.subscribe, doc.getSnapshot)
  const links = useLinkedBoards(s, shelf, doc)
  const active = s.activeBoardDocument
  useLayoutEffect(() => {
    active.current = doc
    return () => {
      if (active.current === doc) active.current = null
    }
  }, [active, doc])
  const { boards, scope } = shelf
  const [prompt, ask] = useState<Prompt>()
  const [warning, setWarning] = useState<CopyWarning>()
  const copyAlert = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (warning) copyAlert.current?.focus()
  }, [warning])
  const [name, setName] = useState('')
  const [busy, wait] = useState(false)
  const [snap, setSnap] = useState(() => localStorage.getItem('polka.snap') === '1')
  const [exporting, setExport] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const share = (ids?: Set<string>) => boardAction(s, doc, frame, links.afterSave, ids)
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
        if (recovery && !recovery.sameGeneration) {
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
        return savePicture(doc.file, s.lib.items, s.api, frame.current, s.lib.tags, s.lib.boards)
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
  const confirm = prompt === 'reload'
  return (
    <div ref={frame} className="board-frame" data-unsaved={state.phase === 'ready' ? undefined : true}>
      <div className="board-name glass-bar">
        {links.back}
        <BoardSwitcher
          lib={s.lib}
          active={state.id}
          name={state.name}
          visit={links.visit}
          scope={scope}
          create={() => modal('create')}
        />
        <Menu
          label={tr('Действия с доской')}
          className="size-8"
          items={[
            { name: tr('Переименовать'), icon: <PenLine />, on: () => modal('rename') },
            { name: tr('Создать копию'), icon: <Copy />, on: () => modal('copy') },
            ...links.actions,
            referenceAction(s, 'board', state.id),
            share(),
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
            'line',
            moveBoardAction(s, doc.file, true, show),
            trashBoardAction(s, doc.file, true, show),
          ]}
        />
        <Hint label={conflict ? state.reason : status}>
          <span role="status" className="save-badge" aria-label={conflict ? state.reason : status}>
            {conflict ? (
              <CloudAlert />
            ) : state.phase !== 'ready' || exporting || links.busy ? (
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
      {links.wrap(
        <ReactFlowProvider>
          <Canvas
            doc={doc}
            shelf={shelf}
            s={s}
            show={show}
            snap={snap}
            shareSelection={share}
            findLibrary={findLibrary}
            blocked={!!prompt || blocked || links.blocked}
          />
        </ReactFlowProvider>
      )}
      {links.panels}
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
                {tr('Местные изменения на этой доске будут потеряны. Сначала можно сохранить копию.')}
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
            {prompt === 'copy' && links.history && !conflict && !s.offline && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  ask(undefined)
                  links.history?.()
                }}
              >
                {tr('Выбрать версию из истории')}
              </Button>
            )}
            {prompt === 'copy' && warning && (
              <div role="alert" ref={copyAlert} tabIndex={-1} className="board-copy-alert">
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
                {warning.references && (
                  <p>
                    {warning.purged
                      ? tr('Копия сохранит подписи без удалённых тегов и ссылок на удалённые доски.')
                      : tr(
                          'В копии ссылки на доски станут заметками. Теги без точного совпадения будут сняты.'
                        )}
                  </p>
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
                {confirm ? tr('Открыть') : prompt === 'create' ? tr('Создать') : tr('Сохранить')}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
