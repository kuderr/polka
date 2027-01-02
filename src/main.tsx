import { referenceAction } from './reference/actions'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import { tr, language, languageState, watchLanguage } from './i18n.ts'
import { toast, Toaster } from 'sonner'
import {
  ArrowLeft,
  ChevronDown,
  ClipboardList,
  ClipboardPaste,
  SquareDashedMousePointer,
  Copy,
  FileUp,
  FolderPlus,
  Inbox,
  Layers,
  GalleryHorizontal,
  LayoutGrid,
  List,
  LoaderCircle,
  PenLine,
  PanelLeft,
  Presentation,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Input } from '@/components/ui/input'
import { IconButton, Hint, Navigator, Menu, SearchStatus, type Actions, type Panel } from './ui'
import { Capture } from './Capture'
import { ContextHost, offerContext, useDismissContextMenu } from './ContextActions'
import { PanelStack } from './Panels'
import { Sidebar, useWide } from './Sidebar'
import { RemovedObjects, TrashSwitch } from './BoardTrash'
import { useResume } from './resume'
import { usePlaceTabs } from './tabs/usePlaceTabs'
import { TabActions, TabPicker, TabStrip } from './tabs/PlaceTabs'
import { useTabCommands } from './tabs/commands'
import { useShelf } from './useShelf'
import { focusedCard, useShelfKeys } from './useShelfKeys'
import { type ShelfView } from './shelf'
import { dragKind } from './drag'
import { ShelfOptions } from './ShelfOptions'
import { CollectionMenu, CollectionSummary, collectionActions, newCollectionAction } from './Collections'
import { TagSuggestions } from './TagControls'
import { SearchScopeMenu, searchFieldLabel } from './SearchScopeMenu'
import { FolderViewMenu } from './FolderViewMenu'
import { FolderShelf } from './FolderShelf'
import { SignIn } from './Settings'
import { SettingsIcon, UpdateProvider, useUpdateSchedule } from './Updates'
import { startTheme, watchTheme, isDark } from './theme'
import { Grid, Study, FolderBar } from './views'
import { useLibrary, dest, type DropPoint } from './useLibrary'
import { globalWarning } from './globalKeys'
import { useFolderSync } from './folderSync'
import type { Startup } from './prefetch'
import { explain, native, quickMode, readClipboard, openLink } from './api'
import { all, label, isEditable, parseInput, dropped, type Destination } from './model'
import { shortcutLabel, displayKeys, resolveShortcut, useShortcuts, withShortcut } from './shortcuts.ts'
import type { Draft } from './collect'
import { copyMarkdown } from './share'
import { ManualCopy } from './ManualCopy'
import { CardExport } from './CardShare'
import { importAction, openPackage } from './share/actions'
import { ShareDialog } from './share/ShareDialog'
import './style.css'
import './sidebar.css'
import './shelf.css'
import './scroll.css'

// The board module is still fetched only on demand. Mount it as soon as
// the import resolves, without a Suspense fallback delay on the first visit.
let boardModule: typeof import('./board/Board') | undefined
function Board(props: import('./board/Board').BoardProps) {
  const [loaded, setLoaded] = useState(boardModule)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (loaded || failed) return
    let active = true
    import('./board/Board').then(
      (next) => {
        boardModule = next
        if (active) setLoaded(next)
      },
      () => {
        if (active) setFailed(true)
      }
    )
    return () => {
      active = false
    }
  }, [loaded, failed])
  if (loaded) {
    const View = loaded.default
    return <View {...props} />
  }
  return (
    <div className="loading-board">
      {failed ? (
        <Button onClick={() => setFailed(false)}>{tr('Повторить')}</Button>
      ) : (
        <LoaderCircle className="animate-spin" />
      )}
    </div>
  )
}

