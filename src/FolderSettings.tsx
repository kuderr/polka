import { useState } from 'react'
import { Check, FolderOpen, RefreshCw, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { folderAction, syncProblem, useFolderStatus } from './folderSync'
import { language, tr } from './i18n'

function when(time: number) {
  return new Date(time).toLocaleString(language(), { dateStyle: 'medium', timeStyle: 'short' })
}

export function FolderSettings() {
  const view = useFolderStatus()
  const [picked, choose] = useState({ id: '', list: '' })
  const [confirm, ask] = useState(false)
  const { state, versions, busy, updated, error } = view
  const list = (versions ?? []).map((v) => v.id).join(',')
  const current = picked.list === list ? versions?.find((v) => v.id === picked.id) : undefined
  return (
    <section className="folder-sync">
      <h3>{tr('Папка с данными')}</h3>
      {state === 'off' ? (
        <>
          <p className="muted">
            {tr(
              'Выбери папку для библиотеки и вложений. Для синхронизации дождись загрузки в iCloud Drive, OneDrive или Dropbox и выбери ту же папку на втором компьютере.'
            )}
          </p>
          <div>
            <Button
              size="sm"
              variant="outline"
              disabled={!!busy}
              onClick={() => void folderAction('connect')}
            >
              <FolderOpen /> {tr('Выбрать папку')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="muted select-text wrap-anywhere">{view.path}</p>
          <div role="status" className="sync-state">
            {state === 'waiting'
              ? tr('Жду загрузки файлов или окончания редактирования.')
              : state === 'conflict'
                ? tr('Изменения на устройствах расходятся')
                : updated
                  ? tr('Версия на этом компьютере · {time}', { time: when(updated) })
                  : tr('Папка подключена')}
          </div>
          {state === 'conflict' && versions && (
            <div className="sync-conflict">
              <p className="muted">
                {tr('Выбери версию для всех устройств. Остальные Polka сохранит на этом компьютере в ZIP.')}
              </p>
              {versions.map((v) => (
                <button
                  type="button"
                  className="sync-version"
                  key={v.id}
                  aria-pressed={v === current}
                  disabled={!!busy}
                  onClick={() => choose({ id: v.id, list })}
                >
                  <span>
                    {v.local ? tr('На этом компьютере') : tr('В папке')} · {tr('Материалы')} · {v.items}
                    <small>
                      {when(v.updated)} · {v.id.slice(0, 7)}
                    </small>
                  </span>
                  {v === current && <Check size={16} />}
                </button>
              ))}
              <Button
                size="sm"
                disabled={!!busy || !current}
                onClick={() => {
                  if (!current) return
                  choose({ id: '', list: '' })
                  void folderAction('resolve', current.id)
                }}
              >
                {tr('Применить выбранную версию')}
              </Button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {confirm ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!busy}
                  onClick={() => {
                    ask(false)
                    choose({ id: '', list: '' })
                    void folderAction('disconnect')
                  }}
                >
                  {tr('Отключить и оставить файлы')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => ask(false)}>
                  {tr('Отмена')}
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!busy}
                  onClick={() => void folderAction('tick')}
                >
                  <RefreshCw className={busy && busy !== 'status' ? 'motion-safe:animate-spin' : ''} />
                  {tr('Проверить сейчас')}
                </Button>
                <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => ask(true)}>
                  <Unplug /> {tr('Отключить папку')}
                </Button>
              </>
            )}
          </div>
          {view.backups && (
            <p className="muted select-text wrap-anywhere">
              {tr('Копии версий')} · {view.backups}
            </p>
          )}
        </>
      )}
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {syncProblem(error)}
        </p>
      )}
      {!error && (
        <p className="muted text-pretty">
          {tr(
            'Обнови Polka на всех устройствах. Для тегов, точных координат, связей между досками и удалённых досок, папок и списков нужен формат 4.'
          )}
        </p>
      )}
    </section>
  )
}
