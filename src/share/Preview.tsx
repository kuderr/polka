import { useMemo, useState, type ReactNode } from 'react'
import {
  CheckCircle2,
  FileText,
  Link2,
  Package,
  Paperclip,
  Presentation,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { Api } from '../api'
import { tr, language, type Message } from '../i18n'
import { size } from '../model'
import { RemoteImage } from '../ui'
import { anchorSketch } from '../board/anchorPreview'
import type { ImportResult, Preview, SharedBoard, SharedCard } from './api'

function Rows<T>({ rows, render }: { rows: T[]; render: (row: T) => ReactNode }) {
  const [limit, set] = useState(30)
  return (
    <>
      {rows.slice(0, limit).map(render)}
      {limit < rows.length && (
        <Button
          type="button"
          className="self-start"
          size="sm"
          variant="outline"
          onClick={() => set(limit + 30)}
        >
          {tr('Показать ещё')} · {rows.length - limit}
        </Button>
      )}
    </>
  )
}

function counts(cards: number, boards: number, files = 0, matches = 0) {
  const rules = new Intl.PluralRules(language())
  function count(n: number, one: Message, few: Message, many: Message) {
    const form = rules.select(n)
    return tr(form === 'one' ? one : form === 'few' ? few : many, { count: n })
  }
  return [
    cards && count(cards, '{count} карточка', '{count} карточки', '{count} карточек'),
    boards && count(boards, '{count} доска', '{count} доски', '{count} досок'),
    files && count(files, '{count} файл', '{count} файла', '{count} файлов'),
    matches && count(matches, '{count} совпадение', '{count} совпадения', '{count} совпадений'),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function Header({
  name,
  bytes,
  data,
  icon: Icon = Package,
}: {
  name: string
  bytes?: number
  data?: Preview | ImportResult
  icon?: LucideIcon
}) {
  const summary =
    data &&
    ('ids' in data
      ? counts(data.ids.length, data.boards.length)
      : counts(data.cards.length, data.boards.length, data.files.length, data.matches.length))
  return (
    <div className="pack-header" role="status">
      <Icon />
      <div>
        <strong>
          <bdi>{name}</bdi>
        </strong>
        <p>
          {summary}
          {summary && bytes !== undefined && ' · '}
          {bytes !== undefined && (
            <span title={bytes.toLocaleString(language()) + ' ' + tr('Б')}>{size(bytes)}</span>
          )}
        </p>
      </div>
    </div>
  )
}

function BoardPreview({
  board,
  cards,
  boards,
}: {
  board: SharedBoard
  cards: Map<number, string>
  boards: Map<number, SharedBoard>
}) {
  const scene = board.scene
  const sketch = useMemo(
    () =>
      anchorSketch(
        scene,
        scene.nodes.map((block) => ({ block, name: '', terms: '' }))
      ),
    [scene]
  )
  const labels = useMemo(() => scene.edges.filter((edge) => edge.text), [scene])
  return (
    <article className="pack-entry">
      <strong>
        <Presentation /> <bdi>{board.name}</bdi>
      </strong>
      <small className="whitespace-pre-wrap">
        {tr('Блоки · {nodes}   Связи · {edges}', { nodes: scene.nodes.length, edges: scene.edges.length })}
      </small>
      {sketch && scene.nodes.length > 1 && (
        <svg className="pack-sketch" aria-hidden="true" focusable="false" viewBox={sketch.viewBox}>
          <path
            d={sketch.wires}
            stroke="var(--muted-foreground)"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={sketch.boxes}
            fill="color-mix(in srgb, var(--bright) 12%, var(--background))"
            stroke="var(--bright)"
            strokeOpacity=".65"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      <Rows
        rows={scene.nodes}
        render={(node) => {
          const name = node.link && boards.get(node.link.board)?.name
          const title = node.kind === 'card' && node.item ? cards.get(node.item) : undefined
          if (!name && !node.text && !title) return null
          return (
            <div className="pack-line" key={node.id}>
              {node.done && <CheckCircle2 aria-label={tr('Изучено')} />}
              <div>
                {name && (
                  <p>
                    ↗ <bdi>{name}</bdi>
                  </p>
                )}
                {title && <bdi>{title}</bdi>}
                {node.text && (
                  <p dir="auto" className="pack-text">
                    {node.text}
                  </p>
                )}
              </div>
            </div>
          )
        }}
      />
      <Rows
        rows={labels}
        render={(edge) => (
          <div className="pack-line" key={edge.id}>
            <Link2 />
            <span dir="auto" className="pack-text">
              {edge.text}
            </span>
          </div>
        )}
      />
    </article>
  )
}

export type Reuse = { ids: Set<number>; change: (ids: Set<number>) => void; disabled: boolean }

export function Contents({ data, api, reuse }: { data: Preview; api?: Api; reuse?: Reuse }) {
  const match = useMemo(() => new Map(data.matches.map((m) => [m.id, m])), [data])
  const cards = useMemo(
    () =>
      new Map(
        data.cards.map((card) => [
          card.id,
          reuse?.ids.has(card.id) ? (match.get(card.id)?.title ?? card.title) : card.title,
        ])
      ),
    [data, match, reuse?.ids]
  )
  const boards = useMemo(() => new Map(data.boards.map((board) => [board.id, board])), [data])
  const files = useMemo(() => new Map(data.files.map((file) => [file.hash, file.size])), [data])
  const original = data.markdown === undefined
  // Put decisions before potentially long notes and board labels. The
  // export preview itself keeps the order of the selection unchanged.
  const groups = useMemo(
    () => ({
      matching: data.cards.filter((card) => match.has(card.id)),
      remaining: data.cards.filter((card) => !match.has(card.id) && (original || card.attachment)),
    }),
    [data, match, original]
  )
  function renderCard(card: SharedCard) {
    const existing = match.get(card.id)
    const file = card.attachment && size(files.get(card.attachment) ?? card.size)
    const sameName = original && file && (!card.filename || card.filename === card.title)
    const useExisting = reuse?.ids.has(card.id)
    const copy = existing && !useExisting && card.kind === 'link' && existing.copyBody != null
    return (
      <article className="pack-entry" key={card.id}>
        {original && (
          <>
            <strong>
              {api && card.cover ? (
                <RemoteImage api={api} hash={card.cover} alt={tr('Обложка')} adaptive />
              ) : card.url ? (
                <Link2 />
              ) : sameName ? (
                <Paperclip />
              ) : (
                <FileText />
              )}
              <bdi>{card.title}</bdi>
              {sameName && <small className="ml-auto whitespace-nowrap font-normal">{file}</small>}
            </strong>
            {copy ? (
              <p dir="auto" className="pack-text">
                {existing.copyBody}
              </p>
            ) : (
              <>
                {card.url && (
                  <p dir="ltr" className="pack-url">
                    {card.url}
                  </p>
                )}
                {card.body && (
                  <p dir="auto" className="pack-text">
                    {card.body}
                  </p>
                )}
              </>
            )}
          </>
        )}
        {file && !sameName && (
          <small>
            <Paperclip />
            <bdi>{card.filename || card.title}</bdi> · {file}
          </small>
        )}
        {original && card.cover && (
          <small>
            {tr('Обложка')}
            {files.has(card.cover) && ' · ' + size(files.get(card.cover)!)}
          </small>
        )}
        {existing && reuse && (
          <div className="pack-match">
            <label>
              <Checkbox
                disabled={reuse.disabled}
                checked={!!useExisting}
                onCheckedChange={(value) => {
                  const ids = new Set(reuse.ids)
                  if (value) ids.add(card.id)
                  else ids.delete(card.id)
                  reuse.change(ids)
                }}
              />
              <span>{tr('Использовать существующую карточку «{title}»', { title: existing.title })}</span>
            </label>
            <small>
              {useExisting
                ? tr('Карточка останется на своём месте со своими заметками. Текст из подборки не добавится.')
                : existing.copyBody === null
                  ? tr('Текст слишком длинный для копии. Выбери существующую карточку.')
                  : copy
                    ? card.body
                      ? tr('Адрес и текст сохранятся отдельной заметкой.')
                      : tr('Адрес сохранится отдельной заметкой.')
                    : tr('В проект добавится независимая копия.')}
            </small>
          </div>
        )}
      </article>
    )
  }
  return (
    <div className="pack-contents">
      <Rows rows={groups.matching} render={renderCard} />
      {data.markdown !== undefined ? (
        <pre className="pack-text" dir="auto">
          {data.markdown}
        </pre>
      ) : (
        <Rows
          rows={data.boards}
          render={(board) => <BoardPreview key={board.id} board={board} cards={cards} boards={boards} />}
        />
      )}
      <Rows rows={groups.remaining} render={renderCard} />
    </div>
  )
}
