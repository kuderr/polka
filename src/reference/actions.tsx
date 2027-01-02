import { invoke } from '@tauri-apps/api/core'
import { PictureInPicture2 } from 'lucide-react'
import { native } from '../api'
import { tr } from '../i18n'
import { displayKeys, fromGlobal } from '../shortcuts'
import type { Action } from '../ui'
import { savedReferenceKey, type Store } from '../useLibrary'

export type Pin = { kind: 'item' | 'board'; id: number; generation: string }

export function referenceAction(s: Store, kind?: Pin['kind'], id?: number): Action | false {
  if (!native) return false
  const generation = s.lib.generation ?? s.lib.identity
  return {
    name: kind ? tr('Закрепить поверх окон') : tr('Окно референса'),
    icon: <PictureInPicture2 />,
    shortcut: kind ? undefined : displayKeys(fromGlobal(savedReferenceKey())),
    disabled: !!kind && (!id || !generation),
    on: () => void s.run(() => invoke('reference', { pin: kind ? { kind, id, generation } : null })),
  }
}
