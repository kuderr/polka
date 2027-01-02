import { PackageOpen, Share2 } from 'lucide-react'
import { captureDialogOrigin } from '@/components/ui/dialog'
import { tr } from '../i18n'
import type { Api } from '../api'
import type { BoardFile } from '../board/document'
import type { Scene } from '../board/scene'
import type { Action } from '../ui'
import type { Store } from '../useLibrary'
import type { Draft } from '../collect'

export const shareNotice = 'polka-share-result'

export type ShareBoard = {
  source: 'board'
  file: BoardFile
  frame: HTMLElement
  visible?: Scene
  selection?: Scene
  fromSelection: boolean
}
export type ShareTarget = { api: Api; origin?: Element | null } & (
  ShareBoard | { source: 'cards'; ids: number[] } | { source: 'import'; file?: File }
)

export function shareCards(s: Store, ids: number[]): Action {
  return {
    name: tr('Поделиться…'),
    icon: <Share2 />,
    on: (origin = captureDialogOrigin()) => {
      // A context menu can remove its own focused menuitem before the dialog opens.
      if (origin?.closest('[role=menu]') || (origin && !origin.isConnected)) {
        origin =
          document.querySelector('.card-dialog[data-state=open] .detail-foot [aria-haspopup=menu]') ??
          document.querySelector(`[data-itemid="${ids[0]}"] .material-body, [data-study-item="${ids[0]}"]`)
      }
      s.share({ api: s.api, source: 'cards', ids, origin })
    },
  }
}

export function importAction(s: Store): Action {
  return {
    name: tr('Открыть .polka…'),
    icon: <PackageOpen />,
    on: (origin) => s.share({ api: s.api, source: 'import', origin }),
  }
}

export function openPackage(s: Store, files: Draft[]) {
  const file = files[0]
  if (files.length !== 1 || !(file instanceof File) || !/\.polka$/i.test(file.name)) return false
  s.share({ api: s.api, source: 'import', file, origin: captureDialogOrigin() })
  return true
}
