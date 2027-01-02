import { useId, useRef, useState } from 'react'
import { ChevronDown, ListFilter, ListFilterPlus, PenLine, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { isDialogFocusTarget } from '@/components/ui/dialog'
import { tr } from './i18n'
import { all, chain } from './model'
import { tagIndex } from './tags'
import { TagDot, TagPicker } from './TagControls'
import { FolderSelect, Menu, Modal, type Action, type Actions, type Show } from './ui'
import {
  collectionPlace,
  materialKinds,
  newRule,
  periods,
  type Collection,
  type CollectionRule,
} from './collectionRules'
import { saveCollection, useMatches } from './useCollections'
import type { Shelf } from './useShelf'
import type { Store } from './useLibrary'
import './collections.css'

export type CollectionPanel = {
  type: 'collection'
  generation: string
  previous?: Collection
  remove?: boolean
  focusOrigin?: Element | null
}

export function newCollectionAction(generation: string, open: (panel: CollectionPanel) => void): Action {
  return {
    name: tr('Новая подборка'),
    icon: <ListFilterPlus />,
    on: (focusOrigin) => open({ type: 'collection', generation, focusOrigin }),
  }
}

export function collectionActions(
  previous: Collection,
  generation: string,
  open: (panel: CollectionPanel) => void
): Actions {
  return [
    {
      name: tr('Изменить подборку'),
      icon: <PenLine />,
      on: (focusOrigin) => open({ type: 'collection', generation, previous, focusOrigin }),
    },
    'line',
    {
      name: tr('Удалить подборку'),
      icon: <Trash2 />,
      warn: true,
      on: (focusOrigin) => open({ type: 'collection', generation, previous, remove: true, focusOrigin }),
    },
  ]
}

const periodName = (days: number) =>
  days === 0 ? tr('За всё время') : days === 1 ? tr('Сегодня') : tr('За {days} дней', { days })
export const kindNames = () => [tr('Все типы'), tr('Ссылки'), tr('Заметки'), tr('Изображения'), tr('Файлы')]
const missingText = (target: 'folder' | 'tag') =>
  target === 'folder' ? tr('Папка не найдена') : tr('Тег недоступен')

type Props = { s: Store; shelf: Shelf }

export function CollectionDialog({
  s,
  shelf,
  target,
  close,
  current,
}: Props & {
  target: CollectionPanel
  close: () => void
  current: () => boolean
}) {
  const { previous, generation, remove, focusOrigin } = target
  const { collections } = shelf
  const [name, rename] = useState(previous?.name ?? '')
  const nameId = useId()
  const [rule, setRule] = useState<CollectionRule>(() => {
    if (previous) return previous
    // An explicit scope still applies after clearing the text field. Saving
    // a filter must follow the visible shelf, including the folder depth.
    const scope = shelf.searchPreference ?? shelf.folderMode
    const place = scope === 'library' ? all : s.place
    return newRule(place, shelf.kind, shelf.tagFilter, scope === 'recursive')
  })
  const update = (patch: Partial<CollectionRule>) => setRule({ ...rule, ...patch })
  const stale =
    collections.generation !== generation ||
    (previous && collections.rules.find((r) => r.id === previous.id)?.version !== previous.version)
  const preview = useMatches(s, remove || stale ? undefined : rule, true)
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const warning = stale
    ? tr('Данные изменились. Открой окно заново.')
    : preview.missing
      ? missingText(preview.missing)
      : !remove && rule.tags.ids.length > 128
        ? tr('За раз до 128 тегов')
        : preview.error
  const disabled = !!warning || busy || (!remove && (!name.trim() || preview.pending))
  async function save() {
    if (disabled || saving.current || !current()) return
    saving.current = true
    setBusy(true)
    fail('')
    try {
      const next = remove
        ? undefined
        : {
            ...rule,
            name: name.trim(),
            version: (previous?.version ?? 0) + 1,
            id: previous?.id ?? crypto.getRandomValues(new Uint32Array(1))[0] + 1,
          }
      const saved = await saveCollection(generation, previous, next, current)
      if (!current()) return
      if (!saved) return fail(tr('Данные изменились. Открой окно заново.'))
      close()
      if (next && !previous) shelf.visitShelf(collectionPlace(generation, next.id))
      else if (remove && previous?.id === collections.active?.id) shelf.visitShelf(all)
    } catch {
      fail(tr('Не удалось изменить подборки. Проверь доступ к хранилищу.'))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  const action = remove ? tr('Удалить') : tr('Сохранить')
  const labels = kindNames()
  return (
    <Modal
      title={
        remove
          ? tr('Удалить подборку «{name}»?', { name })
          : previous
            ? tr('Изменить подборку')
            : tr('Новая подборка')
      }
      description={
        remove
          ? tr('Все материалы останутся на своих местах.')
          : tr('Подборка хранится на этом устройстве и обновляется автоматически.')
      }
      close={close}
      focusOrigin={focusOrigin}
      onCloseAutoFocus={(event) => {
        if (
          isDialogFocusTarget(focusOrigin ?? null) ||
          !focusOrigin ||
          document.querySelector('[role=dialog][data-state=open]')
        )
          return
        const destination =
          document.querySelector<HTMLElement>('.collection-rule, .sort-btn') ??
          document.querySelector<HTMLElement>('.drawer-toggle')
        if (destination && document.activeElement === document.body) {
          event.preventDefault()
          destination.focus({ preventScroll: true })
        }
      }}
      width="collection-dialog grid-cols-1 sm:max-w-[470px]"
    >
      {!remove && (
        <>
          <div className="collection-field">
            <label htmlFor={nameId}>{tr('Название')}</label>
            <Input
              id={nameId}
              autoFocus
              autoComplete="off"
              maxLength={90}
              value={name}
              onChange={(e) => rename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return
                e.preventDefault()
                void save()
              }}
            />
          </div>
          <div className="collection-field">
            <span>{tr('Папка')}</span>
            <FolderSelect
              wide
              allowAll
              folders={s.lib.folders}
              value={rule.folder}
              change={(folder) => update({ folder })}
            />
            {rule.folder > 0 && (
              <label className="collection-subfolders">
                <Checkbox
                  checked={rule.includeSubfolders}
                  onCheckedChange={(checked) => update({ includeSubfolders: checked === true })}
                />
                {tr('Включать подпапки')}
              </label>
            )}
          </div>
          <div className="collection-fields">
            <div className="collection-field">
              <span>{tr('Тип')}</span>
              <Select
                value={rule.kind || 'all'}
                onValueChange={(kind) => update({ kind: kind === 'all' ? '' : kind })}
              >
                <SelectTrigger aria-label={tr('Тип')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {materialKinds.map((value, i) => (
                    <SelectItem value={value || 'all'} key={value}>
                      {labels[i]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="collection-field">
              <span>{tr('Добавлено')}</span>
              <Select
                value={String(rule.addedDays)}
                onValueChange={(days) => update({ addedDays: Number(days) })}
              >
                <SelectTrigger aria-label={tr('Добавлено')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {periods.map((days) => (
                    <SelectItem key={days} value={String(days)}>
                      {periodName(days)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="collection-field">
            <span>{tr('Теги')}</span>
            <div className="tag-mode" role="group" aria-label={tr('Фильтр по тегам')}>
              {(['any', 'all', 'untagged'] as const).map((mode, i) => (
                <button
                  type="button"
                  key={mode}
                  aria-pressed={rule.tags.mode === mode}
                  onClick={() => update({ tags: { mode, ids: mode === 'untagged' ? [] : rule.tags.ids } })}
                >
                  {[tr('Любой'), tr('Все'), tr('Без тегов')][i]}
                </button>
              ))}
            </div>
            {rule.tags.mode !== 'untagged' && (
              <TagPicker
                tags={s.lib.tags ?? []}
                value={{ ids: rule.tags.ids, names: [] }}
                onChange={({ ids }) => update({ tags: { ...rule.tags, ids } })}
              />
            )}
          </div>
        </>
      )}
      {(warning || error) && (
        <div role="alert" className="text-sm text-destructive wrap-anywhere">
          {warning || error}
          {preview.error && (
            <Button size="sm" variant="ghost" onClick={preview.retry}>
              {tr('Повторить')}
            </Button>
          )}
        </div>
      )}
      <div className="collection-actions">
        {!remove && (
          <span className="muted" role="status" aria-busy={preview.pending}>
            {preview.count !== undefined ? tr('Найдено · {count}', { count: preview.count }) : ''}
          </span>
        )}
        <Button type="button" variant="ghost" onClick={close}>
          {tr('Отмена')}
        </Button>
        <Button type="button" disabled={disabled} variant={remove ? 'destructive' : 'default'} onClick={save}>
          {action}
        </Button>
      </div>
    </Modal>
  )
}

export function CollectionMenu({ items }: { items: Actions }) {
  return (
    <Menu items={items}>
      <Button size="icon-sm" variant="ghost" aria-label={tr('Действия с подборкой')}>
        <ChevronDown className="text-muted-foreground" />
      </Button>
    </Menu>
  )
}

export function CollectionSummary({ s, shelf, show }: Props & { show: Show }) {
  const { active, generation, missing, pending } = shelf.collections
  if (!active || !generation) return null
  const { tags, kind, addedDays, folder, includeSubfolders } = active
  const path =
    folder > 0
      ? chain(s.lib.folders, folder)
          .map((f) => f.name)
          .join(' / ')
      : folder === 0
        ? tr('Входящие')
        : tr('Все материалы')
  const byId = tagIndex(s.lib.tags).byId
  return (
    <div className="collection-summary">
      <button
        className="collection-rule"
        aria-label={tr('Изменить подборку')}
        title={tr('Изменить подборку')}
        aria-description={[
          path,
          kindNames()[materialKinds.indexOf(kind)],
          periodName(addedDays),
          tags.mode === 'untagged' ? tr('Без тегов') : tags.ids.map((id) => byId.get(id)?.name).join(', '),
        ]
          .filter(Boolean)
          .join(' · ')}
        onClick={() => show({ type: 'collection', previous: active, generation })}
      >
        <ListFilter />
        {missing ? (
          <span>{missingText(missing)}</span>
        ) : (
          <>
            <bdi title={path}>{path}</bdi>
            {folder > 0 && !includeSubfolders && <span>{tr('Без подпапок')}</span>}
            {kind && <span>{kindNames()[materialKinds.indexOf(kind)]}</span>}
            {!!addedDays && <span>{periodName(addedDays)}</span>}
            {tags.mode === 'untagged' ? (
              <span>{tr('Без тегов')}</span>
            ) : (
              <>
                {tags.ids.length > 1 && <span>{tags.mode === 'all' ? tr('Все') : tr('Любой')}</span>}
                {tags.ids.slice(0, 3).map((id) => {
                  const tag = byId.get(id)
                  return (
                    <bdi key={id} title={tag?.name}>
                      <TagDot color={tag?.color} />
                      {tag?.name}
                    </bdi>
                  )
                })}
                {tags.ids.length > 3 && <span>+{tags.ids.length - 3}</span>}
              </>
            )}
          </>
        )}
      </button>
      <span role="status" aria-busy={pending}>
        {!pending && tr('Найдено · {count}', { count: shelf.grid.length })}
      </span>
    </div>
  )
}
