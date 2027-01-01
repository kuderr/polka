import { useRef, useState, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp, Check, MapPin, Minus, PinOff, Plus, RotateCcw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '../../ui'
import { tr } from '../../i18n.ts'
import { TagDot } from '../../TagControls'
import type { Item, Tag } from '../../model'
import { cleanTag, tagIndex, tagKey, validTag } from '../../tags'
import type { Store } from '../../useLibrary'
import type { BoardDocument } from '../document'
import type { GraphActions } from '../useGraph'
import type { Pin, Scene } from '../scene'
import { directionColor, type Direction } from './projection'
import { assign, directionLimit, maxDirections } from './editing'
import { ColorPreview } from './ColorPreview'

export type Dialog = 'manage' | 'pin' | 'colors' | { ids: Set<string> }
type Props = {
  s: Store
  doc: BoardDocument
  g: GraphActions
  directions: Direction[]
  items: ReadonlyMap<number, Item>
  trigger: HTMLButtonElement | null
  dialog: Dialog
  close: () => void
}

export type Editor = {
  scene: Scene
  tags: Tag[]
  busy: boolean
  close: () => void
  save: (task: () => Promise<boolean>) => void
  verify: (scene: Scene) => void
  commit: (scene: Scene) => boolean
}

export function DirectionDialogs({ s, doc, g, trigger, dialog, directions, items, close }: Props) {
  const [busy, wait] = useState(false)
  const [{ scene, source, generation }] = useState(() => ({
    scene: doc.file.scene,
    source: doc,
    generation: s.lib.generation ?? s.lib.identity,
  }))
  function verify(expected: Scene) {
    const current = s.latest()
    if ((current.generation ?? current.identity) !== generation)
      throw Error(tr('Библиотека изменилась. Скопируй ввод и открой окно заново.'))
    if (doc !== source || s.activeBoardDocument.current !== doc || doc.file.scene !== expected)
      throw Error(tr('Доска изменилась. Открой направления заново.'))
  }
  const title =
    dialog === 'pin'
      ? tr('Закрепить тег')
      : dialog === 'manage'
        ? tr('Настроить направления')
        : dialog === 'colors'
          ? tr('Создать направления по цветам')
          : tr('Назначить направления')
  const editor: Editor = {
    scene,
    tags: s.lib.tags ?? [],
    busy,
    close,
    verify,
    save: (task) => {
      if (busy) return
      wait(true)
      void s
        .run(
          async () => {
            verify(scene)
            return task()
          },
          (ok) => {
            if (ok) close()
          }
        )
        .finally(() => wait(false))
    },
    commit: (next) => {
      verify(scene)
      if (directionLimit(next)) throw Error(tr('На доске можно закрепить до 128 направлений.'))
      return next === scene || g.commit(next, g.selection())
    },
  }
  return (
    <Modal
      title={title}
      width={dialog === 'colors' ? 'sm:max-w-xl' : 'sm:max-w-md'}
      close={() => {
        if (!busy) close()
      }}
      onCloseAutoFocus={(event) => {
        if (typeof dialog === 'string' && trigger?.isConnected) {
          event.preventDefault()
          trigger.focus({ preventScroll: true })
        }
      }}
    >
      {dialog === 'pin' ? (
        <PinPicker {...editor} s={s} />
      ) : dialog === 'manage' ? (
        <PinManager {...editor} />
      ) : dialog === 'colors' ? (
        <ColorPreview {...editor} s={s} doc={doc} trigger={trigger} items={items} />
      ) : (
        <Assignments {...editor} directions={directions} selection={dialog.ids} />
      )}
    </Modal>
  )
}

export function directionKeys(e: KeyboardEvent<HTMLElement>) {
  if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
  const down = e.key === 'ArrowDown'
  if (!down && e.key !== 'ArrowUp') return
  const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>('input,button:not(:disabled)')]
  const i = buttons.indexOf(e.target as HTMLElement)
  e.preventDefault()
  buttons[(i + (down ? 1 : -1) + buttons.length) % buttons.length]?.focus()
}

