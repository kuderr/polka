import { useMemo, useState } from 'react'
import { ArrowUpRight, Circle, CircleCheck, Copy, CornerUpLeft, LocateFixed, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { tr } from '../../i18n'
import { alias } from '../../model'
import { RemoteImage } from '../../ui'
import type { Store } from '../../useLibrary'
import { anchorAt, anchorImages, anchorSketch } from '../anchorPreview'
import { moved, type Comparison, type HistoryAction, type Snapshot } from '../history'
import { boardItems } from '../images'
import { blockTitle } from '../links'
import { paintVariable, ports, sides, type Block, type Scene } from '../scene'
import { useHistoryRead } from './queries'

type Entry = { block: Block; name: string; terms: string }
type Text = { title: string; body: string }
type Props = {
  s: Store
  initial?: string
  comparison: Comparison
  point: Snapshot
  stamp: { id: number; version: number; to_version: number }
  apply: (mode: HistoryAction, node?: string) => void
  show: (node: string) => void
}

function Sketch({
  s,
  scene,
  entries,
  active,
  point,
  choose,
}: {
  s: Store
  scene: Scene
  entries: Entry[]
  active: Block
  point: Snapshot
  choose: (id: string) => void
}) {
  const items = useMemo(() => {
    const visible = boardItems(scene.nodes, s.lib.items)
    for (const id of point.trashed) visible.delete(id)
    return visible
  }, [scene, s.lib.items, point])
  const sketch = useMemo(() => anchorSketch(scene, entries), [scene, entries])
  const images = useMemo(() => anchorImages(entries, items, active.id), [entries, items, active.id])
  const covered = new Set(images.map((entry) => entry.block.id))
  const captions = entries
    .filter(({ block: n }) => !covered.has(n.id))
    .sort((a, b) => Number(b.block.id === active.id) - Number(a.block.id === active.id))
    .slice(0, 40)
  const links = useMemo(() => {
    const byId = new Map(scene.nodes.map((n) => [n.id, n]))
    const skipped = new Set(point.placements?.[active.id]?.skipped)
    return scene.edges
      .filter((e) => e.from === active.id || e.to === active.id)
      .map((w) => {
        const a = byId.get(w.from)!
        const b = byId.get(w.to)!
        const [from, to] = sides(a, b)
        const x = ports(a, w.start || from)
        const y = ports(b, w.end || to)
        return { w, missing: skipped.has(w.id), path: 'M' + x.x + ' ' + x.y + 'L' + y.x + ' ' + y.y }
      })
  }, [scene, active, point])
  if (!sketch) return null
  return (
    <svg
      className="history-sketch"
      aria-hidden="true"
      viewBox={sketch.viewBox}
      onClick={(event) => {
        const matrix = event.currentTarget.getScreenCTM()
        if (!matrix) return
        const hit = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
        const entry = anchorAt(entries, hit.x, hit.y)
        if (entry) choose(entry.block.id)
      }}
    >
      <path d={sketch.wires} fill="none" stroke="var(--board-wire)" vectorEffect="non-scaling-stroke" />
      {links.map(({ w, path, missing }) => (
        <path
          key={w.id}
          d={path}
          fill="none"
          stroke={missing ? 'var(--destructive)' : 'var(--action)'}
          strokeWidth="2.5"
          strokeDasharray={missing || w.dashed ? '5 4' : undefined}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <path
        d={sketch.boxes}
        fill="var(--board-card)"
        stroke="var(--board-wire)"
        opacity=".72"
        vectorEffect="non-scaling-stroke"
      />
      {captions.map(({ block: n, name }) => (
        <g key={n.id}>
          {n.kind === 'ink' ? (
            <polyline
              transform={'translate(' + n.x + ' ' + n.y + ')'}
              points={n.points?.map(([x, y]) => x + ',' + y).join(' ')}
              fill="none"
              stroke={'var(' + paintVariable(n.kind, n.tone) + ')'}
              strokeWidth={n.weight || 3}
            />
          ) : (
            <>
              <rect
                x={n.x}
                y={n.y}
                width={n.w}
                height={n.h}
                rx={6}
                fill={n.kind === 'note' ? 'var(' + paintVariable(n.kind, n.tone) + ')' : 'var(--board-card)'}
              />
              <text
                x={n.x + n.w / 2}
                y={n.y + n.h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={Math.min(18, n.w / 10, n.h / 3)}
                fill={n.kind === 'note' && n.tone !== 'paper' && n.tone ? '#242621' : 'var(--foreground)'}
              >
                {Array.from(name.slice(0, 36)).slice(0, 13).join('')}
                {name.length > 13 ? '…' : ''}
              </text>
            </>
          )}
        </g>
      ))}
      {images.map(({ block, hash }) => (
        <foreignObject key={block.id + '.' + hash} x={block.x} y={block.y} width={block.w} height={block.h}>
          <div className="anchor-image">
            <RemoteImage hash={hash} api={s.api} large />
          </div>
        </foreignObject>
      ))}
      <rect
        x={active.x - 6}
        y={active.y - 6}
        width={active.w + 12}
        height={active.h + 12}
        rx={9}
        fill="none"
        stroke="var(--action)"
        strokeWidth="3"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function Completion({ label, done }: { label: string; done?: boolean }) {
  return (
    <div>
      <small>{label}</small>
      <span className="history-mark">
        {done ? <CircleCheck className="is-done" /> : <Circle />}
        {done ? tr('Готово') : tr('Без отметки')}
      </span>
    </div>
  )
}

function TextDiff({
  result,
  node,
  apply,
}: Pick<Props, 'apply'> & {
  result: ReturnType<typeof useHistoryRead<{ before: Text; now: Text }>>
  node: string
}) {
  if (!result.data)
    return result.error ? (
      <button type="button" onClick={result.retry}>
        {result.error} · {tr('Повторить')}
      </button>
    ) : (
      <p role="status">{tr('Загрузка…')}</p>
    )
  return (
    <div className="history-text">
      {(
        [
          ['before', tr('В этой версии')],
          ['now', tr('Сейчас')],
        ] as const
      ).map(([key, label]) => (
        <div key={key}>
          <small>{label}</small>
          <div tabIndex={0}>
            <strong>{result.data![key].title}</strong>
            <p>{result.data![key].body}</p>
          </div>
        </div>
      ))}
      <Button variant="outline" type="button" onClick={() => apply('text', node)}>
        <Copy />
        {tr('Сохранить прежний текст отдельной карточкой')}
      </Button>
    </div>
  )
}

export default function HistoryScene({ s, comparison, point, stamp, apply, show, initial }: Props) {
  const { scene, removed, changed, text } = comparison
  const [choice, choose] = useState(initial ?? '')
  const [term, filter] = useState('')
  const [limit, more] = useState(60)
  const entries = useMemo(() => {
    const items = boardItems(scene.nodes, s.lib.items)
    const boards = new Map(s.lib.boards?.map((b) => [b.id, b]))
    const hidden = new Set(point.trashed)
    return scene.nodes.map((block): Entry => {
      const name =
        block.item && hidden.has(block.item)
          ? tr('В корзине')
          : blockTitle(block, items, boards) || tr('Материал недоступен')
      return { block, name, terms: alias(name + ' ' + block.id) }
    })
  }, [s.lib.items, s.lib.boards, scene, point])
  const priority = (n: Block) => (removed.has(n.id) ? 0 : text.has(n.item!) ? 1 : changed.has(n.id) ? 2 : 3)
  const list = useMemo(
    () => [...entries].sort((a, b) => priority(a.block) - priority(b.block)),
    [entries, comparison]
  )
  const query = alias(term.trim())
  const matches = query ? list.filter((entry) => entry.terms.includes(query)) : list
  const selected = matches.find((entry) => entry.block.id === choice) ?? matches[0]
  const n = selected?.block
  const status = n && point.placements?.[n.id]
  function currentBlock(block: Block) {
    if (!point.scene) return block
    const id = point.placements?.[block.id]?.live
    return id ? comparison.live.get(id) : undefined
  }
  const current = n && currentBlock(n)
  const trashed = n && point.trashed.includes(n.item!)
  const wasEdited = n && text.has(n.item!)
  const diff = useHistoryRead<{ before: Text; now: Text }>(
    s,
    'boardCardText',
    n && wasEdited ? { ...stamp, node: n.id, history_token: point.token } : undefined
  )
  const skipped = new Set(status?.skipped)
  const wires = n && scene.edges.filter((w) => w.from === n.id || w.to === n.id)
  const available = (wires?.length ?? 0) - skipped.size
  const byId = useMemo(() => new Map(entries.map(({ block, name }) => [block.id, name])), [entries])
  function label(block: Block, detail = false) {
    if (removed.has(block.id)) return tr('Убран с доски')
    if (text.has(block.item!)) return tr('Текст изменился')
    if (!changed.has(block.id)) return ''
    const live = currentBlock(block)
    if (live) {
      if ((block.text || '') !== (live.text || '')) return tr('Текст изменился')
      if (block.x !== live.x || block.y !== live.y) return tr('Блок перемещён')
      if (block.w !== live.w || block.h !== live.h) return tr('Размер изменился')
      if (!!block.done !== !!live.done) return detail ? '' : tr('Отметка изменилась')
    }
    return tr('Изменено')
  }
  const markChanged = !trashed && n?.kind === 'card' && current && !!n.done !== !!current.done
  const detail = n && label(n, true)
  if (!entries.length) return <p className="history-empty">{tr('На доске пока ничего нет')}</p>
  return (
    <div className="history-scene">
      {n && (
        <Sketch
          s={s}
          scene={scene}
          entries={entries}
          active={n}
          point={point}
          choose={(id) => {
            filter('')
            choose(id)
          }}
        />
      )}
      <div className="history-body">
        <div className="history-picker">
          <Input
            type="search"
            value={term}
            placeholder={tr('Найти блок')}
            aria-label={tr('Найти блок')}
            onChange={(e) => {
              filter(e.target.value)
              more(60)
            }}
          />
          <div role="group" aria-label={tr('Найти блок')} className="history-choices">
            {matches.slice(0, limit).map(({ block, name }) => (
              <button
                type="button"
                key={block.id}
                aria-pressed={n?.id === block.id}
                title={name}
                onClick={() => choose(block.id)}
              >
                <span>{name}</span>
                {label(block) && <small>{label(block)}</small>}
              </button>
            ))}
            {matches.length > limit && (
              <Button type="button" variant="ghost" onClick={() => more(limit + 60)}>
                {tr('Показать ещё')}
              </Button>
            )}
            {!matches.length && <p role="status">{tr('Ничего не найдено')}</p>}
          </div>
        </div>
        {selected && n && (
          <section key={n.id} className="history-detail" aria-label={tr('Блок')}>
            <div className="history-block">
              <strong>{selected.name}</strong>
              {detail && <small>{detail}</small>}
              {markChanged && (
                <div className="history-text">
                  <Completion label={tr('В этой версии')} done={n.done} />
                  <Completion label={tr('Сейчас')} done={current.done} />
                </div>
              )}
              {!!n.item && point.limited.includes(n.item) && (
                <p>{tr('В этой версии сохранилась только ссылка на карточку.')}</p>
              )}
              {wasEdited && <TextDiff key={n.id} result={diff} node={n.id} apply={apply} />}
              {current && n.kind !== 'card' && (current.text || '') !== (n.text || '') && (
                <div className="history-text">
                  <div>
                    <small>{tr('В этой версии')}</small>
                    <div tabIndex={0}>{n.text}</div>
                  </div>
                  <div>
                    <small>{tr('Сейчас')}</small>
                    <div tabIndex={0}>{current.text}</div>
                  </div>
                </div>
              )}
              {!current && !trashed && !status?.collision && (
                <>
                  {available > 0 && <p>{tr('Вернутся связи с соседями · {count}', { count: available })}</p>}
                  {!!skipped.size && (
                    <p className="text-destructive">
                      {tr('Недоступные связи · {names}', {
                        names:
                          wires
                            ?.filter((w) => skipped.has(w.id))
                            .map((w) => {
                              const name = w.text || byId.get(w.from === n.id ? w.to : w.from) || tr('Блок')
                              return name.length > 96 ? name.slice(0, 95) + '…' : name
                            })
                            .join(', ') || '',
                      })}
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="history-commands">
              {trashed ? (
                <Button type="button" onClick={() => apply('revive', n.id)}>
                  <RotateCcw />
                  {tr('Восстановить из корзины')}
                </Button>
              ) : status?.collision ? (
                <p>{tr('Этот блок нельзя вернуть отдельно. Можно создать вариант.')}</p>
              ) : current ? (
                <>
                  <Button type="button" variant="outline" onClick={() => show(current.id)}>
                    <ArrowUpRight />
                    {tr('Показать на доске')}
                  </Button>
                  {moved(n, current) && (
                    <Button type="button" variant="outline" onClick={() => apply('position', n.id)}>
                      <LocateFixed />
                      {tr('Вернуть прежнюю позицию')}
                    </Button>
                  )}
                  {!point.scene && !!n.item && (
                    <Button type="button" variant="outline" onClick={() => apply('detach', n.id)}>
                      <Copy />
                      {tr('Сделать независимой')}
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    disabled={wasEdited && !diff.data}
                    onClick={() => apply('block', n.id)}
                  >
                    <CornerUpLeft />
                    {tr('Вернуть на доску')}
                  </Button>
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
