import { tr } from '../../i18n.ts'
;('use client')

import * as React from 'react'
import { cn } from '@/lib/utils'
import { XIcon } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'

import { Button } from '@/components/ui/button'

type DialogFocus = {
  open: boolean
  mounted: boolean
  modal: boolean
  origin: Element | null
  content: HTMLElement | null
  releaseOwner: (() => void) | null
}
// Only the first Dialog below a panel owns its delayed component disposal.
export const DialogOwnerContext = React.createContext<(() => void) | null>(null)
const DialogFocusContext = React.createContext<React.RefObject<DialogFocus> | null>(null)
const DialogOpenContext = React.createContext(true)
const lastDialogFocus = new WeakMap<Element, HTMLElement>()

export function captureDialogOrigin() {
  if (typeof document === 'undefined') return null
  const active = document.activeElement
  if (active && active !== document.body && active !== document.documentElement) {
    // Menu commands run while the outgoing menuitem may still own focus.
    // Radix drops aria-controls on close but keeps aria-labelledby on content.
    const menu = active.closest('[role="menu"][data-state]')
    const trigger = menu?.id
      ? [...document.querySelectorAll('[aria-haspopup="menu"][data-state]')].find(
          (node) =>
            node.getAttribute('aria-controls') === menu.id || node.id === menu.getAttribute('aria-labelledby')
        )
      : null
    return trigger ?? lastDialogFocus.get(active) ?? active
  }
  // Disabling Copy while awaiting the clipboard can blur it before its nested
  // ManualCopy dialog mounts. Retain the parent's last actual focus target.
  const parent = [...document.querySelectorAll('[data-slot="dialog-content"][data-state="open"]')].at(-1)
  return (parent && lastDialogFocus.get(parent)) ?? active
}

