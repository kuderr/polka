import { version } from '../package.json'
import { tr } from './i18n.ts'
import { useState, useEffect, useLayoutEffect, useContext, useRef, useMemo, type ComponentProps } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  ArrowLeft,
  ChevronRight,
  Database,
  Keyboard,
  HardDrive,
  PanelsTopLeft,
  SlidersHorizontal,
  Bot,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Key,
  LogOut,
  Plug,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { TagSettings } from './TagSettings'
import { ThemePicker } from './ThemePicker'
import { Updates } from './Updates'
import { ModalVisible, IconButton } from './ui'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { AgentConnection } from './AgentConnection'
import { FolderSettings } from './FolderSettings'
import { ImageTextSettings } from './imageText/ImageTextSettings'
import { LanguageSelect } from './Language'
import './settings.css'
import { ShortcutSettings, ExtensionShortcuts } from './ShortcutSettings'
import { copy, native, login, switchServer, client, readRemote, openLink, explain, safeEndpoint } from './api'
import type { Store } from './useLibrary'
import { missingCovers } from './model'
import { resolveShortcut } from './shortcuts'
import { animateSettingsExit } from './settingsExit'

type DesktopBackups = typeof import('./backups/BackupSettings').default

// Load the local controls only on demand. A short wait should be invisible,
// and a slow drive should never push an already-visible ZIP form down the page.
function BackupPage({ local, ...props }: ComponentProps<DesktopBackups> & { local: boolean }) {
  const [Controls, setControls] = useState<DesktopBackups | null>()
  useEffect(() => {
    if (!local) return
    let active = true
    import('./backups/BackupSettings').then(
      ({ default: Panel }) => {
        if (active) setControls(() => Panel)
      },
      (error) => {
        if (active) {
          toast.error(explain(error))
          setControls(null)
        }
      }
    )
    return () => {
      active = false
    }
  }, [local])
  if (!local || Controls === null) return props.children
  return Controls ? <Controls {...props} /> : props.pending
}

