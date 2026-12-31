import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Check, Download, ExternalLink, LoaderCircle, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { version } from '../package.json'
import { canReplaceLibrary, native, openLink, quickMode } from './api'
import { tr } from './i18n.ts'
import type { LibraryActivity } from './watchLibrary'
import './updates.css'

const key = 'polka.updates'
const day = 24 * 60 * 60 * 1000
type Preferences = { daily: boolean; checked?: number; available?: string }
type Status =
  | 'current'
  | 'checkError'
  | 'downloadError'
  | 'linkError'
  | 'fileExistsError'
  | 'libraryFolderError'
  | 'blockedError'
  | 'verificationError'
  | 'installError'

function newer(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d+\.\d+\.\d+$/.test(value)) return false
  const parts = value.split('.').map(Number)
  if (!parts.every(Number.isSafeInteger) || parts.join('.') !== value) return false
  const current = version.split('.').map(Number)
  const difference = parts.findIndex((v, i) => v !== current[i])
  return difference !== -1 && parts[difference] > current[difference]
}

function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}')
    const daily = saved.daily === true
    // Carry consent across upgrades, never a release or a check for the previous executable.
    if (saved.current !== version) return { daily }
    return {
      daily,
      checked: Number.isSafeInteger(saved.checked) && saved.checked > 0 ? saved.checked : undefined,
      available: newer(saved.available) ? saved.available : undefined,
    }
  } catch {
    return { daily: false }
  }
}

function useUpdates() {
  const [preferences, change] = useState(readPreferences)
  const { daily, checked, available } = preferences
  const [busy, setBusy] = useState<'check' | 'download' | 'preflight' | 'install'>()
  const [status, report] = useState<Status>()
  // Only this session can attest to the native command completing for the current release.
  const [saved, setSaved] = useState(false)
  const canInstall = saved && /^Win/i.test(navigator.platform)
  const pending = useRef(false)
  useLayoutEffect(() => {
    try {
      // Revoke permission first, even if a later write runs out of space.
      if (!daily) localStorage.removeItem(key)
      if (daily || checked || available)
        localStorage.setItem(key, JSON.stringify({ ...preferences, current: version }))
    } catch {
      // The current window can still check for updates without persistence.
    }
  }, [preferences])

  const check = useCallback(async () => {
    if (pending.current) return
    pending.current = true
    setBusy('check')
    setSaved(false)
    report(undefined)
    // Count failed attempts as well, so switching windows cannot cause a retry loop.
    const now = Date.now()
    change((p) => ({ ...p, checked: now }))
    try {
      const release = await invoke<string | null>('check_update')
      if (release !== null && !newer(release)) throw Error()
      change((p) => ({ ...p, available: release ?? undefined }))
      if (!release) report('current')
    } catch {
      report('checkError')
    } finally {
      pending.current = false
      setBusy(undefined)
    }
  }, [])

  async function transfer(action: 'download' | 'install') {
    if (!available || pending.current || (action === 'install' && !canInstall)) return
    pending.current = true
    setBusy(action === 'install' ? 'preflight' : action)
    report(undefined)
    try {
      if (action === 'download') {
        setSaved(false)
        const downloaded = await invoke<boolean>('download_update', { version: available })
        setSaved(downloaded === true)
      } else {
        // Closing Settings or starting an edit while the native side checks
        // quick capture must cancel this attempt, even if Settings reopens.
        const panel = document.querySelector('.preferences .updates')
        if (
          !canReplaceLibrary() ||
          !(await invoke<boolean>('can_switch').catch(() => false)) ||
          !panel?.closest('.preferences[data-state="open"]') ||
          !panel.isConnected ||
          !canReplaceLibrary()
        ) {
          report('blockedError')
          return
        }
        // The native confirmation may be cancelled. Only the native process decides when to quit.
        setBusy('install')
        await invoke<boolean>('install_update', { version: available })
      }
    } catch (error) {
      if (action === 'install') {
        if (error === 'busy' || error === 'unavailable') report('blockedError')
        else if (error === 'verified_launch_failed') report('installError')
        else {
          // A changed, inaccessible or stale download must never be
          // recommended for manual setup, even on an unknown native error.
          setSaved(false)
          report('verificationError')
        }
      } else if (error === 'file_exists') report('fileExistsError')
      else if (error === 'library_folder') report('libraryFolderError')
      else report('downloadError')
    } finally {
      pending.current = false
      setBusy(undefined)
    }
  }
  function notes() {
    if (available)
      void openLink('https://github.com/kuderr/polka/releases/tag/v' + available).catch(() =>
        report('linkError')
      )
  }
  const toggle = (daily: boolean) => change((p) => ({ ...p, daily }))
  return { available, daily, checked, status, busy, toggle, check, transfer, saved, canInstall, notes }
}

const UpdateContext = createContext<ReturnType<typeof useUpdates> | null>(null)

