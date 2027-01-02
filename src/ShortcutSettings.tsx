import { tr } from './i18n.ts'
import { useEffect, useRef, useState } from 'react'
import { RotateCcw, X, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { native } from './api'
import { globalWarning } from './globalKeys'
import { cmdKey, prettyKey } from './model'
import type { Store } from './useLibrary'
import {
  actions,
  bindingIssue,
  codeFor,
  cardInfoKey,
  displayKeys,
  extensionCommands,
  shortcutGroups,
  standard,
  standardQuick,
  standardReference,
  storeBindings,
  tabNumbers,
  useShortcuts,
  type BindingId,
  type BindingIssue,
} from './shortcuts.ts'
import './shortcuts.css'

export function ShortcutSettings({ s }: { s: Store }) {
  const keys = useShortcuts()
  const infoKey = cardInfoKey(keys)
  const numbers = native ? tabNumbers(keys) : []
  const positions = numbers.filter((n) => n !== 9)
  const quick = s.globalKeys.quick?.key ?? ''
  const reference = s.globalKeys.reference?.key ?? ''
  const [listening, record] = useState<BindingId>()
  const [message, report] = useState<{ id: BindingId; text: string }>()
  const [confirm, ask] = useState(false)
  const [saving, wait] = useState(false)
  const busy = saving || s.globalKeys.pending
  const touching = useRef(false)
  const changed =
    actions.some((id) => keys[id] !== standard[id]) ||
    (native &&
      !s.globalKeys.pending &&
      ((s.globalKeys.quick?.error?.key ?? quick) !== standardQuick ||
        (s.globalKeys.reference?.error?.key ?? reference) !== standardReference))
  const names: Record<BindingId, string> = {
    quick: tr('Быстрый ввод'),
    reference: tr('Окно референса'),
    add: tr('Добавить'),
    newTab: tr('Новая вкладка'),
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
    shelfMove: tr('Переместить в папку'),
    shelfToday: tr('На сегодня'),
    zenCard: tr('Карточка во весь экран'),
    editCard: tr('Изменить материал'),
    markDone: tr('Отметить готовность в плане или на доске'),
    boardFind: s.imageText ? tr('Поиск по доске или снимку') : tr('Поиск по доске'),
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
    shelf: tr('Полка и план'),
    card: tr('Карточка'),
    shared: tr('Общие команды'),
    board: tr('Доска'),
  }
  const fixed: Partial<Record<keyof typeof shortcutGroups, string[][]>> = {
    navigation: [
      [tr('Вернуться'), 'Esc'],
      ...(positions.length
        ? [
            [
              tr('Перейти к вкладке по номеру'),
              displayKeys('Mod+' + (positions.length === 8 ? '1–8' : positions.join(', '))),
            ],
          ]
        : []),
      ...(numbers.includes(9) ? [[tr('Перейти к последней вкладке'), displayKeys('Mod+Digit9')]] : []),
      ...(native
        ? [
            [tr('Закрыть вкладку'), displayKeys('Mod+KeyW')],
            [tr('Открыть закрытую вкладку'), displayKeys('Mod+Shift+KeyT')],
          ]
        : []),
    ],
    shelf: [
      [tr('Вставить на полку'), cmdKey() + ' + V'],
      [tr('Выбрать несколько карточек'), cmdKey() + ' ' + tr('+ клик')],
      [tr('Выделить диапазон'), tr('Shift + клик')],
      [tr('Изменить порядок карточек'), displayKeys('Alt') + ' + ← → ↑ ↓'],
    ],
    card: infoKey ? [[tr('Сведения в карточке'), infoKey]] : [],
    board: [
      [tr('Выделить рамкой'), tr('Shift + мышь')],
      [tr('Панорама'), tr('Пробел + мышь')],
    ],
  }
  const errors: Record<BindingIssue, string> = {
    unsupported: tr('Выбери другую клавишу'),
    reserved: tr('Сочетание занято браузером или системой'),
    tab: tr('Сочетание используется для переключения вкладок'),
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
      const text =
        problem.issue === 'unsupported' && (id === 'quick' || id === 'reference')
          ? globalWarning({ key, reason: 'invalid' })
          : errors[problem.issue] + (problem.other ? ' · ' + names[problem.other] : '')
      report({ id, text })
      return
    }
    stop()
    ask(false)
    if ((id === 'quick' || id === 'reference') && native) {
      wait(true)
      try {
        const error = await s.globalKeys.bind(id, key, reset)
        if (error) return report(error)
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
    const normal = id === 'quick' ? standardQuick : id === 'reference' ? standardReference : standard[id]
    const global = id === 'quick' || id === 'reference'
    const editing = listening === id
    const failure = global ? s.globalKeys[id]?.error : undefined
    const retry = failure && failure.reason !== 'invalid' ? failure.key : undefined
    const hint =
      message?.id === id
        ? message.text
        : !editing && failure
          ? globalWarning(failure) + (failure.other ? ' · ' + names[failure.other] : '')
          : ''
    function apply(button: HTMLButtonElement, value: string) {
      // Keep focus on the recorder when Clear or Reset disappears.
      button.parentElement
        ?.querySelector<HTMLButtonElement>('.shortcut-record')
        ?.focus({ preventScroll: true })
      void bind(id, value)
    }
    return (
      <div key={id} className="shortcut-item" data-shortcut={id} data-listening={editing || undefined}>
        <div className="shortcut-line">
          <button
            type="button"
            className="shortcut-record"
            aria-pressed={editing}
            aria-describedby={hint ? 'shortcut-hint-' + id : undefined}
            aria-disabled={busy || undefined}
            onPointerDown={(e) => {
              touching.current = e.pointerType === 'touch'
            }}
            onClick={() => {
              if (busy) return
              ask(false)
              stop()
              if (!editing) record(id)
            }}
          >
            <span>{names[id]}</span>
            <kbd>{editing ? tr('Нажми сочетание') : displayKeys(current) || tr('Не назначено')}</kbd>
          </button>
          {global && current && !editing && (
            <button
              type="button"
              className="shortcut-clear"
              disabled={busy}
              title={tr('Убрать сочетание')}
              aria-label={tr('Убрать сочетание') + ' · ' + names[id]}
              onClick={(event) => apply(event.currentTarget, '')}
            >
              <X />
            </button>
          )}
          {(retry || current !== normal) && (
            <button
              type="button"
              className="shortcut-reset"
              disabled={busy}
              title={
                retry
                  ? tr('Повторить') + ' · ' + displayKeys(retry)
                  : tr('По умолчанию') + ' · ' + (displayKeys(normal) || tr('Не назначено'))
              }
              aria-label={(retry ? tr('Повторить') : tr('Сбросить')) + ' · ' + names[id]}
              onClick={(event) => apply(event.currentTarget, retry ?? normal)}
            >
              <RotateCcw />
            </button>
          )}
        </div>
        {editing && touching.current && <TouchKeys key={id} set={(key) => void bind(id, key)} />}
        {hint && (
          <p className="shortcut-error" id={'shortcut-hint-' + id} role="alert">
            {hint}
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
        <section className="shortcut-global">
          <h3>{tr('Из любого приложения')}</h3>
          {row('quick')}
          {row('reference')}
        </section>
      )}
      <div className="shortcut-groups">
        {(Object.keys(shortcutGroups) as (keyof typeof shortcutGroups)[]).map((group) => (
          <details key={group} data-shortcut-group={group}>
            <summary>
              <ChevronRight />
              {headings[group]}
            </summary>
            {group === 'shelf' && (
              <p className="muted">
                {tr('Когда карточка в фокусе, её также можно открыть по Enter и выделить пробелом.')}
              </p>
            )}
            <div className="shortcut-list">{shortcutGroups[group].map(row)}</div>
            {fixed[group] && <FixedShortcuts rows={fixed[group]} />}
          </details>
        ))}
        <details data-shortcut-group="extension">
          <summary>
            <ChevronRight />
            {tr('Расширение браузера')}
          </summary>
          <ExtensionShortcuts />
        </details>
      </div>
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

function FixedShortcuts({ rows }: { rows: string[][] }) {
  return (
    <dl className="keys shortcut-static">
      {rows.map(([label, hint]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            <kbd>{hint}</kbd>
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function ExtensionShortcuts() {
  return (
    <>
      <FixedShortcuts
        rows={[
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
        ]}
      />
      <p className="muted">
        {tr('Здесь показаны стандартные сочетания. Изменить их можно в настройках расширений браузера.')}
      </p>
    </>
  )
}