export function SignIn({ error }: { error: string }) {
  const [value, setValue] = useState('')
  return (
    <main className="gate">
      <div className="flex items-center gap-2 font-semibold text-2xl">
        <img width={42} height={42} src="/mark.svg" />
        Polka
      </div>
      <h1 className="text-xl">{native ? tr('Подключение к библиотеке') : tr('Открыть библиотеку')}</h1>
      <p className="text-sm text-muted-foreground">{error}</p>
      {!native ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            login(value)
          }}
          className="grid gap-3"
        >
          <Input
            type="password"
            autoFocus
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-label={tr('Ключ доступа')}
            placeholder={tr('Ключ доступа')}
          />
          <Button type="submit" disabled={!value.trim()}>
            <Key />
            {tr('Войти')}
          </Button>
          <p className="muted">
            {tr(
              'В приложении открой «Настройки» → «Библиотека» → «Открыть сайт». Для отдельного сервера ключ лежит в файле access.key.'
            )}
          </p>
        </form>
      ) : (
        <>
          <Button onClick={() => location.reload()}>{tr('Повторить')}</Button>
          {readRemote() && (
            <Button
              variant="outline"
              onClick={() => switchServer(null).catch((e) => toast.error(explain(e)))}
            >
              {tr('Вернуться к локальной базе')}
            </Button>
          )}
        </>
      )}
      <LanguageSelect />
    </main>
  )
}
export function Settings({ s, close, initial }: { s: Store; close: () => void; initial?: 'shortcuts' }) {
  const [busy, setBusy] = useState(''),
    [server, setServer] = useState(''),
    [pass, setPass] = useState('')
  const upload = useRef<HTMLInputElement>(null)
  const { api, lib } = s
  const remote = !!readRemote()
  const localLibrary = native && !remote ? api.conn : undefined
  const [localApp, setLocalApp] = useState<Pick<typeof api.conn, 'launcher' | 'tray'>>({})
  const { launcher, tray } = localLibrary ?? localApp
  useEffect(() => {
    // A remote connection describes the library, not the running desktop client.
    if (!native || !remote) return
    invoke<typeof api.conn>('bootstrap')
      .then(({ launcher, tray }) => setLocalApp({ launcher, tray }))
      .catch(() => setLocalApp({}))
  }, [remote])
  const candidates = useMemo(() => (lib.previews ? missingCovers(lib.items) : []), [lib.items, lib.previews])
  const [unpacked, setUnpacked] = useState('')
  const files = localLibrary?.files
  const hasDrafts = !!s.session.until || !!s.session.drafts.length
  async function copied(t: string) {
    await copy(t)
    toast.success(tr('Скопировано'))
  }
  async function action(name: string, f: () => Promise<unknown>) {
    setBusy(name)
    try {
      await f()
    } catch (e) {
      toast.error(explain(e))
    } finally {
      setBusy('')
    }
  }
  async function fetchCovers(ids: number[]) {
    await s.run(async () => {
      const result = await s.rpc('missingCovers', { ids })
      toast.success(tr('В очереди на обложку · {count}', { count: result.count }))
    })
  }
  async function restore(file: File) {
    await action('restore', async () => {
      const r = await api.restore(file)
      await s.refresh(api, true, (next) => {
        const ids = next.previews ? missingCovers(next.items) : []
        toast.success(tr('Восстановлено ·') + ' ' + r.count, {
          action: ids.length
            ? { label: tr('Найти обложки'), onClick: () => void fetchCovers(ids) }
            : undefined,
        })
      })
      dismiss()
    })
  }

  const visible = useContext(ModalVisible)
  const [section, go] = useState<string>(initial ?? 'general')
  const [compact, shrink] = useState(() => matchMedia('(max-width:680px)').matches)
  const [less, reduce] = useState(localStorage.getItem('polka.reduce') === '1')
  const bodyRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  function dismiss() {
    if (panelRef.current) animateSettingsExit(panelRef.current)
    close()
  }
  useEffect(() => {
    const mobile = matchMedia('(max-width:680px)')
    const update = () => shrink(mobile.matches)
    mobile.addEventListener('change', update)
    return () => mobile.removeEventListener('change', update)
  }, [])
  useLayoutEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 })
  }, [section])
  const menu = [
    { id: 'general', title: tr('Основные'), icon: <SlidersHorizontal /> },
    { id: 'shortcuts', title: tr('Горячие клавиши'), icon: <Keyboard /> },
    { id: 'library', title: tr('Библиотека'), icon: <Database /> },
    { id: 'browser', title: tr('Расширение'), icon: <PanelsTopLeft /> },
    { id: 'agents', title: tr('Агенты · MCP'), icon: <Bot /> },
    { id: 'backup', title: tr('Резервная копия'), icon: <HardDrive /> },
  ]
  const sections = menu.filter((m) => !compact || m.id !== 'general')
  const general = section === 'general'
  const connection = section === 'connection'
  const name = connection ? tr('Подключиться к другой библиотеке') : menu.find((m) => m.id === section)?.title
  const back = () => go(connection ? 'library' : 'general')
  const tabs = (
    <nav className="settings-nav" aria-label={tr('Разделы настроек')}>
      {sections.map((m) => (
        <button
          key={m.id}
          aria-current={(connection ? 'library' : section) === m.id ? 'page' : undefined}
          onClick={() => go(m.id)}
        >
          {m.icon}
          <span>{m.title}</span>
          {compact && <ChevronRight />}
        </button>
      ))}
    </nav>
  )
  const buildLabel = <span className="muted text-xs select-text">Polka {version}</span>
  const exit = (
    <div className="pref">
      {(!general || !launcher) && buildLabel}
      <Button variant="ghost" size="sm" onClick={() => (native ? invoke('quit') : login(''))}>
        <LogOut />
        {native ? tr('Выйти из Polka') : tr('Выйти')}
      </Button>
    </div>
  )
  return (
    <Dialog
      open={visible}
      onOpenChange={(v) => {
        if (!v) dismiss()
      }}
    >
      <DialogContent
        ref={panelRef}
        className="preferences"
        onKeyDown={(e) => {
          // A nested dialog, menu or shortcut recorder gets the key first.
          if (
            !e.currentTarget.contains(e.target as Node) ||
            resolveShortcut(e.nativeEvent, 'settings') !== 'settings' ||
            document.querySelector(
              '[data-state="open"]:is([role=menu],[role=listbox],[data-slot=popover-content])'
            )
          )
            return
          e.preventDefault()
          e.stopPropagation()
          dismiss()
        }}
        onEscapeKeyDown={(e) => {
          if ((compact && !general) || connection) {
            e.preventDefault()
            back()
          }
        }}
      >
        <div className="settings-heading">
          {compact && !general && (
            <IconButton label={connection ? tr('Библиотека') : tr('К настройкам')} onClick={back}>
              <ArrowLeft />
            </IconButton>
          )}
          <DialogTitle>{!compact || general ? tr('Настройки') : name}</DialogTitle>
          <DialogDescription className="sr-only">
            {tr('Внешний вид, управление и подключение к библиотеке')}
          </DialogDescription>
        </div>
        <div className="settings-content">
          {!compact && (
            <div className="settings-side">
              {tabs}
              {exit}
            </div>
          )}
          <div ref={bodyRef} className="settings" data-section={section}>
            <div className="settings-page" key={section}>
              {!compact && section !== 'agents' && (
                <h2 className={connection ? 'connection-heading' : undefined}>
                  {connection && (
                    <IconButton label={tr('Назад')} onClick={back}>
                      <ArrowLeft />
                    </IconButton>
                  )}
                  {name}
                </h2>
              )}
              {general && (
                <>
                  <section>
                    <LanguageSelect />
                    <ThemePicker />
                    <label className="pref">
                      {tr('Загружать превью ссылок')}
                      <Switch
                        checked={lib.previews}
                        onCheckedChange={(v) => void s.run(() => s.rpc('previews', { done: v }))}
                      />
                    </label>
                    <p className="muted">
                      {tr(
                        'Для новых ссылок Polka запрашивает заголовок и обложку у сайта. Заметки и файлы остаются в библиотеке.'
                      )}
                    </p>
                    {candidates.length > 0 && (
                      <div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="cover-refresh"
                          onClick={() => void fetchCovers(candidates)}
                        >
                          {tr('Найти недостающие обложки · {count}', { count: candidates.length })}
                        </Button>
                      </div>
                    )}
                  </section>
                  <section>
                    <label className="pref">
                      {tr('Меньше движения')}{' '}
                      <Switch
                        checked={less}
                        onCheckedChange={(v) => {
                          document.documentElement.classList.toggle('reduce', v)
                          localStorage.setItem('polka.reduce', v ? '1' : '0')
                          reduce(v)
                        }}
                      />
                    </label>
                    <p className="muted">
                      {tr('Сокращает анимацию переходов и карточек. Учтём и настройки системы.')}
                    </p>
                  </section>
                  {compact && tabs}
                  <section className="library-summary">
                    <h3>{tr('На полке')}</h3>
                    <div>
                      {[
                        [lib.items.filter((i) => !i.trashed).length, tr('Материалы')],
                        [lib.folders.length, tr('Папки')],
                        [lib.plans.length, tr('Списки')],
                        [lib.boards?.length || 0, tr('Доски')],
                      ].map(([n, label]) => (
                        <span key={label}>
                          <strong>{n}</strong>
                          {label}
                        </span>
                      ))}
                    </div>
                  </section>
                  {launcher && (
                    <section>
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <h3>{tr('Запущенное приложение')}</h3>
                            {buildLabel}
                          </div>
                          <p className="muted wrap-anywhere select-text" dir="ltr">
                            {launcher}
                          </p>
                        </div>
                        <IconButton
                          label={tr('Скопировать путь')}
                          onClick={() => s.run(() => copied(launcher))}
                        >
                          <Copy />
                        </IconButton>
                      </div>
                      {tray === true && /^[a-z]:|^\\\\/i.test(launcher) && (
                        <p className="muted">
                          {tr(
                            'Крестик сворачивает Polka в трей. Чтобы полностью закрыть приложение перед обновлением, выбери «Выйти из Polka».'
                          )}
                        </p>
                      )}
                    </section>
                  )}
                  <Updates />
                  {compact && exit}
                </>
              )}
              {section === 'shortcuts' && <ShortcutSettings s={s} />}
              {section === 'library' && (
                <>
                  <TagSettings s={s} key={lib.generation ?? lib.identity} />
                  {localLibrary?.root && <FolderSettings />}
                  {localLibrary && s.imageText && <ImageTextSettings index={s.imageText} />}
                  <section>
                    <h3>
                      {remote ? tr('Общий сервер') : native ? tr('На этом компьютере') : tr('Веб-версия')}
                    </h3>
                    <p className="muted wrap-anywhere select-text">{localLibrary?.root || api.conn.base}</p>
                    {files && (
                      <div className="mt-3 flex items-center gap-1 rounded-lg bg-muted px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <strong className="text-sm font-medium">{tr('Вложения и обложки')}</strong>
                          <p className="muted wrap-anywhere select-text" dir="ltr">
                            {files}
                          </p>
                        </div>
                        <IconButton
                          label={tr('Открыть папку с файлами')}
                          onClick={() => s.run(() => invoke<void>('open_files_folder'))}
                        >
                          <FolderOpen />
                        </IconButton>
                        <IconButton label={tr('Скопировать путь')} onClick={() => s.run(() => copied(files))}>
                          <Copy />
                        </IconButton>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 mt-3">
                      {native && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => s.run(async () => openLink(await api.webLink()))}
                        >
                          <ExternalLink />
                          {tr('Открыть сайт')}
                        </Button>
                      )}
                      <Button variant="outline" size="sm" onClick={() => s.run(() => copied(api.conn.key))}>
                        <Copy />
                        {tr('Ключ входа')}
                      </Button>
                    </div>
                  </section>
                  <section>
                    <h3>{tr('Доступ к библиотеке')}</h3>
                    <p className="muted">
                      {tr(
                        'Ключ входа открывает все материалы и позволяет их изменять. Храни его у себя. Для расширения есть отдельное подключение в разделе «Расширение».'
                      )}
                    </p>
                  </section>
                  {native && (
                    <button className="settings-link" onClick={() => go('connection')}>
                      <Cloud />
                      <span>{tr('Подключиться к другой библиотеке')}</span>
                      <ChevronRight />
                    </button>
                  )}
                </>
              )}
              {section === 'browser' && (
                <>
                  <section>
                    <h3>{tr('Расширение браузера')}</h3>
                    <p className="muted">
                      {tr(
                        'В Chrome или Edge открой «Расширения», включи режим разработчика и выбери «Загрузить распакованное расширение».'
                      )}{' '}
                      {native
                        ? tr('Укажи папку Polka Extension.')
                        : tr('Сначала распакуй ZIP и укажи папку с manifest.json.')}{' '}
                      {native
                        ? tr(
                            'В расширении нажми «Подключить» и сверь код в Polka. Для подключения к серверу вставь строку подключения вместо локального адреса. Расширение может только добавлять материалы.'
                          )
                        : tr(
                            'В параметрах расширения вставь данные подключения. Ключ даёт только право добавления.'
                          )}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {native ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            s.run(async () =>
                              setUnpacked(await invoke<string>('extension_folder', { reveal: true }))
                            )
                          }
                        >
                          <FolderOpen />
                          {tr('Папка расширения')}
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" asChild>
                          <a href="/Polka-Extension.zip" download>
                            <Download />
                            {tr('Скачать ZIP')}
                          </a>
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          s.run(async () => copied(api.conn.base + '/#clip=' + (await api.info()).clip))
                        }
                      >
                        <Plug />
                        {tr('Скопировать подключение')}
                      </Button>
                    </div>
                    {unpacked && <p className="muted select-text wrap-anywhere">{unpacked}</p>}
                  </section>
                  <section>
                    <ExtensionShortcuts />
                  </section>
                </>
              )}
              {section === 'agents' && <AgentConnection s={s} compact={compact} />}
              {connection && (
                <section>
                  <p className="muted">
                    {tr(
                      'Укажи доверенный сервер. Текущая библиотека останется на своём месте. Объединения и отправки локальных данных не будет.'
                    )}
                  </p>
                  <Input
                    placeholder="https://polka.example.org"
                    aria-label={tr('Адрес сервера')}
                    value={server}
                    onChange={(e) => setServer(e.target.value)}
                  />
                  <Input
                    type="password"
                    autoComplete="off"
                    placeholder={tr('Ключ входа')}
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={!!busy || !pass || !server || hasDrafts}
                      onClick={() =>
                        action('connect', async () => {
                          const conn = { base: safeEndpoint(server.trim()), key: pass.trim() }
                          const info = await client(conn).info()
                          if (info.app !== 'polka' || info.v !== 1) throw Error(tr('Этот сервер несовместим'))
                          await switchServer(conn)
                        })
                      }
                    >
                      <Cloud />
                      {tr('Подключить')}
                    </Button>
                    {remote && (
                      <Button
                        size="sm"
                        disabled={!!busy || hasDrafts}
                        variant="outline"
                        onClick={() => action('disconnect', () => switchServer(null))}
                      >
                        {tr('На этом компьютере')}
                      </Button>
                    )}
                    {hasDrafts && (
                      <p className="muted">
                        {tr('Перед сменой библиотеки заверши сбор и сохрани или сбрось черновики.')}
                      </p>
                    )}
                  </div>
                </section>
              )}
              {section === 'backup' && (
                <BackupPage
                  key={lib.generation ?? lib.identity}
                  s={s}
                  busy={busy}
                  action={action}
                  local={!!localLibrary?.root}
                  pending={
                    <p role="status" className="muted backup-pending">
                      {tr('Загрузка…')}
                    </p>
                  }
                >
                  <section>
                    <h3>{tr('Архив ZIP')}</h3>
                    <p className="muted">
                      {localLibrary?.root
                        ? tr(
                            'Копия всей библиотеки без ключей доступа и истории досок. Для восстановления нужна пустая библиотека.'
                          )
                        : lib.tags
                          ? tr(
                              'ZIP сохраняет карточки, файлы, папки, списки, теги, ручной порядок и доски. Ключи доступа остаются на устройстве. Для импорта нужна пустая библиотека без тегов и записей в корзине.'
                            )
                          : tr(
                              'ZIP сохраняет карточки, файлы, папки, списки, ручной порядок и доски. Ключи доступа в него не попадают. Импорт доступен в пустую библиотеку.'
                            )}
                    </p>
                    {!localLibrary?.root && lib.tags && (
                      <p className="muted text-pretty">
                        {tr(
                          'Обнови Polka на всех устройствах. Для тегов, точных координат, связей между досками и удалённых досок, папок и списков нужен формат 4.'
                        )}
                      </p>
                    )}
                    <p className="muted">{tr('ZIP не зашифрован. Храни его в надёжном месте.')}</p>
                    <div className="flex gap-2 flex-wrap mt-3">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!!busy}
                        onClick={() =>
                          action('backup', async () => {
                            if (await api.backup()) toast.success(tr('Копия сохранена'))
                          })
                        }
                      >
                        <Download />
                        {busy === 'backup' ? tr('Подготовка…') : tr('Сохранить ZIP')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={
                          !!busy ||
                          !!lib.items.length ||
                          !!lib.folders.length ||
                          lib.plans.length > 1 ||
                          !!lib.boards?.length ||
                          !!lib.trashedBoards?.length ||
                          !!lib.tags?.length ||
                          !!lib.hasEntityTrash
                        }
                        onClick={() => upload.current?.click()}
                      >
                        <Upload />
                        {busy === 'restore' ? tr('Импорт…') : tr('Восстановить')}
                      </Button>
                      <input
                        hidden
                        ref={upload}
                        type="file"
                        accept=".zip"
                        onChange={(e) => {
                          if (e.target.files?.[0]) void restore(e.target.files[0])
                          e.target.value = ''
                        }}
                      />
                    </div>
                  </section>
                </BackupPage>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
