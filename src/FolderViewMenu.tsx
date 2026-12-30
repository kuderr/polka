import { ChevronDown, FolderTree, Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { tr } from './i18n.ts'
import { keepActiveFocus } from './MenuItems'
import { Hint } from './ui'
import type { Shelf } from './useShelf'

export function FolderViewMenu({ shelf }: { shelf: Shelf }) {
  const title = tr('Вид папки')
  const direct = tr('Папки и материалы')
  const nested = tr('Все вложенные')
  return (
    <DropdownMenu>
      <Hint label={title + ' · ' + (shelf.showFolders ? direct : nested)}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label={title}
            aria-description={shelf.showFolders ? direct : nested}
            className="folder-mode"
            data-grouped={shelf.showFolders}
          >
            <FolderTree />
            <span>{shelf.childFolders.length}</span>
            <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="end" sideOffset={6} onCloseAutoFocus={keepActiveFocus}>
        <DropdownMenuRadioGroup
          aria-label={title}
          value={shelf.folderMode}
          onValueChange={(mode) => {
            if (mode === 'recursive' || mode === 'direct') shelf.changeFolderMode(mode)
          }}
        >
          <DropdownMenuRadioItem value="direct">
            <FolderTree />
            {direct}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="recursive">
            <Layers />
            {nested}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
