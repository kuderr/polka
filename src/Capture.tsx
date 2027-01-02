import { tr } from './i18n.ts'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { FolderOpen, FolderPlus, Layers, LoaderCircle, Paperclip, Square, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { closeQuick, explain, native, quickMode } from './api'
import { dest, type Store } from './useLibrary'
import { parseInput, type Entry, size, type TagAssignment } from './model'
import { matchesShortcut, shortcutLabel } from './shortcuts.ts'
import { draftName, isFile, type Draft } from './collect'
import { useCaptureTags } from './TagControls'
import { FolderSelect, IconButton, Modal } from './ui'
import { cn } from './lib/utils'
import { openPackage } from './share/actions'
import { maxFiles } from './folderImport/plan'

// React forwards key events from the portal to the surrounding capture form.
function picking(e: KeyboardEvent<HTMLDivElement>) {
  if (
    !(e.target instanceof Element && e.target.closest('.folder-options, [data-capture-tags][role=dialog]')) &&
    !e.currentTarget.querySelector('.folder-select[aria-expanded=true], [data-capture-tags-open]')
  )
    return false
  if (matchesShortcut(e.nativeEvent, 'save')) {
    e.preventDefault()
    e.stopPropagation()
  }
  return true
}

function DraftIcon({ file }: { file: File }) {
  const [url, set] = useState('')
  useEffect(() => {
    set('')
    if (!/^image\/(png|jpeg|webp|gif|bmp)$/i.test(file.type) || file.size > 12 * 1024 * 1024) return
    const blob = URL.createObjectURL(file)
    set(blob)
    return () => URL.revokeObjectURL(blob)
  }, [file])
  return url ? (
    <img
      className="size-10 rounded-md object-cover shrink-0"
      alt=""
      src={url}
      loading="lazy"
      onError={() => set('')}
    />
  ) : (
    <Paperclip className="size-4 shrink-0" />
  )
}

export function Capture({
  s,
  close,
  collect,
  importFolder,
  initial = [],
}: {
  s: Store
  close: () => void
  collect?: (tags?: TagAssignment) => void
  importFolder?: (files: File[], parent: number) => void
  initial?: Draft[]
}) {
  const [text, setText] = useState(''),
    [files, setFiles] = useState<File[]>(initial.filter(isFile)),
    [saving, setSaving] = useState(false)
  const [folder, setFolder] = useState(dest(s.place).folder)
  const [error, setError] = useState(''),
    [creating, create] = useState(false),
    [name, setName] = useState('')
  const input = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null)
  const directory = useRef(false)
  function pickFiles(folder: boolean) {
    const picker = file.current
    if (!picker) return
    directory.current = folder
    // WKWebView also applies "multiple" to the number of source folders.
    // A folder contains many files but the review accepts only one root.
    const oneFolder = folder && 'webkitdirectory' in picker
    picker.toggleAttribute('webkitdirectory', oneFolder)
    picker.multiple = !oneFolder
    picker.click()
  }
  const [asNote, setAsNote] = useState(false)
  const [targetPlan, setTarget] = useState(dest(s.place).plan)
  const tags = useCaptureTags(s, saving)
  const [remoteAtOpen] = useState(() => localStorage.getItem('polka.remote'))
  const parsed = useMemo(() => parseInput(text), [text])
  const entries: Entry[] = asNote && text.trim() ? [{ body: text }] : parsed
  const count = entries.length + files.length
  useEffect(() => {
    input.current?.focus()
    if (!quickMode) return
    const unsubscribe = import('@tauri-apps/api/event').then(({ listen }) =>
      listen('polka-focus', () => input.current?.focus())
    )
    return () => {
      void unsubscribe.then((un) => un())
    }
  }, [])
  function receive(files: File[]) {
    if (!files.length) return
    if (!quickMode && !count && openPackage(s, files)) return
    setFiles((prev) => [...prev, ...files])
    setError('')
  }
  async function submit() {
    if (!count || saving) return
    setSaving(true)
    setError('')
    try {
      if (quickMode && remoteAtOpen !== localStorage.getItem('polka.remote'))
        throw Error(tr('Библиотека изменилась. Скопируй ввод и открой окно заново.'))
      let id = folder
      if (creating && name.trim()) {
        id = (await s.rpc('folder', { name, folder })).id
        setFolder(id)
        create(false)
      }
      const r = await s.submit([...entries, ...files], { folder: id, plan: targetPlan, ...tags.fields })
      if (r.failed.length) {
        setFiles(r.failed.filter(isFile))
        const missing = r.failed.filter((d) => !isFile(d))
        setText(missing.length === entries.length ? text : missing.map(draftName).join('\n'))
        setError(r.reason)
        return
      }
      if (quickMode) {
        tags.clear()
        setText('')
        setFiles([])
        setAsNote(false)
        localStorage.setItem('polka.quick', String(id))
        await closeQuick().catch(() => toast.success(tr('Сохранено в Polka')))
      } else close()
    } catch (e) {
      setError(explain(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <div
      className={cn('capture grid-cols-1', quickMode && 'quick')}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          e.stopPropagation()
          receive(Array.from(e.dataTransfer.files))
        }
      }}
      onKeyDownCapture={(e) => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.repeat) return
        if (e.defaultPrevented || picking(e)) return
        if (e.key === 'Escape' && quickMode) void closeQuick()
        if (
          matchesShortcut(e.nativeEvent, 'save') ||
          (e.key === 'Enter' &&
            !e.shiftKey &&
            !e.altKey &&
            !e.ctrlKey &&
            !e.metaKey &&
            e.target === input.current &&
            entries.length > 0 &&
            entries.every((x) => x.url))
        ) {
          e.preventDefault()
          void submit()
        }
      }}
    >
      <Textarea
        ref={input}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault()
            receive(Array.from(e.clipboardData.files))
          }
        }}
        placeholder={tr('Вставь ссылки, скриншот или напиши заметку…')}
        aria-label={tr('Ссылки или заметка')}
        className="entry"
      />
      {parsed.some((x) => x.url) && (
        <label className="text-xs text-muted-foreground flex items-center gap-2">
          <Checkbox checked={asNote} onCheckedChange={(v) => setAsNote(!!v)} />
          {tr('Сохранить одним текстом')}
        </label>
      )}
      {files.length > 0 && (
        <div className="max-h-40 overflow-auto">
          {files.map((f, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">
              <DraftIcon file={f} />
              <span className="truncate flex-1">{f.name}</span>
              <span className="text-xs text-muted-foreground">{size(f.size)}</span>
              <IconButton
                label={tr('Исключить файл')}
                className="size-7"
                onClick={() => setFiles(files.filter((_, k) => k !== i))}
              >
                <X />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      <input
        ref={file}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const chosen = e.target.files
          if (chosen?.length && directory.current && importFolder) {
            if (chosen.length > maxFiles)
              setError(
                tr('Выбери папку поменьше. За раз можно добавить до {count} файлов.', { count: maxFiles })
              )
            else importFolder(Array.from(chosen), folder)
          } else if (chosen?.length) receive(Array.from(chosen))
          e.target.value = ''
        }}
      />
      <div className="flex min-w-0 gap-1 flex-wrap items-center">
        <Button variant="ghost" size="sm" onClick={() => pickFiles(false)}>
          <Paperclip />
          {tr('Файлы')}
        </Button>
        {!quickMode && importFolder && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => pickFiles(true)}
            disabled={
              !!count ||
              saving ||
              creating ||
              !!tags.fields.tag_ids?.length ||
              !!tags.fields.tag_names?.length
            }
          >
            <FolderOpen /> {tr('Папка')}
          </Button>
        )}
        {tags.control}
        {collect && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              collect(tags.fields.tag_ids?.length || tags.fields.tag_names?.length ? tags.fields : undefined)
            }
            disabled={!!count}
          >
            <Layers />
            {native ? tr('Сбор из буфера') : tr('Пакетный ввод')}
          </Button>
        )}
        {!quickMode && (
          <span className="text-xs ml-auto text-muted-foreground hidden sm:block">
            {shortcutLabel('save')}
          </span>
        )}
      </div>
      {creating && (
        <Input
          placeholder={folder ? tr('Новая подпапка') : tr('Новый проект')}
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={90}
        />
      )}
      {!!targetPlan && (
        <label className="text-sm flex items-center gap-2">
          <Checkbox checked onCheckedChange={() => setTarget(0)} />
          {tr('В список «{name}»', { name: s.lib.plans.find((p) => p.id === targetPlan)?.name || '' })}
        </label>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex justify-between gap-2 items-center pt-2 border-t flex-wrap">
        <div className="flex flex-1 items-center min-w-0 max-w-full">
          <FolderSelect folders={s.lib.folders} value={folder} change={setFolder} />
          <IconButton
            label={creating ? tr('Без новой папки') : tr('Создать здесь папку')}
            className="size-8"
            onClick={() => create(!creating)}
          >
            {creating ? <X /> : <FolderPlus />}
          </IconButton>
        </div>
        <Button disabled={!count || saving} onClick={submit} className="ml-auto">
          {saving && <LoaderCircle className="animate-spin" />}
          {saving && s.uploading ? s.uploading : tr('Добавить') + (count > 1 ? ' · ' + count : '')}
        </Button>
      </div>
    </div>
  )
}
export function CollectPanel({
  s,
  close,
  initialTags,
}: {
  s: Store
  close: () => void
  initialTags?: TagAssignment
}) {
  const { collector: c, session: v } = s
  const generation = s.lib.generation ?? s.lib.identity
  const previous = native && c.review?.generation === generation ? c.review : undefined
  const [mode, setMode] = useState(v.mode)
  const [folder, setFolder] = useState(() =>
    previous && (!previous.folder || s.lib.folders.some((f) => f.id === previous.folder))
      ? previous.folder
      : dest(s.place).folder
  )
  const [excluded, setExcluded] = useState(() => new Set(previous?.excluded))
  const [typed, write] = useState(''),
    [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const tags = useCaptureTags(s, busy, initialTags ?? previous?.tags)
  const [time, tick] = useState(Date.now())
  useEffect(() => {
    if (!v.until) return
    tick(Date.now())
    const t = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(t)
  }, [v.until])
  const seconds = Math.max(0, Math.ceil((v.until - time) / 1000))
  const drafts = useMemo(() => (native ? v.drafts : parseInput(typed)), [typed, v.drafts])
  const selected = drafts.filter((_, i) => !excluded.has(i))
  async function save() {
    if (busy || !selected.length) return
    c.stop()
    setBusy(true)
    setErr('')
    try {
      const r = await s.submit(selected, { folder, plan: dest(s.place).plan, ...tags.fields })
      if (r.failed.length) {
        setErr(r.reason)
        setExcluded(new Set(drafts.flatMap((d, i) => (r.failed.includes(d) ? [] : [i]))))
        return
      }
      c.clear()
      close()
    } catch (e) {
      setErr(explain(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      width="grid-cols-1"
      onKeyDownCapture={(e) => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.repeat) return
        if (e.defaultPrevented || picking(e)) return
        if (!busy && selected.length && matchesShortcut(e.nativeEvent, 'save')) {
          e.preventDefault()
          void save()
        }
      }}
      title={native ? tr('Сбор из буфера') : tr('Пакетный ввод')}
      close={() => {
        if (busy) return
        if (native && (c.value.until || c.value.drafts.length))
          c.review = { generation, folder, excluded: [...excluded], tags: tags.fields }
        close()
      }}
      description={
        native
          ? tr('Новые копирования остаются в памяти до твоего подтверждения. Сеанс длится пять минут.')
          : tr('Вставь ссылки, разделённые пробелами или переносами строк. Сними отметки с ненужных.')
      }
    >
      {native ? (
        <div className="soft-panel">
          <div className="flex justify-between items-center gap-2">
            <span className="font-medium">
              {v.until
                ? tr('Идёт сбор ·') +
                  ' ' +
                  Math.floor(seconds / 60) +
                  ':' +
                  String(seconds % 60).padStart(2, '0')
                : mode === 'links'
                  ? tr('Только ссылки')
                  : tr('Ссылки, текст и снимки')}
            </span>
            <Button
              size="sm"
              variant={v.until ? 'outline' : 'default'}
              onClick={() => (v.until ? c.stop() : c.start(mode))}
              disabled={busy || (!v.until && v.drafts.length >= 100)}
            >
              {v.until ? (
                <>
                  <Square />
                  {tr('Остановить')}
                </>
              ) : v.drafts.length ? (
                tr('Продолжить')
              ) : (
                tr('Начать сбор')
              )}
            </Button>
          </div>
          {!v.until && (
            <label className="flex gap-3 justify-between items-center text-sm mt-3">
              {tr('Также текст и скриншоты')}
              <Switch checked={mode === 'all'} onCheckedChange={(v) => setMode(v ? 'all' : 'links')} />
            </label>
          )}
          {mode === 'all' && (
            <p className="muted mt-2">{tr('Не копируй пароли и личные данные во время сбора.')}</p>
          )}
          {v.until ? (
            <p className="muted mt-2">
              {mode === 'all'
                ? tr('Копируй материалы в других приложениях. Это окно можно свернуть.')
                : tr('Копируй ссылки в других приложениях. Это окно можно свернуть.')}
            </p>
          ) : (
            v.status && <p className="muted mt-2">{v.status}</p>
          )}
        </div>
      ) : (
        <Textarea
          value={typed}
          disabled={busy}
          onChange={(e) => {
            write(e.target.value)
            setExcluded(new Set())
          }}
          aria-label={tr('Подборка ссылок')}
          placeholder="https://…"
          autoFocus
        />
      )}
      {drafts.length > 0 && (
        <div className="max-h-[36vh] overflow-y-auto">
          {drafts.map((d, i) => (
            <label key={i} className="flex gap-3 py-2 items-center text-sm">
              <Checkbox
                checked={!excluded.has(i)}
                disabled={busy}
                onCheckedChange={(v) => {
                  const n = new Set(excluded)
                  v ? n.delete(i) : n.add(i)
                  setExcluded(n)
                }}
              />
              {isFile(d) && <DraftIcon file={d} />}
              <span className="truncate" title={draftName(d)}>
                {draftName(d)}
              </span>
            </label>
          ))}
        </div>
      )}
      {err && (
        <p role="alert" className="text-destructive">
          {err}
        </p>
      )}
      <div className="flex min-w-0 gap-1 items-center flex-wrap">
        <FolderSelect folders={s.lib.folders} value={folder} change={setFolder} />
        {tags.control}
        <div className="ml-auto flex gap-1">
          {native && !!drafts.length && (
            <Button
              disabled={busy}
              variant="ghost"
              onClick={() => {
                c.clear()
                tags.clear()
                setErr('')
                setExcluded(new Set())
              }}
            >
              {tr('Сбросить')}
            </Button>
          )}
          <Button disabled={!selected.length || busy} title={shortcutLabel('save')} onClick={save}>
            {busy ? tr('Сохраняю…') : tr('Сохранить') + (selected.length ? ' · ' + selected.length : '')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
