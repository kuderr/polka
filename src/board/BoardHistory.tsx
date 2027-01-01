import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Clock3, GitBranch, History, LoaderCircle, RotateCcw, Tag } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { explain } from '../api'
import { language, tr } from '../i18n'
import { Modal } from '../ui'
import type { Store } from '../useLibrary'
import type { Shelf } from '../useShelf'
import { uniqueName, type BoardDocument } from './document'
import {
  compareBoard,
  description,
  groups,
  type HistoryAction,
  type HistoryPoint,
  type Snapshot,
} from './history'
import HistoryScene from './history/HistoryScene'
import { useHistoryRead } from './history/queries'
import type { BoardLink } from './scene'
import './history/history.css'

type Props = {
  s: Store
  doc: BoardDocument
  shelf: Shelf
  close: () => void
  open: (target: BoardLink) => void
  active: () => boolean
  origin?: Element | null
  detach?: string
  onCloseAutoFocus: (e: Event) => void
}

type Prompt = { mode: 'name' | 'variant' | 'restore' | 'detach'; node?: string; token: string }

function date(point: HistoryPoint) {
  const d = new Date(point.saved)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(language(), { dateStyle: 'medium', timeStyle: 'medium' })
}

function Timeline({
  points,
  selected,
  choose,
}: {
  points: HistoryPoint[]
  selected: number
  choose: (version: number) => void
}) {
  const [open, expand] = useState(new Set<number>())
  // The timeline remounts after a confirmation. Return to the chosen
  // point, including an intermediate save from a collapsed group.
  const active = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    active.current?.focus({ preventScroll: true })
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])
  function row(point: HistoryPoint) {
    return (
      <button
        key={point.version}
        ref={selected === point.version ? active : undefined}
        type="button"
        className="history-point"
        aria-pressed={selected === point.version}
        onClick={() => choose(point.version)}
      >
        {point.label ? <Tag /> : <Clock3 />}
        <span>
          <strong>{description(point)}</strong>
          <small>{date(point)}</small>
        </span>
      </button>
    )
  }
  return (
    <div className="history-points" role="group" aria-label={tr('История доски')}>
      <button
        ref={selected ? undefined : active}
        type="button"
        className="history-point"
        aria-pressed={!selected}
        onClick={() => choose(0)}
      >
        <History />
        <strong>{tr('Сейчас')}</strong>
      </button>
      {groups(points).map(([first, ...rest]) => (
        <div key={first.version}>
          {row(first)}
          {!!rest.length &&
            (open.has(first.version) || rest.some((point) => point.version === selected) ? (
              rest.map(row)
            ) : (
              <button
                type="button"
                className="history-more"
                onClick={() => expand(new Set(open).add(first.version))}
              >
                {tr('Ещё версий · {count}', { count: rest.length })}
              </button>
            ))}
        </div>
      ))}
    </div>
  )
}

