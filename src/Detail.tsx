import { filePoster } from './posters'
import { FilePoster } from './FilePoster'
import { referenceAction } from './reference/actions'
import { useState, useMemo, useRef, useEffect, useLayoutEffect, useContext } from 'react'
import {
  ArrowLeft,
  PanelRight,
  FileText,
  Image as ImageIcon,
  Link as LinkIcon,
  StickyNote,
  Check,
  ClipboardList,
  Download,
  ExternalLink,
  Folder,
  FolderInput,
  ImagePlus,
  PenLine,
  RefreshCw,
  Tags,
  Trash2,
  Undo2,
  X,
  ZoomIn,
} from 'lucide-react'
import { toast } from 'sonner'
import { tr } from './i18n'
import { cn } from './lib/utils'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { captureDialogOrigin, DialogClose, isDialogFocusTarget } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Reader, readerType, positionLabel } from './Reader'
import { bookmarks, positionFor, readingKey } from './readingPosition'
import { ImageViewer, saveImage } from './ImageViewer'
import { keepActiveFocus } from './MenuItems'
import { ContextActions } from './ContextActions'
import { openAddress } from './NoteLink'
import { copyMenu, moreCardActions } from './CardShare'
import { CardLoading } from './CardLoading'
import { useCardPlacement } from './BoardPlacement'
import { useFullItem } from './useFullItem'
import type { CardAnchor } from './markdown'
import { useCardTags } from './TagControls'
import { source, webURL, type Item } from './model'
import { fullDate, shortDate } from './shelf'
import {
  IconButton,
  Hint,
  type CardTarget,
  Menu,
  Modal,
  ModalVisible,
  useExitSnapshot,
  Preview,
  SourceButton,
  type Actions,
  type Show,
} from './ui'
import { PassageIndex, useCardPassages } from './CardPassages'
import { CardExtras } from './CardExtras'
import { useCardRecovery } from './cardRecovery'
import { resolveShortcut, withShortcut } from './shortcuts'
import { NoteEditor } from './NoteEditor'
import { parseCardNotes } from './cardNotes'
import { additionalLines, freshLinks, type SideDraft } from './relatedNotes'
import type { LinkPreview } from './api'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'
import { ScreenButton, useCardScreen } from './CardScreen'
import { CardStrip } from './CardStrip'
import { useCardBrowser } from './useCardBrowser'
import './card.css'
import './cardScreen.css'

