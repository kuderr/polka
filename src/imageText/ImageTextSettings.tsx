import { Switch } from '@/components/ui/switch'
import { tr } from '../i18n'
import { imageLimit } from './regions'
import type { useImageText } from './useImageText'

export function ImageTextSettings({ index }: { index: NonNullable<ReturnType<typeof useImageText>> }) {
  return (
    <section>
      <label className="pref">
        {tr('Искать текст на снимках')}
        <Switch checked={index.enabled} onCheckedChange={index.toggle} />
      </label>
      <p className="muted">
        {tr(
          'Polka проверит последние {count} карточек с изображениями или загруженными обложками. На этом Mac распознаём русский и английский текст в PNG и JPEG, другие форматы пропускаем. Выключи поиск или выйди из Polka, чтобы очистить индекс.',
          { count: imageLimit }
        )}
      </p>
      {index.enabled && (
        <p className="muted tabular-nums">
          {tr('Обработано {count} из {total}', { count: index.scans?.size ?? 0, total: index.total })}
          {!!index.skipped && ' · ' + tr('Пропущено {count}', { count: index.skipped })}
        </p>
      )}
    </section>
  )
}
