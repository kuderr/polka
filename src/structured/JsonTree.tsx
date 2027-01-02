import { useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { tr } from '../i18n'
import type { JsonBranch, JsonValue } from './json'

function navigate(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing)
    return
  const group = event.currentTarget.closest('details')
  if (!group || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'ArrowRight') {
    if (group.open) group.querySelector<HTMLElement>(':scope > div > details > summary')?.focus()
    else group.open = true
  } else if (group.open) group.open = false
  else group.parentElement?.closest('details')?.querySelector('summary')?.focus()
}

function Branch({ name, branch, depth }: { name: string; branch: JsonBranch; depth: number }) {
  const size = branch.items.length
  const count = branch.array ? '[' + size + ']' : '{' + size + '}'
  const [open, setOpen] = useState(false)
  if (!size)
    return (
      <p>
        {name} <code>{branch.array ? '[]' : '{}'}</code>
      </p>
    )
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary onKeyDown={navigate}>
        {name} <small>{count}</small>
      </summary>
      {open && <Children branch={branch} depth={depth + 1} />}
    </details>
  )
}

// Quote ambiguous names so an empty field, whitespace and control characters
// cannot disappear or look like another row.
function fieldName(key: string) {
  return !key || key.trim() !== key || /[\p{Cc}"\\]/u.test(key) ? JSON.stringify(key) : key
}

function Children({ branch, depth }: { branch: JsonBranch; depth: number }) {
  const [size, setSize] = useState(100)
  return (
    <div className={depth && depth <= 8 ? 'json-indent' : ''}>
      {branch.items.slice(0, size).map(({ key, value }, i) =>
        typeof value === 'string' ? (
          <p key={i}>
            {fieldName(key)} <code>{value}</code>
          </p>
        ) : (
          <Branch key={i} name={fieldName(key)} branch={value} depth={depth} />
        )
      )}
      {branch.items.length > size && (
        <Button size="sm" variant="ghost" onClick={() => setSize(size + 100)}>
          {tr('Показать ещё')} · {branch.items.length - size}
        </Button>
      )}
    </div>
  )
}

export function JsonTree({ value }: { value: JsonValue }) {
  return (
    <div className="json-tree" tabIndex={0}>
      {typeof value === 'string' ? (
        <code>{value}</code>
      ) : value.items.length ? (
        <Children branch={value} depth={0} />
      ) : (
        <code>{value.array ? '[]' : '{}'}</code>
      )}
    </div>
  )
}