function DesktopUpdates({ children }: { children: ReactNode }) {
  const updates = useUpdates()
  return (
    <UpdateContext.Provider value={updates}>
      {children}
      {/* Keep the library read-only while Windows rechecks the file and
          asks for confirmation. The native prompt defaults to Cancel. */}
      {updates.busy === 'install' && (
        <Dialog open>
          <DialogContent
            showCloseButton={false}
            aria-describedby={undefined}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <DialogTitle className="flex items-center gap-2">
              <LoaderCircle className="animate-spin" />
              {tr('Проверяю…')}
            </DialogTitle>
          </DialogContent>
        </Dialog>
      )}
    </UpdateContext.Provider>
  )
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  return native && !quickMode ? <DesktopUpdates>{children}</DesktopUpdates> : children
}

export function useUpdateSchedule(activity: LibraryActivity) {
  const { daily, checked, busy, check, available } = useContext(UpdateContext) ?? {}
  useEffect(() => {
    if (!daily || busy || !check) return
    // A native window in the tray can still report document.visibilityState === 'visible'.
    return activity.whileVisible(() => {
      let timer: number
      const schedule = () => {
        clearTimeout(timer)
        const elapsed = Date.now() - (checked ?? 0)
        // A clock moved backwards should not suppress checks indefinitely.
        if (!checked || elapsed < 0 || elapsed >= day) void check()
        else timer = window.setTimeout(schedule, day - elapsed)
      }
      schedule()
      window.addEventListener('focus', schedule)
      return () => {
        clearTimeout(timer)
        window.removeEventListener('focus', schedule)
      }
    })
  }, [activity, daily, checked, busy, check])
  return !!available
}

export function SettingsIcon() {
  const release = useContext(UpdateContext)?.available
  if (!release) return <Settings2 />
  const label = tr('Доступна Polka {version}', { version: release })
  return (
    <span className="settings-update" title={label}>
      <Settings2 />
      <span className="update-dot" role="img" aria-label={label} />
    </span>
  )
}

export function Updates() {
  const updates = useContext(UpdateContext)
  if (!updates) return null
  const { available, daily, status, busy, toggle, check, transfer, saved, canInstall, notes } = updates
  const messages = {
    current: tr('Установлена последняя версия'),
    checkError: tr('Не удалось проверить обновления. Попробуй ещё раз.'),
    downloadError: tr('Не удалось скачать или проверить файл. Попробуй ещё раз.'),
    linkError: tr('Не удалось открыть страницу выпуска.'),
    fileExistsError: tr('Файл уже есть в этой папке. Выбери другую папку.'),
    libraryFolderError: tr('Выбери папку за пределами библиотеки Polka.'),
    blockedError: tr('Заверши редактирование и быстрый ввод, затем повтори.'),
    verificationError: tr(
      'Не удалось проверить файл повторно. Не открывай его. Скачай обновление заново в другую папку.'
    ),
    installError: tr('Не удалось запустить установщик. Открой скачанный файл вручную.'),
  }
  return (
    <section className="updates" aria-labelledby="updates-title">
      <div className="pref flex-wrap">
        <h3 id="updates-title">{tr('Обновления')}</h3>
        <Button size="sm" variant="outline" disabled={!!busy} onClick={check}>
          {busy === 'check' && <LoaderCircle className="animate-spin" />}
          {busy === 'check' ? tr('Проверяю…') : tr('Проверить')}
        </Button>
      </div>
      <label className="pref">
        {tr('Проверять раз в день')}
        <Switch checked={daily} onCheckedChange={toggle} aria-describedby="updates-hint" />
      </label>
      <p className="muted" id="updates-hint">
        {tr('Polka проверяет версию на GitHub. Загрузка начнётся только по твоей команде.')}
      </p>
      {available && (
        <div className="update-release">
          <strong role="status">{tr('Доступна Polka {version}', { version: available })}</strong>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={canInstall ? 'outline' : 'default'}
              disabled={!!busy}
              onClick={() => transfer('download')}
            >
              {busy === 'download' ? <LoaderCircle className="animate-spin" /> : <Download />}
              {busy === 'download' ? tr('Скачиваю…') : tr('Скачать…')}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={notes}>
              {tr('Что нового')}
              <ExternalLink />
            </Button>
          </div>
          {status !== 'verificationError' && (
            <p className="muted">
              {canInstall && status !== 'installError'
                ? tr(
                    'Сохрани изменения. После подтверждения Polka запустит мастер установки и закроется. Если запускаешь переносную копию, обнови ярлык после установки.'
                  )
                : tr(
                    'Перед установкой сохрани изменения и выбери «Выйти из Polka». Если запускаешь переносную копию, обнови ярлык после установки.'
                  )}
            </p>
          )}
          {saved && (
            <div className="update-ready">
              <p role="status" className="update-status">
                <Check />
                {tr('Файл скачан и проверен.')}
              </p>
              {canInstall && (
                <Button size="sm" disabled={!!busy} onClick={() => transfer('install')}>
                  {busy === 'install' && <LoaderCircle className="animate-spin" />}
                  {tr('Установить и выйти')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {status && (
        <p
          role="status"
          className={
            'update-status ' + (status.endsWith('Error') ? 'text-destructive' : 'text-muted-foreground')
          }
        >
          {!status.endsWith('Error') && <Check />}
          {messages[status]}
        </p>
      )}
    </section>
  )
}
