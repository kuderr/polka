// Exercise the bundled reference entry against the real temporary server
// without opening a native window, reserving keys or using the clipboard.
export async function referenceBridge(context, db, initial = { sequence: 1, visible: true }) {
  await context.addInitScript(
    ({ key, base, initial }) => {
      if (location.origin !== base) return
      localStorage.setItem('polka.language', 'ru')
      localStorage.setItem('polka.shortcut', '')
      window.isTauri = true
      const panel = new URLSearchParams(location.search).has('reference')
      const label = panel ? 'reference' : 'main'
      const callbacks = new Map()
      const listeners = new Map()
      let state = initial
      window.calls = []
      window.updateReference = (change) => {
        const request = { sequence: state.sequence + 1, visible: true, pin: state.pin, ...change }
        if (request.sequence > state.sequence) state = request
        const receive = listeners.get('polka-reference')
        receive({ payload: request })
      }
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} }
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label }, currentWebview: { label } },
        transformCallback(f) {
          const id = callbacks.size + 1
          callbacks.set(id, f)
          return id
        },
        invoke: async (name, args) => {
          if (name === 'bootstrap') return { key, base }
          window.calls.push({ name, args })
          if (name === 'plugin:event|listen') {
            listeners.set(args.event, callbacks.get(args.handler))
            return args.handler
          }
          if (name === 'plugin:window|set_theme') return
          if (panel) {
            if (name === 'reference_state') return state
            if (name === 'reference_present' || name === 'reference_opacity') return
            if (name === 'reference_select') {
              if (state.visible && state.sequence === args.sequence) state.pin = args.pin
              return
            }
            if (name === 'reference_hide')
              return window.updateReference({ visible: false, pin: args.reset ? null : state.pin })
          } else {
            if (name === 'reference_shortcut') return 'available'
            if (
              [
                'reference',
                'plugin:global-shortcut|unregister_all',
                'plugin:global-shortcut|register',
                'set_language',
              ].includes(name)
            )
              return
          }
          throw Error('Unexpected native call ' + name)
        },
      }
    },
    { key: db.key, base: db.base, initial }
  )
}
