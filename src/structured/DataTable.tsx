import { useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Search, TableProperties } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { tr } from '../i18n'
import { Hint, IconButton } from '../ui'
import './table.css'

type Props = {
  rows: readonly (readonly string[])[]
  heading?: boolean
}

function column(index: number) {
  let result = ''
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) {
    result = String.fromCharCode(65 + ((n - 1) % 26)) + result
  }
  return result
}

// A single long description should not push the next row thousands of
// pixels away. Keep ordinary values directly selectable without a tab stop.
function cell(value = '') {
  if (value.length > 200 || value.split(/\r\n?|\n/, 7).length === 7) return <span tabIndex={0}>{value}</span>
  return value
}

export function DataTable({ rows, heading = true }: Props) {
  const [header, setHeader] = useState(heading && rows.length > 1)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const scroll = useRef<HTMLDivElement>(null)
  const width = useMemo(() => rows.reduce((max, row) => Math.max(max, row.length), 1), [rows])
  const columns = Array.from({ length: width }, (_, index) => index)
  // Index the original rows, so a filter never changes the numbers shown.
  const needle = query.trim().toLowerCase()
  const matches = useMemo(() => {
    const indices = []
    for (let i = header ? 1 : 0; i < rows.length; i++) {
      if (!needle || rows[i].some((value) => value.toLowerCase().includes(needle))) indices.push(i)
    }
    return indices
  }, [needle, rows, header])
  // Bound mounted DOM nodes on wide sheets, including ragged rows.
  const size = Math.max(1, Math.min(100, Math.floor(2000 / width)))
  const pages = Math.ceil(matches.length / size)
  const current = Math.max(0, Math.min(page, pages - 1))
  const start = current * size
  const turn = (next: number) => {
    setPage(next)
    scroll.current?.scrollTo({ top: 0 })
  }
  const headers = header ? rows[0] : undefined
  const headerLabel = tr('Первая строка — заголовок')
  const search = tr('Найти в таблице')
  return (
    <div className="file-table">
      <div className="file-table-tools">
        <label>
          <Search aria-hidden />
          <Input
            type="search"
            aria-label={search}
            placeholder={search}
            spellCheck={false}
            value={query}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query && !e.nativeEvent.isComposing) {
                e.preventDefault()
                setQuery('')
                turn(0)
              }
            }}
            onChange={(e) => {
              setQuery(e.target.value)
              turn(0)
            }}
          />
        </label>
        {heading && rows.length > 1 && (
          <Hint label={headerLabel}>
            <Button
              size="icon-sm"
              variant={header ? 'secondary' : 'ghost'}
              aria-label={headerLabel}
              aria-pressed={header}
              onClick={() => {
                setHeader(!header)
                turn(0)
              }}
            >
              <TableProperties />
            </Button>
          </Hint>
        )}
        <span role="status">
          {tr('{index} из {total}', {
            index: pages > 1 ? start + 1 + '–' + Math.min(matches.length, start + size) : matches.length,
            total: needle && pages <= 1 ? rows.length - Number(header) : matches.length,
          })}
        </span>
        {pages > 1 && (
          <div className="file-table-pages">
            <IconButton
              label={tr('Предыдущая страница')}
              disabled={!current}
              onClick={() => turn(current - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              label={tr('Следующая страница')}
              disabled={current === pages - 1}
              onClick={() => turn(current + 1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
        )}
      </div>
      <div className="file-table-body" ref={scroll} tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">#</th>
              {columns.map((i) => (
                <th scope="col" key={i}>
                  <span>{headers?.[i] || column(i)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matches.slice(start, start + size).map((index) => (
              <tr key={index}>
                <th scope="row">{index + 1}</th>
                {columns.map((i) => (
                  <td key={i}>{cell(rows[index][i])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!matches.length && <p className="muted">{tr('Совпадений нет')}</p>}
      </div>
    </div>
  )
}
