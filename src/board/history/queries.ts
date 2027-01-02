import { useEffect, useMemo, useState } from 'react'
import { explain } from '../../api'
import type { Store } from '../../useLibrary'

// Every request belongs to one open editor, API, revision and historical
// version. A late reply cannot reveal text from a now trashed card.
export function useHistoryRead<T>(
  s: Store,
  op: 'boardTimeline' | 'boardSnapshot' | 'boardCardText',
  params: Record<string, unknown> | undefined
) {
  const [attempt, retry] = useState(0)
  const key = JSON.stringify(params)
  const request = useMemo(() => ({ api: s.api, op, params }), [s.api, s.lib.rev, op, key, attempt])
  const [result, receive] = useState<{ request: typeof request; data?: T; error?: string }>()
  useEffect(() => {
    if (!request.params) {
      receive(undefined)
      return
    }
    const controller = new AbortController()
    void request.api.rpc<T>(request.op, request.params, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) receive({ request, data })
      },
      (error) => {
        if (!controller.signal.aborted) receive({ request, error: explain(error) })
      }
    )
    return () => controller.abort()
  }, [request])
  const current = result?.request === request ? result : undefined
  return { ...current, retry: () => retry((x) => x + 1) }
}
