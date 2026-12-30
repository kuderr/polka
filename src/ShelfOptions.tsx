import {
  ArrowDownAZ,
  ArrowDownZA,
  CalendarArrowDown,
  CalendarArrowUp,
  Check,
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
import { sortNames, type Sort } from './shelf'
import type { Shelf } from './useShelf'
import type { Store } from './useLibrary'

const types = ['', 'link', 'note', 'image', 'file']
const kindNames = ['Все типы', 'Ссылки', 'Заметки', 'Изображения', 'Файлы']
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
export function ShelfOptions({ s, shelf }: { s: Store; shelf: Shelf }) {
  const { kind, pick, sort, canArrange, density, mode } = shelf
  const grid = mode === 'grid'
  const label = kind ? kindNames[types.indexOf(kind)] : sortNames[sort]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={'Сортировка и фильтр · ' + label}
          className={'sort-btn text-muted-foreground' + (kind ? ' active-filter' : '')}
        >
          <SlidersHorizontal className="mobile-filter" />
          {label}
          <ChevronDown className="size-3.5 sort-chevron" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="shelf-options" align="end" sideOffset={6}>
        <div className="shelf-setting">
          <span>Размер</span>
          <div>
            {['small', 'normal', 'large'].map((v, i) => {
              const title = grid
                ? ['Мелкие карточки', 'Обычные карточки', 'Крупные карточки'][i]
                : ['Компактные строки', 'Обычные строки', 'Крупные строки'][i]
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
          <span>Тип</span>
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
                  {i === 0 ? 'Все' : <Icon />}
                </DropdownMenuItem>
              )
            })}
          </div>
        </div>
        <DropdownMenuSeparator />
        {(Object.keys(sortNames) as Sort[])
          .filter((v) => v !== 'manual' || (!shelf.isTrash && !s.query && shelf.supported))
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
        <DropdownMenuItem onSelect={() => s.select(new Set(shelf.ids))}>
          <SquareCheck />
          Выбрать все
        </DropdownMenuItem>
        {canArrange && <p>Перетаскивай карточки для ручной сортировки</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
