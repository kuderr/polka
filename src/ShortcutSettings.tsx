import { tr } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { RotateCcw, Check } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { native, registerKeys } from './api'
import { cmdKey, prettyKey } from './model'
import { savedKey, savedReferenceKey, type Store } from './useLibrary'
import {
  actions,
  bindingIssue,
  codeFor,
  displayKeys,
  extensionCommands,
  fromGlobal,
  shortcutGroups,
  standard,
  standardQuick,
  storeBindings,
  toGlobal,
  useShortcuts,
  type BindingId,
  type BindingIssue,
} from './shortcuts.ts'
import './shortcuts.css'

export function ShortcutSettings({ s }: { s: Store }) {
  const keys = useShortcuts()
  const [quick, setQuick] = useState(() => (native ? fromGlobal(savedKey()) : ''))
  const [reference, setReference] = useState(() => (native ? fromGlobal(savedReferenceKey()) : ''))
  const [listening, record] = useState<BindingId>()
  const [message, report] = useState<{ id: BindingId; text: string }>()
  const [confirm, ask] = useState(false)
  const [busy, wait] = useState(false)
  const touching = useRef(false)
  const changed =
    actions.some((id) => keys[id] !== standard[id]) || (native && (quick !== standardQuick || !!reference))
  const names: Record<BindingId, string> = {
    quick: tr('Быстрый ввод'),
    reference: tr('Окно референса'),
    add: tr('Добавить'),
    search: tr('Найти'),
    sidebar: tr('Панель проектов'),
    settings: tr('Настройки'),
    grid: tr('Полка'),
    list: tr('Список'),
    board: tr('Доска'),
    gallery: tr('Галерея'),
    inbox: tr('Входящие'),
    nextItem: tr('Следующий материал'),
    previousItem: tr('Предыдущий материал'),
    openItem: tr('Открыть карточку'),
    shelfSelect: tr('Выбрать карточку'),
    shelfMove: tr('Переместить'),
    shelfToday: tr('На сегодня'),
    editCard: tr('Изменить материал'),
    markDone: tr('Отметить готовность в плане или на доске'),
    boardFind: tr('Поиск по доске'),
    boardFocus: tr('Фокус'),
    boardFocusToggle: tr('Скрыть остальные'),
    previousNeighbor: tr('Предыдущий блок по связи'),
    nextNeighbor: tr('Следующий блок по связи'),
    boardDirections: tr('Направления'),
    boardBack: tr('Назад к исходной доске'),
    tags: tr('Теги'),
    save: tr('Сохранить ввод'),
    selectAll: tr('Выбрать все'),
    markdown: tr('Скопировать как Markdown'),
    remove: tr('Удалить выбранное'),
    picker: tr('Добавить с полки'),
    select: tr('Указатель'),
    pan: tr('Рука'),
    note: tr('Стикер'),
    text: tr('Текст'),
    ink: tr('Карандаш'),
    rect: tr('Прямоугольник'),
    ellipse: tr('Эллипс'),
    diamond: tr('Ромб'),
    connect: tr('Связь'),
    erase: tr('Ластик'),
    fit: tr('Вместить доску'),
    duplicate: tr('Дублировать блок'),
    undo: tr('Отменить действие'),
    redo: tr('Повторить действие'),
    zoomIn: tr('Увеличить'),
    zoomOut: tr('Уменьшить'),
    resetZoom: tr('Вернуть масштаб 100%'),
  }
  const headings: Record<keyof typeof shortcutGroups, string> = {
    navigation: tr('Навигация'),
    browsing: tr('Полка и план'),
    shelf: tr('Полка'),
    card: tr('Карточка'),
    shared: tr('Основные'),
    board: tr('Доска'),
  }
  const errors: Record<BindingIssue, string> = {
    unsupported: tr('Выбери другую клавишу'),
    reserved: tr('Сочетание занято браузером или системой'),
    modifier: tr('Добавь Ctrl или ⌘'),
    global: tr('Удерживай два модификатора, например Ctrl и Shift'),
    conflict: tr('Сочетание уже используется'),
  }
  function stop() {
    record(undefined)
    report(undefined)
  }
  async function bind(id: BindingId, key: string, reset = false) {
    if (busy) return
    const problem = bindingIssue(id, key, reset ? standard : keys, quick, native, reset ? '' : reference)
    if (problem) {
      const text = errors[problem.issue] + (problem.other ? ' · ' + names[problem.other] : '')
      report({ id, text })
      return
    }
    stop()
    ask(false)
    if ((id === 'quick' || id === 'reference') && native) {
      wait(true)
      const next = reset ? { quick: toGlobal(standardQuick), reference: '' } : { [id]: toGlobal(key) }
      let saving = false
      try {
        await registerKeys(next, () => {
          saving = true
          const entries: [string, string][] = []
          if (next.quick !== undefined) entries.push(['polka.shortcut', next.quick])
          if (next.reference !== undefined) entries.push(['polka.referenceKey', next.reference])
          const previous = entries.map(([name]) => localStorage.getItem(name))
          let written = 0
          try {
            for (const [name, value] of entries) {
              localStorage.setItem(name, value)
              ++written
            }
            if (reset) storeBindings(standard)
          } catch (error) {
            // A partial reset must not leave the two commands swapped.
            while (written) {
              const old = previous[--written]
              const name = entries[written][0]
              if (old === null) localStorage.removeItem(name)
              else localStorage.setItem(name, old)
            }
            throw error
          }
        })
        if (next.quick !== undefined) {
          setQuick(fromGlobal(next.quick))
          s.setHotkeyError('')
        }
        if (next.reference !== undefined) {
          setReference(fromGlobal(next.reference))
          s.setReferenceError('')
        }
      } catch {
        report({
          id,
          text: saving ? tr('Не удалось сохранить сочетание') : tr('Сочетание занято или недоступно'),
        })
        return
      } finally {
        wait(false)
      }
    }
    try {
      if (reset) {
        if (!native) storeBindings(standard)
        toast.success(tr('Стандартные сочетания восстановлены'))
      } else if (id !== 'quick' && id !== 'reference') storeBindings({ ...keys, [id]: key })
    } catch {
      report({ id, text: tr('Не удалось сохранить сочетание') })
    }
  }

  useEffect(() => {
    if (!listening) return
    function capture(e: KeyboardEvent) {
      if (!listening || document.querySelector('[data-touch-keys][data-state=open]')) return
      if (
        e.target instanceof Element &&
        e.target.closest('.shortcut-touch') &&
        ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)
      )
        return
      if (e.key === 'Tab') {
        stop()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat || e.isComposing || e.keyCode === 229 || e.key === 'Process' || e.key === 'Dead') return
      if (e.key === 'Escape') return stop()
      if (/^(Control|Alt|Meta|Shift|AltGraph)$/.test(e.key)) return
      if (e.code === 'Backspace' && !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        void bind(listening, '')
        return
      }
      const code = codeFor(e)
      if (!code || e.getModifierState('AltGraph')) report({ id: listening, text: errors.unsupported })
      else void bind(listening, code)
    }
    function globalPress(e: Event) {
      e.preventDefault()
      if (listening) void bind(listening, e.type === 'polka-quick-key' ? quick : reference)
    }
    function outside(e: Event) {
      if (!(e.target instanceof Element) || !e.target.closest('[data-listening],[data-touch-keys]')) stop()
    }
    window.addEventListener('keydown', capture, true)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('blur', stop)
    window.addEventListener('polka-quick-key', globalPress)
    window.addEventListener('polka-reference-key', globalPress)
    return () => {
      window.removeEventListener('keydown', capture, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('blur', stop)
      window.removeEventListener('polka-quick-key', globalPress)
      window.removeEventListener('polka-reference-key', globalPress)
    }
  })

  function row(id: BindingId) {
    const current = id === 'quick' ? quick : id === 'reference' ? reference : keys[id]
    const normal = id === 'quick' ? standardQuick : id === 'reference' ? '' : standard[id]
    const editing = listening === id
    return (
      <div key={id} className="shortcut-item" data-shortcut={id} data-listening={editing || undefined}>
        <div className="shortcut-line">
          <button
            type="button"
            className="shortcut-record"
            aria-pressed={editing}
            disabled={busy}
            onPointerDown={(e) => {
              touching.current = e.pointerType === 'touch'
            }}
            onClick={() => {
              ask(false)
              stop()
              if (!editing) record(id)
            }}
          >
            <span>{names[id]}</span>
            <kbd>{editing ? tr('Нажми сочетание') : displayKeys(current) || tr('Не назначено')}</kbd>
          </button>
          {current !== normal && id !== 'quick' && (
            <button
              type="button"
              className="shortcut-reset"
              disabled={busy}
              title={tr('По умолчанию') + ' · ' + (displayKeys(normal) || tr('Не назначено'))}
              aria-label={tr('Сбросить') + ' · ' + names[id]}
              onClick={() => void bind(id, normal)}
            >
              <RotateCcw />
            </button>
          )}
        </div>
        {editing && touching.current && <TouchKeys key={id} set={(key) => void bind(id, key)} />}
        {message?.id === id && (
          <p className="shortcut-error" role="alert">
            {message.text}
          </p>
        )}
      </div>
    )
  }
  return (
    <>
      <div className="shortcut-intro">
        <p className="muted">
          {tr('Нажми на сочетание и введи новое. Esc отменяет запись, Backspace отключает команду.')}
        </p>
        {changed &&
          (confirm ? (
            <div className="shortcut-confirm">
              <span>{tr('Сбросить все сочетания?')}</span>
              <Button size="sm" variant="ghost" onClick={() => ask(false)}>
                {tr('Отмена')}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void bind(native ? 'quick' : 'add', native ? standardQuick : standard.add, true)
                }
              >
                {tr('Сбросить')}
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => ask(true)}>
              <RotateCcw />
              {tr('Сбросить все')}
            </Button>
          ))}
      </div>
      {native && (
        <section>
          <h3>{tr('Из любого приложения')}</h3>
          {row('quick')}
          <div className="key-presets" role="group" aria-label={tr('Быстрый ввод')}>
            {[standardQuick, ''].map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={quick === value}
                disabled={busy}
                onClick={() => void bind('quick', value)}
              >
                {value ? tr('По умолчанию') : tr('Выключен')}
                {quick === value && <Check />}
              </button>
            ))}
          </div>
          {s.hotkeyError && <p className="shortcut-error">{s.hotkeyError}</p>}
          {row('reference')}
          {s.referenceError && <p className="shortcut-error">{s.referenceError}</p>}
        </section>
      )}
      {(Object.keys(shortcutGroups) as (keyof typeof shortcutGroups)[]).map((group) => (
        <section key={group} data-shortcut-group={group}>
          <h3>{headings[group]}</h3>
          <div className="shortcut-list">{shortcutGroups[group].map(row)}</div>
        </section>
      ))}
      <section>
        <h3>{tr('Другие действия')}</h3>
        <dl className="keys shortcut-static">
          {[
            [tr('Вставить на полку'), cmdKey() + ' + V'],
            [tr('Выбрать несколько карточек'), cmdKey() + ' ' + tr('+ клик')],
            [tr('Выделить диапазон'), tr('Shift + клик')],
            [tr('Переместить карточку'), 'Alt + ← → ↑ ↓'],
            [tr('Выделить рамкой'), tr('Shift + мышь')],
            [tr('Панорама'), tr('Пробел + мышь')],
            [tr('Вернуться'), 'Esc'],
          ].map(([label, hint]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <kbd>{hint}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <h3>{tr('Расширение')}</h3>
        <ExtensionShortcuts />
      </section>
    </>
  )
}

// On touch screens provide a way to enter a chord without a physical keyboard.
function TouchKeys({ set }: { set: (value: string) => void }) {
  const [mods, change] = useState<string[]>([])
  const options = ['Mod', 'Alt', 'Shift']
  return (
    <div className="shortcut-touch">
      {options.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={mods.includes(key)}
          onClick={() => change(mods.includes(key) ? mods.filter((v) => v !== key) : [...mods, key])}
        >
          {displayKeys(key)}
        </button>
      ))}
      <Select
        value=""
        onValueChange={(code) => {
          set([...options.filter((v) => mods.includes(v)), code].join('+'))
        }}
      >
        <SelectTrigger aria-label={tr('Клавиша')}>
          <SelectValue placeholder={tr('Клавиша')} />
        </SelectTrigger>
        {/* A scroll button appearing after a swipe moves the key under the finger. */}
        <SelectContent data-touch-keys="" scrollButtons={false}>
          {[
            ...Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', (s) => 'Key' + s),
            ...Array.from('0123456789', (s) => 'Digit' + s),
            'Enter',
            'Space',
            'Comma',
            'Minus',
            'Equal',
            'BracketLeft',
            'BracketRight',
            'Delete',
          ].map((code) => (
            <SelectItem key={code} value={code}>
              {displayKeys(code)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <button type="button" onClick={() => set('')}>
        {tr('Выключить')}
      </button>
    </div>
  )
}

export function ExtensionShortcuts() {
  return (
    <>
      <dl className="keys shortcut-static">
        {[
          [
            tr('Сохранить страницу или выделенные вкладки'),
            prettyKey(extensionCommands._execute_action.suggested_key.default),
          ],
          [
            tr('Сохранить страницу или выделенные вкладки с тегами'),
            prettyKey(extensionCommands.saveWithTags.suggested_key.default),
          ],
          [tr('Сохранить со снимком'), prettyKey(extensionCommands.saveScreenshot.suggested_key.default)],
          [tr('Видео с текущей секунды'), prettyKey(extensionCommands.saveTimestamp.suggested_key.default)],
        ].map(([label, hint]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <kbd>{hint}</kbd>
            </dd>
          </div>
        ))}
      </dl>
      <p className="muted">
        {tr('Здесь показаны стандартные сочетания. Изменить их можно в настройках расширений браузера.')}
      </p>
    </>
  )
}
