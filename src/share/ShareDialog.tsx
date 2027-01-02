import { useEffect } from 'react'
import { toast } from 'sonner'
import type { Store } from '../useLibrary'
import type { Shelf } from '../useShelf'
import { shareNotice, type ShareTarget } from './actions'
import { ExportDialog } from './ExportDialog'
import { ImportDialog } from './ImportDialog'
import './share.css'

type Props = { s: Store; shelf: Shelf; target: ShareTarget; imported: () => void }

export function ShareDialog({ s, shelf, target, imported }: Props) {
  useEffect(() => {
    toast.dismiss(shareNotice)
  }, [target])
  return target.source === 'import' ? (
    <ImportDialog s={s} shelf={shelf} target={target} imported={imported} />
  ) : (
    <ExportDialog s={s} target={target} />
  )
}
