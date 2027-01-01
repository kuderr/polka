import { useEffect, useReducer, useState } from 'react'
import { explain, type Api } from './api'
import { tr } from './i18n'
import type { Item } from './model'

type Load = { api: Api; row: Item; item?: Item; error?: string }

// A shelf excerpt must never become initial editor state, a recovery base or
// a downloadable file. Short notes can render immediately without a request.
export function useFullItem(api: Api, row?: Item) {
  const [load, set] = useState<Load>()
  const [attempt, retry] = useReducer((n: number) => n + 1, 0)
  const partial = row?.bodyPartial ? row : undefined
  useEffect(() => {
    set(undefined)
    if (!partial) return
    const request = new AbortController()
    const { signal } = request
    void api.fullItem(partial, signal).then(
      (item) => {
        if (!signal.aborted) set({ api, row: partial, item })
      },
      (err) => {
        if (!signal.aborted) set({ api, row: partial, error: explain(err) || tr('Материал недоступен') })
      }
    )
    return () => request.abort()
  }, [api, partial, attempt])
  // Hide the previous revision synchronously, including while its effect is
  // being cleaned up or the library switches to another connection.
  const result = load && load.api === api && load.row === partial ? load : undefined
  return { item: partial ? result?.item : row, error: result?.error, retry }
}
