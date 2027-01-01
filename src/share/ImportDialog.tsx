import { useEffect, useId, useRef, useState } from 'react'
import {
  CheckCircle2,
  ChevronRight,
  FileUp,
  FolderOpen,
  FolderPlus,
  LoaderCircle,
  Presentation,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { tr } from '../i18n'
import { Modal } from '../ui'
import type { Store } from '../useLibrary'
import type { Shelf } from '../useShelf'
import { shareNotice, type ShareTarget } from './actions'
import { shareError, type Preview, type ImportResult } from './api'
import { Contents, Header } from './Preview'

type Input = { file: File; token?: never } | { token: string; file?: never }
type Source = Input & { preview: Preview }
type Props = {
  s: Store
  shelf: Shelf
  target: Extract<ShareTarget, { source: 'import' }>
  imported: () => void
}

export function ImportDialog({ s, shelf, target, imported }: Props) {
  const { api } = target
  const picker = useRef<HTMLInputElement>(null)
  const folderHint = useId()
  const [source, setSource] = useState<Source>()
  const [reuse, choose] = useState(new Set<number>())
  const [done, finish] = useState<ImportResult>()
  const [error, fail] = useState('')
  const [loading, wait] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const writing = useRef(false)
  const preview = source?.preview
  const boards =
    done && s.lib.boards?.filter((board) => board.scope === done.folder && done.boards.includes(board.id))
  const required = preview?.matches.some((m) => m.copyBody === null && !reuse.has(m.id))
  const empty = !!preview && !preview.boards.length && preview.cards.length === reuse.size
  const focus = useRef<HTMLDivElement>(null)

  async function inspect(file?: File) {
    if (writing.current) return
    pending.current?.abort()
    const task = new AbortController()
    pending.current = task
    setSource(undefined)
    choose(new Set())
    fail('')
    wait(true)
    try {
      const result = file
        ? { file, preview: await api.share.inspect(file, task.signal) }
        : await api.share.folder?.inspect()
      if (result && !task.signal.aborted) setSource(result)
    } catch (reason) {
      if (!task.signal.aborted) fail(shareError(reason))
    } finally {
      if (pending.current === task) {
        pending.current = null
        wait(false)
      }
    }
  }

  useEffect(() => {
    if (target.file) void inspect(target.file)
    return () => pending.current?.abort()
  }, [target])
  useEffect(() => {
    if (source || done || error) focus.current?.focus({ preventScroll: true })
  }, [source, done, error])

  async function submit() {
    if (writing.current || !source || !preview || required || empty) return
    writing.current = true
    setBusy(true)
    fail('')
    try {
      const result = source.file
        ? await api.share.import(source.file, preview.digest, [...reuse])
        : await api.share.folder!.import(source.token, preview.digest, [...reuse])
      finish(result)
      setSource(undefined)
      imported()
      await s.refresh(api, true)
    } catch (reason) {
      // A folder token is single-use. Any changed file or library must
      // be inspected again rather than silently retrying an old decision.
      setSource(undefined)
      fail(shareError(reason))
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  async function undo() {
    if (writing.current || !done) return
    writing.current = true
    setBusy(true)
    fail('')
    try {
      await api.share.undo(done.undo)
      await s.refresh(api, true)
      toast.success(tr('Импорт отменён'), { id: shareNotice })
      s.share(undefined)
    } catch (reason) {
      fail(shareError(reason))
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  function close() {
    if (!writing.current) s.share(undefined)
  }
  function open(id?: number) {
    if (!done || writing.current) return
    const lib = s.latest()
    if (!lib.folders.some((folder) => folder.id === done.folder)) {
      fail(tr('Папка не найдена'))
      return
    }
    if (id !== undefined) {
      const board = lib.boards?.find((b) => b.id === id && b.scope === done.folder)
      if (!board) return fail(tr('Доска не найдена'))
      shelf.visit(board)
    } else shelf.visitShelf({ type: 'folder', id: done.folder })
    close()
  }
  return (
    <Modal
      title={done ? tr('Проект добавлен') : tr('Открыть в Polka')}
      width="pack-dialog pack-import sm:max-w-lg"
      focusOrigin={target.origin}
      close={close}
      showCloseButton={!busy}
    >
      <div className="pack-import-content" ref={focus} tabIndex={source ? 0 : -1}>
        {done ? (
          <>
            <Header name={done.name} data={done} icon={CheckCircle2} />
            {!!boards?.length && (
              <div className="pack-boards">
                {boards.map((board) => (
                  <Button key={board.id} disabled={busy} variant="ghost" onClick={() => open(board.id)}>
                    <Presentation />
                    <span className="sr-only">{tr('Открыть доску')}</span>
                    <bdi>{board.name}</bdi>
                    <ChevronRight className="ml-auto" />
                  </Button>
                ))}
              </div>
            )}
          </>
        ) : source ? (
          <>
            <Header
              name={source.file?.name ?? source.preview.name}
              bytes={source.file ? source.preview.bytes : source.preview.unpackedBytes}
              icon={source.token ? FolderOpen : undefined}
              data={source.preview}
            />
            <p>{tr('В библиотеке появится отдельный проект «{name}».', { name: source.preview.name })}</p>
            <Contents data={source.preview} reuse={{ ids: reuse, change: choose, disabled: busy }} />
          </>
        ) : loading ? (
          <p role="status">{tr('Проверяем подборку…')}</p>
        ) : (
          <>
            <p>{tr('Перед добавлением можно проверить состав и совпадения с библиотекой.')}</p>
            <div className="pack-picker">
              <Button variant="outline" onClick={() => picker.current?.click()}>
                <FileUp />
                {tr('Выбрать файл .polka')}
                <ChevronRight className="ml-auto text-muted-foreground" />
              </Button>
              {api.share.folder && (
                <>
                  <Button variant="outline" aria-describedby={folderHint} onClick={() => void inspect()}>
                    <FolderOpen />
                    {tr('Открыть папку')}
                    <ChevronRight className="ml-auto text-muted-foreground" />
                  </Button>
                  <small id={folderHint}>{tr('Выбери папку с manifest.json.')}</small>
                </>
              )}
            </div>
          </>
        )}
      </div>
      <input
        ref={picker}
        type="file"
        accept=".polka"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void inspect(file)
        }}
      />
      <div className="pack-bottom">
        {error && <p role="alert">{error}</p>}
        {empty && (
          <p role="alert">
            {tr('Все карточки уже есть в библиотеке. Оставь хотя бы одну копию для нового проекта.')}
          </p>
        )}
        {required && (
          <p role="alert">{tr('Текст слишком длинный для копии. Выбери существующую карточку.')}</p>
        )}
        <div className="pack-actions">
          {done ? (
            <>
              <Button disabled={busy} variant="outline" onClick={() => void undo()}>
                <Undo2 />
                {tr('Отменить импорт')}
              </Button>
              <Button disabled={busy} onClick={() => open()}>
                {tr('Открыть проект')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={close}>
                {tr('Отмена')}
              </Button>
              {source && (
                <Button disabled={busy || required || empty} onClick={() => void submit()}>
                  {busy ? <LoaderCircle className="animate-spin" /> : <FolderPlus />}
                  {tr('Добавить как проект')}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
