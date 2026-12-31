import { useState } from 'react'
import { Copy, Folder, FolderPlus, PenLine, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Draft } from './collect'
import { offerContext } from './ContextActions'
import { copyPlace } from './copyPlace'
import { acceptsMaterials, dragIds, dragKind } from './drag'
import { tr } from './i18n'
import { dropped } from './model'
import type { Show } from './ui'
import type { Store } from './useLibrary'
import type { Shelf } from './useShelf'
import './folderShelf.css'

type Props = {
  s: Store
  show: Show
  shelf: Shelf
  addDrafts: (files: Draft[], folder: number) => void
  stopDrag: () => void
}

export function FolderShelf({ s, show, shelf, addDrafts, stopDrag }: Props) {
  const [over, setOver] = useState(0)
  return (
    <div className="folder-shelf" data-view={shelf.mode} role="group" aria-label={tr('Папки')}>
      {shelf.childFolders.map(({ folder, count }) => {
        const { id, name } = folder
        const place = { type: 'folder' as const, id }
        const open = () => shelf.visitShelf(place)
        const description = tr('Материалы') + ' · ' + count
        return (
          <Button
            key={id}
            variant="ghost"
            className="folder-entry"
            data-folder-id={id}
            data-over={over === id || undefined}
            aria-label={name}
            aria-description={description}
            title={name + '\n' + description}
            onClick={open}
            onContextMenu={(e) =>
              offerContext(e, [
                { name: tr('Открыть'), icon: <Folder />, on: open },
                {
                  name: tr('Создать подпапку'),
                  icon: <FolderPlus />,
                  on: () => show({ type: 'folder', parent: id }),
                },
                {
                  name: tr('Переименовать или перенести'),
                  icon: <PenLine />,
                  on: (focusOrigin) => show({ type: 'folder', parent: folder.parent, folder, focusOrigin }),
                },
                {
                  name: tr('Скопировать как Markdown'),
                  icon: <Copy />,
                  on: () => void copyPlace(s.lib, place),
                },
                'line',
                {
                  name: tr('Удалить папку'),
                  icon: <Trash2 />,
                  warn: true,
                  on: () => show({ type: 'deleteFolder', id }),
                },
              ])
            }
            onDragOver={(e) => {
              if (!acceptsMaterials(e.dataTransfer)) return
              e.preventDefault()
              e.stopPropagation()
              stopDrag()
              e.dataTransfer.dropEffect = dragKind(e.dataTransfer) === 'items' ? 'move' : 'copy'
              setOver(id)
            }}
            onDragLeave={() => setOver(0)}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setOver(0)
              stopDrag()
              const ids = dragIds(e.dataTransfer)
              if (ids.length) void s.move(ids, id)
              else if (!dragKind(e.dataTransfer)) {
                const data = dropped(e.dataTransfer)
                if (data.length) addDrafts(data, id)
              }
            }}
          >
            <span className="folder-symbol" aria-hidden="true">
              <Folder />
            </span>
            <span className="folder-name" dir="auto">
              {name}
            </span>
            <span className="folder-count" aria-hidden="true">
              {count}
            </span>
          </Button>
        )
      })}
      <Button
        variant="ghost"
        size="sm"
        className="folder-create"
        onClick={() => show({ type: 'folder', parent: s.place.id })}
      >
        <FolderPlus />
        {tr('Новая подпапка')}
      </Button>
    </div>
  )
}
