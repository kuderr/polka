import { useState, useSyncExternalStore } from 'react'
import { Globe2 } from 'lucide-react'
import { toast } from 'sonner'
import { watchLanguage, preference, languages, chooseLanguage, tr, type Preference } from './i18n.ts'

export function LanguageSelect() {
  const current = useSyncExternalStore(watchLanguage, preference)
  const [busy, wait] = useState(false)
  return (
    <label className="pref language-pref">
      <span>
        <Globe2 aria-hidden />
        {tr('Язык')}
      </span>
      <select
        aria-label={tr('Язык')}
        value={current}
        disabled={busy}
        onChange={async (e) => {
          wait(true)
          try {
            await chooseLanguage(e.target.value as Preference)
          } catch {
            toast.error(tr('Не удалось загрузить язык. Попробуй ещё раз.'))
          } finally {
            wait(false)
          }
        }}
      >
        <option value="auto">{tr('Как в системе')}</option>
        {Object.entries(languages).map(([id, name]) => (
          <option key={id} lang={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
