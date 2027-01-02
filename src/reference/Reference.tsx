import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Contrast,
  FileText,
  Image,
  LoaderCircle,
  Presentation,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { boardItems } from '../board/images'
import { languageState, tr, watchLanguage } from '../i18n'
import { resolveShortcut, useShortcuts, withShortcut } from '../shortcuts'
import { startTheme } from '../theme'
import { IconButton } from '../ui'
import { resolvePin, useCatalog, useSavedBoard, type LiveCatalog, type Target } from './catalog'
import { Material } from './Material'
import { Picker } from './Picker'
import { Scene, type Member } from './Scene'
import '../style.css'
import './reference.css'

type Request = { sequence: number; visible: boolean; pin?: Target | null }
type View = { sequence: number; visible: boolean; target?: Target }
type Controls = {
  target?: Target
  change: (target?: Target) => void
  opacity: number
  setOpacity: (value: number) => void
}
const hide = (reset = false) => void invoke('reference_hide', { reset })
function Problem({ error, retry }: { error: string; retry: () => void }) {
  return (
    <div className="reference-empty" role="alert">
      {error}
      <Button variant="outline" onClick={retry}>
        {tr('Повторить')}
      </Button>
    </div>
  )
}

function Viewer({ lib, api, refresh, target, change, opacity, setOpacity }: LiveCatalog & Controls) {
  useShortcuts()
  const current = resolvePin(lib, target)
  const { board, path } = current ?? {}
  const { file, error, pending, retry } = useSavedBoard(api, board)
  const [tools, toolbar] = useState<HTMLDivElement | null>(null)
  const [scale, zoom] = useState<HTMLDivElement | null>(null)
  const members = useMemo(() => {
    if (!file) return []
    const items = boardItems(file.scene.nodes, lib.items)
    // Keep placements (including repeats) in saved scene order.
    return file.scene.nodes.flatMap((block) => {
      const item = block.kind === 'card' && block.item ? items.get(block.item) : undefined
      return item && !item.trashed ? [{ block, item }] : []
    })
  }, [file, lib.items])
  const index = members.findIndex(
    ({ block, item }) => target?.member?.node === block.id && target.member.item === item.id
  )
  const member = members[index]
  const item = member?.item ?? current?.item
  const label = item?.title ?? board?.name
  const location = member ? board!.name : path
  const [details, read] = useState(false)
  const [picking, pick] = useState(false)
  const picker = !current || picking
  const title = useRef<HTMLButtonElement>(null)
  const restore = useRef(false)
  useLayoutEffect(() => {
    if (target && !current) change()
    else if (target?.member && file && !member) change({ ...target, member: undefined })
  }, [target, current, file, member])
  useLayoutEffect(() => {
    if (!picker && restore.current) {
      restore.current = false
      title.current?.focus({ preventScroll: true })
    }
  }, [picker])
  function choose(pin?: Target) {
    if (pin) {
      read(false)
      change(pin)
    }
    restore.current = true
    pick(false)
  }
  function browse(member?: Member) {
    if (!board || !target) return
    read(false)
    change({ ...target, member: member ? { node: member.block.id, item: member.item.id } : undefined })
  }
  function step(direction: number) {
    if (!members.length) return
    const start = index < 0 && direction < 0 ? 0 : index
    browse(members[(start + direction + members.length) % members.length])
  }
  function cancel() {
    if (picker && current) choose()
    else if (member) {
      browse()
      title.current?.focus({ preventScroll: true })
    } else hide()
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (document.querySelector('.reference-add[open], .card-media')) return
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || e.key === 'Process' || e.repeat) return
      if (e.key === 'Escape') {
        e.preventDefault()
        cancel()
        return
      }
      if (picker) return
      if (resolveShortcut(e) === 'search') {
        e.preventDefault()
        pick(true)
        return
      }
      if (!board || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement)
        return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        step(e.key === 'ArrowLeft' ? -1 : 1)
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  if (picker) return <Picker api={api} lib={lib} current={target} choose={choose} cancel={cancel} />
  const hasText = item && (item.body || item.description || item.url || item.filename)
  const photo = item?.cover && !details
  const titleLabel = tr('Найти доску или материал')
  return (
    <>
      <header className="reference-header">
        {member && (
          <IconButton label={tr('Назад к доске')} onClick={cancel}>
            <ArrowLeft />
          </IconButton>
        )}
        <button
          ref={title}
          className="reference-title"
          type="button"
          onClick={() => pick(true)}
          aria-label={titleLabel + ' · ' + label}
          title={label + '\n' + location + '\n' + withShortcut(titleLabel, 'search')}
        >
          {board && !member && <Presentation />}
          <span className="reference-caption">
            <strong>{label}</strong>
            <small>{location}</small>
          </span>
          <ChevronDown />
        </button>
        {board && !member && <div ref={toolbar} className="reference-tools" />}
        {item?.cover && hasText && (
          <IconButton label={photo ? tr('Карточка') : tr('Обложка')} onClick={() => read((v) => !v)}>
            {photo ? <FileText /> : <Image />}
          </IconButton>
        )}
        <IconButton label={tr('Закрыть')} onClick={() => hide()}>
          <X />
        </IconButton>
      </header>
      {file && (
        <Scene
          key={file.id}
          api={api}
          lib={lib}
          refresh={refresh}
          pending={pending}
          file={file}
          members={members}
          open={browse}
          hidden={!!member}
          tools={tools}
          scale={scale}
        />
      )}
      {item && (
        <Material
          key={[item.id, item.cover, item.attachment, item.state === 'missing'].join('-')}
          api={api}
          item={item}
          block={member?.block}
          photo={!!photo}
        />
      )}
      {board &&
        !file &&
        (error ? (
          <Problem error={error} retry={retry} />
        ) : (
          <LoaderCircle className="animate-spin m-auto text-muted-foreground" />
        ))}
      <footer className="reference-footer">
        <label title={tr('Непрозрачность')}>
          <Contrast />
          <input
            type="range"
            min="35"
            max="100"
            step="1"
            value={opacity}
            aria-label={tr('Непрозрачность')}
            aria-valuetext={opacity + '%'}
            onChange={(event) => setOpacity(+event.target.value)}
          />
          <output>{opacity}%</output>
        </label>
        {board && !member && <div ref={zoom} className="reference-scale" />}
        {!!members.length &&
          (member ? (
            <div className="reference-pager">
              <IconButton label={tr('Предыдущий материал')} onClick={() => step(-1)}>
                <ChevronLeft />
              </IconButton>
              <span aria-live="polite">
                {index + 1} / {members.length}
              </span>
              <IconButton label={tr('Следующий материал')} onClick={() => step(1)}>
                <ChevronRight />
              </IconButton>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => step(1)}>
              {tr('Листать · {count}', { count: members.length })}
              <ChevronRight />
            </Button>
          ))}
      </footer>
    </>
  )
}

