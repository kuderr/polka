import type { RefObject } from 'react'
import { ChevronDown, Folder, FolderTree, Inbox, Library } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { tr } from './i18n'
import { keepActiveFocus } from './MenuItems'
import type { Shelf } from './useShelf'

export function searchFieldLabel({ searchScope, folder, childFolders }: Shelf) {
  if (searchScope === 'trash') return tr('Поиск в корзине')
  if (searchScope === 'inbox') return tr('Поиск во входящих')
  if (!folder || searchScope === 'library') return tr('Поиск по всей библиотеке')
  return searchScope === 'recursive' && childFolders.length
    ? tr('Поиск в папке «{name}» и подпапках', { name: folder.name })
    : tr('Поиск в папке «{name}»', { name: folder.name })
}

export function SearchScopeMenu({
  shelf,
  input,
}: {
  shelf: Shelf
  input: RefObject<HTMLInputElement | null>
}) {
  const { searchScope, folder, childFolders, chooseSearchScope } = shelf
  const nested = !!folder && childFolders.length > 0
  const library = tr('Вся библиотека')
  const here = folder?.name ?? tr('Входящие')
  const withChildren = nested && searchScope === 'recursive'
  const name =
    searchScope === 'library' ? library : withChildren ? tr('{name} и подпапки', { name: here }) : here
  const title = tr('Область поиска')
  const LocalIcon = folder ? Folder : Inbox
  const Icon = searchScope === 'library' ? Library : withChildren ? FolderTree : LocalIcon
  const localScope = folder ? (searchScope === 'library' ? shelf.folderMode : searchScope) : 'inbox'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="search-scope"
        aria-label={title}
        aria-description={name}
        title={title + ' · ' + name}
      >
        <Icon />
        <bdi>{name}</bdi>
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="max-w-[min(20rem,calc(100vw-16px))]"
        onCloseAutoFocus={(event) => {
          keepActiveFocus(event)
          if (event.defaultPrevented) return
          event.preventDefault()
          input.current?.focus({ preventScroll: true })
        }}
      >
        <DropdownMenuRadioGroup
          aria-label={title}
          value={searchScope}
          onValueChange={(scope) => {
            if (scope === 'library' || scope === 'direct' || scope === 'recursive' || scope === 'inbox')
              chooseSearchScope(scope)
          }}
        >
          <DropdownMenuRadioItem value="library">
            <Library />
            {library}
          </DropdownMenuRadioItem>
          {nested ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="truncate" title={here}>
                <bdi>{here}</bdi>
              </DropdownMenuLabel>
              <DropdownMenuRadioItem value="direct">
                <Folder />
                {tr('Только эта папка')}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="recursive">
                <FolderTree />
                {tr('С подпапками')}
              </DropdownMenuRadioItem>
            </>
          ) : (
            <DropdownMenuRadioItem value={localScope}>
              <LocalIcon />
              <bdi className="truncate" title={here}>
                {here}
              </bdi>
            </DropdownMenuRadioItem>
          )}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
