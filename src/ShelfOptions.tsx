import { tr } from './i18n.ts'
import {
  ArrowDownAZ,
  ArrowDownZA,
  CalendarArrowDown,
  CalendarArrowUp,
  Check,
  Copy,
  ChevronDown,
  Clock3,
  Columns2,
  Columns3,
  Columns4,
  File,
  FileStack,
  FolderOpen,
  Grip,
  Image,
  Link,
  ListFilterPlus,
  Rows2,
  Rows3,
  Rows4,
  SlidersHorizontal,
  SquareCheck,
  StickyNote,
  Weight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { keepActiveFocus, MenuItems } from './MenuItems'
import type { Show } from './ui'
import { materialKinds as types } from './collectionRules'
import { kindNames as typeLabels } from './Collections'
import { sortNames, type Sort } from './shelf'
import { copyMarkdown } from './share'
import { TagFilterButton } from './TagControls'
import type { Shelf } from './useShelf'
import type { Store } from './useLibrary'

const kindIcons = [FolderOpen, Link, StickyNote, Image, File]
const orderIcons = {
  manual: Grip,
  recent: CalendarArrowDown,
  old: CalendarArrowUp,
  updated: Clock3,
  title: ArrowDownAZ,
  reverse: ArrowDownZA,
  kind: FileStack,
  size: Weight,
}
export function ShelfOptions({ s, shelf, show }: { s: Store; shelf: Shelf; show: Show }) {
  const { kind, pick, sort, canArrange, density, mode } = shelf
  const kindNames = typeLabels()
  const grid = mode !== 'list'
  const label = kind ? kindNames[types.indexOf(kind)] : sortNames[sort]
  const options = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={tr('Сортировка и фильтр ·') + ' ' + label}
          className={'sort-btn text-muted-foreground' + (kind ? ' active-filter' : '')}
        >
          <SlidersHorizontal className="mobile-filter" />
          {label}
          <ChevronDown className="size-3.5 sort-chevron" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        onCloseAutoFocus={keepActiveFocus}
        className="shelf-options"
        align="end"
        sideOffset={6}
      >
        <div className="shelf-setting">
          <span>{tr('Размер')}</span>
          <div>
            {['small', 'normal', 'large'].map((v, i) => {
              const title = grid
                ? [tr('Мелкие карточки'), tr('Обычные карточки'), tr('Крупные карточки')][i]
                : [tr('Компактные строки'), tr('Обычные строки'), tr('Крупные строки')][i]
              const Icon = (grid ? [Columns4, Columns3, Columns2] : [Rows4, Rows3, Rows2])[i]
              return (
                <DropdownMenuItem
                  key={v}
                  title={title}
                  aria-label={title}
                  data-picked={density === v}
                  onSelect={() => shelf.changeDensity(v)}
                >
                  <Icon />
                </DropdownMenuItem>
              )
            })}
          </div>
        </div>
        <div className="shelf-setting">
          <span>{tr('Тип')}</span>
          <div>
            {types.map((v, i) => {
              const Icon = kindIcons[i]
              return (
                <DropdownMenuItem
                  key={v}
                  title={kindNames[i]}
                  aria-label={kindNames[i]}
                  data-picked={kind === v}
                  onSelect={() => {
                    pick(v)
                    s.select(new Set())
                  }}
                >
                  {i === 0 ? tr('Все') : <Icon />}
                </DropdownMenuItem>
              )
            })}
          </div>
        </div>
        {shelf.collections.supported && !shelf.isTrash && !s.query && (
          <MenuItems
            items={[
              {
                name: tr('Новая подборка'),
                icon: <ListFilterPlus />,
                on: (focusOrigin) =>
                  show({ type: 'collection', generation: shelf.collections.generation!, focusOrigin }),
              },
            ]}
          />
        )}
        <DropdownMenuSeparator />
        {(Object.keys(sortNames) as Sort[])
          .filter((v) => v !== 'manual' || (!shelf.isTrash && !shelf.showingResults && shelf.supported))
          .map((v) => {
            const Icon = orderIcons[v]
            return (
              <DropdownMenuItem key={v} aria-label={sortNames[v]} onSelect={() => shelf.chooseSort(v)}>
                <Icon />
                {sortNames[v]}
                {sort === v && <Check className="ml-auto" />}
              </DropdownMenuItem>
            )
          })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={shelf.searchPending || !!shelf.searchError}
          onSelect={() => s.select(new Set(shelf.ids))}
        >
          <SquareCheck />
          {tr('Выбрать все')}
        </DropdownMenuItem>
        {!shelf.isTrash && !!shelf.ids.length && (
          <DropdownMenuItem
            disabled={shelf.searchPending || !!shelf.searchError}
            onSelect={() => void copyMarkdown(shelf.grid)}
          >
            <Copy />
            {tr('Скопировать как Markdown')}
          </DropdownMenuItem>
        )}
        {canArrange && <p>{tr('Перетаскивай карточки для ручной сортировки')}</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
  return (
    <>
      <TagFilterButton
        tags={s.lib.tags}
        items={shelf.candidates}
        value={shelf.tagFilter}
        onChange={shelf.filterTags}
      />
      {options}
    </>
  )
}
