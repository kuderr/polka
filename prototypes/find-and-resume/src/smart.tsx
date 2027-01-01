import { useEffect, useRef, useState } from 'react'
import {
  Bookmark,
  CalendarDays,
  Check,
  ChevronDown,
  File,
  FolderSearch,
  LibraryBig,
  Plus,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from 'lucide-react'
import { byTitle, images, kinds, library, pref, savePref, tags, type Material } from './data'
import { Button, Crumb, Dialog, Empty, Icon, Tags, useLab } from './ui'
const periods = ['За всё время', 'За 7 дней', 'За 30 дней', 'Сегодня']
const types = ['Все типы', ...kinds]
const tagNames = ['Все теги', 'Без тегов', ...tags]
type Rule = { tag: string; type: string; period: string }
type Collection = Rule & { name: string }
const empty: Rule = { type: types[0], tag: tagNames[0], period: periods[0] }
const sample: Rule = { type: types[0], tag: 'Свет', period: periods[1] }
function where(rule: Rule, item: Material) {
  return (
    (rule.type === empty.type || rule.type === item.type) &&
    (rule.tag === empty.tag ||
      (rule.tag === tagNames[1] ? !item.tags.length : item.tags.includes(rule.tag))) &&
    item.days < [Infinity, 7, 30, 1][periods.indexOf(rule.period)]
  )
}
function saved(): Collection[] {
  try {
    const a = JSON.parse(pref('rules'))
    if (Array.isArray(a))
      return a
        .filter(
          (r) =>
            typeof r?.name === 'string' &&
            r.name.length <= 48 &&
            types.includes(r.type) &&
            periods.includes(r.period) &&
            tagNames.includes(r.tag)
        )
        .slice(0, 20)
  } catch {}
  return []
}
const same = (a: Rule, b: Rule) => a.tag === b.tag && a.type === b.type && a.period === b.period
function suggestion(r: Rule) {
  const group = [r.tag !== empty.tag ? r.tag : '', r.type !== empty.type ? r.type : '']
    .filter(Boolean)
    .join(' · ')
  const period = r.period === empty.period ? '' : r.period.toLowerCase()
  return ((group || 'Материалы') + ' ' + period).trim()
}
const filters = [
  { label: 'Тип материала', key: 'type', options: types, icon: File },
  { label: 'Тег', key: 'tag', options: tagNames, icon: Tag },
  { label: 'Когда добавлено', key: 'period', options: periods, icon: CalendarDays },
] as const
const examples = [
  ['Отражения на лестнице', 'hall'],
  ['Опушка на рассвете', 'forest'],
  ['Блики на керамике', 'spheres'],
  ['Холодные тени', 'morning'],
  ['Схема смешивания', 'nodes'],
] as const

export function Smart() {
  const { notify, showBoard } = useLab()
  const [savedRules, update] = useState<Collection[]>(saved)
  const [filter, apply] = useState<Rule>(() => savedRules.at(-1) ?? sample)
  const [newItems, setItems] = useState<Material[]>([])
  const [dialog, open] = useState(false)
  const [name, setName] = useState('')
  const [detail, show] = useState<Material>()
  const [adding, add] = useState(false)
  const [remove, ask] = useState<Collection>()
  const [pending, change] = useState<Rule>(sample)
  const input = useRef<HTMLInputElement>(null)
  const active = savedRules.find((r) => same(filter, r))
  const all = [...newItems, ...library]
  const visible = all.filter((m) => where(filter, m))
  const allItems = same(filter, empty)
  const collision = savedRules.some((s) => byTitle(s.name) === byTitle(name))
  const limit = savedRules.length >= 20
  useEffect(() => {
    if (dialog) input.current?.select()
  }, [dialog])
  const commit = (next: Collection[]) => {
    savePref('rules', JSON.stringify(next))
    update(next)
  }
  const save = () => {
    if (!name.trim() || collision || limit) return
    const created = { ...filter, name: name.trim() }
    commit([...savedRules, created])
    apply(created)
    open(false)
    notify('Подборка сохранена на этом устройстве')
  }
  const extra = examples[newItems.length % examples.length]
  const count = (r: Rule) => all.filter((m) => where(r, m)).length
  const candidate: Material = {
    ...library[0],
    id: 'sample-' + newItems.length,
    title: extra[0] + (newItems.length >= 5 ? ' · ' + (newItems.length + 1) : ''),
    picture: extra[1],
    type: kinds.find((k) => k === pending.type) || 'Изображение',
    days: 0,
    tags: pending.tag === 'Без тегов' ? [] : [pending.tag === empty.tag ? 'Свет' : pending.tag],
    folder: 'Входящие',
    intro: 'Учебный пример. Материал попал во «Входящие» и отображается во всех подходящих подборках.',
    sections: [],
  }
  const passes = where(filter, candidate)
  function deleteCollection(r: Collection) {
    commit(savedRules.filter((c) => c !== r))
    apply(empty)
    ask(undefined)
    notify({
      label: 'Подборка удалена. Материалы на месте.',
      action: 'Вернуть',
      onClick: () => {
        update((old) => {
          const next = old.some((c) => same(c, r) || byTitle(c.name) === byTitle(r.name))
            ? old
            : old.concat(r)
          savePref('rules', JSON.stringify(next))
          return next
        })
        apply(r)
      },
    })
  }
  return (
    <div className="panel smartscene">
      <Crumb
        end={
          <Button
            className="primary"
            onClick={() => {
              change({ ...filter, type: filter.type === empty.type ? 'Изображение' : filter.type })
              add(true)
            }}
          >
            <Plus />
            Добавить пример
          </Button>
        }
      >
        Подборки
      </Crumb>
      <div className="smartbody">
        <aside className="smartsidetree scroll">
          <button className="listrow" aria-pressed={allItems} onClick={() => apply(empty)}>
            <LibraryBig />
            <span>Все материалы</span>
            <small>{all.length}</small>
          </button>
          <div className="sidelabel">Подборки</div>
          {savedRules.map((r) => (
            <button className="listrow" aria-pressed={active === r} key={r.name} onClick={() => apply(r)}>
              <FolderSearch />
              <span>{r.name}</span>
              <small>{count(r)}</small>
            </button>
          ))}
          {!savedRules.some((r) => same(r, sample)) && (
            <button className="listrow" aria-pressed={!active && !allItems} onClick={() => apply(sample)}>
              <SlidersHorizontal />
              <span>Пример фильтра</span>
            </button>
          )}
        </aside>
        <div className="smain scroll">
          <div className="smarttitle spread">
            <div className="row">
              <h1>{active?.name || (allItems ? 'Все материалы' : 'По фильтру')}</h1>
              <span className="num" aria-live="polite">
                {visible.length}
              </span>
            </div>
            {active ? (
              <div className="row">
                <span className="microcopy">
                  <Check />
                  Сохранено
                </span>
                <Icon label="Удалить подборку" onClick={() => ask(active)}>
                  <Trash2 />
                </Icon>
              </div>
            ) : (
              !allItems && (
                <Button
                  onClick={() => {
                    setName(suggestion(filter))
                    open(true)
                  }}
                >
                  <Bookmark />
                  Сохранить<span> подборку</span>
                </Button>
              )
            )}
          </div>
          <div className="filters">
            {filters.map(({ key, options, label, icon: Glyph }) => (
              <label key={key} className={'filter ' + (empty[key] === filter[key] ? '' : 'on')}>
                <Glyph />
                <span>{filter[key]}</span>
                <ChevronDown />
                <select
                  aria-label={label}
                  value={filter[key]}
                  onChange={(e) => apply({ ...filter, [key]: e.target.value })}
                >
                  {options.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </label>
            ))}
            {!allItems && (
              <Icon label="Сбросить фильтры" onClick={() => apply(empty)}>
                <X />
              </Icon>
            )}
          </div>
          <div className="smartgrid">
            {visible.map((m) => (
              <button key={m.id} onClick={() => show(m)}>
                <img alt="" src={images[m.picture]} />
                <strong>{m.title}</strong>
                <small>
                  {m.type} · {m.folder}
                </small>
              </button>
            ))}
          </div>
          {!visible.length && (
            <Empty caption="Пока ничего не подходит">
              <p className="muted">Измени условия или добавь пример.</p>
              <Button onClick={() => apply(sample)}>Вернуть фильтр «Свет»</Button>
            </Empty>
          )}
        </div>
      </div>
      {dialog && (
        <Dialog title="Сохранить подборку" close={() => open(false)}>
          <div className="bodypad rulebody">
            <label>
              Название
              <input
                value={name}
                ref={input}
                maxLength={48}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) save()
                }}
              />
            </label>
            <div className="tags">
              {filters.map(({ key }) => (
                <span key={key}>{filter[key]}</span>
              ))}
            </div>
            <p>
              Подборка будет обновляться сама. Сейчас подходит {visible.length} из {all.length}. Материалы
              останутся в своих папках.
            </p>
            {collision && <p role="alert">Такое название уже есть.</p>}
            {limit && <p role="alert">В демо можно сохранить до 20 подборок.</p>}
          </div>
          <div className="dialogactions">
            <Button onClick={() => open(false)}>Отмена</Button>
            <Button className="primary" disabled={!name.trim() || collision || limit} onClick={save}>
              Сохранить
            </Button>
          </div>
        </Dialog>
      )}
      {adding && (
        <Dialog title="Новый материал" close={() => add(false)}>
          <div className="bodypad rulebody">
            <div className="materialrow">
              <img alt="" src={images[candidate.picture]} />
              <div>
                <strong>{candidate.title}</strong>
                <small>Входящие · Сегодня</small>
              </div>
            </div>
            <label>
              Тип
              <select
                value={candidate.type}
                aria-label="Тип примера"
                onChange={(e) => change({ ...pending, type: e.target.value })}
              >
                {kinds.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label>
              Тег
              <select
                value={candidate.tags[0] || 'Без тегов'}
                aria-label="Тег примера"
                onChange={(e) => change({ ...pending, tag: e.target.value })}
              >
                {tagNames.slice(1).map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {!allItems && (
              <p aria-live="polite">
                {passes
                  ? 'Подходит под условия. В подборке станет ' + (visible.length + 1) + '.'
                  : 'Не подходит под условия. Число материалов в подборке не изменится.'}
              </p>
            )}
          </div>
          <div className="dialogactions">
            <Button onClick={() => add(false)}>Отмена</Button>
            <Button
              className="primary"
              onClick={() => {
                setItems([candidate, ...newItems])
                add(false)
                notify(
                  passes && !allItems
                    ? 'Пример добавлен и появился в подборке'
                    : 'Пример добавлен во «Входящие»'
                )
              }}
            >
              Добавить
            </Button>
          </div>
        </Dialog>
      )}
      {detail && (
        <Dialog title={detail.title} close={() => show(undefined)}>
          <div className="bodypad sampledetail">
            <img src={images[detail.picture]} alt="" />
            <p>{detail.intro}</p>
            <Tags m={detail} />
            <div className="microcopy">
              {detail.type} · {detail.folder}
            </div>
            {library.includes(detail) && (
              <Button
                onClick={() => {
                  show(undefined)
                  showBoard(detail)
                }}
              >
                На доску
              </Button>
            )}
          </div>
        </Dialog>
      )}
      {remove && (
        <Dialog title="Удалить подборку?" close={() => ask(undefined)}>
          <div className="bodypad">
            <p>
              Исчезнут только условия «{remove.name}». Все {all.length} материалов останутся в библиотеке.
            </p>
          </div>
          <div className="dialogactions">
            <Button onClick={() => ask(undefined)}>Отмена</Button>
            <Button className="danger" onClick={() => deleteCollection(remove)}>
              Удалить
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
