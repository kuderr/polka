import { useEffect, useRef, useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { language, tr } from '../i18n'
import { snapshots, type DeletePlan, type Snapshot, type Status } from './api'
import { bytes, problem } from './shared'

export function DeleteBackups({
  selected,
  onClose,
  onDeleted,
}: {
  selected: Snapshot[]
  onClose: (stale: boolean) => void
  onDeleted: (next: Status) => void
}) {
  const [plan, preview] = useState<DeletePlan>()
  const [protectedConfirmed, protect] = useState(false)
  const [lastConfirmed, acceptLast] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const cancel = useRef<HTMLButtonElement>(null)
  const formatter = new Intl.DateTimeFormat(language(), { dateStyle: 'medium', timeStyle: 'medium' })
  const ready =
    plan && !busy && !error && (!plan.protected || protectedConfirmed) && (!plan.last || lastConfirmed)
  useEffect(() => {
    let closed = false
    const ids = new Set(selected.map((item) => item.id))
    snapshots.planDelete([...ids]).then(
      (result) => {
        if (closed) return
        // The confirmation applies to the exact dates the user saw, even if
        // another window has changed this folder since the list was opened.
        if (
          result.protected !== selected.filter((item) => item.protected).length ||
          result.ids.length !== ids.size ||
          !result.ids.every((id) => ids.delete(id))
        )
          fail('stale')
        else preview(result)
      },
      (e) => {
        if (!closed) fail(String(e))
      }
    )
    return () => {
      closed = true
    }
  }, [selected])

  async function remove() {
    if (!plan || !ready) return
    setBusy(true)
    try {
      onDeleted(await snapshots.delete(plan, protectedConfirmed, lastConfirmed))
    } catch (e) {
      fail(String(e))
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!visible && !busy) onClose(!!error)
      }}
    >
      <DialogContent
        className="backup-dialog backup-confirm backup-delete"
        showCloseButton={!busy}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          cancel.current?.focus()
        }}
      >
        <div className="backup-heading">
          <DialogTitle>{tr('Удалить навсегда?')}</DialogTitle>
          <DialogDescription aria-live="polite">
            {tr('Выбрано {count}', { count: selected.length })}
            {plan && !error && ' · ' + tr('Освободится {size}', { size: bytes(plan.bytes) })}
          </DialogDescription>
        </div>
        <ul className="backup-review" tabIndex={0}>
          {selected.map((item) => (
            <li key={item.id}>
              <span>{formatter.format(item.createdAt)}</span>
              {item.protected && (
                <span>
                  <LockKeyhole size={14} />
                  {tr('Перед восстановлением')}
                </span>
              )}
            </li>
          ))}
        </ul>
        {error ? (
          <p role="alert" className="backup-alert">
            {error === 'stale'
              ? tr('Список версий изменился. Обнови его и выбери версию заново.')
              : problem(error)}
          </p>
        ) : !plan ? (
          <p role="status">{tr('Оцениваю место…')}</p>
        ) : (
          <>
            {!!plan.protected && (
              <label className="backup-check">
                <Checkbox
                  checked={protectedConfirmed}
                  disabled={busy}
                  onCheckedChange={(value) => protect(value === true)}
                />
                {tr('Удалить и защищённые копии · {count}', { count: plan.protected })}
              </label>
            )}
            {plan.last && (
              <label className="backup-check">
                <Checkbox
                  checked={lastConfirmed}
                  disabled={busy}
                  onCheckedChange={(value) => acceptLast(value === true)}
                />
                {tr('В этой папке не останется копий этой библиотеки.')}
              </label>
            )}
          </>
        )}
        <div className="backup-actions">
          <Button ref={cancel} size="sm" variant="outline" disabled={busy} onClick={() => onClose(!!error)}>
            {tr('Отмена')}
          </Button>
          {!error && (
            <Button size="sm" variant="destructive" disabled={!ready} onClick={remove}>
              {busy ? tr('Удаление…') : tr('Удалить навсегда')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
