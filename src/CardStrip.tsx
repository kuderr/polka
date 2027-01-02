import { ChevronLeft, ChevronRight, Square, SquareCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Api } from './api'
import { tr } from './i18n'
import { source, type Item } from './model'
import { Hint, IconButton, Preview } from './ui'
import './cardStrip.css'

export function CardStrip({
  items,
  index,
  api,
  onGo,
  selected = false,
  onSelect,
}: {
  items: readonly Item[]
  index: number
  api: Api
  onGo: (index: number) => void
  selected?: boolean
  onSelect?: () => void
}) {
  if (!items[index]) return null
  const total = items.length
  const start = Math.max(0, Math.min(index - 2, total - 6))
  const narrow = Math.max(0, Math.min(index - 1, total - 3))
  return (
    <footer className="card-strip">
      <span className="card-strip-count" role="status" data-many={total >= 100}>
        <span className="sr-only">{tr('{index} из {total}', { index: index + 1, total })}</span>
        <span aria-hidden="true">
          {index + 1}
          <span> / </span>
          {total}
        </span>
      </span>
      <div className="card-strip-nav" role="group" aria-label={tr('Материалы')}>
        <IconButton
          className="card-strip-prev"
          label={tr('Предыдущий материал') + ' · ←'}
          disabled={!index}
          onClick={() => onGo(index - 1)}
        >
          <ChevronLeft />
        </IconButton>
        {items.slice(start, start + 6).map((item, offset) => {
          const position = start + offset
          const title = item.title || item.filename || source(item)
          return (
            <Hint key={item.id} label={title}>
              <button
                type="button"
                className="card-strip-thumb"
                data-card-id={item.id}
                data-near={position >= narrow && position < narrow + 3}
                aria-label={title}
                aria-current={position === index || undefined}
                onClick={() => onGo(position)}
              >
                <Preview api={api} it={item} small adaptive />
              </button>
            </Hint>
          )
        })}
        <IconButton
          className="card-strip-next"
          label={tr('Следующий материал') + ' · →'}
          disabled={index === total - 1}
          onClick={() => onGo(index + 1)}
        >
          <ChevronRight />
        </IconButton>
      </div>
      {onSelect && (
        <Hint label={(selected ? tr('Снять выделение') : tr('Выбрать карточку')) + ' · ' + tr('Пробел')}>
          <Button
            type="button"
            variant="ghost"
            className="card-strip-pick"
            aria-label={tr('Выбрать карточку')}
            aria-pressed={selected}
            aria-keyshortcuts="Space"
            onClick={onSelect}
          >
            {selected ? <SquareCheck /> : <Square />}
            <span>{selected ? tr('Выбрано') : tr('Выбрать')}</span>
          </Button>
        </Hint>
      )}
    </footer>
  )
}
