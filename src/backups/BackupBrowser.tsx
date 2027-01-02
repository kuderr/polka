import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  LockKeyhole,
  PanelsTopLeft,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { tr } from '../i18n'
import {
  snapshots,
  type Detail,
  type Preview,
  type Row,
  type Snapshot,
  type Source,
  type Status,
} from './api'
import { bytes, Choice, counts, problem, when } from './shared'
import { DeleteBackups } from './DeleteBackups'

type Recovery = { blocked: boolean; readOnly: boolean; configured: boolean; onRestored: () => void }

export function BackupBrowser({
  sources,
  initial,
  onClose,
  onUpdate,
  proposed,
  ...recovery
}: Recovery & {
  sources: Source[]
  initial?: string
  onClose: () => void
  onUpdate?: (next: Status) => void
  proposed?: { path: string; use: () => void }
}) {
  const [selected, select] = useState(initial)
  const [checked, mark] = useState(new Set<string>())
  const [limits, expand] = useState(new Map<string, number>())
  const [deleting, ask] = useState<Snapshot[]>()
  const source = sources.find((group) => group.copies.some((item) => item.id === selected))
  const copy = source?.copies.find((item) => item.id === selected)
  const previous = useRef<HTMLButtonElement>(null)
  const previousId = useRef<string | undefined>(undefined)
  const active = sources.length === 1 && sources[0].own && onUpdate ? sources[0] : undefined
  const path = source?.path ?? (sources.length === 1 ? sources[0].path : '')
  const total = sources.reduce((count, group) => count + group.copies.length, 0)
  useLayoutEffect(() => {
    if (!selected && !deleting) previous.current?.focus()
  }, [selected, deleting, limits])
  function limit(group: Source) {
    return limits.get(group.id) ?? 50
  }
  function showMore(group: Source) {
    const start = limit(group)
    previousId.current = group.copies[start]?.id
    expand(new Map(limits).set(group.id, start + 50))
  }
  function back() {
    previousId.current = selected
    select(undefined)
  }
  function toggle(id: string) {
    const next = new Set(checked)
    if (!next.delete(id)) next.add(id)
    mark(next)
  }
  function deleted(next: Status) {
    previousId.current = next.copies[0]?.id
    ask(undefined)
    mark(new Set())
    onUpdate?.(next)
  }
  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!visible) onClose()
      }}
    >
      <DialogContent
        className="backup-dialog"
        onEscapeKeyDown={(event) => {
          if (copy && (!initial || previousId.current)) {
            event.preventDefault()
            back()
          }
        }}
      >
        <div className="backup-heading">
          {copy && (
            <Button size="sm" variant="ghost" onClick={back}>
              <ArrowLeft />
              {tr('Все копии')}
            </Button>
          )}
          <DialogTitle>{copy ? when(copy.createdAt, true) : tr('Все копии') + ' · ' + total}</DialogTitle>
          <DialogDescription className="select-text" dir="ltr">
            {path || tr('Библиотеки') + ' · ' + sources.length}
          </DialogDescription>
        </div>
        {copy ? (
          <Contents key={copy.id} copy={copy} {...recovery} />
        ) : (
          <>
            <div className="backup-results backup-dates">
              {sources.map((group) => (
                <div key={group.id} className="backup-group">
                  {(sources.length > 1 || !group.own) && (
                    <div className="backup-group-heading">
                      <strong>
                        {group.own ? tr('Библиотека') : tr('Другая библиотека') + ' · ' + tr('Только чтение')}
                      </strong>
                      {sources.length > 1 && (
                        <p className="muted select-text" dir="ltr">
                          {group.path}
                        </p>
                      )}
                    </div>
                  )}
                  {group.copies.slice(0, limit(group)).map((item) => {
                    const date = when(item.createdAt, true)
                    const kind =
                      item.kind === 'before_restore'
                        ? tr('Перед восстановлением')
                        : item.kind === 'scheduled'
                          ? tr('По расписанию')
                          : tr('По запросу')
                    return (
                      <div key={item.id} className="backup-date" data-selected={checked.has(item.id)}>
                        {active && (
                          <label className="backup-check">
                            <Checkbox
                              aria-label={tr('Выбрать') + ' · ' + date + ' · ' + kind}
                              checked={checked.has(item.id)}
                              onCheckedChange={() => toggle(item.id)}
                            />
                          </label>
                        )}
                        <button
                          className="backup-entry"
                          ref={item.id === previousId.current ? previous : undefined}
                          onClick={() => select(item.id)}
                        >
                          <span>
                            <strong>{date}</strong>
                            <small>
                              {item.protected && <LockKeyhole />}
                              {kind} · {bytes(item.bytes)}
                            </small>
                            <small>{counts(item)}</small>
                          </span>
                          <ChevronRight />
                        </button>
                      </div>
                    )
                  })}
                  {group.copies.length > limit(group) && (
                    <Button size="sm" variant="outline" onClick={() => showMore(group)}>
                      {tr('Показать ещё')}
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {active && (
              <div className="backup-footer backup-selection">
                <label className="backup-check">
                  <Checkbox
                    checked={checked.size === total || (checked.size ? 'indeterminate' : false)}
                    onCheckedChange={(value) =>
                      mark(value ? new Set(active.copies.map((item) => item.id)) : new Set())
                    }
                  />
                  {checked.size === total ? tr('Снять выделение') : tr('Выбрать все')}
                </label>
                <span className="sr-only" role="status">
                  {tr('Выбрано {count}', { count: checked.size })}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!checked.size}
                  aria-label={tr('Удалить выбранное')}
                  onClick={() => ask(active.copies.filter((item) => checked.has(item.id)))}
                >
                  <Trash2 />
                  {tr('Удалить')}
                  {checked.size > 0 ? ' · ' + checked.size : ''}
                </Button>
              </div>
            )}
            {proposed && (
              <div className="backup-footer backup-proposal">
                <span className="select-text" dir="ltr">
                  {proposed.path}
                </span>
                <Button size="sm" variant="outline" onClick={proposed.use}>
                  {tr('Использовать для новых копий')}
                </Button>
              </div>
            )}
            {deleting && (
              <DeleteBackups
                selected={deleting}
                onClose={(stale) => {
                  ask(undefined)
                  if (stale) onClose()
                }}
                onDeleted={deleted}
              />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Contents({ copy, blocked, readOnly, configured, onRestored }: Recovery & { copy: Snapshot }) {
  const [query, search] = useState('')
  const [kind, filter] = useState('all')
  const [result, receive] = useState<Preview>()
  const [loading, wait] = useState(true)
  const [error, fail] = useState('')
  const [offset, page] = useState(0)
  const [attempt, retry] = useState(0)
  const [choice, choose] = useState<Row | 'library'>()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    input.current?.focus()
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      try {
        const response = await snapshots.preview(
          copy.id,
          {
            query: query.trim(),
            kind: kind === 'all' ? undefined : (kind as Row['kind']),
            offset,
          },
          controller.signal
        )
        if (controller.signal.aborted) return
        if (offset && response.revision !== result?.revision) throw 'stale'
        receive(offset && result ? { ...response, rows: [...result.rows, ...response.rows] } : response)
        if (offset) requestAnimationFrame(() => list.current?.querySelectorAll('button')[offset]?.focus())
      } catch (e) {
        if (!controller.signal.aborted) fail(problem(e))
      } finally {
        if (!controller.signal.aborted) wait(false)
      }
    }
    const timer = setTimeout(load, query && !offset ? 180 : 0)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [copy.id, query, kind, offset, attempt])

  function reset() {
    receive(undefined)
    fail('')
    wait(true)
    page(0)
    retry((n) => n + 1)
  }

  const warning = readOnly
    ? tr('Только чтение')
    : blocked
      ? tr('Заверши редактирование и быстрый ввод, затем повтори.')
      : result?.syncActive
        ? problem('sync_active')
        : ''
  return (
    <>
      <div className="backup-search">
        <Input
          type="search"
          maxLength={1024}
          ref={input}
          value={query}
          aria-label={tr('Поиск в копии')}
          placeholder={tr('Поиск в копии')}
          onChange={(event) => {
            search(event.target.value)
            reset()
          }}
        />
        <Choice
          label={tr('Все типы')}
          value={kind}
          options={{ all: tr('Все типы'), card: tr('Материалы'), board: tr('Доски') }}
          onChange={(value) => {
            filter(value)
            reset()
          }}
        />
      </div>
      <div role="status" className="backup-count">
        {loading ? tr('Загружаю данные') : result && tr('Найдено · {count}', { count: result.total })}
      </div>
      <div className="backup-results" ref={list} aria-busy={loading}>
        {error ? (
          <div className="backup-actions">
            <p role="alert" className="backup-alert">
              {error}
            </p>
            <Button size="sm" variant="outline" onClick={reset}>
              {tr('Повторить')}
            </Button>
          </div>
        ) : (
          result && (
            <>
              {!result.rows.length && <p className="muted">{tr('Ничего не найдено')}</p>}
              {result.rows.map((row) => (
                <button key={row.kind + row.id} className="backup-entry" onClick={() => choose(row)}>
                  {row.kind === 'board' ? <PanelsTopLeft /> : <FileText />}
                  <span>
                    <strong dir="auto">
                      {row.title || (row.kind === 'board' ? tr('Доска') : tr('Карточка'))}
                    </strong>
                    <small>
                      {row.kind === 'board' ? tr('Доска') : tr('Карточка')} ·{' '}
                      {row.status === 'changed'
                        ? tr('Изменено')
                        : row.status === 'missing'
                          ? tr('Нет в библиотеке')
                          : tr('Без изменений')}
                      {row.trashed && ' · ' + tr('В корзине')}
                    </small>
                    {row.detail && (
                      <small className="backup-excerpt" dir="auto">
                        {row.detail}
                      </small>
                    )}
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {result.rows.length > 0 && result.rows.length < result.total && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={loading}
                  onClick={() => {
                    wait(true)
                    page(result.rows.length)
                  }}
                >
                  {tr('Показать ещё')}
                </Button>
              )}
            </>
          )
        )}
      </div>
      {warning && (
        <p role="alert" className="backup-alert">
          {warning}
        </p>
      )}
      {!configured && !warning && (
        <p className="muted">{tr('Для замены всей библиотеки сначала настрой папку для защитной копии.')}</p>
      )}
      <div className="backup-footer">
        <span>{counts(result ?? copy)}</span>
        <Button
          size="sm"
          variant="outline"
          disabled={!result || loading || !!error || !!warning || !configured}
          onClick={() => choose('library')}
        >
          <RotateCcw />
          {tr('Восстановить всю библиотеку…')}
        </Button>
      </div>
      {choice && result && (
        <Confirm
          copy={copy}
          preview={result}
          row={choice === 'library' ? undefined : choice}
          warning={warning}
          onClose={(refresh) => {
            choose(undefined)
            if (refresh) reset()
          }}
          onRestored={onRestored}
        />
      )}
    </>
  )
}

function Confirm({
  copy,
  preview,
  row,
  warning,
  onClose,
  onRestored,
}: {
  copy: Snapshot
  preview: Preview
  row?: Row
  warning: string
  onClose: (refresh: boolean) => void
  onRestored: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const board = row?.kind === 'board'
  const [detail, show] = useState<Detail>()
  const loading = !!row && !detail && !error
  useEffect(() => {
    if (!row) return
    const controller = new AbortController()
    snapshots.detail(copy.id, row, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        if (result.revision !== preview.revision) fail(problem('stale'))
        else show(result.detail)
      },
      (e) => {
        if (!controller.signal.aborted) fail(problem(e))
      }
    )
    return () => controller.abort()
  }, [copy.id, row, preview.revision])
  async function restore() {
    if (busy || loading || error || warning) return
    setBusy(true)
    try {
      await snapshots.restore(copy.id, preview.revision, row)
      onRestored()
    } catch (e) {
      fail(problem(e))
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!busy && !visible) onClose(!!error)
      }}
    >
      <DialogContent className="backup-dialog backup-confirm" showCloseButton={!busy}>
        <div className="backup-heading">
          <DialogTitle dir="auto">
            {row
              ? detail?.title || row.title || (board ? tr('Доска') : tr('Карточка'))
              : tr('Заменить всю библиотеку?')}
          </DialogTitle>
          <DialogDescription>{when(copy.createdAt)}</DialogDescription>
        </div>
        {row ? (
          <>
            {board && row.nodes !== undefined && row.edges !== undefined && (
              <p className="muted">
                {tr('Блоки · {nodes}   Связи · {edges}', { nodes: row.nodes, edges: row.edges })}
              </p>
            )}
            {loading && (
              <p className="muted" role="status">
                {tr('Загружаю данные')}
              </p>
            )}
            {detail && (detail.body || detail.url || detail.filename) && (
              <div className="backup-detail select-text" tabIndex={0}>
                {detail.filename && <p dir="auto">{detail.filename}</p>}
                {detail.url && <p dir="ltr">{detail.url}</p>}
                {detail.body && <p dir="auto">{detail.body}</p>}
              </div>
            )}
            <p>
              {board
                ? tr(
                    'Копии доски и карточек попадут во «Входящие», копии удалённых карточек — в корзину. Повторные ссылки станут заметками.'
                  )
                : row.asNote
                  ? tr('Ссылка уже есть в библиотеке. Во «Входящих» появится заметка со ссылкой и текстом.')
                  : tr('Во «Входящих» появится отдельная карточка. Текущие материалы не изменятся.')}
            </p>
          </>
        ) : (
          <>
            <p>
              {tr(
                'Все проекты вернутся к выбранной дате. Сначала Polka сохранит и проверит защищённую копию текущей библиотеки.'
              )}
            </p>
            <p>{tr('Локальная история досок очистится.')}</p>
            <table>
              <thead>
                <tr>
                  <th></th>
                  <th scope="col">{tr('Материалы')}</th>
                  <th scope="col">{tr('Доски')}</th>
                </tr>
              </thead>
              <tbody>
                {[
                  [tr('Добавится'), preview.added, preview.boardAdded],
                  [tr('Изменится'), preview.changed, preview.boardChanged],
                  [tr('Будет удалено'), preview.removed, preview.boardRemoved],
                ].map(([label, cards, boards]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{cards}</td>
                    <td>{boards}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.structureChanged && (
              <p className="muted">
                {tr('Есть и другие изменения в папках, порядке, тегах, списках, прогрессе или корзине.')}
              </p>
            )}
          </>
        )}
        {(warning || error) && (
          <p className="backup-alert" role="alert">
            {error || warning}
          </p>
        )}
        <div className="backup-actions">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onClose(!!error)}>
            {tr('Отмена')}
          </Button>
          <Button size="sm" disabled={busy || loading || !!warning || !!error} onClick={restore}>
            {busy ? tr('Импорт…') : row ? tr('Восстановить как копию') : tr('Сохранить и восстановить')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