export default function BoardHistory({
  s,
  doc,
  shelf,
  close,
  open,
  active,
  origin,
  detach,
  onCloseAutoFocus,
}: Props) {
  const [version, select] = useState(0)
  const [dialog, ask] = useState<Prompt>()
  const [name, rename] = useState('')
  const [reset, clear] = useState(false)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const writing = useRef(false)
  const file = doc.file
  const head = { id: file.id, version: file.version }
  const stamp = { ...head, to_version: version }
  const timeline = useHistoryRead<{ points: HistoryPoint[] }>(s, 'boardTimeline', head)
  const preview = useHistoryRead<Snapshot>(s, 'boardSnapshot', stamp)
  const points = timeline.data?.points ?? []
  const selected = points.find((p) => p.version === version)
  const point = preview.data
  const diff = useMemo(() => point && compareBoard(file, point), [file, point])
  const prompt: Prompt | undefined =
    detach && point
      ? { mode: 'detach', node: detach, token: point.token }
      : dialog?.token === point?.token
        ? dialog
        : undefined
  const problem = error || timeline.error || preview.error

  function choose(id: number) {
    ask(undefined)
    fail('')
    select(id)
  }
  function apply(mode: HistoryAction, node?: string) {
    if (!point || busy) return
    if (mode === 'restore' || mode === 'variant' || mode === 'name' || mode === 'detach') {
      fail('')
      clear(false)
      rename(
        mode === 'name'
          ? (selected?.label ?? '')
          : uniqueName(file.name.slice(0, 70) + ' · ' + tr('Вариант'), shelf.boards)
      )
      ask({ mode, node, token: point.token })
    } else void save(mode, node)
  }
  async function save(mode: HistoryAction, node?: string) {
    if (!point || writing.current || !active() || doc.dirty || doc.file !== file) return
    writing.current = true
    wait(true)
    fail('')
    try {
      const result = await s.api.rpc<{ id: number; version: number }>(
        mode === 'name' ? 'saveBoardPoint' : 'applyBoardPoint',
        { ...stamp, mode, node, name: name.trim(), history_token: point.token }
      )
      if (!active()) return
      if (mode === 'name') {
        doc.acceptCheckpoint(head.version, result.version)
        choose(version || head.version)
        toast.success(tr('Версия сохранена'))
        timeline.retry()
      } else if (mode === 'text') {
        toast.success(tr('Прежний текст сохранён на полке'))
      }
      await s.refresh()
      if (!active()) return
      if (mode !== 'revive' && mode !== 'name' && mode !== 'text') close()
      if (!doc.dirty && (mode === 'variant' || mode === 'template')) {
        const board = s.latest().boards?.find((b) => b.id === result.id)
        if (board) shelf.visit(board)
      }
    } catch (e) {
      if (active()) {
        fail(explain(e))
        await s.refresh()
      }
    } finally {
      writing.current = false
      wait(false)
    }
  }

  // Radix handles Escape before a key event reaches the form. Dismiss
  // only the confirmation first, keeping the selected preview in place.
  function dismiss() {
    if (writing.current) return
    if (prompt && !detach) {
      ask(undefined)
      fail('')
    } else close()
  }
  return (
    <Modal
      title={tr('История доски')}
      width="board-timeline"
      focusOrigin={origin}
      close={dismiss}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <fieldset disabled={busy} className="history-layout" aria-busy={busy || undefined}>
        <div className="history-graph" inert={!!prompt}>
          <div className="history-caption">
            <strong>{file.name}</strong>
            <span>{selected ? selected.label || date(selected) : tr('Сейчас')}</span>
          </div>
          {diff && point ? (
            <>
              <HistoryScene
                key={version}
                initial={detach}
                s={s}
                comparison={diff}
                point={point}
                stamp={stamp}
                apply={apply}
                show={(node) => open({ board: file.id, node })}
              />
              <p className="history-summary" role="status">
                {version
                  ? diff.summary
                  : tr('Блоки · {nodes}   Связи · {edges}', {
                      nodes: file.scene.nodes.length,
                      edges: file.scene.edges.length,
                    })}
              </p>
            </>
          ) : (
            !problem && <LoaderCircle aria-label={tr('Загрузка…')} className="m-auto animate-spin" />
          )}
        </div>
        <aside className="history-side">
          {problem && (
            <div role="alert" className="history-error">
              {problem}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  fail('')
                  timeline.retry()
                  preview.retry()
                }}
              >
                {tr('Повторить')}
              </Button>
            </div>
          )}
          {prompt && point ? (
            <form
              className="history-form"
              onSubmit={(e) => {
                e.preventDefault()
                void save(prompt.mode === 'variant' && reset ? 'template' : prompt.mode, prompt.node)
              }}
            >
              <strong>
                {prompt.mode === 'name'
                  ? tr('Назвать версию')
                  : prompt.mode === 'variant'
                    ? tr('Создать вариант')
                    : prompt.mode === 'restore'
                      ? tr('Вернуть эту версию?')
                      : tr('Сделать независимой')}
              </strong>
              {(prompt.mode === 'variant' || prompt.mode === 'name') && (
                <Input
                  required
                  autoFocus
                  maxLength={96}
                  aria-label={tr('Название')}
                  value={name}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => rename(e.target.value)}
                />
              )}
              {prompt.mode === 'variant' && (
                <>
                  <p>{tr('У варианта своя раскладка и связи. Карточки останутся общими.')}</p>
                  <label>
                    <Checkbox checked={reset} onCheckedChange={(v) => clear(v === true)} />
                    {tr('Начать без отметок готовности')}
                  </label>
                </>
              )}
              {prompt.mode === 'restore' && (
                <p>
                  {tr(
                    'Сохраним текущую версию в истории. Раскладка и отметки на доске вернутся к выбранной версии.'
                  )}
                </p>
              )}
              {prompt.mode === 'detach' && (
                <p>{tr('На доске появится отдельная копия карточки. Ссылка станет заметкой с адресом.')}</p>
              )}
              {(prompt.mode === 'restore' || prompt.mode === 'variant') && (
                <>
                  {!!point.trashed.length && (
                    <p>
                      {tr('Карточки в корзине останутся скрыты · {count}', { count: point.trashed.length })}
                    </p>
                  )}
                  {!!point.changed.length && (
                    <p>{tr('Сохраним текущий текст карточек · {count}', { count: point.changed.length })}</p>
                  )}
                </>
              )}
              <Button
                type="submit"
                disabled={(prompt.mode === 'name' || prompt.mode === 'variant') && !name.trim()}
              >
                {prompt.mode === 'variant'
                  ? tr('Создать вариант')
                  : prompt.mode === 'restore'
                    ? tr('Восстановить доску')
                    : prompt.mode === 'detach'
                      ? tr('Сделать независимой')
                      : tr('Сохранить')}
              </Button>
              <Button
                type="button"
                variant="outline"
                autoFocus={prompt.mode === 'restore' || prompt.mode === 'detach'}
                onClick={dismiss}
              >
                {tr('Отмена')}
              </Button>
            </form>
          ) : (
            <>
              <Timeline points={points} selected={version} choose={choose} />
              <div className="history-actions">
                {!!version && diff?.different && (
                  <Button
                    type="button"
                    variant={diff.removed.size ? 'outline' : 'default'}
                    onClick={() => apply('restore')}
                  >
                    <RotateCcw />
                    {tr('Восстановить доску')}
                  </Button>
                )}
                <Button
                  type="button"
                  variant={version && diff?.different ? 'outline' : 'default'}
                  disabled={!point}
                  onClick={() => apply('variant')}
                >
                  <GitBranch />
                  {tr('Создать вариант')}
                </Button>
                <Button type="button" variant="outline" disabled={!point} onClick={() => apply('name')}>
                  <Tag />
                  {tr('Назвать версию')}
                </Button>
              </div>
            </>
          )}
          <p className="history-limit">
            {tr(
              'Локально · до 20 версий и 32 МБ на доску. История не входит в резервные копии и не синхронизируется.'
            )}
          </p>
        </aside>
      </fieldset>
    </Modal>
  )
}