function PinPicker({ s, scene, tags, save, commit, close, busy }: Editor & { s: Store }) {
  const [query, search] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const [selected, select] = useState<Set<number>>(new Set())
  const [limit, setLimit] = useState(80)
  const { live, byKey, byId } = tagIndex(tags)
  const pins = scene.pins ?? []
  const pinned = new Set(pins.map((p) => p.tag))
  const key = tagKey(query)
  const name = cleanTag(query)
  const matches = live.filter((t) => !pinned.has(t.id) && (!key || tagKey(t.name).includes(key)))
  const canCreate = validTag(name) && !byKey.has(key)
  const slots = maxDirections - pins.length
  const full = selected.size >= slots
  function apply(create = false) {
    save(async () => {
      const next = new Set([...selected].filter((id) => byId.has(id)))
      if (create && canCreate && !full) {
        const { id } = await s.api.rpc<{ id: number }>('createTag', { name })
        if (!pinned.has(id)) next.add(id)
        await s.refresh()
      }
      return !!next.size && commit({ ...scene, pins: pins.concat([...next].map((tag) => ({ tag }))) })
    })
  }
  return (
    <>
      <div className="direction-picker" onKeyDown={directionKeys}>
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            autoFocus
            autoComplete="off"
            className="pl-9"
            aria-label={tr('Найти или создать тег')}
            placeholder={tr('Найти или создать тег')}
            value={query}
            onChange={(e) => {
              search(e.target.value)
              setLimit(80)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
              e.preventDefault()
              list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.click()
            }}
          />
        </div>
        <div className="direction-list" ref={list}>
          {matches.slice(0, limit).map((tag) => {
            const checked = selected.has(tag.id)
            return (
              <button
                key={tag.id}
                className="direction-row"
                disabled={busy || (full && !checked)}
                aria-pressed={checked}
                onClick={() => {
                  const next = new Set(selected)
                  if (checked) next.delete(tag.id)
                  else next.add(tag.id)
                  select(next)
                }}
              >
                <TagDot color={directionColor(tag)} />
                <bdi className="truncate" title={tag.name}>
                  {tag.name}
                </bdi>
                {checked && <Check className="direction-check ml-auto" />}
              </button>
            )
          })}
          {matches.length > limit && (
            <button className="direction-row" onClick={() => setLimit(limit + 80)}>
              {tr('Показать ещё')}
            </button>
          )}
          {canCreate && (
            <button className="direction-row" disabled={busy || full} onClick={() => apply(true)}>
              <Plus />
              {tr('Создать и закрепить «{name}»', { name })}
            </button>
          )}
          {!matches.length && !canCreate && (
            <p className="direction-hint">
              {name && !validTag(name)
                ? tr('В названии тега может быть до 100 символов')
                : tr('Нет других тегов. Введи новое название.')}
            </p>
          )}
        </div>
      </div>
      {full && <p className="muted">{tr('На доске можно закрепить до 128 направлений.')}</p>}
      <div className="direction-actions">
        <Button variant="outline" type="button" disabled={busy} onClick={close}>
          {tr('Отмена')}
        </Button>
        <Button disabled={!selected.size || busy} onClick={() => apply()}>
          {tr('Закрепить')}
          {selected.size > 0 && ' · ' + selected.size}
        </Button>
      </div>
    </>
  )
}

