import type { Api } from './api'

export type Startup = ReturnType<typeof prefetch>

// One page load owns one connection and one snapshot. Neither can be reused
// on a retry or by a client created for another library generation.
export function prefetch(open: () => Promise<Api>) {
  let snapshot: { api: Api; base: string; key: string; data: ReturnType<Api['state']> } | undefined
  let pending: Promise<Api> | undefined = open().then((api) => {
    const { base, key } = api.conn
    if (key) {
      const data = api.state()
      snapshot = { api, base, key, data }
      // Either request can fail before React mounts. Keep the original
      // rejection for the normal sign-in and refresh error handlers.
      void data.catch(() => {})
    }
    return api
  })
  void pending.catch(() => {})
  return {
    connect() {
      const first = pending
      pending = undefined
      return first ?? open()
    },
    takeState(api: Api) {
      const first = snapshot
      snapshot = undefined
      if (first?.api === api && first.base === api.conn.base && first.key === api.conn.key) return first.data
    },
  }
}
