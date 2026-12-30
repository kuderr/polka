import { useEffect, useRef, useState } from 'react'
import { FolderPlus, Layers, LoaderCircle, Paperclip, Square, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { closeQuick, explain, native, quickMode } from './api'
import { dest, type Store } from './useLibrary'
import { parseInput, type Entry, size, cmdKey } from './model'
import { draftName, isFile, type Draft } from './collect'
import { FolderSelect, IconButton, Modal } from './ui'
import { cn } from './lib/utils'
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
  initial = [],
}: {
  s: Store
  close: () => void
  collect?: () => void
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
  const [asNote, setAsNote] = useState(false)
  const [targetPlan, setTarget] = useState(dest(s.place).plan)
  const [remoteAtOpen] = useState(() => localStorage.getItem('polka.remote'))
  const entries: Entry[] = asNote && text.trim() ? [{ body: text }] : parseInput(text)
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
    setFiles((prev) => [...prev, ...files])
    setError('')
  }
  async function submit() {
    if (!count || saving) return
    setSaving(true)
    setError('')
    try {
      if (quickMode && remoteAtOpen !== localStorage.getItem('polka.remote'))
        throw Error('Библиотека изменилась. Скопируй ввод и открой окно заново.')
      let id = folder
      if (creating && name.trim()) {
        id = (await s.rpc('folder', { name, folder })).id
        setFolder(id)
        create(false)
      }
      const r = await s.submit([...entries, ...files], { folder: id, plan: targetPlan })
      if (r.failed.length) {
        setFiles(r.failed.filter(isFile))
        const missing = r.failed.filter((d) => !isFile(d))
        setText(missing.length === entries.length ? text : missing.map(draftName).join('\n'))
        setError(r.reason)
        return
      }
      if (quickMode) {
        setText('')
        setFiles([])
        setAsNote(false)
        localStorage.setItem('polka.quick', String(id))
        await closeQuick().catch(() => toast.success('Сохранено в Polka'))
      } else close()
    } catch (e) {
      setError(explain(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <div
      className={cn('capture', quickMode && 'quick')}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          e.stopPropagation()
          receive(Array.from(e.dataTransfer.files))
        }
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape' && quickMode) void closeQuick()
        if (
          e.key === 'Enter' &&
          (e.ctrlKey ||
            e.metaKey ||
            (!e.shiftKey && e.target === input.current && entries.length > 0 && entries.every((x) => x.url)))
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
        placeholder="Вставь ссылки, скриншот или напиши заметку…"
        aria-label="Ссылки или заметка"
        className="entry"
      />
      {parseInput(text).some((x) => x.url) && (
        <label className="text-xs text-muted-foreground flex items-center gap-2">
          <Checkbox checked={asNote} onCheckedChange={(v) => setAsNote(!!v)} />
          Сохранить одним текстом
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
                label="Исключить файл"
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
          receive(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <div className="flex gap-1 flex-wrap items-center">
        <Button variant="ghost" size="sm" onClick={() => file.current?.click()}>
          <Paperclip />
          Файлы
        </Button>
        {collect && (
          <Button variant="ghost" size="sm" onClick={collect} disabled={!!count}>
            <Layers />
            {native ? 'Сбор из буфера' : 'Пакетный ввод'}
          </Button>
        )}
        {!quickMode && (
          <span className="text-xs ml-auto text-muted-foreground hidden sm:block">{cmdKey()} + Enter</span>
        )}
      </div>
      {creating && (
        <Input
          placeholder={folder ? 'Новая подпапка' : 'Новый проект'}
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={90}
        />
      )}
      {!!targetPlan && (
        <label className="text-sm flex items-center gap-2">
          <Checkbox checked onCheckedChange={() => setTarget(0)} />В список «
          {s.lib.plans.find((p) => p.id === targetPlan)?.name}»
        </label>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex justify-between gap-2 items-center pt-2 border-t flex-wrap">
        <div className="flex items-center min-w-0 max-w-full">
          <FolderSelect folders={s.lib.folders} value={folder} change={setFolder} />
          <IconButton
            label={creating ? 'Без новой папки' : 'Создать здесь папку'}
            className="size-8"
            onClick={() => create(!creating)}
          >
            {creating ? <X /> : <FolderPlus />}
          </IconButton>
        </div>
        <Button disabled={!count || saving} onClick={submit} className="ml-auto">
          {saving && <LoaderCircle className="animate-spin" />}
          {saving && s.uploading ? s.uploading : 'Добавить' + (count > 1 ? ' · ' + count : '')}
        </Button>
      </div>
    </div>
  )
}
export function CollectPanel({ s, close }: { s: Store; close: () => void }) {
  const { collector: c, session: v } = s
  const [mode, setMode] = useState(v.mode)
  const [folder, setFolder] = useState(dest(s.place).folder)
  const [excluded, setExcluded] = useState(new Set<number>())
  const [typed, write] = useState(''),
    [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [time, tick] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  const seconds = Math.max(0, Math.ceil((v.until - time) / 1000))
  const webDrafts = parseInput(typed)
  const drafts = native ? v.drafts : webDrafts
  const selected = drafts.filter((_, i) => !excluded.has(i))
  useEffect(() => {
    function confirm(e: KeyboardEvent) {
      if (!busy && selected.length && !e.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        void save()
      }
    }
    document.addEventListener('keydown', confirm)
    return () => document.removeEventListener('keydown', confirm)
  })
  async function save() {
    if (busy || !selected.length) return
    c.stop()
    setBusy(true)
    setErr('')
    try {
      const r = await s.submit(selected, { folder, plan: dest(s.place).plan })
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
      title={native ? 'Сбор из буфера' : 'Пакетный ввод'}
      close={close}
      description={
        native
          ? 'Новые копирования остаются в памяти до твоего подтверждения. Сеанс длится пять минут.'
          : 'Вставь ссылки, разделённые пробелами или переносами строк. Сними отметки с ненужных.'
      }
    >
      {native ? (
        <div className="soft-panel">
          <div className="flex justify-between items-center gap-2">
            <span className="font-medium">
              {v.until
                ? 'Идёт сбор · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
                : mode === 'links'
                  ? 'Только ссылки'
                  : 'Ссылки, текст и снимки'}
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
                  Остановить
                </>
              ) : v.drafts.length ? (
                'Продолжить'
              ) : (
                'Начать сбор'
              )}
            </Button>
          </div>
          {!v.until && (
            <label className="flex gap-3 justify-between items-center text-sm mt-3">
              Также текст и скриншоты
              <Switch checked={mode === 'all'} onCheckedChange={(v) => setMode(v ? 'all' : 'links')} />
            </label>
          )}
          {mode === 'all' && <p className="muted mt-2">Не копируй пароли и личные данные во время сбора.</p>}
          {v.until ? (
            <p className="muted mt-2">
              Переключайся между окнами и копируй {mode === 'all' ? 'материалы' : 'ссылки'}. Это окно можно
              свернуть.
            </p>
          ) : (
            v.status && <p className="muted mt-2">{v.status}</p>
          )}
        </div>
      ) : (
        <Textarea
          value={typed}
          onChange={(e) => {
            write(e.target.value)
            setExcluded(new Set())
          }}
          aria-label="Подборка ссылок"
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
      {err && <p className="text-destructive">{err}</p>}
      <div className="flex gap-1 items-center flex-wrap">
        <FolderSelect folders={s.lib.folders} value={folder} change={setFolder} />
        <div className="ml-auto flex gap-1">
          {native && !!drafts.length && (
            <Button
              disabled={busy}
              variant="ghost"
              onClick={() => {
                c.clear()
                setExcluded(new Set())
              }}
            >
              Сбросить
            </Button>
          )}
          <Button disabled={!selected.length || busy} title={cmdKey() + ' + Enter'} onClick={save}>
            {busy ? 'Сохраняю…' : 'Сохранить' + (selected.length ? ' · ' + selected.length : '')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