function PinManager({ tags, scene, save, commit, close, busy }: Editor) {
  const [pins, set] = useState(scene.pins ?? [])
  const { byId } = tagIndex(tags)
  // Deleted tags keep their original slots so restore is lossless.
  const visible = pins.filter((pin) => byId.has(pin.tag))
  function move(a: Pin, b: Pin) {
    const next = pins.slice()
    next[pins.indexOf(a)] = b
    next[pins.indexOf(b)] = a
    set(next)
  }
  function change(pin: Pin, color?: string) {
    set(pins.map((p) => (p !== pin ? p : color ? { ...p, color } : { tag: p.tag })))
  }
  return (
    <>
      <p className="muted">
        {tr('Цвет и порядок действуют на этой доске. Если снять закрепление, теги и связи сохранятся.')}
      </p>
      <div className="direction-list">
        {visible.map((pin, index) => {
          const tag = byId.get(pin.tag)!
          const label = (name: string) => name + ' · ' + tag.name
          return (
            <div className="direction-edit" key={pin.tag}>
              <input
                type="color"
                value={directionColor(tag, pin)}
                title={label(tr('Цвет направления'))}
                aria-label={label(tr('Цвет направления'))}
                onChange={(e) => change(pin, e.target.value)}
              />
              <bdi className="truncate" title={tag.name}>
                {tag.name}
              </bdi>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={!pin.color}
                aria-label={label(tr('Сбросить'))}
                title={tr('Сбросить')}
                onClick={() => change(pin)}
              >
                <RotateCcw />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={!index}
                aria-label={label(tr('Выше'))}
                title={tr('Выше')}
                onClick={() => move(pin, visible[index - 1])}
              >
                <ArrowUp />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={index === visible.length - 1}
                aria-label={label(tr('Ниже'))}
                title={tr('Ниже')}
                onClick={() => move(pin, visible[index + 1])}
              >
                <ArrowDown />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={label(tr('Снять закрепление'))}
                title={tr('Снять закрепление')}
                onClick={() => set(pins.filter((p) => p !== pin))}
              >
                <PinOff />
              </Button>
            </div>
          )
        })}
      </div>
      <div className="direction-actions">
        <Button variant="outline" disabled={busy} onClick={close}>
          {tr('Отмена')}
        </Button>
        <Button
          disabled={busy || scene.pins === pins}
          onClick={() => save(async () => commit({ ...scene, pins }))}
        >
          {tr('Сохранить')}
        </Button>
      </div>
    </>
  )
}

function Assignments({
  scene,
  tags,
  selection,
  directions,
  save,
  commit,
  busy,
  close,
}: Editor & { selection: Set<string>; directions: Direction[] }) {
  const [draft, set] = useState(scene)
  const nodes = draft.nodes.filter((n) => selection.has(n.id))
  const wires = draft.edges.filter((w) => selection.has(w.id))
  const { byId } = tagIndex(tags)
  const counts = new Map<number, number>()
  let automatic = 0
  for (const object of [...nodes, ...wires]) {
    if ('kind' in object && object.common) continue
    const assigned = object.tagIds?.filter((id) => byId.has(id))
    if (!assigned?.length) automatic++
    else for (const id of assigned) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const unpinned = [...counts.keys()].filter((id) => !directions.some((d) => d.tag.id === id))
  const common = nodes.filter((n) => n.common).length
  function choice(name: string, count: number, tag?: number, color?: string) {
    const checked = count === selection.size
    return (
      <button
        key={tag ?? 0}
        className="direction-row"
        role="checkbox"
        aria-checked={checked || (count ? 'mixed' : false)}
        onClick={() =>
          set(assign(draft, selection, tag ? { tag, checked: !checked } : checked ? 'automatic' : 'common'))
        }
      >
        {color ? <TagDot color={color} /> : <MapPin />}
        <bdi className="truncate" title={name}>
          {name}
        </bdi>
        {count > 0 &&
          (checked ? <Check className="direction-check ml-auto" /> : <Minus className="ml-auto" />)}
      </button>
    )
  }
  return (
    <>
      <p className="muted">
        {tr('Выбор на доске имеет приоритет над тегами карточки. Теги в библиотеке не изменятся.')}
      </p>
      <div className="direction-list" onKeyDown={directionKeys}>
        <button
          className="direction-row"
          role="checkbox"
          aria-checked={automatic === selection.size || (automatic ? 'mixed' : false)}
          onClick={() => set(assign(draft, selection, 'automatic'))}
        >
          <RotateCcw />
          {tr('Автоматически')}
          {!!automatic &&
            (automatic === selection.size ? (
              <Check className="direction-check ml-auto" />
            ) : (
              <Minus className="ml-auto" />
            ))}
        </button>
        {nodes.length > 0 && !wires.length && choice(tr('Общий вход'), common)}
        {directions.map(({ tag, color }) => choice(tag.name, counts.get(tag.id) ?? 0, tag.id, color))}
        {unpinned.map((id) => {
          const tag = byId.get(id)!
          return choice(tag.name + ' · ' + tr('Не закреплено'), counts.get(id)!, id, directionColor(tag))
        })}
      </div>
      <div className="direction-actions">
        <Button variant="outline" onClick={close}>
          {tr('Отмена')}
        </Button>
        <Button disabled={busy || draft === scene} onClick={() => save(async () => commit(draft))}>
          {tr('Применить')}
        </Button>
      </div>
    </>
  )
}
