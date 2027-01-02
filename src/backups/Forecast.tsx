import { ChevronDown, LoaderCircle, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from '../i18n'
import type { Days, Schedule, Space } from './api'
import { bytes, days } from './shared'

function span(low: number, high: number) {
  const from = bytes(low),
    to = bytes(high)
  return from === to ? from : from + ' – ' + to
}

export function Forecast({
  space,
  schedule,
  waiting,
  disabled,
  shorten,
}: {
  space: Space
  schedule: Schedule
  waiting: boolean
  disabled: boolean
  shorten: (value: Days) => void
}) {
  const { current, free, low, high, peak, shortfall, suggestedDays } = space
  const manual = schedule.frequency === 'manual'
  const growth = (amount: number) => Math.max(0, amount - current)
  const remaining = free === null ? null : free - growth(high)
  const currentSpace = (
    <p className="muted">
      {tr('Сейчас {size}', { size: bytes(current) })}{' '}
      <span className="backup-remaining">
        {remaining === null
          ? tr('Свободное место неизвестно')
          : remaining < 0 || shortfall > 0
            ? tr('свободно {size}', { size: bytes(free!) })
            : tr('останется не меньше {size}', { size: bytes(remaining) })}
      </span>
    </p>
  )
  return (
    <div className="backup-space" aria-busy={waiting}>
      <details>
        <summary>
          <span>
            {manual
              ? tr('После следующей копии')
              : tr('Копии через {period}', { period: days(schedule.days) })}
          </span>
          <strong>
            ≈ {span(low, high)}{' '}
            {waiting ? <LoaderCircle className="animate-spin" size={15} /> : <ChevronDown size={15} />}
          </strong>
        </summary>
        <dl className="backup-facts">
          <div>
            <dt>{tr('Общие файлы')}</dt>
            <dd>{bytes(space.shared)}</dd>
          </div>
          {space.protected > 0 && (
            <div>
              <dt>{tr('Защищённые копии')}</dt>
              <dd>{bytes(space.protected)}</dd>
            </div>
          )}
          <div>
            <dt>{tr('Прирост')}</dt>
            <dd>{span(growth(low), growth(high))}</dd>
          </div>
          <div>
            <dt>{tr('Для записи до очистки')}</dt>
            <dd>{bytes(peak)}</dd>
          </div>
          <div>
            <dt>{tr('Свободно сейчас')}</dt>
            <dd>{free === null ? '—' : bytes(free)}</dd>
          </div>
        </dl>
        {shortfall > 0 && currentSpace}
        {!manual && (
          <p className="muted">
            {space.approximate
              ? tr('Истории пока мало. Оценка зависит от будущих изменений.')
              : tr('Прогноз учитывает недавние изменения. Общие файлы считаются один раз.')}
          </p>
        )}
      </details>
      <div className="backup-estimate">
        {shortfall > 0 ? (
          <div className="backup-alert" role="alert" aria-hidden={waiting}>
            <TriangleAlert size={16} />
            <div>
              {tr('Может не хватить {size}.', { size: bytes(shortfall) })}{' '}
              {suggestedDays && suggestedDays < schedule.days ? (
                <Button size="sm" variant="link" disabled={disabled} onClick={() => shorten(suggestedDays)}>
                  {tr('Хранить {period}', { period: days(suggestedDays) })}
                </Button>
              ) : (
                tr('Освободи место или выбери другой диск.')
              )}
            </div>
          </div>
        ) : (
          <div role="status" aria-hidden={waiting}>
            {currentSpace}
          </div>
        )}
        {waiting && (
          <p className="muted" role="status">
            {tr('Оцениваю место…')}
          </p>
        )}
      </div>
    </div>
  )
}
