import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  Archive,
  ChevronRight,
  CircleCheck,
  FolderOpen,
  LoaderCircle,
  LockKeyhole,
  RotateCcw,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { canReplaceLibrary } from '../api'
import { tr } from '../i18n'
import type { Store } from '../useLibrary'
import { snapshots, type Days, type Schedule, type Source, type Status } from './api'
import { backupFolder, bytes, Choice, days, problem, when } from './shared'
import { Forecast } from './Forecast'
import { BackupBrowser } from './BackupBrowser'
import './backups.css'

type Draft = {
  path: string
  isDefault: boolean
  schedule: Schedule
  estimate?: Status
  // Only for display while recalculating. Save requires this draft's own estimate.
  previous?: Status
  error?: string
}
type Browse = { sources: Source[]; initial?: string; blocked: boolean; canDelete: boolean; proposed?: Draft }
const retention = [1, 7, 30, 90] as const
const notice = { id: 'backup-status' }

function activeSource(status: Status): Source {
  return { id: 'active', path: backupFolder(status.path!), own: true, copies: status.copies }
}

export default function BackupSettings({
  s,
  busy,
  action,
  pending,
  children,
}: {
  s: Store
  busy: string
  action: (name: string, work: () => Promise<unknown>) => Promise<void>
  pending: ReactNode
  children: ReactNode
}) {
  const [saved, update] = useState<Status>()
  const [draft, edit] = useState<Draft>()
  const [error, fail] = useState('')
  const [readError, report] = useState('')
  const [source, open] = useState<Browse>()
  const chooseButton = useRef<HTMLButtonElement>(null)
  const createButton = useRef<HTMLButtonElement>(null)
  const editor = useRef<HTMLButtonElement>(null)
  const estimating = useRef<Promise<void> | null>(null)
  const focusAfter = useRef<'choose' | 'create' | 'edit' | null>(null)
  const lastFrequency = useRef<Schedule['frequency']>('daily')
  useLayoutEffect(() => {
    if (busy || source || !focusAfter.current) return
    const target =
      focusAfter.current === 'create'
        ? createButton.current
        : focusAfter.current === 'edit' && editor.current?.isConnected && !editor.current.disabled
          ? editor.current
          : chooseButton.current
    focusAfter.current = null
    target?.focus({ preventScroll: true })
  }, [busy, draft, saved, source])
  const frequency = saved?.path ? saved.frequency : 'daily'
  const keep = saved?.path ? saved.days : 1
  const schedule = draft?.schedule ?? { frequency, days: keep }
  const path = draft?.path ?? saved?.path
  const isDefault = draft?.isDefault ?? !!saved?.isDefault
  const automatic = !!path && schedule.frequency !== 'manual'
  const view = draft ? draft.estimate : saved
  const unavailable = view && !['ready', 'off', 'full'].includes(view.state)
  const problemCode =
    view && !['ready', 'off'].includes(view.state) && !(view.state === 'full' && view.space?.shortfall)
      ? view.state
      : ''
  const message = error || (draft ? draft.error : readError) || (problemCode && problem(problemCode))
  const waiting = !!draft && !draft.estimate && !draft.error
  const forecast = waiting ? draft.previous : view
  const changingFolder = !!schedule.pending
  // Turning off a schedule is local and must work with a disconnected drive.
  const pausing = !schedule.pending && !automatic && schedule.days === keep
  const locked = !!busy

  useEffect(() => {
    if (busy || draft || source) return
    const controller = new AbortController()
    let loading = false
    async function read() {
      if (loading || document.hidden) return
      loading = true
      try {
        const status = await snapshots.status(controller.signal)
        if (!controller.signal.aborted) {
          update(status)
          report('')
          if (saved && status.state === 'ready' && status.verifiedAt !== saved.verifiedAt) fail('')
        }
      } catch (e) {
        if (!controller.signal.aborted) report(problem(e))
      } finally {
        loading = false
      }
    }
    void read()
    const timer = setInterval(read, 60_000)
    window.addEventListener('focus', read)
    return () => {
      controller.abort()
      clearInterval(timer)
      window.removeEventListener('focus', read)
    }
  }, [busy, draft, source])

  // An old estimate must never enable Save for a new schedule or destination.
  useEffect(() => {
    if (busy || source || !draft || draft.estimate || draft.error) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      estimating.current = snapshots.estimate(draft.schedule, controller.signal).then(
        (estimate) => {
          if (!controller.signal.aborted) edit({ ...draft, estimate, previous: undefined })
        },
        (e) => {
          if (!controller.signal.aborted) edit({ ...draft, error: problem(e) })
        }
      )
    }, 140)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [busy, source, draft])

  function adjust(changes: Partial<Schedule>) {
    if (!path) return
    toast.dismiss(notice.id)
    fail('')
    const next = { ...schedule, ...changes }
    edit(
      !next.pending && next.frequency === frequency && next.days === keep
        ? undefined
        : { path, isDefault, schedule: next, previous: forecast }
    )
  }

  function toggle(enabled: boolean) {
    if (!path) {
      run(saved?.defaultAvailable ? 'default' : 'choose')
      return
    }
    if (!enabled) lastFrequency.current = schedule.frequency
    adjust({ frequency: enabled ? lastFrequency.current : 'manual' })
  }

  function run(name: 'choose' | 'default' | 'configure' | 'create' | 'list' | 'retry', latest = false) {
    if (busy) return
    fail('')
    toast.dismiss(notice.id)
    const blocked = !canReplaceLibrary()
    void action(name, async () => {
      try {
        // The native store has a single lease. Cancel the debounce on a user
        // action and let an already running read finish before any new work.
        if (waiting && estimating.current) await estimating.current
        if (name === 'choose' || name === 'default') {
          const picked = await snapshots[name]({ frequency: schedule.frequency, days: schedule.days })
          focusAfter.current = 'choose'
          if (!picked) return
          // The picker supersedes any previous grant. Looking at a different
          // library never activates a destination or grants deletion rights.
          if (draft?.schedule.pending) edit(undefined)
          const proposed =
            picked.pending && picked.path && picked.path !== saved?.path
              ? {
                  path: picked.path,
                  isDefault: picked.isDefault,
                  schedule: { ...schedule, pending: picked.pending },
                  estimate: picked,
                }
              : undefined
          const sources = picked.sources.filter((group) => group.copies.length)
          if (sources.length) open({ sources, proposed, blocked, canDelete: false })
          else if (proposed) edit(proposed)
          else if (!picked.path) fail(problem('invalid_folder'))
          return
        }
        if (name === 'list') {
          const result = await snapshots.list()
          update(result)
          if (result.path && result.copies.length)
            open({
              sources: [activeSource(result)],
              canDelete: result.canDelete && !draft,
              initial: latest ? result.copies[0]?.id : undefined,
              blocked,
            })
          return
        }
        if (name === 'retry' && draft) {
          adjust({})
          return
        }
        const next =
          name === 'retry'
            ? await snapshots.status()
            : name === 'configure'
              ? await snapshots.configure(schedule)
              : await snapshots.create()
        update(next)
        // A manual backup can coexist with a change of frequency. Its new
        // size invalidates the estimate, but must not discard the user's edit.
        edit(
          name === 'create' && draft
            ? { path: draft.path, isDefault, schedule, previous: forecast }
            : undefined
        )
        if (name === 'configure') toast.success(tr('Изменения сохранены'), notice)
        if (name === 'create' && next.state === 'ready') {
          toast.success(
            saved?.copies[0]?.id === next.copies[0]?.id ? tr('Копия проверена') : tr('Копия сохранена'),
            notice
          )
        }
        if (name !== 'retry') focusAfter.current = name === 'create' ? 'create' : 'edit'
      } catch (e) {
        const picking = name === 'choose' || name === 'default'
        // A failed selection can invalidate the previous native grant.
        if (draft?.schedule.pending && (picking || e === 'stale')) edit(undefined)
        fail(
          picking && e === 'too_large'
            ? tr('Выбери папку Polka Backups или папку нужной библиотеки внутри неё.')
            : problem(e)
        )
      }
    })
  }

  function restored() {
    open(undefined)
    edit(undefined)
    // The generation check in useLibrary waits for editors and nested dialogs to close.
    requestAnimationFrame(() => void s.refresh(s.api, true, () => toast.success(tr('Восстановлено'), notice)))
  }

  function refreshList(next: Status) {
    update(next)
    if (!next.path || !next.copies.length) {
      focusAfter.current = 'create'
      open(undefined)
    } else open({ sources: [activeSource(next)], canDelete: next.canDelete, blocked: !!source?.blocked })
  }

  if (!saved && !message) return pending
  const controls = (
    <section
      className="backups"
      onFocusCapture={({ target }) => {
        if (target instanceof HTMLButtonElement && target.closest('.backup-pref')) editor.current = target
      }}
    >
      {saved?.path && (
        <>
          <div className="backup-state">
            <div role="status">
              {saved.verifiedAt ? (
                <>
                  <h3>
                    <CircleCheck size={16} />
                    {tr('Последняя успешная проверка')}
                  </h3>
                  <strong>{when(saved.verifiedAt)}</strong>
                  {!!saved.changedAt && (
                    <p className="muted">
                      {tr('Последнее изменение · {date}', { date: when(saved.changedAt) })}
                    </p>
                  )}
                </>
              ) : (
                <h3>{tr('Проверенных копий пока нет')}</h3>
              )}
            </div>
            {!!saved.copies.length && (
              <Button
                size="sm"
                variant="ghost"
                disabled={locked || changingFolder}
                onClick={() => run('list', true)}
              >
                {tr('Открыть')}
                <ChevronRight />
              </Button>
            )}
          </div>
          <div className="backup-actions">
            <Button
              ref={createButton}
              size="sm"
              disabled={locked || changingFolder || schedule.days !== keep}
              aria-busy={busy === 'create'}
              onClick={() => run('create')}
            >
              {busy === 'create' ? <LoaderCircle className="animate-spin" /> : <Archive />}
              {tr('Создать сейчас')}
            </Button>
            {!!saved.copies.length && (
              <Button
                size="sm"
                variant="outline"
                disabled={locked || changingFolder}
                onClick={() => run('list')}
              >
                {tr('Все копии')} · {saved.copies.length}
              </Button>
            )}
          </div>
        </>
      )}
      {saved && (
        <>
          <label className="backup-pref">
            <span>{tr('Автоматические копии')}</span>
            <Switch
              checked={automatic}
              aria-label={tr('Автоматические копии')}
              disabled={locked}
              onCheckedChange={toggle}
            />
          </label>
          {path && (
            <div className="backup-pref">
              <span>{tr('Расписание')}</span>
              <Choice
                label={tr('Расписание')}
                value={automatic ? schedule.frequency : lastFrequency.current}
                disabled={locked || !automatic}
                options={{ '6h': tr('Каждые 6 часов'), daily: tr('Каждый день'), weekly: tr('Раз в неделю') }}
                onChange={(value) => adjust({ frequency: value as Schedule['frequency'] })}
              />
            </div>
          )}
          {path && (
            <div className="backup-pref">
              <span>{tr('Хранить')}</span>
              <Choice
                label={tr('Хранить')}
                value={String(schedule.days)}
                disabled={locked}
                options={Object.fromEntries(retention.map((n) => [String(n), days(n)]))}
                onChange={(value) => adjust({ days: Number(value) as Days })}
              />
            </div>
          )}
          {path && (
            <p className="muted backup-next">
              {automatic
                ? tr('Следующая проверка · {date}', { date: forecast?.nextAt ? when(forecast.nextAt) : '—' })
                : tr('Только вручную')}
            </p>
          )}
          <div className="backup-location">
            <div className="backup-pref">
              <span>{tr('Папка')}</span>
              <Button
                size="sm"
                ref={chooseButton}
                variant="outline"
                disabled={locked}
                onClick={() => run('choose')}
              >
                <FolderOpen />
                {tr('Выбрать папку')}
              </Button>
            </div>
            {path ? (
              <p className="muted select-text" dir="ltr">
                {backupFolder(path)}
              </p>
            ) : (
              <p className="muted">
                {tr(
                  'Выбери папку для копий. Лучше на другом диске, чтобы сохранить данные при поломке основного.'
                )}
              </p>
            )}
            {!isDefault && saved.defaultAvailable && (
              <Button
                size="sm"
                variant="link"
                title={saved.defaultPath ? backupFolder(saved.defaultPath) : undefined}
                disabled={locked}
                onClick={() => run('default')}
              >
                <RotateCcw />
                {tr('Вернуть папку по умолчанию')}
              </Button>
            )}
          </div>
          {path && (
            <>
              {forecast?.space ? (
                <Forecast
                  space={forecast.space}
                  schedule={forecast}
                  waiting={waiting}
                  disabled={locked || waiting}
                  shorten={(days) => adjust({ days })}
                />
              ) : (
                <p className="backup-space muted" role="status">
                  {waiting ? tr('Оцениваю место…') : tr('Свободное место неизвестно')}
                </p>
              )}
              <div className="backup-actions backup-save">
                <Button
                  size="sm"
                  disabled={
                    locked || !draft || waiting || (!pausing && (!draft.estimate?.space || unavailable))
                  }
                  onClick={() => run('configure')}
                >
                  {tr('Сохранить')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={locked || !draft}
                  onClick={() => {
                    edit(undefined)
                    fail('')
                    focusAfter.current = 'edit'
                  }}
                >
                  {tr('Отмена')}
                </Button>
              </div>
            </>
          )}
        </>
      )}
      {message && (
        <div className="backup-actions">
          <p role="alert" className="backup-alert">
            {message}
          </p>
          <Button size="sm" variant="outline" disabled={locked} onClick={() => run('retry')}>
            {tr('Повторить')}
          </Button>
        </div>
      )}
      {draft && (
        <>
          {automatic && !!draft.schedule.pending && !view?.verifiedAt && (
            <p className="muted">{tr('Первая проверка начнётся в течение минуты.')}</p>
          )}
          {(draft.schedule.pending || schedule.days < keep) && (
            <p className="muted">
              {tr(
                'После успешной проверки Polka удалит копии старше выбранного срока. Защищённые останутся.'
              )}
            </p>
          )}
        </>
      )}
      {!!saved?.upgrades.length && (
        <details className="backup-upgrades">
          <summary>
            <LockKeyhole size={15} />
            {tr('Перед обновлением')} · {saved.upgrades.length}
          </summary>
          {saved.upgrades.map((archive) => (
            <div key={archive.path}>
              <strong>
                {when(archive.created)} · {bytes(archive.bytes)}
              </strong>
              <p className="muted">{tr('Открывается в Polka {version}', { version: archive.version })}</p>
              <p className="muted select-text" dir="ltr">
                {archive.path}
              </p>
            </div>
          ))}
        </details>
      )}
      {source && (
        <BackupBrowser
          sources={source.sources}
          initial={source.initial}
          blocked={
            source.blocked ||
            !!s.uploading ||
            !!s.offline ||
            s.openingDemo ||
            !!s.session.until ||
            !!s.session.drafts.length
          }
          configured={!!saved?.path}
          readOnly={!!draft}
          onUpdate={source.canDelete ? refreshList : undefined}
          proposed={
            source.proposed && {
              path: backupFolder(source.proposed.path),
              use: () => {
                edit(source.proposed)
                open(undefined)
                focusAfter.current = 'choose'
              },
            }
          }
          onClose={() => open(undefined)}
          onRestored={restored}
        />
      )}
    </section>
  )
  return (
    <>
      {controls}
      {children}
    </>
  )
}
