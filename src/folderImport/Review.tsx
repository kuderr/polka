import { useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  CircleMinus,
  File,
  FolderOpen,
  FolderPlus,
  ListTree,
  Network,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { tr } from '../i18n'
import { size, type Folder } from '../model'
import { FolderSelect, IconButton, Modal } from '../ui'
import {
  approve,
  nameProblem,
  selectedPaths,
  treeFor,
  type Branch,
  type Candidate,
  type Plan,
  type Problem,
} from './plan'
import { FileIcon, Preview } from './Preview'
import { Structure } from './Structure'

function reason(problem: Problem) {
  const messages: Record<Problem, string> = {
    hidden: tr('Скрытый файл или папка'),
    private: tr('Файл может содержать ключи доступа'),
    system: tr('Служебная папка или ярлык'),
    empty: tr('Пустой файл'),
    large: tr('Больше 128 МБ'),
    invalid: tr('Недопустимый путь к файлу'),
    unreadable: tr('Не удалось прочитать файл'),
    duplicate: tr('Повтор в папке'),
    saved: tr('Уже в библиотеке'),
  }
  return messages[problem]
}

type Selection = {
  checked: Set<Candidate>
  duplicates: Set<Candidate>
  toggle: (items: Candidate[], checked: boolean) => void
  focus?: Candidate
  open: (item: Candidate) => void
}

function BranchRow({
  branch,
  selection,
  root = false,
}: {
  branch: Branch
  selection: Selection
  root?: boolean
}) {
  const { checked, duplicates, toggle, focus, open } = selection
  const [expanded, expand] = useState(root || (branch.all.length < 80 && branch.key.split('/').length < 5))
  const [limit, more] = useState(100)
  const count = branch.all.filter((item) => checked.has(item)).length
  const partial = !!count && count !== branch.all.length
  const children = [...branch.children.values()]
  const total = children.length + branch.files.length
  const label = branch.name || tr('Папка')
  return (
    <>
      <div className={root ? 'import-row import-root' : 'import-row'}>
        <Checkbox
          aria-label={label}
          disabled={!branch.all.length}
          checked={partial ? 'indeterminate' : !!count}
          onCheckedChange={() => toggle(branch.all, !count || partial)}
        />
        {root ? (
          <span className="flex items-center min-w-0 gap-2 font-semibold" title={label}>
            <FolderOpen />{' '}
            <span dir="auto" className="truncate">
              {label}
            </span>
          </span>
        ) : (
          <button
            type="button"
            className="import-label"
            title={label}
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            <FolderOpen />{' '}
            <span dir="auto" className="truncate">
              {label}
            </span>
            {expanded ? <ChevronDown className="ml-auto" /> : <ChevronRight className="ml-auto" />}
          </button>
        )}
      </div>
      {expanded && (
        <div className={root ? 'import-tree' : 'import-subtree'}>
          {children.slice(0, limit).map((child) => (
            <BranchRow key={child.key} branch={child} selection={selection} />
          ))}
          {branch.files.slice(0, Math.max(0, limit - children.length)).map((item) => (
            <div className="import-row" key={item.file.name} data-active={focus === item || undefined}>
              <Checkbox
                checked={checked.has(item)}
                aria-label={item.file.name}
                aria-description={duplicates.has(item) ? reason('duplicate') : undefined}
                onCheckedChange={(v) => toggle([item], v === true)}
              />
              <button
                type="button"
                title={item.file.name}
                aria-current={focus === item || undefined}
                onClick={() => open(item)}
                className="import-label font-normal"
              >
                <FileIcon item={item} />
                <span dir="auto" className="truncate">
                  {item.file.name}
                </span>
                {duplicates.has(item) && (
                  <span className="ml-auto" title={reason('duplicate')} aria-hidden="true">
                    <CircleMinus />
                  </span>
                )}
              </button>
            </div>
          ))}
          {limit < total && (
            <Button variant="ghost" size="sm" onClick={() => more(limit + 100)}>
              {tr('Ещё {count}', { count: total - limit })}
            </Button>
          )}
        </div>
      )}
    </>
  )
}

export type Batch = {
  items: Candidate[]
  name: string
  parent: number
  approved: NonNullable<ReturnType<typeof approve>>
}

export function Review({
  plan,
  parent,
  folders,
  close,
  save,
  blocked,
}: {
  plan: Plan
  parent: number
  folders: Folder[]
  close: () => void
  save: (batch: Batch) => void
  blocked: boolean
}) {
  const [tab, show] = useState<'list' | 'map' | 'file' | 'skips'>(plan.items.length ? 'list' : 'skips')
  const [focus, select] = useState<Candidate | undefined>(plan.items[0])
  const [checked, set] = useState(() => new Set(plan.items))
  const [target, choose] = useState(parent)
  const [snapshot] = useState(folders)
  const [name, rename] = useState(plan.root)
  const label = name || tr('Папка')
  const tree = useMemo(() => treeFor(label, plan.items), [label, plan.items])
  const { selected, skipped, duplicates } = useMemo(() => selectedPaths(plan, checked), [plan, checked])
  const mode = tab === 'skips' && !skipped.length ? 'list' : tab
  const bytes = selected.reduce((sum, item) => sum + item.file.size, 0)
  const approved = useMemo(() => approve(snapshot, target), [snapshot, target])
  const existing = approved?.destination([name]).folders[0]?.id
  const problem = nameProblem(name, 'root')
  const skips = tr('Пропущено файлов · {count}', { count: skipped.length })
  const selection: Selection = {
    checked,
    duplicates,
    focus,
    open: (item) => {
      select(item)
      show('file')
    },
    toggle: (items, active) => {
      const next = new Set(checked)
      for (const item of items) {
        if (active) next.add(item)
        else next.delete(item)
      }
      set(next)
    },
  }
  const status = tr('Выбрано {count}', { count: selected.length })
  return (
    <Modal
      title={tr('Добавить папку')}
      hideTitle
      onEscapeKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement && event.target.classList.contains('pdf-number'))
          event.preventDefault()
      }}
      showCloseButton={false}
      close={close}
      width="folder-import p-0 sm:p-0 gap-0 overflow-hidden"
    >
      <header className="import-header">
        <h2>{tr('Добавить папку')}</h2>
        <div className="import-tabs">
          <button className="import-list-button" aria-pressed={mode === 'list'} onClick={() => show('list')}>
            <ListTree /> {tr('Список')}
          </button>
          <button
            className="import-file-button"
            aria-pressed={mode === 'file'}
            data-list={(mode === 'list' && !!focus) || undefined}
            disabled={!focus}
            onClick={() => show('file')}
          >
            <File /> {tr('Файл')}
          </button>
          <button aria-pressed={mode === 'map'} onClick={() => show('map')}>
            <Network /> {tr('Карта')}
          </button>
        </div>
        <IconButton label={tr('Закрыть')} onClick={close}>
          <X />
        </IconButton>
      </header>
      <div className="import-body" data-mode={mode}>
        <section className="import-side" aria-label={tr('Файлы')}>
          {plan.flat && !!plan.items.length && (
            <div className="grid gap-2 p-3 border-b text-xs text-muted-foreground">
              <p>{tr('Браузер не передал подпапки. Файлы попадут в одну папку.')}</p>
              <Input
                placeholder={tr('Название папки')}
                aria-label={tr('Название папки')}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              {name && problem && <span role="alert">{reason(problem)}</span>}
            </div>
          )}
          <BranchRow branch={tree} selection={selection} root />
          <footer className="import-footer">
            {!!skipped.length && (
              <button
                className="import-label text-muted-foreground"
                aria-pressed={mode === 'skips'}
                onClick={() => show(mode === 'skips' ? 'list' : 'skips')}
              >
                <CircleMinus /> {skips} <ChevronRight className="ml-auto" />
              </button>
            )}
            {!!plan.items.length && (
              <>
                <div className="flex items-center justify-between text-xs text-muted-foreground gap-2">
                  <span>{status}</span>
                  <span>{size(bytes)}</span>
                </div>
                <FolderSelect
                  folders={snapshot}
                  value={target}
                  change={choose}
                  root={existing && !target ? tr('Проекты') : tr('Новый проект')}
                  wide
                />
                {!approved && <p role="alert">{tr('Папка не найдена')}</p>}
                <div className="text-xs text-muted-foreground" aria-live="polite">
                  {existing
                    ? tr('Копии попадут в существующую папку.')
                    : tr('Копия без синхронизации с исходной папкой.')}
                </div>
                <Button
                  className="w-full"
                  disabled={blocked || !selected.length || !!problem || !approved}
                  onClick={() => approved && save({ items: selected, name, parent: target, approved })}
                >
                  <FolderPlus /> {tr('Добавить в Polka')}
                </Button>
              </>
            )}
            {!plan.items.length && <Button onClick={close}>{tr('Закрыть')}</Button>}
          </footer>
        </section>
        <section className="import-stage" aria-label={tr('Предпросмотр')}>
          {mode === 'skips' ? (
            <>
              <h3 className="import-stage-title">
                <CircleMinus /> {skips}
              </h3>
              <ol className="import-skips">
                {skipped.map(({ name, reason: problem }, i) => (
                  <li key={i}>
                    <span dir="auto" className="wrap-anywhere">
                      {name}
                    </span>
                    <span className="text-muted-foreground">{reason(problem)}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : mode === 'map' ? (
            <>
              <h3 className="import-stage-title">
                <Network />
                {tr('Карта структуры')}
                <small>{status}</small>
              </h3>
              <Structure name={label} items={selected} focus={focus} open={selection.open} />
            </>
          ) : focus ? (
            <>
              <h3 className="import-stage-title">
                <FileIcon item={focus} />
                <span className="truncate" dir="auto" title={focus.file.name}>
                  {focus.file.name}
                </span>
                <small>{size(focus.file.size)}</small>
              </h3>
              <Preview key={focus.file.webkitRelativePath || focus.file.name} item={focus} />
            </>
          ) : null}
        </section>
      </div>
    </Modal>
  )
}
