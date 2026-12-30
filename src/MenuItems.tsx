import { Check } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut } from '@/components/ui/context-menu'
import type { Actions } from './ui'

// The menu can finish its exit after a second menu, dialog or editor has opened.
// Let that control keep the focus it just received.
export function keepActiveFocus(event: Event) {
  if (
    document.activeElement?.closest(
      '[role=menu][data-state=open],[role=dialog][data-state=open],input,textarea,select,[contenteditable=true]'
    )
  )
    event.preventDefault()
}

/** One command list for the ellipsis button and the pointer menu. */
export function MenuItems({ items, context = false }: { items: Actions; context?: boolean }) {
  const Item = context ? ContextMenuItem : DropdownMenuItem
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator
  const Shortcut = context ? ContextMenuShortcut : DropdownMenuShortcut
  const visible = items.filter(Boolean)
  return visible.map((it, i) => {
    if (!it) return null
    if (it === 'line')
      return i && i < visible.length - 1 && visible[i - 1] !== 'line' ? <Separator key={i} /> : null
    return (
      <Item
        disabled={it.disabled}
        key={i}
        textValue={it.name}
        variant={it.warn ? 'destructive' : 'default'}
        onSelect={() => setTimeout(it.on, 0)}
      >
        {it.icon}
        <span className="min-w-0">{it.name}</span>
        {it.checked && <Check className="ml-auto" />}
        {it.shortcut && (
          <Shortcut aria-hidden="true" className="pl-4 tracking-normal whitespace-nowrap">
            {it.shortcut}
          </Shortcut>
        )}
      </Item>
    )
  })
}
