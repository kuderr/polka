import { useId, useRef, useState } from 'react'
import {
  Bold,
  Italic,
  Heading2,
  Link2,
  Eye,
  List,
  ListTodo,
  Code,
  WandSparkles,
  Pencil,
  ArrowDown,
} from 'lucide-react'
import { tr } from './i18n.ts'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import { Hint } from './ui'
import { formatNote, continueList, type NoteCommand, type TextEdit } from './noteFormatting'
import { cleanCardNotes, cleanupCandidates, type NoteCandidate } from './cardNotes'
import { CardMarkdown } from './CardMarkdown'
import { matchesShortcut } from './shortcuts'

type Props = {
  body: string
  change: (value: string) => void
  save: () => void
  text: string
  disabled: boolean
}
function insert(field: HTMLTextAreaElement, action: TextEdit, change: Props['change']) {
  const { from, to, insert, selection } = action
  const before = field.value
  field.focus({ preventScroll: true })
  field.setSelectionRange(from, to)
  // Use the browser's undo stack where available. Plain text only, no HTML.
  // In WebKit, inserting empty text over the last list marker also removes the preceding newline.
  try {
    if (insert) document.execCommand('insertText', false, insert)
    else if (from !== to) document.execCommand('delete')
  } catch {
    /* use the standard field API */
  }
  if (field.value === before) field.setRangeText(insert, from, to, 'end')
  change(field.value)
  field.setSelectionRange(...selection)
}

export function NoteEditor({ body, change, save, text, disabled }: Props) {
  const id = useId()
  const ref = useRef<HTMLTextAreaElement>(null)
  const [preview, look] = useState(false)
  const [review, check] = useState<{ body: string; rows: NoteCandidate[]; selected: Set<number> }>()
  const [limit, more] = useState(20)
  const current = review?.body === body ? review : undefined
  function command(cmd: NoteCommand) {
    const field = ref.current
    if (!field || disabled) return
    insert(
      field,
      formatNote(field.value, field.selectionStart, field.selectionEnd, cmd, tr('Текст ссылки')),
      change
    )
  }
  const tools = [
    ['bold', tr('Полужирный'), Bold],
    ['italic', tr('Курсив'), Italic],
    ['heading', tr('Заголовок'), Heading2],
    ['list', tr('Маркированный список'), List],
    ['task', tr('Список задач'), ListTodo],
    ['link', tr('Вставить ссылку'), Link2],
    ['code', tr('Код'), Code],
  ] as const
  function toggle() {
    if (current) return check(undefined)
    const rows = cleanupCandidates(body)
    more(20)
    look(false)
    check({ body, rows, selected: new Set(rows.map((r) => r.line)) })
  }
  const applied = () => {
    if (!current || !ref.current) return
    const result = cleanCardNotes(body, [...current.selected])
    const at = Math.min(ref.current.selectionStart, result.length)
    const field = ref.current
    check(undefined)
    field.hidden = false
    insert(field, { from: 0, to: field.value.length, insert: result, selection: [at, at] }, change)
  }
  return (
    <section className="note-editor">
      <div className="note-label">
        <label htmlFor={id}>{tr('Заметка')}</label>
        <Button
          type="button"
          className="note-neaten"
          variant="ghost"
          size="sm"
          onClick={toggle}
          disabled={disabled || !body.trim()}
          aria-expanded={!!current}
        >
          <WandSparkles />
          {tr('Причесать')}
        </Button>
      </div>
      <div className="note-area">
        {!current && (
          <div className="note-tools" role="group" aria-label="Markdown">
            {!preview &&
              tools.map(([cmd, name, Icon]) => (
                <Hint key={cmd} label={name}>
                  <button
                    type="button"
                    aria-label={name}
                    disabled={disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => command(cmd)}
                  >
                    <Icon />
                  </button>
                </Hint>
              ))}
            {preview && <span className="muted">{tr('Просмотр')}</span>}
            <Hint label={preview ? tr('Изменить текст') : tr('Просмотр')}>
              <button
                type="button"
                className="ml-auto"
                aria-pressed={preview}
                aria-label={preview ? tr('Изменить текст') : tr('Просмотр')}
                onClick={() => look(!preview)}
              >
                {preview ? <Pencil /> : <Eye />}
              </button>
            </Hint>
          </div>
        )}
        <Textarea
          ref={ref}
          id={id}
          disabled={disabled}
          hidden={!!current || preview}
          value={body}
          placeholder={tr('Что запомнить, куда вернуться…')}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (matchesShortcut(e.nativeEvent, 'save')) {
              e.preventDefault()
              save()
              return
            }
            if (
              (e.ctrlKey || e.metaKey) &&
              !e.shiftKey &&
              !e.altKey &&
              ['KeyB', 'KeyI', 'KeyK'].includes(e.code)
            ) {
              e.preventDefault()
              command(e.code === 'KeyB' ? 'bold' : e.code === 'KeyI' ? 'italic' : 'link')
            } else if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
              const field = e.currentTarget
              if (field.selectionStart !== field.selectionEnd) return
              const action = continueList(field.value, field.selectionStart)
              if (action) {
                e.preventDefault()
                insert(field, action, change)
              }
            }
          }}
        />
        {preview && (
          <div className="note-proof">
            {text.trim() ? (
              <CardMarkdown text={text} />
            ) : (
              <p className="muted">{tr('Здесь появится текст заметки')}</p>
            )}
          </div>
        )}
        {current && (
          <div className="note-review">
            {!!current.rows.length && <h3>{tr('Что изменить в заметке?')}</h3>}
            <div className="note-changes">
              {!current.rows.length && (
                <p className="muted" role="status">
                  {tr('Задачи, ссылки и картинки уже разобраны')}
                </p>
              )}
              {current.rows.slice(0, limit).map((r) => (
                <label key={r.line}>
                  <Checkbox
                    checked={current.selected.has(r.line)}
                    onCheckedChange={(v) => {
                      const selected = new Set(current.selected)
                      if (v === true) selected.add(r.line)
                      else selected.delete(r.line)
                      check({ ...current, selected })
                    }}
                  />
                  <span>
                    <strong>
                      {r.kind === 'task'
                        ? tr('Задача')
                        : r.kind === 'image'
                          ? tr('Изображение')
                          : tr('Ссылка')}
                    </strong>
                    <span>{r.before}</span>
                    <ArrowDown />
                    <span>{r.after}</span>
                  </span>
                </label>
              ))}
              {current.rows.length > limit && (
                <Button variant="ghost" size="sm" onClick={() => more(limit + 20)}>
                  {tr('Показать ещё')}
                </Button>
              )}
            </div>
            <div className="note-review-actions">
              <Button size="sm" variant="ghost" onClick={() => check(undefined)}>
                {tr('Назад к тексту')}
              </Button>
              {!!current.rows.length && (
                <Button size="sm" disabled={disabled || !current.selected.size} onClick={applied}>
                  {tr('Применить')} · {current.selected.size}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
