import { Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { captureDialogOrigin } from '@/components/ui/dialog'
import { tr } from '../i18n'
import { focusArea } from '../board/focus'
import type { BoardDocument } from '../board/document'
import type { LinkCanvas } from '../board/linkTypes'
import type { Scene } from '../board/scene'
import type { Store } from '../useLibrary'
import type { Action } from '../ui'
import type { Part } from './api'
import type { ShareBoard } from './actions'

// A connector contributes both endpoints. Intersect with the current
// direction and Focus *before* adding any connectors between those endpoints.
function selected(scene: Scene, selection: Set<string>): Scene | undefined {
  const area = focusArea(scene, selection, 'selection')
  if (area.nodes.size)
    return {
      nodes: scene.nodes.filter((node) => area.nodes.has(node.id)),
      edges: scene.edges.filter(
        (edge) =>
          area.edges.has(edge.id) &&
          (selection.has(edge.id) || (selection.has(edge.from) && selection.has(edge.to)))
      ),
    }
}

export function boardAction(
  s: Store,
  doc: BoardDocument,
  frame: React.RefObject<HTMLElement | null>,
  afterSave: (run: (canvas: LinkCanvas) => void) => void,
  ids?: Set<string>
): Action {
  return {
    name: tr('Поделиться…'),
    icon: <Share2 />,
    disabled: !doc.file.scene.nodes.length,
    on: (trigger) => {
      const origin = trigger instanceof Element ? trigger : captureDialogOrigin()
      afterSave((canvas) => {
        if (!frame.current) return
        const file = doc.file
        const scene = canvas.visible()
        const selection = selected(scene, ids ?? canvas.capture().selection)
        if (ids && !selection) {
          toast.error(tr('Материал недоступен'))
          return
        }
        const filtered =
          scene.nodes.length !== file.scene.nodes.length || scene.edges.length !== file.scene.edges.length
        s.share({
          api: s.api,
          source: 'board',
          origin: origin?.isConnected ? origin : frame.current.querySelector('.react-flow'),
          file,
          frame: frame.current,
          visible: filtered ? scene : undefined,
          selection,
          fromSelection: !!ids,
        })
      })
    },
  }
}

export type Scope = 'selection' | 'visible' | 'all'
export function part(board: ShareBoard, scope: Scope): Part {
  const { id, version } = board.file
  if (scope === 'all') return { id, version }
  const scene = board[scope]!
  return { id, version, nodes: scene.nodes.map((n) => n.id), edges: scene.edges.map((e) => e.id) }
}
