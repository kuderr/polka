import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { ContextMenu, DropdownMenu } from 'radix-ui'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut } from '@/components/ui/context-menu'
import { captureDialogOrigin, isDialogFocusTarget } from '@/components/ui/dialog'
import { tr } from './i18n'
import type { ActionGroup, Actions } from './ui'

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

// Radix handles Escape on the root content before React receives keydown.
export function leaveMenuGroup(event: KeyboardEvent) {
  if (!(event.target instanceof Element)) return
  const back = event.target.closest('[role=menu]')?.querySelector<HTMLElement>('[data-menu-back]')
  if (!back) return
  event.preventDefault()
  back.click()
}

// A menu settling under a stationary pointer can fire pointerleave on an
// unrelated row. Radix would move keyboard focus out of the open flyout.
function keepFlyoutFocus(event: PointerEvent<HTMLElement>) {
  const flyout = document.activeElement?.closest('.action-submenu')
  if (flyout && !flyout.contains(event.currentTarget)) event.preventDefault()
}

// A flyout's immediate trigger disappears with the root menu. Resolve the
// original ellipsis button or the context-clicked card before that happens.
function menuOrigin() {
  const origin = captureDialogOrigin()
  const menu = origin?.closest('[role=menu]')
  if (!menu) return origin
  const id = menu.getAttribute('aria-labelledby')
  if (id) return document.getElementById(id) ?? origin
  return document.querySelector('.material[data-context-open] .material-body') ?? origin
}

type SubmenuProps = { group: ActionGroup; context: boolean }

// Keep the commands in the same popup on small screens. An overlapping flyout
// could otherwise dismiss on pointer movement and expose a different command.
function InlineGroup({ group, context, back }: SubmenuProps & { back: () => void }) {
  const Item = context ? ContextMenuItem : DropdownMenuItem
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator
  const actions = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    actions.current?.querySelector<HTMLElement>('[role=menuitem]:not([data-disabled])')?.focus()
  }, [])
  return (
    <div
      role="group"
      aria-label={group.name}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          back()
        }
      }}
    >
      <Item
        data-menu-back=""
        aria-label={tr('Назад') + ' · ' + group.name}
        onSelect={(event) => {
          event.preventDefault()
          back()
        }}
      >
        <ChevronLeft />
        <span className="min-w-0 font-medium">{group.name}</span>
      </Item>
      <Separator />
      <div ref={actions}>
        <MenuItems context={context} items={group.items} />
      </div>
    </div>
  )
}

function Submenu({
  group,
  context,
  inline,
  restore,
}: SubmenuProps & { inline: () => void; restore: boolean }) {
  const Menu = context ? ContextMenu : DropdownMenu
  const trigger = useRef<HTMLDivElement>(null)
  const [open, change] = useState(false)
  // A click can open before Radix's delayed hover fires. Once dismissed,
  // ignore that pending hover until a new interaction with the trigger.
  const dismissed = useRef(false)
  function activate() {
    dismissed.current = false
  }
  function dismiss() {
    dismissed.current = true
    change(false)
  }
  useLayoutEffect(() => {
    if (restore) trigger.current?.focus()
  }, [restore])
  function needsOverlap() {
    const box = trigger.current?.getBoundingClientRect()
    // Allow room for the widest localized menu on either side.
    return !!box && Math.max(box.left, window.innerWidth - box.right) < 374
  }
  function back(event: Event) {
    event.preventDefault()
    dismiss()
    trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!open || context) return
    // A window resize can leave neither side wide enough for a flyout.
    // Return to the group trigger. Its next opening uses the new bounds.
    window.addEventListener('resize', back)
    return () => window.removeEventListener('resize', back)
  }, [open, context])
  return (
    <Menu.Sub
      open={open}
      onOpenChange={(next) => {
        if (!next) return dismiss()
        // A delayed hover must not open over another keyboard selection.
        if (dismissed.current || document.activeElement !== trigger.current) return
        if (needsOverlap()) return inline()
        change(true)
      }}
    >
      <Menu.SubTrigger
        ref={trigger}
        data-slot="menu-sub-trigger"
        textValue={group.name}
        onPointerEnter={activate}
        onPointerLeave={keepFlyoutFocus}
        onClick={activate}
        onKeyDown={(event) => {
          if (['Enter', ' ', 'ArrowRight'].includes(event.key)) activate()
        }}
        className="flex items-center gap-2 rounded-sm px-2 py-1.5 outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent [&_svg]:shrink-0 [&_svg]:size-4 [&_svg]:text-muted-foreground"
        onPointerMove={(event) => {
          // On a narrow screen, wait for a click before replacing the list.
          if (event.pointerType === 'mouse' && needsOverlap()) {
            event.preventDefault()
            event.currentTarget.focus({ preventScroll: true })
          }
        }}
      >
        {group.icon}
        <span className="min-w-0">{group.name}</span>
        <ChevronRight className="ml-auto" />
      </Menu.SubTrigger>
      <Menu.Portal>
        <Menu.SubContent
          data-slot={context ? 'context-menu-sub-content' : 'dropdown-menu-sub-content'}
          className="action-submenu border bg-popover text-popover-foreground"
          collisionPadding={8}
          sticky="always"
          sideOffset={5}
          alignOffset={-6}
          onEscapeKeyDown={back}
        >
          <MenuItems context={context} items={group.items} />
        </Menu.SubContent>
      </Menu.Portal>
    </Menu.Sub>
  )
}

/** One command list for the ellipsis button and the pointer menu. */
export function MenuItems({ items, context = false }: { items: Actions; context?: boolean }) {
  const Item = context ? ContextMenuItem : DropdownMenuItem
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator
  const Shortcut = context ? ContextMenuShortcut : DropdownMenuShortcut
  const visible = items.filter(Boolean)
  const [page, show] = useState<{ name: string; inside: boolean }>()
  if (page?.inside) {
    const group = visible.find(
      (it): it is ActionGroup => !!it && it !== 'line' && 'items' in it && it.name === page.name
    )
    if (group)
      return <InlineGroup group={group} context={context} back={() => show({ ...page, inside: false })} />
  }
  return visible.map((it, i) => {
    if (!it) return null
    if (it === 'line')
      return i && i < visible.length - 1 && visible[i - 1] !== 'line' ? <Separator key={i} /> : null
    if ('items' in it)
      return (
        <Submenu
          key={i}
          group={it}
          context={context}
          inline={() => show({ name: it.name, inside: true })}
          restore={page?.name === it.name}
        />
      )
    return (
      <Item
        disabled={it.disabled}
        key={i}
        textValue={it.name}
        title={it.hint}
        variant={it.warn ? 'destructive' : 'default'}
        onPointerLeave={keepFlyoutFocus}
        onSelect={() => {
          const origin = menuOrigin()
          setTimeout(() => {
            // A new dialog can mount before Radix's deferred autofocus.
            if (
              document.activeElement === document.body &&
              origin?.closest('.material,.card-dialog') &&
              isDialogFocusTarget(origin)
            )
              origin.focus({ preventScroll: true })
            it.on(origin)
          }, 0)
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
