import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { language, tr } from '../i18n'
import type { Snapshot } from './api'

export const when = (ms: number, precise = false) =>
  new Date(ms).toLocaleString(language(), { dateStyle: 'medium', timeStyle: precise ? 'medium' : 'short' })

// The picker grants the parent. Polka manages only its own subfolder.
export function backupFolder(parent: string) {
  const slash = parent.includes('/') ? '/' : '\\'
  return parent + (parent.endsWith(slash) ? '' : slash) + 'Polka Backups'
}

export const days = (count: number) =>
  count.toLocaleString(language(), { style: 'unit', unit: 'day', unitDisplay: 'long' })

export function bytes(value: number) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte', 'petabyte']
  const level = Math.min(units.length - 1, Math.floor(Math.log10(Math.max(value, 1)) / 3))
  return (value / 1000 ** level).toLocaleString(language(), {
    style: 'unit',
    unit: units[level],
    maximumFractionDigits: 1,
  })
}

export function counts({ items, boards }: Pick<Snapshot, 'items' | 'boards'>) {
  return tr('Материалы · {items}   Доски · {boards}', { items, boards })
}

export function problem(error: unknown) {
  switch (String(error)) {
    case 'busy':
      return tr('Идёт другая операция. Повтори через несколько секунд.')
    case 'offline':
      return tr('Папка недоступна. Проверь диск или подключение облака.')
    case 'full':
      return tr('На диске мало места. Освободи место или выбери другой диск.')
    case 'invalid_folder':
      return tr('Выбери папку вне библиотеки и папки синхронизации.')
    case 'unsupported':
      return tr('Обнови Polka, чтобы прочитать эту папку. Данные на компьютере остались без изменений.')
    case 'stale':
      return tr('Данные изменились. Открой окно заново.')
    case 'sync_active':
      return tr('Для восстановления отключи папку синхронизации в настройках библиотеки.')
    case 'unavailable':
      return tr('Для замены всей библиотеки сначала настрой папку для защитной копии.')
    case 'too_large':
      return tr('Текст со ссылкой слишком большой для отдельной заметки.')
    case 'references':
      return tr('Не удалось перенести связи. Попробуй восстановить всю библиотеку.')
    case 'damaged':
    case 'invalid':
      return tr('Проверка копии не пройдена. Выбери другую копию.')
    default:
      return tr('Проверь доступ к папке и свободное место на диске.')
  }
}

export function Choice({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: string
  options: Record<string, string>
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <Select disabled={disabled} value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} data-value={value}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(options).map(([id, name]) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
