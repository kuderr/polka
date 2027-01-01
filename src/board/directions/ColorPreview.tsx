import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { tr } from '../../i18n.ts'
import type { Item } from '../../model'
import { cleanTag, tagIndex, tagKey, validTag } from '../../tags'
import { TagSelect } from '../../TagControls'
import type { Store } from '../../useLibrary'
import type { BoardDocument } from '../document'
import { paintVariable, toneNames, type Pin, type Tone } from '../scene'
import {
  assignColors,
  assignmentGroups,
  colorGroups,
  directionLimit,
  materialChanges,
  materialImpact,
} from './editing'
import type { Editor } from './DirectionDialogs'

type Props = Editor & {
  s: Store
  doc: BoardDocument
  trigger: HTMLButtonElement | null
  items: ReadonlyMap<number, Item>
}

export function ColorPreview({
  s,
  doc,
  scene,
  tags,
  items,
  trigger,
  save,
  verify,
  commit,
  close,
  busy,
}: Props) {
  const { byId, byKey } = tagIndex(tags)
  const [rows, setRows] = useState(() => {
    const element = trigger?.closest('.board-frame')
    const css = element && getComputedStyle(element)
    return colorGroups(scene, items).map((group) => {
      const color = css?.getPropertyValue(paintVariable('wire', group.tone)).trim()
      // Reuse a previous conversion even after changing language, theme or tag name.
      const assigned = group.edges[0].tagIds?.filter(
        (id) => byId.has(id) && group.edges.every((w) => w.tagIds?.includes(id))
      )
      const name = toneNames[group.tone]
      const prior = assigned?.find(
        (id) => color && scene.pins?.some((p) => p.tag === id && p.color === color)
      )
      const tag = prior
        ? byId.get(prior)
        : assigned?.length === 1
          ? byId.get(assigned[0])
          : byKey.get(tagKey(name))
      const value = tag ? { id: tag.id, name: tag.name } : { id: 0, name }
      return { ...group, color, value, checked: false }
    })
  })
  const [include, setInclude] = useState(false)
  const [confirm, setConfirm] = useState(false)
  // Temporary negative IDs let us count a proposed tag just once even when
  // several colors use the same new name. They never enter a save request.
  const proposal = new Map<Tone, Pin>()
  const created = new Map<number, string>()
  const temporary = new Map<string, number>()
  let invalid = false
  for (const { tone, checked, value, color } of rows) {
    if (!checked) continue
    const name = cleanTag(value.name)
    const key = tagKey(name)
    const tag = value.id ? byId.get(value.id) : byKey.get(key)
    if (!tag && (value.id || !validTag(name))) {
      invalid = true
      continue
    }
    const id = tag?.id ?? temporary.get(key) ?? -1 - temporary.size
    if (id < 0 && !created.has(id)) {
      temporary.set(key, id)
      created.set(id, name)
    }
    proposal.set(tone, { tag: id, color })
  }
  const preview = assignColors(scene, proposal)
  const changes = materialChanges(rows, proposal, items)
  const { count, over: overTags } = materialImpact(changes, items)
  const over = directionLimit(preview)
  const global = include && count > 0
  const disabled =
    busy || over || (global && overTags) || invalid || !proposal.size || (preview === scene && !global)

  function apply() {
    if (disabled) return
    if (global && !confirm) {
      setConfirm(true)
      return
    }
    save(async () => {
      // Only after consent create the necessary tags. The board edit is one
      // undo step; changes to the library remain a separate explicit action.
      const resolved = new Map<number, number>()
      try {
        for (const [temporary, name] of created) {
          verify(scene)
          const { id } = await s.api.rpc<{ id: number }>('createTag', { name })
          resolved.set(temporary, id)
        }
        const pins = new Map<Tone, Pin>()
        for (const [tone, pin] of proposal) pins.set(tone, { ...pin, tag: resolved.get(pin.tag) ?? pin.tag })
        const next = assignColors(scene, pins)
        if (!commit(next)) return false
        if (!global) return true
        // Never start library-wide edits if the board is in conflict.
        if (!(await doc.flush())) {
          close()
          return false
        }
        // All color groups must succeed or fail together. Retain the exact
        // tag–card pairs shown above, including the shared lessons.
        verify(next)
        await s.api.rpc('addMaterialTagGroups', {
          id: doc.file.id,
          version: doc.file.version,
          groups: assignmentGroups(changes, resolved),
        })
        return true
      } catch (error) {
        // A later operation may fail after the board has already been
        // committed. Discard its stale preview; reopening recomputes only
        // outstanding edits against the refreshed library.
        if (doc.file.scene !== scene) close()
        throw error
      } finally {
        if (created.size || global) await s.refresh()
      }
    })
  }

  return (
    <>
      {confirm ? (
        <>
          <p className="text-sm">
            {tr('Добавить теги к карточкам во всей библиотеке ({count})?', { count })}
          </p>
          <div className="direction-list direction-impact">
            {[...changes].map(([id, ids]) => (
              <div key={id} className="direction-edit">
                <bdi>{created.get(id) ?? byId.get(id)?.name}</bdi>
                <span className="direction-count">{ids.size}</span>
              </div>
            ))}
          </div>
          <p className="muted">
            {tr('Отмена на доске вернёт только линии и закрепления. Теги карточек останутся.')}
          </p>
        </>
      ) : (
        <>
          <p className="muted">
            {tr(
              'Выбери цвета и теги для линий. Новые теги появятся в библиотеке. Существующие назначения сохранятся.'
            )}
          </p>
          <div className="direction-colors">
            {rows.map((row) => {
              const { tone, color, checked, value, edges, materials, assigned, shared } = row
              const update = (patch: Partial<typeof row>) =>
                setRows((current) =>
                  current.map((item) => (item.tone === tone ? { ...item, ...patch } : item))
                )
              return (
                <div className="direction-color-row" key={tone}>
                  <label>
                    <Checkbox
                      disabled={busy}
                      checked={checked}
                      onCheckedChange={(next) => update({ checked: next === true })}
                    />
                    <span className="direction-line" style={{ backgroundColor: color }} />
                    {toneNames[tone]}
                  </label>
                  <TagSelect
                    tags={tags}
                    value={value}
                    label={tr('Тег для линий · {name}', { name: toneNames[tone] })}
                    allowCreate
                    disabled={busy}
                    onChange={(value) => update({ value, checked: true })}
                  />
                  <div className="direction-summary">
                    {tr('Линий {lines} · Карточек {cards}', { lines: edges.length, cards: materials.size })}
                    {!!assigned && <span> · {tr('Уже назначено {count}', { count: assigned })}</span>}
                    {!!shared.length && (
                      <details>
                        <summary>
                          <ChevronRight />
                          {tr('Общие карточки · {count}', { count: shared.length })}
                        </summary>
                        <div>
                          {shared
                            .map((id) => items.get(id)?.title)
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </details>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          {over && <p className="muted">{tr('На доске можно закрепить до 128 направлений.')}</p>}
          <label className="direction-library flex items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={include}
              disabled={busy || !count}
              onCheckedChange={(next) => setInclude(next === true)}
            />
            {tr('Добавить теги и к карточкам во всей библиотеке')} · {count}
          </label>
        </>
      )}
      {global && overTags && (
        <p className="muted" role="alert">
          {tr('На карточке может быть до 128 тегов, включая удалённые')}
        </p>
      )}
      <div className="direction-actions">
        <Button variant="outline" disabled={busy} onClick={() => (confirm ? setConfirm(false) : close())}>
          {confirm ? tr('Назад') : tr('Отмена')}
        </Button>
        <Button disabled={disabled} onClick={apply}>
          {confirm ? tr('Добавить теги') : global ? tr('Проверить изменения') : tr('Применить к доске')}
        </Button>
      </div>
    </>
  )
}