function Dialog({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  modal = true,
  focusOrigin,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root> & { focusOrigin?: Element | null }) {
  const [localOpen, setLocalOpen] = React.useState(defaultOpen)
  const open = controlledOpen ?? localOpen
  const releaseOwner = React.useContext(DialogOwnerContext)
  const focus = React.useRef<DialogFocus>({
    open: false,
    mounted: false,
    modal,
    origin: null,
    content: null,
    releaseOwner,
  })
  // Snapshot before commit: a child's autoFocus can run before onOpenAutoFocus,
  // and then FocusScope may not dispatch that event at all (e.g. ManualCopy).
  const origin = focusOrigin === undefined ? captureDialogOrigin() : focusOrigin
  React.useLayoutEffect(() => {
    // A quick reopen can leave focus in this same outgoing portal. It is not
    // a new external origin for the eventual final close.
    if (open && !focus.current.open && !focus.current.content?.contains(origin)) {
      // Reopening a retained panel by keyboard can land between unmount
      // and Radix's deferred autofocus. The body is only a temporary focus.
      const awaitingRestore =
        releaseOwner &&
        focusOrigin === undefined &&
        origin === document.body &&
        focus.current.origin?.isConnected
      if (!awaitingRestore) focus.current.origin = origin
    }
    Object.assign(focus.current, { open, modal, mounted: true, releaseOwner })
  })
  React.useLayoutEffect(
    () => () => {
      focus.current.mounted = false
    },
    []
  )
  return (
    <DialogOwnerContext.Provider value={null}>
      <DialogFocusContext.Provider value={focus}>
        <DialogOpenContext.Provider value={open}>
          <DialogPrimitive.Root
            data-slot="dialog"
            {...props}
            open={open}
            modal={modal}
            onOpenChange={(next) => {
              if (controlledOpen === undefined) setLocalOpen(next)
              onOpenChange?.(next)
            }}
          />
        </DialogOpenContext.Provider>
      </DialogFocusContext.Provider>
    </DialogOwnerContext.Provider>
  )
}

export function isDialogFocusTarget(origin: Element | null): origin is HTMLElement {
  return (
    origin instanceof HTMLElement &&
    origin !== origin.ownerDocument.body &&
    origin !== origin.ownerDocument.documentElement &&
    origin.isConnected &&
    !origin.closest('[inert], [hidden], [aria-hidden="true"], [role="dialog"][data-state="closed"]') &&
    !origin.matches(':disabled') &&
    !!origin.getClientRects().length &&
    getComputedStyle(origin).visibility !== 'hidden'
  )
}

function restoreDialogFocus(event: Event, focus: DialogFocus) {
  if (event.defaultPrevented || !focus.modal) return
  const content = event.target
  if (!(content instanceof HTMLElement)) return
  const doc = content.ownerDocument
  const active = doc.activeElement
  // Radix calls this after unmount. Do not let an old close (or its built-in
  // trigger restoration) take focus from a reopen or a deliberate newer target.
  if (
    (focus.mounted && focus.open) ||
    (active && active !== doc.body && active !== doc.documentElement && !content.contains(active))
  ) {
    event.preventDefault()
    return
  }
  const origin = focus.origin
  const layer = [
    ...doc.querySelectorAll(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], ' +
        '[role="menu"][data-state="open"], [data-slot="popover-content"][data-state="open"]'
    ),
  ].at(-1)
  // Parent dialogs can be sibling portals. Only the topmost remaining layer
  // owns focus; never restore past it or into an outgoing dialog.
  if (layer && (!origin || !layer.contains(origin))) {
    event.preventDefault()
    return
  }
  if (!isDialogFocusTarget(origin)) return
  // Modal Radix prevents FocusScope's own origin fallback and only focuses a
  // DialogTrigger. Controlled app dialogs usually have no registered trigger.
  event.preventDefault()
  origin.focus({ preventScroll: true })
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in-0',
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onPointerDownOutside,
  onCloseAutoFocus,
  onFocusCapture,
  onClickCapture,
  onPointerDownCapture,
  onKeyDownCapture,
  onKeyUpCapture,
  onSubmitCapture,
  inert,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  const focus = React.useContext(DialogFocusContext)
  const open = React.useContext(DialogOpenContext)
  const guard = (event: React.SyntheticEvent<HTMLDivElement>) => {
    // Also reject retained/native callbacks and explicitly force-mounted closed
    // content. A rejected controlled close still has open=true and stays usable.
    if (event.currentTarget.isConnected && event.currentTarget.dataset.state === 'open' && !inert) return true
    event.preventDefault()
    event.stopPropagation()
    return false
  }
  const contentRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      // Retain the last node after unmount to identify its delayed autofocus
      // event; a newly mounted generation replaces it even without focus.
      if (node && focus) focus.current.content = node
      if (typeof ref === 'function') return ref(node)
      if (ref) ref.current = node
    },
    [focus, ref]
  )
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        ref={contentRef}
        inert={!open || inert}
        onClickCapture={(event) => {
          if (guard(event)) onClickCapture?.(event)
        }}
        onPointerDownCapture={(event) => {
          if (guard(event)) onPointerDownCapture?.(event)
        }}
        onKeyDownCapture={(event) => {
          if (guard(event)) onKeyDownCapture?.(event)
        }}
        onKeyUpCapture={(event) => {
          if (guard(event)) onKeyUpCapture?.(event)
        }}
        onSubmitCapture={(event) => {
          if (guard(event)) onSubmitCapture?.(event)
        }}
        onFocusCapture={(event) => {
          if (!guard(event)) return
          if (event.target instanceof HTMLElement && event.currentTarget.contains(event.target)) {
            if (event.target !== event.currentTarget) lastDialogFocus.set(event.currentTarget, event.target)
          }
          onFocusCapture?.(event)
        }}
        onCloseAutoFocus={(event) => {
          const state = focus?.current
          // A closing panel stays mounted until this callback. A replaced
          // panel can outlive even its successor's portal in the timer queue.
          if (state?.releaseOwner && (!state.mounted || state.content !== event.target)) {
            event.preventDefault()
            return
          }
          onCloseAutoFocus?.(event)
          if (state) {
            restoreDialogFocus(event, state)
            // Radix dispatches this only after Presence removes the content.
            // Never let a nested dialog, reopen or replaced owner dispose it.
            if (
              state.mounted &&
              !state.open &&
              state.content &&
              state.content === event.target &&
              !state.content.isConnected
            )
              state.releaseOwner?.()
          }
        }}
        onPointerDownOutside={(event) => {
          // The app-level context menu is portalled beside this dialog.
          if (
            event.target instanceof Element &&
            event.target.closest('[data-slot=context-menu-content],[data-slot=context-menu-sub-content]')
          )
            event.preventDefault()
          else onPointerDownOutside?.(event)
        }}
        className={cn(
          'fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border bg-background p-6 shadow-lg duration-200 outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg',
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-1 right-1 grid size-10 pointer-coarse:size-11 place-items-center rounded-md opacity-70 ring-offset-background transition-colors hover:bg-muted hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">{tr('Закрыть')}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-2 text-center sm:text-left', className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">{tr('Закрыть')}</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('text-lg leading-none font-semibold', className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