type DetailProps = {
  item: Item
  s: Store
  shelf: Shelf
  show: Show
  open: (id: number) => void
  renderUses: (close: () => void) => React.ReactNode
  back?: () => void
  anchor?: CardAnchor
  board?: CardTarget['board']
  browsed?: boolean
  reader?: string
  imageQuery?: string
  search?: string
  focusOrigin?: Element | null
}
type Removal = { kind: 'task' | 'link'; before: string; after: string; updated: number }
export function Detail(props: DetailProps) {
  const visible = useContext(ModalVisible)
  const { item, error, retry } = useFullItem(props.s.api, visible ? props.item : undefined)
  const [undo, remember] = useState<Removal>()
  // Keep the editor mounted while another window's newer revision loads.
  // A stale save must fail against the original version without losing input.
  const [draft, pin] = useState<Item>()
  const source = draft ?? item
  const [focusOrigin] = useState(() =>
    props.focusOrigin === undefined ? captureDialogOrigin() : props.focusOrigin
  )
  const replacement = useRef(false)
  useLayoutEffect(() => {
    replacement.current = !!source && visible
  })
  // Resolving the full note must not swap Loading's owning Dialog for a new,
  // never-opened root while Loading's Presence/FocusScope is still exiting.
  return useExitSnapshot(
    source ? (
      <LoadedDetail
        {...props}
        focusOrigin={focusOrigin}
        item={source}
        pin={pin}
        undo={undo}
        remember={remember}
      />
    ) : (
      <CardLoading
        title={props.item.title}
        error={error}
        retry={retry}
        close={() => props.show(null)}
        focusOrigin={focusOrigin}
        onCloseAutoFocus={(event) => {
          // Loading is replaced, not dismissed. Only the loaded root may return
          // to the external origin when this same Detail is eventually closed.
          if (replacement.current) event.preventDefault()
          else keepActiveFocus(event)
        }}
      />
    ),
    !visible
  )
}
function LoadedDetail({
  item: i,
  s,
  shelf,
  show,
  open,
  renderUses,
  back,
  anchor,
  board,
  browsed,
  reader,
  imageQuery,
  search,
  pin,
  undo,
  remember,
  focusOrigin,
}: DetailProps & {
  pin: (item?: Item) => void
  undo?: Removal
  remember: (change?: Removal) => void
  focusOrigin: Element | null
}) {
  const visible = useContext(ModalVisible)
  const [title, setTitle] = useState(i.title),
    [body, setBody] = useState(i.body),
    [url, setUrl] = useState(i.url)
  const [version, setVersion] = useState(i.updated)
  const [editing, edit] = useState(false),
    [saving, busy] = useState(false),
    [large, zoom] = useState(!!imageQuery)
  const id = i.id,
    up = useRef<HTMLInputElement>(null)
  const [extra, setExtra] = useState<SideDraft>()
  const [fresh, prefer] = useState(new Map<string, Promise<LinkPreview>>())
  const [error, problem] = useState('')
  const [cancel, ask] = useState(false)
  const [reading, read] = useState(reader)
  const readButton = useRef<HTMLButtonElement>(null)
  const returning = useRef(false)
  // Keep the loaded note, scroll position and menu trigger mounted while
  // inspecting references. Only following a reference leaves the card.
  const [uses, setUses] = useState(false)
  const [expanded, expand] = useState(false)
  const [long, overflow] = useState(false)
  const description = useRef<HTMLParagraphElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus({ preventScroll: true })
    wasEditing.current = editing
  }, [editing])
  const type = readerType(i)
  const poster = type && !i.trashed && filePoster(i, 'card')
  const files = readingKey(s.lib)
  useEffect(() => {
    if (reading && (i.trashed || reading !== i.attachment || !type)) read(undefined)
  }, [reading, i.trashed, i.attachment, type])
  const raw = editing ? body : i.body
  const notes = useMemo(() => parseCardNotes(raw), [raw])
  const { text, links, tasks } = notes
  const passages = useCardPassages(i, notes, s.lib, search ?? '', !editing && !large && !reading)
  const summaryHit = passages.current?.field === 'description'
  const pending = !!extra?.value.trim()
  useLayoutEffect(() => {
    pin(editing || pending || saving ? i : undefined)
  }, [editing, pending, saving, i, pin])
  const recovery = useCardRecovery(s, i, editing, version, { title, body, url })
  const { offer, blocked } = recovery
  const tags = useCardTags(s, i, editing, show, saving || blocked || (!editing && pending))
  const dirty = pending || (editing && (tags.dirty || title !== i.title || body !== i.body || url !== i.url))
  const canAct = !editing && !pending && !saving && !blocked
  const valid = !i.trashed && !!title.trim() && (!i.url || webURL(url.trim()))
  const enabled = visible && canAct && !reading && !large && !extra && !offer && !i.trashed && !uses
  const screen = useCardScreen()
  const browser = useCardBrowser({
    s,
    shelf,
    show,
    board,
    anchor,
    focusOrigin,
    id,
    removed: visible && !!i.trashed && canAct && !reading && !large && !offer,
    enabled,
    sideHit: passages.current?.line,
  })
  const strip = browser.active && browser.items.length > 1
  const infoLabel = browser.info ? tr('Скрыть сведения') : tr('Показать сведения')
  const Kind =
    i.kind === 'image' || (i.kind === 'note' && i.cover)
      ? ImageIcon
      : i.kind === 'link'
        ? LinkIcon
        : i.kind === 'note'
          ? StickyNote
          : FileText

  useLayoutEffect(() => {
    if (!visible || !canAct || large || reading || i.trashed) return
    const key = (event: KeyboardEvent) => {
      if (
        resolveShortcut(event) !== 'editCard' ||
        document.querySelector(
          '[data-state="open"]:is([role=menu],[role=listbox],[role=alertdialog],[role=dialog]:not(.card-dialog),[data-slot=popover-content])'
        )
      )
        return
      event.preventDefault()
      editButton.current?.click()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [visible, canAct, large, reading, i.trashed])

  useEffect(() => {
    const node = description.current
    if (!node || expanded) return
    const resize = () => overflow(node.scrollHeight > node.clientHeight + 1)
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    return () => observer.disconnect()
  }, [expanded, editing, large, reading, i.description])
  useEffect(() => {
    if (!editing) {
      setTitle(i.title)
      setBody(i.body)
      setUrl(i.url)
      setVersion(i.updated)
    }
  }, [i.title, i.body, i.url, i.updated, editing])
  function draft(next?: SideDraft) {
    problem('')
    ask(false)
    setExtra(next)
  }
  function prepared() {
    const result = additionalLines(raw, extra)
    if (!result.issue) return result.body
    problem(
      result.issue === 'invalid'
        ? tr('Используй публичную ссылку без пароля и ключей')
        : result.issue === 'duplicate'
          ? tr('Такая ссылка уже есть на полке')
          : tr('Сначала закрой блок кода')
    )
  }
  function thumbnails(value: string) {
    if (s.lib.previews && value !== i.body) {
      const lookups = freshLinks(s.api, parseCardNotes(value).links, i.body, s.lib.items, id)
      if (lookups.size) prefer(new Map([...fresh, ...lookups]))
    }
  }
  async function apply() {
    if (!valid || saving) return
    const content = prepared()
    if (content === undefined) return
    if (!dirty) {
      recovery.discard()
      edit(false)
      draft()
      return
    }
    busy(true)
    await s.run(
      () => s.rpc('edit', { id, title, body: content, version, url: url.trim(), ...tags.fields }),
      () => {
        recovery.discard()
        remember()
        thumbnails(content)
        edit(false)
        draft()
        toast.success(tr('Изменения сохранены'))
      }
    )
    busy(false)
  }
  async function mutate(value: string, removed?: 'task' | 'link', submitted = false) {
    if (saving || i.trashed || value === raw) return
    if (editing) {
      setBody(value)
      if (submitted) draft()
      return
    }
    busy(true)
    await s.run(
      () => s.rpc('edit', { id, title: i.title, body: value, version: i.updated }),
      () => {
        if (submitted) {
          thumbnails(value)
          draft()
        }
        const saved = removed && s.latest().items.find((card) => card.id === id)
        remember(
          removed && saved && !saved.trashed
            ? { kind: removed, before: i.body, after: value, updated: saved.updated }
            : undefined
        )
      }
    )
    busy(false)
  }
  const close = () => {
    if (large) zoom(false)
    else if (!saving) {
      if (dirty) ask(true)
      else {
        show(null)
        if (browsed && !board && browser.active) shelf.focusCard(i.id)
      }
    }
  }
  const download = () =>
    void s.run(async () => {
      if (await s.api.download(i.attachment, i.filename)) toast.success(tr('Файл сохранён'))
    })
  const inPlan = s.lib.steps.some((st) => st.item === id && st.plan === 1)
  const flag = s.lib.folders.find((f) => f.id === i.folder)
  const placement = useCardPlacement(
    s,
    shelf,
    id,
    canAct && visible && !i.trashed && !reading && !large,
    close
  )
  if (reading && reading === i.attachment && type && !i.trashed)
    return (
      <Reader
        key={reading}
        files={files}
        item={i}
        api={s.api}
        close={() => {
          returning.current = true
          read(undefined)
          if (reader) show({ type: 'detail', id, anchor })
        }}
        download={download}
      />
    )
  const position = type && !editing && positionFor(bookmarks(files), i)
  if (large)
    return (
      <ImageViewer
        key={i.originalCover || i.attachment || i.cover}
        api={s.api}
        item={i}
        close={close}
        imageQuery={imageQuery}
        imageText={s.imageText}
      />
    )
  const editAction = {
    name: i.body ? tr('Изменить') : tr('Добавить заметку'),
    icon: <PenLine />,
    on: () => {
      ask(false)
      edit(true)
    },
  }
  const restore = {
    name: tr('Восстановить'),
    icon: <Undo2 />,
    on: () => void s.trash([id], false).then((r) => r && show(null)),
  }
  const enlarge = { name: tr('Увеличить изображение'), icon: <ZoomIn />, on: () => zoom(true) }
  const coverActions: Actions = [
    { name: tr('Загрузить обложку'), icon: <ImagePlus />, on: () => up.current?.click() },
    !!i.url && {
      name: tr('Обновить превью'),
      icon: <RefreshCw />,
      on: () =>
        void s.run(
          () => s.rpc('retry', { id }),
          () => toast.success(tr('Загружаю данные'))
        ),
    },
  ]
  const today = {
    name: inPlan ? tr('Убрать из «На сегодня»') : tr('На сегодня'),
    icon: inPlan ? <Check /> : <ClipboardList />,
    on: () =>
      inPlan ? void s.run(() => s.rpc('removeSteps', { plan: 1, ids: [id] })) : void s.addPlan([id]),
  }
  const menu: Actions = [
    today,
    placement.action,
    { name: tr('Переместить'), icon: <FolderInput />, on: () => show({ type: 'move', ids: [id] }) },
    !!s.lib.tags && { name: tr('Теги'), icon: <Tags />, on: () => show({ type: 'tags', ids: [id] }) },
    referenceAction(s, 'item', id),
    'line',
    copyMenu(s, i, anchor),
    moreCardActions(
      () => setUses(true),
      [
        {
          name: tr('В другой список'),
          icon: <ClipboardList />,
          on: () => show({ type: 'pickPlan', ids: [id] }),
        },
        'line',
        ...coverActions,
      ]
    ),
    'line',
    {
      name: tr('В корзину'),
      warn: true,
      icon: <Trash2 />,
      on: () => void s.trash([id]).then((r) => r && show(null)),
    },
  ]
  const cardActions: Actions = i.trashed
    ? [restore]
    : [
        !!i.url && { name: tr('Открыть источник'), icon: <ExternalLink />, on: () => openAddress(i.url) },
        !!i.attachment && { name: tr('Сохранить файл'), icon: <Download />, on: download },
        editAction,
        'line',
        ...menu,
      ]
  const imageActions: Actions = [
    enlarge,
    {
      name: tr('Сохранить изображение'),
      icon: <Download />,
      on: () =>
        void s.run(async () => {
          if (await saveImage(s.api, i)) toast.success(tr('Файл сохранён'))
        }),
    },
  ]
  if (!i.trashed) imageActions.push('line', ...coverActions)

  const openFile =
    type && !i.trashed && canAct
      ? { name: tr('Открыть ·') + ' ' + i.title, on: () => read(i.attachment) }
      : undefined
  const activateCover = openFile ?? enlarge
  const cover =
    !!i.cover &&
    (editing ? (
      <div className="card-cover">
        <Preview api={s.api} it={i} large />
      </div>
    ) : (
      <ContextActions items={imageActions}>
        <button
          type="button"
          className={cn('card-cover', !openFile && 'zoomable')}
          aria-label={activateCover.name}
          onClick={activateCover.on}
        >
          <Preview api={s.api} it={i} large />
        </button>
      </ContextActions>
    ))
  const actions = (
    <div className="card-actions flex gap-2 flex-wrap">
      <SourceButton item={i} />
      {type && (
        <Button ref={readButton} onClick={() => read(i.attachment)}>
          {type === 'pdf'
            ? tr('Открыть PDF')
            : type === 'text' || type === 'office'
              ? tr('Читать')
              : tr('Воспроизвести')}
        </Button>
      )}
      {!!i.attachment &&
        (strip ? (
          <IconButton label={tr('Сохранить файл')} onClick={download}>
            <Download />
          </IconButton>
        ) : (
          <Button variant={type ? 'outline' : 'default'} onClick={download}>
            <Download />
            {tr('Сохранить файл')}
          </Button>
        ))}
      <Button
        ref={editButton}
        variant={strip ? 'ghost' : 'outline'}
        className={strip ? 'card-pencil' : undefined}
        disabled={!canAct}
        title={withShortcut(editAction.name, 'editCard')}
        onClick={editAction.on}
      >
        {strip ? (
          <>
            <PenLine />
            <span className="sr-only">{editAction.name}</span>
          </>
        ) : (
          editAction.name
        )}
      </Button>
    </div>
  )
  const article = screen.full && !!(text.trim() || i.description)
  const titleInHeader = !!i.cover && !editing && !article
  const dialog = (
    <Modal
      title={editing ? tr('Изменить материал') : i.title}
      hideTitle
      showCloseButton={false}
      focusOrigin={focusOrigin}
      onOpenAutoFocus={(event) => {
        if (returning.current && readButton.current) {
          returning.current = false
          event.preventDefault()
          readButton.current.focus({ preventScroll: true })
          return
        }
        if (!(event.target instanceof HTMLElement)) return
        const bar = event.target.querySelector<HTMLElement>('.card-passages')
        event.preventDefault()
        const target = bar ?? event.target
        target.focus({ preventScroll: true })
      }}
      onCloseAutoFocus={(event) => {
        // An immediately following shortcut may already have focused search.
        keepActiveFocus(event)
        if (
          event.defaultPrevented ||
          document.querySelector('[role=dialog][data-state=open]') ||
          isDialogFocusTarget(focusOrigin)
        )
          return
        const trigger = document.querySelector<HTMLElement>(`[data-itemid="${id}"] .material-body`)
        if (trigger) {
          event.preventDefault()
          trigger.focus({ preventScroll: true })
        }
      }}
      close={close}
      onKeyDownCapture={(e) => {
        screen.onKeyDownCapture(e)
        if (!e.defaultPrevented) browser.onKeyDownCapture(e)
      }}
      onEscapeKeyDown={screen.onEscapeKeyDown}
      width={cn(
        'card-dialog',
        screen.full && 'card-full',
        !browser.info && 'without-info',
        editing && 'is-editing',
        enabled && 'card-browsing'
      )}
    >
      <ContextActions items={canAct ? cardActions : []}>
        <div ref={browser.pane} className="detail-shell">
          <div className="detail-meta muted">
            {back && !editing && !pending && (
              <Button className="detail-back" variant="ghost" size="sm" onClick={back}>
                <ArrowLeft />
                {tr('Назад')}
              </Button>
            )}
            <Kind size={16} aria-hidden="true" />
            <span
              className={cn('card-heading truncate', titleInHeader && 'detail-title')}
              title={i.title}
              aria-hidden="true"
            >
              {titleInHeader ? (passages.title ?? i.title) : editing ? i.title : source(i)}
            </span>
            <ScreenButton />
            <Hint label={browser.infoKey ? infoLabel + ' · ' + browser.infoKey : infoLabel}>
              <Button
                size="icon"
                variant="ghost"
                className="card-info-toggle"
                onMouseDown={(e) => {
                  if (e.button === 0) e.preventDefault()
                }}
                aria-keyshortcuts={browser.infoKey}
                aria-label={infoLabel}
                aria-expanded={browser.info}
                disabled={pending || saving}
                onClick={browser.toggle}
              >
                <PanelRight />
              </Button>
            </Hint>
            <span className="card-separator" aria-hidden="true" />

            <DialogClose aria-label={tr('Закрыть')} disabled={saving}>
              <X />
            </DialogClose>
          </div>
          {passages.bar}
          <ScrollArea viewportTabIndex={0} className="detail-combined">
            <div className="detail-columns">
              <ScrollArea viewportTabIndex={0} className="detail-pane">
                <div className="detail-main" {...browser.swipe}>
                  {!editing && !titleInHeader && (
                    <div className="detail-title" aria-hidden="true">
                      {passages.title ?? i.title}
                    </div>
                  )}
                  {cover}
                  {poster && openFile && (
                    <FilePoster
                      api={s.api}
                      file={poster}
                      open={{ label: openFile.name, onClick: openFile.on }}
                    />
                  )}
                  {editing ? (
                    <>
                      <label className="card-edit-label card-edit-title">
                        <span>{tr('Название')}</span>
                        <Input
                          disabled={saving}
                          maxLength={500}
                          autoFocus
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                        />
                      </label>
                      <NoteEditor body={body} text={text} save={apply} change={setBody} disabled={saving} />
                      {tags.control}
                      {!!i.url && (
                        <label className="card-edit-label">
                          {tr('Ссылка')}
                          <Input
                            disabled={saving}
                            type="url"
                            maxLength={16383}
                            value={url}
                            onChange={(e) => setUrl(e.target.value)}
                            aria-invalid={!webURL(url.trim())}
                          />
                        </label>
                      )}
                    </>
                  ) : (
                    <>
                      {position && <p className="muted -mt-2 tabular-nums">{positionLabel(position)}</p>}

                      {i.description && (
                        <div className="card-summary">
                          <p ref={description} className={expanded || summaryHit ? '' : 'line-clamp-5'}>
                            {passages.description ?? i.description}
                          </p>
                          {long && !summaryHit && (
                            <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
                              {expanded ? tr('Свернуть описание') : tr('Раскрыть описание')}
                            </button>
                          )}
                        </div>
                      )}
                      {strip && (
                        <div className="card-note-heading">
                          <span>{i.kind === 'note' && !i.cover ? tr('Текст') : tr('Заметка')}</span>
                          {actions}
                        </div>
                      )}
                      {text.trim() && passages.body}
                    </>
                  )}
                </div>
              </ScrollArea>
              {browser.info && (
                <ScrollArea viewportTabIndex={0} className="detail-pane detail-side">
                  <div className="card-properties">
                    <span className="card-property-label">{tr('Папка')}</span>
                    <button
                      disabled={editing || pending || saving}
                      className="card-folder flex min-w-0 items-center gap-1 hover:underline"
                      onClick={() => {
                        s.go(flag ? { type: 'folder', id: i.folder } : { type: 'inbox', id: 0 })
                        show(null)
                      }}
                    >
                      <Folder className="size-3.5" />
                      <span className="truncate">{flag?.name ?? tr('Входящие')}</span>
                    </button>
                    {!editing && tags.control && !!i.tagIds?.length && (
                      <>
                        <span className="card-property-label">{tr('Теги')}</span>
                        {tags.control}
                      </>
                    )}
                  </div>
                  <CardExtras
                    s={s}
                    item={i}
                    body={raw}
                    tasks={tasks}
                    links={links}
                    highlights={passages.lines}
                    currentLine={passages.current?.line}
                    fresh={fresh}
                    disabled={saving || blocked}
                    draft={extra}
                    issue={error}
                    setDraft={draft}
                    commit={() => {
                      const updated = prepared()
                      if (updated !== undefined) void mutate(updated, undefined, true)
                    }}
                    open={editing || pending ? undefined : open}
                    mutate={mutate}
                  />
                  <div className="card-provenance">
                    <span className="truncate" title={i.url}>
                      {source(i)}
                    </span>
                    <time
                      title={tr('Добавлено {date} · Изменено {updated}', {
                        date: fullDate(i.created),
                        updated: fullDate(i.updated),
                      })}
                    >
                      {shortDate(i.created)}
                    </time>
                  </div>
                </ScrollArea>
              )}
            </div>
          </ScrollArea>
          <div className={cn('detail-foot', strip && 'with-strip')}>
            {placement.notice}
            {/* Outside toasts cannot be operated while a modal owns focus.
                Offer undo only after the full saved text has been checked. */}
            {canAct && !i.trashed && undo && undo.updated === i.updated && undo.after === i.body && (
              <div className="card-recovery mb-2">
                <span role="status">{undo.kind === 'task' ? tr('Задача удалена') : tr('Ссылка убрана')}</span>
                <Button size="sm" variant="outline" onClick={() => void mutate(undo.before)}>
                  <Undo2 />
                  {tr('Отменить')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => remember()}>
                  {tr('Готово')}
                </Button>
              </div>
            )}
            {offer ? (
              <div className="card-recovery">
                <span role="status">{tr('Есть несохранённые правки на этом устройстве.')}</span>
                <Button variant="ghost" size="sm" onClick={recovery.discard}>
                  {tr('Удалить')}
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setTitle(offer.title ?? i.title)
                    setUrl(offer.url ?? i.url)
                    setBody(offer.body ?? i.body)
                    setVersion(offer.version)
                    edit(true)
                  }}
                >
                  {tr('Восстановить')}
                </Button>
              </div>
            ) : cancel && dirty ? (
              <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
                <span className="mr-auto">{tr('Отменить правки?')}</span>
                <Button variant="ghost" size="sm" onClick={() => ask(false)}>
                  {tr('Нет')}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => {
                    recovery.discard()
                    show(null)
                  }}
                >
                  {tr('Да, закрыть')}
                </Button>
              </div>
            ) : editing ? (
              <div className="card-recovery">
                {recovery.failed && (
                  <span role="status">{tr('Эти правки нельзя восстановить после закрытия приложения.')}</span>
                )}
                <Button
                  disabled={saving}
                  variant="ghost"
                  onClick={() => {
                    recovery.discard()
                    edit(false)
                    draft()
                  }}
                >
                  {tr('Отмена')}
                </Button>
                <Button disabled={!valid || saving} onClick={apply}>
                  {tr('Сохранить')}
                </Button>
              </div>
            ) : pending ? (
              <div className="flex justify-end gap-2">
                <Button disabled={saving} variant="ghost" onClick={() => draft()}>
                  {tr('Отмена')}
                </Button>
                <Button
                  disabled={saving}
                  onClick={() => {
                    const result = prepared()
                    if (result !== undefined) void mutate(result, undefined, true)
                  }}
                >
                  {tr('Сохранить')}
                </Button>
              </div>
            ) : (
              <>
                {!i.trashed ? (
                  <div className={strip ? 'card-tail' : 'flex justify-between gap-2 flex-wrap items-center'}>
                    {strip ? (
                      <CardStrip
                        items={browser.items}
                        index={browser.index}
                        api={s.api}
                        onGo={browser.go}
                        selected={s.selected.has(id)}
                        onSelect={browser.mark}
                      />
                    ) : (
                      actions
                    )}
                    <div className="flex items-center ml-auto">
                      <IconButton
                        label={today.name}
                        className={cn(inPlan && 'text-foreground bg-muted')}
                        onClick={today.on}
                      >
                        {today.icon}
                      </IconButton>
                      {canAct && <Menu items={menu} />}
                      <input
                        type="file"
                        hidden
                        ref={up}
                        aria-label={tr('Обложка')}
                        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                        onChange={(e) => {
                          const f = e.target.files?.[0]
                          e.target.value = ''
                          if (!f) return
                          void s.run(async () => {
                            await s.api.upload(f, { folder: 0, plan: 0 }, id)
                            await s.refresh(s.api)
                            toast.success(tr('Обложка изменена'))
                          })
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <Button onClick={restore.on}>
                    {restore.icon}
                    {restore.name}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </ContextActions>
      {placement.dialog}
      {uses && renderUses(() => setUses(false))}
    </Modal>
  )
  return <PassageIndex.Provider value={passages.index}>{dialog}</PassageIndex.Provider>
}
