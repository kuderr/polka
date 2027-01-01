import { useMemo } from 'react'
import {
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  Focus,
  ListChecks,
  Maximize2,
  Network,
  Scan,
  Share2,
  X,
} from 'lucide-react'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { tr } from '../i18n.ts'
import { shortcutLabel, withShortcut } from '../shortcuts.ts'
import { Hint, type Action } from '../ui'
import type { BoardView } from './useBoardView'
import type { FocusDepth } from './focus'
import './boardView.css'

function ProgressSource({ view }: { view: BoardView }) {
  const { lib, scene, plan, options, update } = view
  const plans = useMemo(() => {
    const items = new Set(scene.nodes.map((n) => n.item))
    const relevant = new Set<number>()
    for (const step of lib.steps) if (items.has(step.item)) relevant.add(step.plan)
    return lib.plans.filter((p) => p.id === options.plan || relevant.has(p.id))
  }, [scene, lib.steps, lib.plans, options.plan])
  if (!plans.length && !options.plan) return null
  return (
    <>
      <Select value={String(options.plan)} onValueChange={(value) => update({ plan: Number(value) })}>
        <SelectTrigger aria-label={tr('Отметки из списка')} className="w-full">
          <SelectValue placeholder={tr('Выбери список')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="0">{tr('На этой доске')}</SelectItem>
          {plans.map((p) => (
            <SelectItem key={p.id} value={String(p.id)}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!!plan && <p className="muted">{tr('Меняет отметки только в этом списке.')}</p>}
    </>
  )
}

export function ViewOptions({ view }: { view: BoardView }) {
  const { options, update } = view
  const title = tr('Настроить вид доски')
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          className="board-action board-view-trigger"
          aria-label={title}
          title={title}
          data-progress={options.progress || undefined}
        >
          <ListChecks />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={10} className="board-view grid gap-3 p-4" aria-label={title}>
        <label className="flex items-center justify-between gap-5 text-sm font-medium cursor-pointer">
          {tr('Показывать прогресс')}
          <Switch checked={options.progress} onCheckedChange={(progress) => update({ progress })} />
        </label>
        {options.progress && <ProgressSource view={view} />}
      </PopoverContent>
    </Popover>
  )
}

export function viewActions(view: BoardView, ids: Set<string>): Action[] {
  const progress = view.completion(ids)
  const actions: Action[] = []
  if (progress)
    actions.push({
      name: progress.done ? tr('Снять отметку') : tr('Готово'),
      icon: progress.done ? <Circle /> : <CheckCircle2 />,
      shortcut: shortcutLabel('markDone'),
      on: progress.toggle,
    })
  actions.push({
    name: tr('Фокус'),
    icon: <Focus />,
    // Inside focus this button can refocus on a different selection. The key exits.
    shortcut: view.focused ? undefined : shortcutLabel('boardFocus'),
    on: () => view.start(ids),
  })
  return actions
}

export function FocusOptions({
  view,
  branches,
  fit,
}: {
  view: BoardView
  branches: React.ReactNode
  fit: () => void
}) {
  const {
    area,
    options: { depth, hide },
    changeDepth,
    update,
    stop,
  } = view
  if (!area || !view.focused) return null
  const modes: [FocusDepth, string, React.ReactNode][] = [
    ['selection', tr('Выбранное'), <Scan />],
    ['near', tr('Соседи'), <Share2 />],
    ['all', tr('Вся цепочка'), <Network />],
  ]
  const toggle = hide ? tr('Приглушить остальные') : tr('Скрыть остальные')
  const exit = tr('Выйти из фокуса')
  return (
    <div className="board-focus glass-bar" role="toolbar" aria-label={tr('Фокус')}>
      {branches}
      <span className="focus-count">
        {area.nodes.size} / {view.scope.nodes.length}
      </span>
      {modes.map(([value, label, icon]) => (
        <Hint key={value} label={label}>
          <button
            className="board-action"
            aria-label={label}
            aria-pressed={depth === value}
            onClick={() => changeDepth(value)}
          >
            {icon}
          </button>
        </Hint>
      ))}
      <i />
      <Hint label={withShortcut(toggle, 'boardFocusToggle')}>
        <button className="board-action" aria-label={toggle} onClick={() => update({ hide: !hide })}>
          {hide ? <Eye /> : <EyeOff />}
        </button>
      </Hint>
      <Hint label={withShortcut(tr('Вместить доску'), 'fit')}>
        <button className="board-action compact-fit" aria-label={tr('Вместить доску')} onClick={fit}>
          <Maximize2 />
        </button>
      </Hint>
      <Hint label={withShortcut(exit, 'boardFocus') + ' · Esc'}>
        <button className="board-action" aria-label={exit} onClick={() => stop()}>
          <X />
        </button>
      </Hint>
    </div>
  )
}