function Visible({ sequence, ...controls }: Controls & { sequence: number }) {
  const { snapshot, error, revoked, retry } = useCatalog()
  const [problem, fail] = useState('')
  const { target, opacity } = controls
  const presented = useRef(false)
  useLayoutEffect(() => {
    // Visible is keyed by sequence. Validate a remembered pin on this opening
    // only: a background refresh must never take focus from another app.
    if (presented.current || (target && !snapshot && !error)) return
    presented.current = true
    const picker = !target || (!!snapshot && !resolvePin(snapshot.lib, target))
    void invoke('reference_present', { sequence, picker, opacity }).catch(() =>
      fail(tr('Не удалось изменить непрозрачность'))
    )
  }, [sequence, target, opacity, snapshot, error])
  useEffect(() => {
    if (revoked) controls.change()
  }, [revoked])
  useEffect(() => {
    if (snapshot) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.repeat && !event.isComposing && event.keyCode !== 229) hide()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [snapshot])
  return (
    <main className="reference-window" aria-label={tr('Окно референса')}>
      {problem && <p role="alert">{problem}</p>}
      {snapshot ? (
        <Viewer
          {...snapshot}
          {...controls}
          setOpacity={(value) => {
            controls.setOpacity(value)
            fail('')
            void invoke('reference_opacity', { opacity: value }).catch(() =>
              fail(tr('Не удалось изменить непрозрачность'))
            )
          }}
        />
      ) : error ? (
        <Problem error={error} retry={retry} />
      ) : (
        <LoaderCircle className="animate-spin m-auto text-muted-foreground" />
      )}
    </main>
  )
}

function Reference() {
  useSyncExternalStore(watchLanguage, languageState)
  const [opacity, setOpacity] = useState(100)
  const [view, update] = useState<View>({ sequence: -1, visible: false })
  useEffect(() => {
    function receive({ sequence, visible, pin }: Request) {
      update((old) => (sequence <= old.sequence ? old : { sequence, visible, target: pin ?? undefined }))
    }
    const events = listen<Request>('polka-reference', (event) => receive(event.payload))
    void events.then(() => invoke<Request>('reference_state')).then(receive)
    function storage(event: StorageEvent) {
      if (event.key === 'polka.remote' || event.key === null) {
        update((old) => ({ sequence: old.sequence, visible: false }))
        hide(true)
      }
    }
    window.addEventListener('storage', storage)
    return () => {
      window.removeEventListener('storage', storage)
      void events.then((stop) => stop())
    }
  }, [])
  // Discard all fetched rows, media and board scenes on hide. The native
  // session remembers just the generation-bound IDs, including the member.
  if (!view.visible) return null
  return (
    <Visible
      key={view.sequence}
      {...view}
      opacity={opacity}
      setOpacity={setOpacity}
      change={(target) => {
        update((old) => (old.sequence === view.sequence ? { ...old, target } : old))
        void invoke('reference_select', { sequence: view.sequence, pin: target ?? null })
      }}
    />
  )
}

export function mount() {
  startTheme()
  document.documentElement.classList.toggle('reduce', localStorage.getItem('polka.reduce') === '1')
  createRoot(document.getElementById('root')!).render(
    <TooltipProvider delayDuration={420}>
      <Reference />
    </TooltipProvider>
  )
}
