import { Check } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut } from '@/components/ui/context-menu'
import { captureDialogOrigin } from '@/components/ui/dialog'
import type { Actions } from './ui'

// Radix restores focus after unmount. If the user has already moved to
// another target (including a keyboard-focusable board node), leave it there.
export function keepActiveFocus(event: Event) {
  const active = document.activeElement
  if (
    active &&
    active !== document.body &&
    active !== document.documentElement &&
    !(event.target instanceof Node && event.target.contains(active))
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
        title={it.hint}
        variant={it.warn ? 'destructive' : 'default'}
        onSelect={() => {
          // Capture the trigger before Radix removes its focused menu item.
          const origin = captureDialogOrigin()
          setTimeout(() => it.on(origin), 0)
        }}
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
