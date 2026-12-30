import { tr } from './i18n.ts'
import { useState, useEffect, useContext, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  ArrowLeft,
  ChevronRight,
  Check,
  Database,
  Keyboard,
  HardDrive,
  PanelsTopLeft,
  Server,
  SlidersHorizontal,
  Bot,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Key,
  LogOut,
  Monitor,
  Moon,
  Plug,
  Sun,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Input } from '@/components/ui/input'
import { cn } from './lib/utils'
import { ModalVisible, IconButton } from './ui'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { AgentConnection } from './AgentConnection'
import { LanguageSelect } from './Language'
import './settings.css'
import { ShortcutSettings, ExtensionShortcuts } from './ShortcutSettings'
import { copy, native, login, switchServer, client, readRemote, openLink, explain, safeEndpoint } from './api'
import type { Store } from './useLibrary'

export function setTheme(t: string) {
  localStorage.setItem('polka.theme', t)
  document.documentElement.classList.toggle(
    'dark',
    t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme:dark)').matches)
  )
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
export function Settings({ s, close }: { s: Store; close: () => void }) {
  const [theme, update] = useState(localStorage.getItem('polka.theme') || 'system')
  const [busy, setBusy] = useState(''),
    [server, setServer] = useState(''),
    [pass, setPass] = useState('')
  const upload = useRef<HTMLInputElement>(null)
  const { api, lib } = s
  const remote = readRemote()
  const [unpacked, setUnpacked] = useState('')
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
  async function restore(file: File) {
    await action('restore', async () => {
      const r = await api.restore(file)
      await s.refresh(api, true)
      close()
      toast.success(tr('Восстановлено ·') + ' ' + r.count)
    })
  }

  const visible = useContext(ModalVisible)
  const [section, go] = useState('general')
  const [compact, shrink] = useState(() => matchMedia('(max-width:680px)').matches)
  const [less, reduce] = useState(localStorage.getItem('polka.reduce') === '1')
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const mobile = matchMedia('(max-width:680px)')
    const update = () => shrink(mobile.matches)
    mobile.addEventListener('change', update)
    return () => mobile.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 })
  }, [section])
  const menu = [
    { id: 'general', title: tr('Основные'), icon: <SlidersHorizontal /> },
    { id: 'shortcuts', title: tr('Горячие клавиши'), icon: <Keyboard /> },
    { id: 'library', title: tr('Библиотека'), icon: <Database /> },
    { id: 'browser', title: tr('Расширение'), icon: <PanelsTopLeft /> },
    { id: 'agents', title: tr('Агенты · MCP'), icon: <Bot /> },
    ...(native ? [{ id: 'connection', title: tr('Сервер'), icon: <Server /> }] : []),
    { id: 'backup', title: tr('Резервная копия'), icon: <HardDrive /> },
  ]
  const sections = menu.filter((m) => !compact || m.id !== 'general')
  const general = section === 'general'
  const name = menu.find((m) => m.id === section)?.title
  const options = [tr('Выключено'), tr('Только чтение'), tr('Чтение и добавление')]
  const activeMode = lib.agentMode
  const tabs = (
    <nav className="settings-nav" aria-label={tr('Разделы настроек')}>
      {sections.map((m) => (
        <button key={m.id} aria-current={section === m.id ? 'page' : undefined} onClick={() => go(m.id)}>
          {m.icon}
          <span>{m.title}</span>
          {compact && <ChevronRight />}
        </button>
      ))}
    </nav>
  )
  const exit = (
    <div className="pref">
      <span className="muted">Polka 1.3</span>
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
        if (!v) close()
      }}
    >
      <DialogContent
        className="preferences"
        onEscapeKeyDown={(e) => {
          if (compact && !general) {
            e.preventDefault()
            go('general')
          }
        }}
      >
        <div className="settings-heading">
          {compact && !general && (
            <IconButton label={tr('К настройкам')} onClick={() => go('general')}>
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
          <div ref={bodyRef} className="settings">
            <div className="settings-page" key={section}>
              {!compact && <h2>{name}</h2>}
              {general && (
                <>
                  <section>
                    <LanguageSelect />
                    <div className="pref">
                      <span>{tr('Тема')}</span>
                      <div className="flex gap-0.5 p-1 bg-muted rounded-lg">
                        {(['system', 'light', 'dark'] as const).map((v, i) => (
                          <Button
                            key={v}
                            aria-pressed={v === theme}
                            title={[tr('Системная'), tr('Светлая'), tr('Тёмная')][i]}
                            aria-label={[tr('Системная'), tr('Светлая'), tr('Тёмная')][i]}
                            variant="ghost"
                            size="icon-sm"
                            className={cn(v === theme && 'bg-background shadow-xs')}
                            onClick={() => {
                              update(v)
                              setTheme(v)
                            }}
                          >
                            {[<Monitor />, <Sun />, <Moon />][i]}
                          </Button>
                        ))}
                      </div>
                    </div>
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
                  {compact && exit}
                </>
              )}
              {section === 'shortcuts' && <ShortcutSettings s={s} />}
              {section === 'library' && (
                <>
                  <section>
                    <h3>
                      {remote ? tr('Общий сервер') : native ? tr('На этом компьютере') : tr('Веб-версия')}
                    </h3>
                    <p className="muted wrap-anywhere select-text">
                      {api.conn.base}
                      {api.conn.root && (
                        <>
                          <br />
                          {api.conn.root}
                        </>
                      )}
                    </p>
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
                      {tr(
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
              {section === 'agents' && (
                <>
                  <AgentConnection s={s} />
                  <section className="all-agent-access">
                    <h3 id="global-access">{tr('Доступ для всех агентов')}</h3>
                    {activeMode === undefined ? (
                      <p className="muted">{tr('Для подключения MCP обнови сервер Polka до версии 1.1.')}</p>
                    ) : (
                      <>
                        <div className="agent-choice" role="group" aria-labelledby="global-access">
                          {options.map((n, i) => (
                            <button
                              key={n}
                              aria-pressed={activeMode === i}
                              onClick={() => void s.run(() => s.rpc('agentAccess', { id: i }))}
                            >
                              <span>{n}</span>
                              {activeMode === i && <Check />}
                            </button>
                          ))}
                        </div>
                        <p className="muted">
                          {activeMode === 0
                            ? tr('Доступ к библиотеке отключён для всех подключений.')
                            : activeMode === 1
                              ? tr('Агенты могут искать материалы, читать заметки, списки и доски.')
                              : tr(
                                  'Можно читать и добавлять материалы, создавать папки, списки и доски. Удаление недоступно.'
                                )}
                        </p>
                        <p className="muted">
                          {tr('Текст найденных материалов может попасть в контекст модели.')}
                        </p>
                      </>
                    )}
                  </section>
                </>
              )}
              {section === 'connection' && (
                <section>
                  <h3>{tr('Подключиться к другой библиотеке')}</h3>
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
                <section>
                  <h3>{tr('Перенос и резервная копия')}</h3>
                  <p className="muted">
                    {tr(
                      'ZIP сохраняет карточки, файлы, папки, списки, ручной порядок и доски. Ключи доступа в него не попадают. Импорт доступен в пустую библиотеку.'
                    )}
                  </p>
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
                        !!lib.boards?.length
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
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
