import { connect, native, referenceMode } from './api'
import { startLanguage } from './i18n.ts'
import { prefetch } from './prefetch'

// Language detection checks for an existing key. Let it run before a one-time
// link can store the first key. Load the interface alongside the web request.
const startup = startLanguage()
  .catch(() => {})
  .then(() => (native ? undefined : prefetch(connect)))

if (referenceMode) {
  void Promise.all([startup, import('./reference/Reference')]).then(([, ui]) => ui.mount())
} else {
  void Promise.all([startup, import('./main')]).then(([initial, ui]) => ui.mount(initial))
}
