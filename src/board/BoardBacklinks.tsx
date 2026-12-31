import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Link2, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { explain } from '../api'
import { tr } from '../i18n'
import { keepActiveFocus } from '../MenuItems'
import { Modal } from '../ui'
import type { Store } from '../useLibrary'
import type { BoardFile } from './document'
import { boardItems } from './images'
import { blockTitle } from './links'
import type { BoardLink } from './scene'

export type Backlink = { board: number; node: string; target?: string; text: string }
export type BacklinkPage = { links: Backlink[]; total: number; offset: number; next?: number }

export function BoardBacklinks({
  s,
  file,
  open,
  close,
  onCloseAutoFocus = keepActiveFocus,
}: {
  s: Store
  file: BoardFile
  open: (link: BoardLink) => void
  close: () => void
  onCloseAutoFocus?: (event: Event) => void
}) {
  const [offset, page] = useState(0)
  const [attempt, retry] = useState(0)
  const generation = s.lib.generation ?? s.lib.identity
  const request = useMemo(
    () => ({ api: s.api, id: file.id, generation, rev: s.lib.rev, offset, attempt }),
    [s.api, file.id, generation, s.lib.rev, offset, attempt]
  )
  const [result, loaded] = useState<{ request: typeof request; value?: BacklinkPage; error?: string }>()
  const current = result?.request === request ? result : undefined
  useEffect(() => {
    const controller = new AbortController()
    void request.api
      .rpc<BacklinkPage>(
        'boardBacklinks',
        { id: request.id, offset: request.offset, limit: 60 },
        controller.signal
      )
      .then((value) => {
        if (controller.signal.aborted) return
        if (request.offset > 0 && request.offset >= value.total) {
          page(Math.max(0, Math.floor((value.total - 1) / 60) * 60))
          return
        }
        loaded({ request, value })
      })
      .catch((error) => {
        if (!controller.signal.aborted) loaded({ request, error: explain(error) })
      })
    return () => controller.abort()
  }, [request])
  const boards = useMemo(() => new Map(s.lib.boards?.map((b) => [b.id, b])), [s.lib.boards])
  const items = useMemo(() => boardItems(file.scene.nodes, s.lib.items), [file.scene, s.lib.items])
  const anchors = useMemo(
    () => new Map(file.scene.nodes.map((b) => [b.id, blockTitle(b, items, boards)])),
    [file.scene, items, boards]
  )
  const value = current?.value
  return (
    <Modal
      title={tr('Входящие ссылки')}
      close={close}
      width="board-backlinks sm:max-w-lg"
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <p className="muted">
        {tr('Откуда ссылаются на эту доску. Выбери ссылку, чтобы открыть исходный блок.')}
      </p>
      {!current ? (
        <p role="status" aria-busy="true" aria-label={tr('Входящие ссылки')} className="backlinks-loading">
          <LoaderCircle className="animate-spin" />
        </p>
      ) : current.error ? (
        <div className="backlinks-error">
          <p role="alert">{current.error}</p>
          <Button variant="outline" onClick={() => retry(attempt + 1)}>
            {tr('Повторить')}
          </Button>
        </div>
      ) : (
        value && (
          <>
            <p role="status" className="muted">
              {tr('Входящие ссылки')} · {value.total}
            </p>
            {!value.links.length ? (
              <p className="backlinks-empty">{tr('На эту доску пока нет ссылок.')}</p>
            ) : (
              <ul className="backlinks-list">
                {value.links.map((link) => {
                  const source = boards.get(link.board)
                  if (!source) return null
                  const target = link.target
                    ? anchors.get(link.target) || tr('Блок недоступен')
                    : tr('Вся доска')
                  return (
                    <li key={link.board + '.' + link.node}>
                      <button type="button" onClick={() => open({ board: link.board, node: link.node })}>
                        <span className="backlink-source">
                          <strong>
                            <Link2 />
                            {source.name} <small>#{source.id}</small>
                          </strong>
                          <span>
                            {link.text.trim() || tr('Ссылка на доску')} · {link.node}
                          </span>
                        </span>
                        <ArrowRight className="backlink-arrow" aria-label={tr('Направление ссылки')} />
                        <span className="backlink-target">
                          <strong>{file.name}</strong>
                          <span>
                            {target}
                            {link.target ? ' · ' + link.target : ''}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            {(offset > 0 || value.next !== undefined) && (
              <div className="backlinks-paging">
                <Button variant="outline" disabled={!offset} onClick={() => page(Math.max(0, offset - 60))}>
                  <ArrowLeft />
                  {tr('Назад')}
                </Button>
                {value.next !== undefined && (
                  <Button variant="outline" onClick={() => page(value.next!)}>
                    {tr('Показать ещё')}
                    <ArrowRight />
                  </Button>
                )}
              </div>
            )}
          </>
        )
      )}
    </Modal>
  )
}
