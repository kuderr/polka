import { useEffect, useRef, useState } from 'react'
import { ArrowRight, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from '../i18n'
import { explain } from '../api'
import { Modal } from '../ui'
import type { Store } from '../useLibrary'
import { inspect, type Plan } from './plan'
import { Review, type Batch } from './Review'
import './import.css'

type Summary = {
  added: number
  duplicates: number
  remaining: number
  root: number
  parent: number
  error?: string
  pending?: Plan
}

type Props = {
  s: Store
  close: () => void
  current: () => boolean
  parent: number
  files: File[]
}

export function FolderImport({ s, files, parent, close, current }: Props) {
  const title = tr('Добавить папку')
  const [library] = useState(s.lib)
  const [origin] = useState(s.place)
  const generation = library.generation ?? library.identity
  const [plan, review] = useState<Plan>()
  const [destination, choose] = useState(parent)
  const [inspected, checked] = useState(0)
  const [error, fail] = useState('')
  const [upload, progress] = useState<{ index: number; total: number }>()
  const [result, finish] = useState<Summary>()
  const [stopping, stop] = useState(false)
  const running = useRef(false)
  const stopped = useRef(false)

  useEffect(() => {
    if (!globalThis.crypto?.subtle) {
      fail(tr('Для проверки файлов открой Polka по HTTPS или на этом устройстве.'))
      return
    }
    const job = new AbortController()
    void inspect(files, library.items, job.signal, checked)
      .then((plan) => {
        if (job.signal.aborted) return
        // Reopening Add from the just-imported root should offer the same
        // destination. The user can still choose a different parent.
        const current = library.folders.find((f) => f.id === parent)
        if (origin.type === 'folder' && origin.id === parent && current?.name === plan.root)
          choose(current.parent)
        review(plan)
      })
      .catch(() => {
        if (!job.signal.aborted) fail(tr('Не удалось прочитать файл'))
      })
    return () => job.abort()
  }, [files, library, origin, parent])

  function sameLibrary() {
    const latest = s.latest()
    return current() && generation === (latest.generation ?? latest.identity)
  }

  async function save({ items, name, parent, approved }: Batch) {
    if (!sameLibrary() || running.current || !plan || !items.length || !generation || s.accessLost) return
    running.current = true
    stopped.current = false
    stop(false)
    let added = 0,
      duplicates = 0,
      index = 0,
      error = ''
    try {
      // Only one File is sent at a time. Stop between requests, never abort an
      // acknowledged commit or silently restart after a conflict.
      for (; index < items.length && sameLibrary() && !stopped.current; index++) {
        const item = items[index]
        progress({ index: index + 1, total: items.length })
        const destination = approved.destination([name, ...item.directories])
        const receipt = await s.api.uploadFolderFile(item, destination)
        if (approved.accept(destination, receipt) === 'duplicate') duplicates++
        else added++
      }
    } catch (e) {
      error = explain(e) || tr('Ошибка сервера')
    } finally {
      running.current = false
    }
    if (!sameLibrary()) return
    const refreshed = await s.refresh(s.api)
    if (!sameLibrary()) return
    const root = approved.destination([name]).folders[0].id
    const summary: Summary = { added, duplicates, parent, root, remaining: items.length - index, error }
    if (!refreshed) summary.error ||= tr('Не удалось связаться с Polka. Проверь подключение.')
    if (summary.remaining) {
      // The outcome of a disconnected request is unknown. A fresh review
      // shows any file already committed, and the server deduplicates again.
      const saved = new Set(
        s
          .latest()
          .items.filter((it) => !it.trashed)
          .map((it) => it.attachment)
      )
      const pending: Plan = { root: name, flat: false, items: [], skipped: [] }
      for (const item of items.slice(index)) {
        if (saved.has(item.digest)) pending.skipped.push({ name: item.file.name, reason: 'saved' })
        else pending.items.push(item)
      }
      summary.pending = pending
    }
    finish(summary)
    progress(undefined)
  }

  if (upload || !plan)
    return (
      <Modal title={title} close={upload ? () => {} : close} showCloseButton={!upload} width="grid-cols-1">
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <>
            <div className="flex items-center gap-2 text-sm" role="status">
              <LoaderCircle className="size-4 animate-spin" />
              {upload
                ? tr('Загрузка {index} из {total}', upload)
                : tr('Проверяю…') + ' ' + inspected + ' / ' + files.length}
            </div>
            <progress
              className="h-1 w-full accent-primary"
              aria-label={title}
              max={upload?.total ?? files.length}
              value={upload ? upload.index - 1 : inspected}
            />
          </>
        )}
        <div className="flex justify-end">
          {upload ? (
            <Button
              variant="outline"
              disabled={stopping}
              onClick={() => {
                stopped.current = true
                stop(true)
              }}
            >
              {tr('Остановить')}
            </Button>
          ) : (
            <Button variant="outline" onClick={close}>
              {error ? tr('Закрыть') : tr('Отмена')}
            </Button>
          )}
        </div>
      </Modal>
    )

  if (result) {
    const show = !!result.added && s.lib.folders.some((folder) => folder.id === result.root)
    const pending = result.pending
    return (
      <Modal title={title} close={close} width="grid-cols-1">
        <div className="text-sm space-y-2" role="status">
          <p>
            {tr('Добавлено {added} · Уже было {existing}', {
              added: result.added,
              existing: result.duplicates,
            })}
          </p>
          {!!result.remaining && <p>{tr('Осталось проверить · {count}', { count: result.remaining })}</p>}
          {result.error && (
            <p className="text-destructive" role="alert">
              {result.error}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2 flex-wrap">
          <Button variant="ghost" onClick={close}>
            {tr('Закрыть')}
          </Button>
          {pending && !s.accessLost && (
            <Button
              variant="outline"
              onClick={() => {
                choose(result.parent)
                review(pending)
                finish(undefined)
              }}
            >
              {tr('Проверить ещё раз')}
            </Button>
          )}
          {show && (
            <Button
              onClick={() => {
                if (sameLibrary() && s.latest().folders.some((f) => f.id === result.root)) {
                  s.go({ type: 'folder', id: result.root })
                  close()
                }
              }}
            >
              {tr('Показать')}
              <ArrowRight />
            </Button>
          )}
        </div>
      </Modal>
    )
  }
  return (
    <Review
      plan={plan}
      parent={destination}
      folders={s.lib.folders}
      close={close}
      save={save}
      blocked={!generation || s.accessLost}
    />
  )
}
