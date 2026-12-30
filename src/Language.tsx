import { useSyncExternalStore } from 'react'
import { Globe2 } from 'lucide-react'
import { toast } from 'sonner'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { watchLanguage, preference, languages, chooseLanguage, tr, type Preference } from './i18n.ts'

export function LanguageSelect() {
  const current = useSyncExternalStore(watchLanguage, preference)
  return (
    <div className="pref language-pref">
      <span>
        <Globe2 aria-hidden />
        {tr('Язык')}
      </span>
      <Select
        value={current}
        onValueChange={async (value) => {
          try {
            await chooseLanguage(value as Preference)
          } catch {
            toast.error(tr('Не удалось загрузить язык. Попробуй ещё раз.'))
          }
        }}
      >
        <SelectTrigger aria-label={tr('Язык')} data-value={current}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="auto">{tr('Как в системе')}</SelectItem>
          {Object.entries(languages).map(([id, name]) => (
            <SelectItem key={id} value={id}>
              <span lang={id}>{name}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
