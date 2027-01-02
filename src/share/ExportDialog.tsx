import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Archive, Copy, Download, FileImage, FileText, Folder, LoaderCircle, Package } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { native, save } from '../api'
import { tr } from '../i18n'
import { copyOrSelect } from '../ManualCopy'
import { Modal } from '../ui'
import type { Store } from '../useLibrary'
import { type Preview, shareError } from './api'
import { shareNotice } from './actions'
import {
  filename,
  initial,
  makeOutput,
  type ExportTarget,
  type Linked,
  type Options,
  type Output,
} from './content'
import { Contents, Header } from './Preview'

function Choice<T extends string>({
  title,
  options,
  value,
  change,
}: {
  title: string
  options: [T, string, ReactNode?][]
  value: T
  change: (choice: T) => void
}) {
  return (
    <fieldset className="pack-choice">
      <legend>{title}</legend>
      {options.map(([id, name, icon]) => (
        <Button
          key={id}
          variant="ghost"
          size="sm"
          aria-pressed={id === value}
          onClick={() => {
            if (id !== value) change(id)
          }}
        >
          {icon}
          {name}
        </Button>
      ))}
    </fieldset>
  )
}

function Links({
  linked,
  external,
  change,
}: {
  linked: Linked[]
  external: Preview['external']
  change: (next: Linked[]) => void
}) {
  const boards = new Map(linked.map((b) => [b.id, b]))
  for (const link of external) {
    if (!boards.has(link.target) || !boards.get(link.target)!.version) {
      boards.set(link.target, { id: link.target, name: link.name, version: link.version })
    }
  }
  if (!boards.size) return null
  return (
    <fieldset className="pack-options">
      <legend>{tr('Связанные доски')}</legend>
      <small>{tr('Выбранные доски добавятся целиком. Ссылки на остальные отключатся.')}</small>
      {[...boards.values()].map((board) => (
        <label key={board.id}>
          <Checkbox
            checked={linked.some((other) => other.id === board.id)}
            disabled={!board.version}
            onCheckedChange={(value) =>
              change(value ? [...linked, board] : linked.filter((other) => other.id !== board.id))
            }
          />
          <span>
            <bdi>{board.name || tr('Доска не найдена')}</bdi>
            {!board.version && ' · ' + tr('Блок недоступен')}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function Picture({ blob }: { blob: Blob }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(blob)
    image.current!.src = url
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return <img className="pack-picture" ref={image} alt={tr('Предпросмотр')} />
}

export function ExportDialog({ s, target }: { s: Store; target: ExportTarget }) {
  const [options, update] = useState(() => initial(target))
  const [method, setMethod] = useState<'file' | 'folder'>('file')
  const [response, setResponse] = useState<{ options: Options; output?: Output; error?: string }>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const saving = useRef<AbortController | null>(null)
  const { api } = target
  const board = target.source === 'board' && target
  const [choices] = useState(() => {
    if (target.source === 'board') return { links: false, notes: true, text: false, files: false }
    const ids = new Set(target.ids)
    let notes = false
    let links = false
    let text = false
    let files = false
    for (const card of s.latest().items) {
      if (!ids.delete(card.id)) continue
      notes ||= card.kind !== 'note' && !!(card.body || card.bodyPartial)
      links ||= !!card.url
      text ||= card.kind === 'note'
      files ||= !!card.attachment
      if (!ids.size || (notes && links && text && files)) break
    }
    return { links, notes, text, files }
  })
  const { format, notes, progress, scope, linked } = options
  const folder = format === 'polka' && method === 'folder' && api.share.folder
  const current = response?.options === options ? response : undefined
  const output = current?.output
  const archive = output?.kind === 'archive' && output
  const blocked = archive && archive.blocked
  const name = filename(archive ? archive.data.name : board ? board.file.name : 'Polka', format)
  const latest = s.latest
  useEffect(() => {
    // Drop the previous preview and its digest as soon as any choice changes.
    const controller = new AbortController()
    const { signal } = controller
    makeOutput(target, latest(), options, signal).then(
      (output) => {
        if (!signal.aborted) setResponse({ options, output })
      },
      (reason) => {
        if (!signal.aborted) setResponse({ options, error: shareError(reason) })
      }
    )
    return () => controller.abort()
  }, [target, options])
  useEffect(() => () => saving.current?.abort(), [])
  function change(values: Partial<Options>) {
    fail('')
    update({ ...options, ...values })
  }
  function close() {
    if (!saving.current) s.share(undefined)
  }

  async function submit() {
    if (saving.current || !output || blocked) return
    const controller = new AbortController()
    saving.current = controller
    const { signal } = controller
    setBusy(true)
    fail('')
    try {
      if (output.kind === 'text') {
        if (!(await copyOrSelect(output.text, () => !signal.aborted))) return
        if (!signal.aborted) toast.success(tr('Скопировано в Markdown'), { id: shareNotice })
      } else if (folder && output.kind === 'archive') {
        if (!(await folder.export(output.pack, output.data.digest))) return
        if (!signal.aborted) toast.success(tr('Папка сохранена'), { id: shareNotice })
      } else {
        const blob =
          output.kind === 'image'
            ? output.blob
            : await api.share.export(output.pack, output.data.digest, signal)
        if (signal.aborted || !(await save(blob, name))) return
        if (!signal.aborted) {
          if (native) toast.success(tr('Файл сохранён'), { id: shareNotice })
          else toast(tr('Запрос на скачивание отправлен в браузер'), { id: shareNotice })
        }
      }
      if (!signal.aborted) s.share(undefined)
    } catch (reason) {
      if (!signal.aborted) fail(shareError(reason))
    } finally {
      if (saving.current === controller) saving.current = null
      if (!signal.aborted) setBusy(false)
    }
  }
  return (
    <Modal
      title={tr('Поделиться')}
      width={
        target.source === 'cards' && target.ids.length === 1 && !api.share.folder
          ? 'pack-dialog pack-single sm:max-w-3xl'
          : 'pack-dialog sm:max-w-3xl'
      }
      focusOrigin={target.origin}
      close={close}
      showCloseButton={!busy}
    >
      <div className="pack-body">
        <fieldset className="pack-controls" disabled={busy}>
          {board && (board.selection || board.visible) && (
            <Choice
              title={tr('Что передать')}
              value={scope}
              options={[
                ...(board.selection ? [['selection', tr('Выделение')] as ['selection', string]] : []),
                ...(board.visible ? [['visible', tr('Видимая часть')] as ['visible', string]] : []),
                ['all', tr('Вся доска')],
              ]}
              change={(scope) => change({ scope, linked: [] })}
            />
          )}
          <Choice
            title={tr('Формат')}
            value={format}
            options={
              board
                ? [
                    ['polka', api.share.folder ? tr('Подборка Polka') : tr('Файл .polka'), <Package />],
                    ['png', tr('Изображение PNG'), <FileImage />],
                  ]
                : [
                    ['polka', api.share.folder ? tr('Подборка Polka') : tr('Файл .polka'), <Package />],
                    [
                      'markdown',
                      choices.files ? tr('Markdown с файлами') : tr('Markdown в ZIP'),
                      <Archive />,
                    ],
                    ...(choices.links
                      ? [['links', tr('Список ссылок'), <FileText />] as ['links', string, ReactNode]]
                      : []),
                  ]
            }
            change={(format) => change({ format })}
          />
          {format === 'polka' && api.share.folder && (
            <div className="pack-options">
              <Choice
                title={tr('Способ сохранения')}
                value={method}
                options={[
                  ['file', tr('Файл .polka')],
                  ['folder', tr('Папка с файлами')],
                ]}
                change={(choice) => {
                  fail('')
                  setMethod(choice)
                }}
              />
              {folder && (
                <small>
                  {tr(
                    'В подпапке Polka Export будут JSON и вложения. Папку можно хранить в Git. Перед заменой Polka запросит подтверждение.'
                  )}
                </small>
              )}
            </div>
          )}
          {format !== 'links' && choices.notes && (
            <div className="pack-options">
              <label>
                <Checkbox checked={notes} onCheckedChange={(value) => change({ notes: value === true })} />
                {tr('Включить мои заметки к источникам')}
              </label>
              {format !== 'png' && (board || choices.text) && (
                <small>
                  {board
                    ? tr('Текстовые карточки и надписи на доске сохраняются всегда.')
                    : tr('Текстовые карточки сохраняются целиком.')}
                </small>
              )}
              {board && (
                <label>
                  <Checkbox
                    checked={progress}
                    onCheckedChange={(value) => change({ progress: value === true })}
                  />
                  {tr('Включить прогресс на доске')}
                </label>
              )}
            </div>
          )}
          {board && format === 'polka' && (
            <Links
              linked={linked}
              external={archive ? archive.data.external : []}
              change={(linked) => change({ linked })}
            />
          )}
        </fieldset>
        <section className="pack-preview" aria-label={tr('Предпросмотр')} tabIndex={0} aria-busy={!current}>
          <h3>{tr('Предпросмотр')}</h3>
          {!current && <p role="status">{tr('Получаем данные')}</p>}
          {current?.error && (
            <>
              <p role="alert">{current.error}</p>
              <Button variant="outline" size="sm" onClick={() => change({})}>
                {tr('Повторить')}
              </Button>
            </>
          )}
          {output?.kind === 'text' && (
            <pre dir="auto" className="pack-text">
              {output.text}
            </pre>
          )}
          {output?.kind === 'image' && (
            <>
              <Header name={name} bytes={output.blob.size} icon={FileImage} />
              <Picture blob={output.blob} />
            </>
          )}
          {archive && !blocked && (
            <>
              <Header
                name={folder ? 'Polka Export' : name}
                icon={folder ? Folder : format === 'markdown' ? Archive : Package}
                bytes={folder ? archive.data.unpackedBytes : archive.data.bytes}
                data={archive.data}
              />
              <Contents key={archive.data.digest} data={archive.data} api={api} />
            </>
          )}
        </section>
      </div>
      <div className="pack-bottom">
        {error ? (
          <p role="alert">{error}</p>
        ) : blocked ? (
          <p role="alert">{tr('Удали ключ подключения из текста перед сохранением.')}</p>
        ) : (
          output &&
          output.kind !== 'text' &&
          output.sensitive && (
            <p role="alert">
              {tr('В тексте могут быть пароли или личные ссылки. Они сохранятся без изменений.')}
            </p>
          )
        )}
        <div className="pack-actions">
          {error && (
            <Button variant="ghost" disabled={busy} onClick={() => change({})}>
              {tr('Обновить')}
            </Button>
          )}
          <Button variant="outline" disabled={busy} onClick={close}>
            {tr('Отмена')}
          </Button>
          <Button
            disabled={busy || !output || !!blocked}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true })
              void submit()
            }}
          >
            {busy ? (
              <LoaderCircle className="animate-spin" />
            ) : format === 'links' ? (
              <Copy />
            ) : folder ? (
              <Folder />
            ) : (
              <Download />
            )}
            {format === 'links'
              ? tr('Скопировать')
              : folder
                ? tr('Выбрать папку')
                : native
                  ? tr('Сохранить')
                  : tr('Скачать')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