startTheme()
document.documentElement.classList.toggle('reduce', localStorage.getItem('polka.reduce') === '1')
function App({ initial }: { initial?: Startup }) {
  const languageKey = useSyncExternalStore(watchLanguage, languageState)
  const keys = useShortcuts()
  useEffect(() => {
    if (native && !quickMode)
      void invoke('set_language', {
        locale: language(),
        tabs: [
          keys.newTab === 'Mod+KeyT',
          [tr('Новая вкладка'), tr('Закрыть вкладку'), tr('Открыть закрытую вкладку')],
        ],
      }).catch(() => {})
  }, [languageKey, keys.newTab])
  const [panel, show] = useState<Panel>(null),
    [drag, setDrag] = useState(false),
    [searching, setSearch] = useState(false)
  const store = useLibrary(
    (id) => show({ type: 'detail', id }),
    (ids) => show({ type: 'move', ids }),
    (ids, d, point) => {
      if (shelf.onBoard && !d.plan && d.folder === dest(p).folder) shelf.enqueue(ids, point)
    },
    initial,
    (ids) => show({ type: 'tags', ids })
  )
  const tabs = usePlaceTabs(store, useShelf(store, show))
  const { s, shelf } = tabs
  const { lib, place: p, go, selected, select, query, search, session } = s
  const keyError = s.globalKeys.quick?.error ?? s.globalKeys.reference?.error
  const hasUpdate = useUpdateSchedule(s.activity)
  useDismissContextMenu(lib.generation ?? lib.identity)
  const resume = useResume(s, shelf, panel, show)
  useFolderSync(s, !!(drag || shelf.arranging || shelf.queued || (panel && panel.type !== 'settings')))
  const { kind, pick, grid, isTrash, folder, onBoard, showingResults } = shelf
  const wide = useWide()
  const [sidebar, setSidebar] = useState<boolean | undefined>(() =>
    localStorage.getItem('polka.sidebar') === null ? undefined : localStorage.getItem('polka.sidebar') === '1'
  )
  const [mobile, setMobile] = useState(false)
  useTabCommands(tabs, !!panel || !!s.sharing || mobile)
  const pinned = wide && (sidebar ?? (lib.folders.length > 0 && innerWidth >= 1120))
  const opened = wide ? pinned : mobile
  const toggleSidebar = (next = !opened) => {
    if (!wide) {
      setMobile(next)
      return
    }
    localStorage.setItem('polka.sidebar', next ? '1' : '0')
    setSidebar(next)
  }
  useEffect(() => setMobile(false), [wide])
  const searchField = useRef<HTMLInputElement>(null)
  type SearchAction = 'focus' | 'open' | 'link'
  const queuedSearch = useRef<{
    query: string
    scope: typeof shelf.searchScope
    action: SearchAction
    api: typeof s.api
  }>(undefined)
  function actOnResult(action: SearchAction) {
    if (shelf.searchPending) {
      queuedSearch.current = { query, scope: shelf.searchScope, action, api: s.api }
      return
    }
    if (!grid.length || shelf.searchError) return
    if (action === 'focus') {
      // Move synchronously when the row is mounted so a second keystroke
      // goes to the card. Otherwise materialize the first virtual row by ID.
      const first = grid[0].id
      const button = document.querySelector<HTMLButtonElement>(
        `.material[data-itemid="${first}"] .material-body`
      )
      if (button) button.focus()
      else if (!onBoard) shelf.focusCard(first)
    } else if (action === 'link' && grid[0].url) void s.run(() => openLink(grid[0].url))
    else show({ type: 'detail', id: grid[0].id })
  }
  useEffect(() => {
    const next = queuedSearch.current
    if (!next) return
    if (
      !searching ||
      next.query !== query ||
      next.scope !== shelf.searchScope ||
      s.api !== next.api ||
      document.activeElement !== searchField.current
    ) {
      queuedSearch.current = undefined
    } else if (!shelf.searchPending) {
      queuedSearch.current = undefined
      actOnResult(next.action)
    }
  })

  const plan = lib.plans.find((f) => p.type === 'plan' && p.id === f.id)
  const inPlan = !!plan && !showingResults
  const paste = async (data: Draft[], d: Destination = dest(p), point?: DropPoint) => {
    if (openPackage(s, data)) return
    try {
      const r = await s.submit(data, d, false, point)
      if (r.failed.length)
        toast.error(r.reason + ' · ' + tr('Не сохранено {count}', { count: r.failed.length }), {
          action: { label: tr('Повторить'), onClick: () => void paste(r.failed, d, point) },
          duration: 12000,
        })
    } catch (e) {
      toast.error(explain(e))
    }
  }
  function dropIntoFolder(files: Draft[], folder: number) {
    setDrag(false)
    void paste(files, { folder, plan: 0 })
  }
  async function pasteFromMenu() {
    try {
      const value = native ? await readClipboard(true) : await navigator.clipboard.readText()
      const drafts = typeof value === 'string' ? parseInput(value) : [value]
      if (!drafts.length) return toast(tr('Буфер обмена пуст'))
      await paste(drafts)
    } catch {
      toast.error(tr('Чтение буфера недоступно'))
    }
  }
  function find() {
    // A newly mounted input already has autoFocus. A scheduled focus would
    // pull the user back from the first result after a fast ArrowDown.
    const input = searchField.current
    if (!input) return setSearch(true)
    input.focus()
    input.select()
  }
  const clear = () => {
    setSearch(false)
    shelf.chooseSearchScope()
    search('')
    select(new Set())
  }
  useEffect(() => {
    setSearch(showingResults)
    setDrag(false)
  }, [p])
  useEffect(() => {
    if (showingResults) setSearch(true)
  }, [showingResults])
  const shelfKey = useShelfKeys(s, shelf, panel, show)
  useEffect(() => {
    function protectHistory(e: KeyboardEvent) {
      // WebKit can navigate back even while a Radix menu has focus. Preserve
      // native text deletion and let the active canvas or shelf handle its own key.
      if ((e.key !== 'Backspace' && e.code !== 'Backspace') || e.defaultPrevented) return
      if (
        e.target instanceof Element &&
        e.target.closest(
          'input,textarea,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=searchbox]'
        )
      )
        return
      if (
        !panel &&
        !quickMode &&
        lib.rev &&
        !mobile &&
        (onBoard ? !searching && document.querySelector('.work-area') : !inPlan && selected.size) &&
        !isEditable(e.target) &&
        resolveShortcut(e) === 'remove' &&
        !document.querySelector(
          '[data-state="open"]:is([role=menu],[role=listbox],[role=dialog],[role=alertdialog],[data-slot=popover-content])'
        )
      )
        return
      e.preventDefault()
    }
    function key(e: KeyboardEvent) {
      if (
        e.isComposing ||
        e.keyCode === 229 ||
        e.defaultPrevented ||
        panel ||
        s.sharing ||
        !lib.rev ||
        quickMode ||
        document.querySelector(
          '[data-state="open"]:is([role=menu],[role=listbox],[role=alertdialog],[data-slot=popover-content])'
        )
      )
        return
      const action = resolveShortcut(e)
      if (action === 'sidebar' && !isEditable(e.target)) {
        e.preventDefault()
        toggleSidebar()
        return
      }
      if ((!wide && mobile) || document.querySelector('[role=dialog][data-state=open]')) return
      if (e.key === 'Escape') {
        if (selected.size) select(new Set())
        else if (searching) clear()
        return
      }
      if (isEditable(e.target)) return
      if (action === 'search') {
        e.preventDefault()
        find()
        return
      }
      if (action === 'settings') {
        e.preventDefault()
        show({ type: 'settings' })
        return
      }
      if (action === 'add') {
        e.preventDefault()
        show({ type: 'add' })
        return
      }
      if (action === 'inbox') {
        e.preventDefault()
        shelf.visitShelf({ type: 'inbox', id: 0 })
        return
      }
      if (shelf.nonCardTrash) {
        if (
          action === 'selectAll' ||
          action === 'remove' ||
          action === 'grid' ||
          action === 'gallery' ||
          action === 'list' ||
          action === 'board'
        )
          e.preventDefault()
        return
      }
      if (!inPlan && (action === 'grid' || action === 'gallery' || action === 'list' || action === 'board')) {
        if (action === 'board' && !shelf.canBoard) return
        e.preventDefault()
        shelf.changeView(action)
        const current = focusedCard(e.target)
        if (current && action !== 'board') s.target(current)
        return
      }
      if (onBoard || inPlan) return
      if (shelfKey(e, action)) return
      if (action === 'selectAll' && (grid.length || shelf.searchPending || shelf.searchError)) {
        // A pending shelf should not let the webview select all interface text.
        e.preventDefault()
        if (!shelf.searchPending && !shelf.searchError) select(new Set(shelf.ids))
      }
      const copySelection =
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.code === 'KeyC' &&
        !e.repeat &&
        window.getSelection()?.isCollapsed &&
        !e.getModifierState?.('AltGraph')
      if (
        (action === 'markdown' || copySelection) &&
        selected.size &&
        !isTrash &&
        !shelf.collections.pending
      ) {
        e.preventDefault()
        void copyMarkdown(grid.filter((i) => selected.has(i.id)))
      }
      if (action === 'remove' && selected.size && !shelf.collections.pending) {
        e.preventDefault()
        // The trash keeps its separate confirmation for permanent removal.
        if (!isTrash) {
          const ids = p.type === 'collection' ? shelf.ids.filter((id) => selected.has(id)) : [...selected]
          if (ids.length) void s.trash(ids)
        }
      }
      if (action === 'undo' && s.undoLast()) e.preventDefault()
    }
    function onPaste(e: ClipboardEvent) {
      if (
        panel ||
        quickMode ||
        isEditable(e.target) ||
        !lib.rev ||
        !e.clipboardData ||
        e.defaultPrevented ||
        mobile ||
        document.querySelector('[role=dialog][data-state=open]')
      )
        return
      const files = Array.from(e.clipboardData.files),
        t = e.clipboardData.getData('text/plain')
      const data = files.length ? files : parseInput(t)
      if (!data.length) return
      e.preventDefault()
      void paste(data)
    }
    window.addEventListener('keydown', protectHistory, true)
    document.addEventListener('keydown', key)
    document.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', protectHistory, true)
      document.removeEventListener('keydown', key)
      document.removeEventListener('paste', onPaste)
    }
  })
  if (!lib.rev && s.error) return <SignIn error={s.error} />
  if (!lib.rev)
    return (
      <main className="waiting">
        <LoaderCircle className="animate-spin" />
      </main>
    )
  if (quickMode) return <Capture s={s} close={() => {}} />
  const active = !!session.until || !!session.drafts.length
  const newProject = {
    name: tr('Создать проект'),
    icon: <FolderPlus />,
    on: () => show({ type: 'folder', parent: 0 }),
  }
  const newPlan = { name: tr('Новый список'), icon: <ClipboardList />, on: () => show({ type: 'plan' }) }
  const collect = {
    name: native ? tr('Сбор из буфера') : tr('Пакетный ввод'),
    icon: <Layers />,
    on: () => show({ type: 'collect' }),
  }
  const settings = { name: tr('Настройки'), icon: <SettingsIcon />, on: () => show({ type: 'settings' }) }
  const { collections } = shelf
  const more: Actions = [
    newProject,
    newPlan,
    collections.supported && newCollectionAction(collections.generation!, show),
    collect,
    referenceAction(s),
    importAction(s),
    'line',
    { name: tr('Входящие'), icon: <Inbox />, on: () => go({ type: 'inbox', id: 0 }) },
    { name: tr('Корзина'), icon: <Trash2 />, on: () => go({ type: 'trash', id: 0 }) },
    settings,
  ]
  const folderActions: Actions = folder
    ? [
        {
          name: tr('Переименовать или перенести'),
          icon: <PenLine />,
          on: (focusOrigin) => show({ type: 'folder', folder, parent: folder.parent, focusOrigin }),
        },
        {
          name: tr('Создать подпапку'),
          icon: <FolderPlus />,
          on: () => show({ type: 'folder', parent: folder.id }),
        },
        !onBoard &&
          !!grid.length && {
            name: tr('Скопировать как Markdown'),
            icon: <Copy />,
            on: () => void copyMarkdown(grid),
          },
        {
          name: tr('Удалить папку'),
          warn: true,
          icon: <Trash2 />,
          on: () => show({ type: 'deleteFolder', id: folder.id }),
        },
      ]
    : []
  const planActions: Actions = inPlan
    ? [
        newPlan,
        lib.steps.some((step) => step.plan === plan.id) && {
          name: tr('Скопировать как Markdown'),
          icon: <Copy />,
          on: () =>
            void copyMarkdown(
              lib.items,
              lib.steps.filter((step) => step.plan === plan.id)
            ),
        },
        plan.id !== 1 && {
          name: tr('Переименовать'),
          icon: <PenLine />,
          on: () => show({ type: 'plan', plan }),
        },
        plan.id !== 1 && {
          name: tr('Удалить список'),
          icon: <Trash2 />,
          warn: true,
          on: () => show({ type: 'deletePlan', id: plan.id }),
        },
      ]
    : []
  const activeRule = collections.active
  const ruleActions = activeRule ? collectionActions(activeRule, collections.generation!, show) : undefined
  const searchLabel = activeRule ? tr('Поиск в подборке') : searchFieldLabel(shelf)
  const canChooseScope = !!folder || p.type === 'inbox'
  const page = activeRule?.name ?? label(lib, p)
  const back = folder?.parent ? { type: 'folder' as const, id: folder.parent } : all
  return (
    <div
      className={[
        'app-shell',
        tabs.multiple && 'with-tabs',
        pinned && 'sidebar-space',
        onBoard && 'board-space',
        'density-' + shelf.density,
      ]
        .filter(Boolean)
        .join(' ')}
      onDragOver={(e) => {
        e.preventDefault()
        if (panel || s.sharing || dragKind(e.dataTransfer)) return
        if (!drag) setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        if (panel || s.sharing || dragKind(e.dataTransfer)) return
        const data = dropped(e.dataTransfer)
        const point =
          onBoard && e.target instanceof Element && e.target.closest('.work-area')
            ? { x: e.clientX, y: e.clientY }
            : undefined
        if (data.length) void paste(data, dest(p), point)
      }}
    >
      <header
        className="app-header"
        onContextMenu={(e) =>
          offerContext(e, [
            {
              name: opened ? tr('Скрыть панель') : tr('Показать панель'),
              icon: <PanelLeft />,
              shortcut: shortcutLabel('sidebar'),
              on: () => toggleSidebar(),
            },
            { name: tr('Поиск'), icon: <Search />, shortcut: shortcutLabel('search'), on: find },
            collect,
            'line',
            { ...settings, shortcut: shortcutLabel('settings') },
          ])
        }
      >
        <div className="top-inner">
          <Hint label={withShortcut(opened ? tr('Скрыть панель') : tr('Показать панель'), 'sidebar')}>
            <Button
              className="drawer-toggle text-muted-foreground"
              size="icon"
              variant="ghost"
              aria-label={opened ? tr('Скрыть панель') : tr('Показать панель')}
              aria-expanded={opened}
              aria-controls={wide || opened ? 'library-sidebar' : undefined}
              onClick={() => toggleSidebar()}
            >
              <PanelLeft />
            </Button>
          </Hint>
          {!searching && <Separator orientation="vertical" className="nav-divider" />}
          {searching ? (
            <div className="quick-search" role="search" aria-busy={shelf.searchPending}>
              {shelf.searchPending ? (
                <LoaderCircle className="animate-spin" aria-label={tr('Ищем в заметках…')} />
              ) : (
                <Search />
              )}
              <Input
                placeholder={canChooseScope ? tr('Поиск') : searchLabel}
                aria-label={searchLabel}
                ref={searchField}
                value={query}
                onKeyDown={(e) => {
                  if (
                    e.defaultPrevented ||
                    e.nativeEvent.isComposing ||
                    e.nativeEvent.keyCode === 229 ||
                    (!grid.length && !shelf.searchPending)
                  )
                    return
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    actOnResult('focus')
                  } else if (e.key === 'Enter' && (query.trim() || shelf.searchPreference)) {
                    e.preventDefault()
                    actOnResult(e.ctrlKey || e.metaKey ? 'link' : 'open')
                  }
                }}
                onChange={(e) => {
                  search(e.target.value)
                  select(new Set())
                }}
                autoFocus={!query}
              />
              <TagSuggestions
                key={shelf.searchScope}
                query={query}
                tags={shelf.searchTags}
                onSelect={search}
                input={searchField}
              />
              {canChooseScope && <SearchScopeMenu shelf={shelf} input={searchField} />}
              <IconButton label={tr('Закрыть поиск')} onClick={clear}>
                <X />
              </IconButton>
            </div>
          ) : (
            <Navigator s={s} show={show} collections={collections} />
          )}
          {!tabs.multiple && <TabActions model={tabs} />}
          <div className="top-actions">
            {!searching && (
              <Hint label={withShortcut(tr('Поиск'), 'search')}>
                <Button
                  variant="ghost"
                  aria-label={tr('Поиск')}
                  onClick={find}
                  size="icon"
                  className="text-muted-foreground"
                >
                  <Search />
                </Button>
              </Hint>
            )}
            {active && (
              <Button
                size="sm"
                variant="secondary"
                className="text-emerald-700 dark:text-emerald-300"
                onClick={() => show({ type: 'collect' })}
              >
                <Layers />
                {session.until ? tr('Сбор') : tr('Черновики')} · {session.drafts.length}
              </Button>
            )}
            {!searching && !active && (
              <Button
                variant="ghost"
                size="sm"
                className="today-btn"
                onClick={() => go({ type: 'plan', id: 1 })}
              >
                <ClipboardList />
                {tr('На сегодня')}
              </Button>
            )}
            <Button
              onClick={() => show({ type: 'add' })}
              className="add-btn"
              aria-label={tr('Добавить')}
              title={withShortcut(tr('Добавить'), 'add')}
            >
              <Plus />
              <span>{tr('Добавить')}</span>
            </Button>
            <Menu
              label={tr('Главное меню')}
              items={more}
              className={hasUpdate && !pinned ? 'update-menu' : undefined}
            />
          </div>
        </div>
        {tabs.multiple && <TabStrip model={tabs} />}
      </header>
      {tabs.picker && tabs.allowed && <TabPicker model={tabs} />}
      <Sidebar
        collections={collections}
        resume={resume}
        openTab={tabs.allowed ? tabs.open : undefined}
        wide={wide}
        open={opened}
        close={() => toggleSidebar(false)}
        s={s}
        show={show}
        activeBoard={shelf.activeBoard}
        showingResults={showingResults}
        visit={shelf.visit}
        visitShelf={shelf.visitShelf}
        paste={(data, d) => void paste(data, d)}
        stopDrag={() => setDrag(false)}
      />
      <div
        id="place-view"
        role={tabs.multiple ? 'tabpanel' : undefined}
        aria-labelledby={tabs.multiple ? 'place-active' : undefined}
        className="main-region"
        onContextMenu={(e) => {
          if (onBoard || shelf.nonCardTrash || panel) return
          const actions: Actions = isTrash
            ? []
            : [
                {
                  name: tr('Добавить материал'),
                  icon: <Plus />,
                  shortcut: shortcutLabel('add'),
                  on: () => show({ type: 'add' }),
                },
                {
                  name: tr('Вставить'),
                  icon: <ClipboardPaste />,
                  shortcut: displayKeys('Mod+KeyV'),
                  on: () => void pasteFromMenu(),
                },
                inPlan
                  ? { name: tr('Выбрать с полки'), icon: <Layers />, on: () => show({ type: 'pickItems' }) }
                  : folder && !showingResults
                    ? {
                        name: tr('Создать подпапку'),
                        icon: <FolderPlus />,
                        on: () => show({ type: 'folder', parent: folder.id }),
                      }
                    : newProject,
                !inPlan && newPlan,
              ]
          if (inPlan) actions.push('line', ...planActions)
          else {
            if (grid.length)
              actions.push(
                'line',
                selected.size < grid.length && {
                  name: tr('Выделить всё'),
                  icon: <SquareDashedMousePointer />,
                  shortcut: shortcutLabel('selectAll'),
                  disabled: shelf.searchPending || !!shelf.searchError,
                  on: () => select(new Set(shelf.ids)),
                },
                !!selected.size && {
                  name: tr('Снять выделение'),
                  icon: <X />,
                  shortcut: 'Esc',
                  on: () => select(new Set()),
                }
              )
            const list = shelf.mode === 'grid'
            actions.push({
              name: list ? tr('Список') : tr('Полка'),
              icon: list ? <List /> : <LayoutGrid />,
              shortcut: shortcutLabel(list ? 'list' : 'grid'),
              on: () => shelf.changeView(list ? 'list' : 'grid'),
            })
            if (shelf.mode !== 'gallery')
              actions.push({
                name: tr('Галерея'),
                icon: <GalleryHorizontal />,
                shortcut: shortcutLabel('gallery'),
                on: () => shelf.changeView('gallery'),
              })
          }
          offerContext(e, actions)
        }}
      >
        <main className="content">
          {s.offline && (
            <div className="warning" role="alert">
              {s.offline}{' '}
              <button className="underline" onClick={() => s.refresh()}>
                {tr('Повторить')}
              </button>
            </div>
          )}
          {keyError && (
            <button className="warning" onClick={() => show({ type: 'settings', section: 'shortcuts' })}>
              {s.globalKeys.quick?.error ? tr('Быстрый ввод') : tr('Окно референса')} ·{' '}
              {globalWarning(keyError)} <span className="underline">{tr('Горячие клавиши')}</span>
            </button>
          )}
          {s.uploading && (
            <div className="warning" role="status">
              {s.uploading}
            </div>
          )}
          <div className="page-title">
            <div
              className="page-label"
              onContextMenu={(e) => {
                if (!showingResults) offerContext(e, ruleActions ?? (inPlan ? planActions : folderActions))
              }}
            >
              {p.type !== 'all' && !showingResults && (
                <IconButton label={tr('Назад')} onClick={() => shelf.visitShelf(back)}>
                  <ArrowLeft />
                </IconButton>
              )}
              <h1>{showingResults ? tr('Поиск') : page}</h1>
              {showingResults && !shelf.nonCardTrash && (
                <span aria-live="polite" className="search-count">
                  {!shelf.searchPending && !shelf.searchError && (
                    <>
                      <span className="sr-only">{tr('Найдено · {count}', { count: grid.length })}</span>
                      <span aria-hidden="true">{grid.length}</span>
                    </>
                  )}
                </span>
              )}
              {!showingResults && ruleActions && <CollectionMenu items={ruleActions} />}
              {!showingResults && folder && (
                <Menu label={tr('Изменить папку')} items={folderActions}>
                  <Button size="icon-sm" variant="ghost" aria-label={tr('Действия с папкой')}>
                    <ChevronDown className="text-muted-foreground" />
                  </Button>
                </Menu>
              )}
              {inPlan && (
                <Menu
                  label={tr('Списки')}
                  items={[
                    ...lib.plans.map((pl) => ({
                      name: pl.name,
                      checked: plan.id === pl.id,
                      on: () => go({ type: 'plan', id: pl.id }),
                    })),
                    'line',
                    ...planActions,
                  ]}
                >
                  <Button variant="ghost" size="icon-sm" aria-label={tr('Выбрать список')}>
                    <ChevronDown />
                  </Button>
                </Menu>
              )}
            </div>
            {isTrash && (!!lib.trashedBoards?.length || !!shelf.groupCount) && (
              <TrashSwitch s={s} shelf={shelf} />
            )}
            {!inPlan &&
              !shelf.nonCardTrash &&
              (!!lib.items.length || shelf.canBoard || shelf.canGroupFolders) && (
                <div className="view-options">
                  {shelf.canGroupFolders && <FolderViewMenu shelf={shelf} />}
                  {!onBoard && !!lib.items.length && <ShelfOptions s={s} shelf={shelf} show={show} />}
                  <div className="view-toggle" role="group" aria-label={tr('Вид материалов')}>
                    {(['grid', 'gallery', 'list', 'board'] as ShelfView[])
                      .filter((mode) => mode !== 'board' || shelf.canBoard)
                      .map((mode, i) => {
                        const title = [tr('Полка'), tr('Галерея'), tr('Список'), tr('Доска')][i]
                        return (
                          <Hint key={mode} label={withShortcut(title, mode)}>
                            <button
                              aria-label={title}
                              aria-pressed={shelf.mode === mode}
                              onClick={() => {
                                if (mode === 'board' && selected.size)
                                  shelf.toBoard(shelf.ids.filter((id) => selected.has(id)))
                                else shelf.changeView(mode)
                              }}
                            >
                              {mode === 'board' ? (
                                <Presentation />
                              ) : mode === 'gallery' ? (
                                <GalleryHorizontal />
                              ) : mode === 'list' ? (
                                <List />
                              ) : (
                                <LayoutGrid />
                              )}
                            </button>
                          </Hint>
                        )
                      })}
                  </div>
                </div>
              )}
          </div>
          {activeRule && <CollectionSummary s={s} shelf={shelf} show={show} />}
          {shelf.searchError && !!grid.length && (
            <SearchStatus error={shelf.searchError} retry={shelf.retrySearch} />
          )}
          {shelf.showFolders ? (
            <FolderShelf
              s={s}
              show={show}
              shelf={shelf}
              stopDrag={() => setDrag(false)}
              addDrafts={dropIntoFolder}
            />
          ) : !pinned && !onBoard && !isTrash && !showingResults ? (
            <FolderBar s={s} show={show} folders={lib.folders} addDrafts={dropIntoFolder} />
          ) : null}
          {onBoard ? (
            <Board
              key={(lib.generation ?? lib.identity) + '-' + shelf.scope}
              s={s}
              shelf={shelf}
              show={show}
              findLibrary={find}
              blocked={!!panel || !!s.sharing || mobile || searching}
            />
          ) : inPlan ? (
            <Study key={plan.id} s={s} show={show} onCurrent={resume.onCurrent} />
          ) : shelf.nonCardTrash ? (
            <RemovedObjects key={shelf.trashTab} s={s} shelf={shelf} />
          ) : p.type === 'collection' && !activeRule ? (
            <div className="empty small-empty">
              <h2>{tr('Подборка недоступна')}</h2>
              <Button variant="outline" onClick={() => shelf.visitShelf(all)}>
                {tr('Все материалы')}
              </Button>
            </div>
          ) : !grid.length && collections.pending ? (
            <div className="empty small-empty" role="status">
              {tr('Загрузка…')}
            </div>
          ) : !grid.length && (shelf.searchPending || shelf.searchError) ? (
            <div className="empty small-empty">
              <SearchStatus error={shelf.searchError} retry={shelf.retrySearch} />
            </div>
          ) : kind && !grid.length ? (
            <div className="empty small-empty">
              <h2>{tr('Здесь нет таких материалов')}</h2>
              <Button variant="outline" onClick={() => pick('')}>
                {tr('Показать все типы')}
              </Button>
            </div>
          ) : activeRule && !grid.length && !shelf.hasTagFilter && !query ? (
            <div className="empty small-empty">
              <h2>{collections.missing ? tr('Проверь условия подборки') : tr('Пока нет совпадений')}</h2>
              <Button
                variant="outline"
                onClick={() =>
                  show({ type: 'collection', previous: activeRule, generation: collections.generation! })
                }
              >
                {tr('Изменить подборку')}
              </Button>
            </div>
          ) : (
            <Grid s={s} show={show} shelf={shelf} layout={String(pinned) + shelf.density} />
          )}
        </main>
      </div>
      <ManualCopy />
      <CardExport s={s} />
      {s.sharing?.api === s.api && (
        <ShareDialog
          s={s}
          shelf={shelf}
          target={s.sharing}
          imported={() => {
            if (panel?.type === 'add') show(null)
          }}
        />
      )}
      <PanelStack panel={panel} s={s} show={show} shelf={shelf} />
      {drag && (
        <div className="file-drop">
          <FileUp />
          {tr('Добавить в «{name}»', { name: isTrash || p.type === 'collection' ? tr('Входящие') : page })}
        </div>
      )}
    </div>
  )
}
function Notifications() {
  const dark = useSyncExternalStore(watchTheme, isDark)
  return (
    <Toaster position="bottom-center" theme={dark ? 'dark' : 'light'} duration={3600} visibleToasts={2} />
  )
}
// A library opens at the top of its saved place. Automatic restoration can
// scroll to an arbitrary row while the virtual grid still has its initial size.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
export function mount(initial?: Startup) {
  createRoot(document.getElementById('root')!).render(
    <TooltipProvider delayDuration={420}>
      <UpdateProvider>
        <ContextHost>
          <App initial={initial} />
        </ContextHost>
      </UpdateProvider>
      <Notifications />
    </TooltipProvider>
  )
}
