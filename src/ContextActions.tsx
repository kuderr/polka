import {
  useEffect,
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
  type ComponentPropsWithRef,
} from 'react'
import { Slot } from 'radix-ui'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { MenuItems, keepActiveFocus, leaveMenuGroup } from './MenuItems'
import { copy, explain, native } from './api'
import { displayKeys } from './shortcuts'
import { tr } from './i18n'
import type { Actions } from './ui'

type Pointer = ReactMouseEvent<HTMLElement>
type Offer = { items: Actions; owner: Element; onCloseAutoFocus?: (event: Event) => void }
const offers = new WeakMap<Event, Offer>()

function scrollOffsets(target: EventTarget) {
  const offsets = new WeakMap<Element, { left: number; top: number }>()
  for (let node: Element | null = target instanceof Element ? target : null; node; node = node.parentElement)
    offsets.set(node, { left: node.scrollLeft, top: node.scrollTop })
  return offsets
}

function preserve(target: EventTarget | null) {
  return (
    !(target instanceof Element) ||
    !!target.closest('input,textarea,select,[contenteditable=true],video,audio')
  )
}

// Children get first refusal, including SVG elements on the board. No menu,
// document listener or hidden button is mounted per card or tree row.
export function offerContext(
  e: Pointer | MouseEvent,
  items: Actions,
  onCloseAutoFocus?: Offer['onCloseAutoFocus']
) {
  const event = 'nativeEvent' in e ? e.nativeEvent : e
  if (
    offers.has(event) ||
    !(event.target instanceof Element) ||
    preserve(event.target) ||
    event.target.closest('[role=menu],[role=listbox],[data-slot=popover-content]')
  )
    return
  const owner = 'nativeEvent' in e && e.currentTarget instanceof Element ? e.currentTarget : event.target
  if (items.some((it) => it && it !== 'line')) offers.set(event, { items, owner, onCloseAutoFocus })
}

export function ContextActions({
  items,
  children,
}: {
  items: Actions | ((e: Pointer) => Actions | null)
  children: ReactElement
}) {
  return (
    <Slot.Root
      data-context-actions=""
      onContextMenu={(e: Pointer) => {
        if (offers.has(e.nativeEvent) || preserve(e.target)) return
        const actions = typeof items === 'function' ? items(e) : items
        if (actions) offerContext(e, actions)
      }}
    >
      {children}
    </Slot.Root>
  )
}

function selectedText(t: Element) {
  const selection = window.getSelection()
  if (
    !selection ||
    selection.isCollapsed ||
    !selection.rangeCount ||
    !selection.getRangeAt(0).intersectsNode(t)
  )
    return ''
  return selection.toString()
}

// Let Radix anchor the menu only for handled events. Forwarding every pointer
// down on the whole application would also turn long presses in an editor into menus.
function Surface({
  children,
  ref,
  onContextMenu,
  prepare,
}: ComponentPropsWithRef<'div'> & {
  prepare: (offer: Offer) => void
}) {
  // WebKit on macOS selects the word under a secondary click between
  // pointerdown and contextmenu. Only an existing selection should take
  // precedence over a card, link or folder menu.
  const unselected = useRef<EventTarget | null>(null)
  return (
    <div
      className="contents"
      ref={ref}
      onPointerDownCapture={(e) => {
        unselected.current =
          (e.button === 2 || (e.button === 0 && e.ctrlKey)) && window.getSelection()?.isCollapsed
            ? e.target
            : null
      }}
      onContextMenu={(e) => {
        const t = e.target
        const automatic = e.isTrusted && unselected.current === t
        unselected.current = null
        if (!(t instanceof Element) || preserve(t)) return
        const current = offers.get(e.nativeEvent)
        if (!current && (e.defaultPrevented || t.closest('[role=menu],[role=listbox]'))) return
        const text = selectedText(t)
        if (automatic && current && text) {
          // Otherwise this word would look like an explicit selection on
          // the next click on the same button.
          window.getSelection()?.removeAllRanges()
          prepare(current)
        } else if (text) {
          prepare({
            owner: t,
            items: [
              {
                name: tr('Скопировать'),
                icon: <Copy />,
                shortcut: displayKeys('Mod+KeyC'),
                on: () =>
                  void copy(text).then(
                    () => toast.success(tr('Скопировано')),
                    (error) => toast.error(explain(error))
                  ),
              },
            ],
          })
        } else if (current) prepare(current)
        else return
        onContextMenu?.(e)
      }}
      onKeyDown={(e) => {
        if (
          !(e.target instanceof Element) ||
          e.defaultPrevented ||
          e.nativeEvent.isComposing ||
          preserve(e.target) ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey
        )
          return
        if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return
        const r = e.target.getBoundingClientRect()
        const handled = !e.target.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: 2,
            clientX: r.left + Math.min(r.width / 2, 24),
            clientY: r.top + Math.min(r.height / 2, 22),
          })
        )
        if (handled) e.preventDefault()
      }}
    >
      {children}
    </div>
  )
}

const CloseMenu = createContext<((open: boolean) => void) | null>(null)

export function useDismissContextMenu(generation?: string | number) {
  const change = useContext(CloseMenu)
  useLayoutEffect(() => change?.(false), [generation, change])
}

export function ContextHost({ children }: { children: ReactNode }) {
  const [offer, prepare] = useState<Offer | null>(null)
  const [open, change] = useState(false)
  const opening = useRef<{ x: number; y: number } | null>(null)
  const offsets = useRef<ReturnType<typeof scrollOffsets> | null>(null)
  useEffect(() => {
    // Suppress unrelated webview commands on desktop chrome and empty dialogs.
    function fallback(e: MouseEvent) {
      if (
        !preserve(e.target) &&
        (native || (e.target instanceof Element && e.target.closest('[role=menu],[role=listbox]')))
      )
        e.preventDefault()
    }
    window.addEventListener('contextmenu', fallback)
    return () => window.removeEventListener('contextmenu', fallback)
  }, [])
  useEffect(() => {
    if (open || !offer) return
    const id = window.setTimeout(() => prepare(null), 200)
    return () => window.clearTimeout(id)
  }, [open, offer])
  useLayoutEffect(() => {
    if (!open || !offer) return
    const owner = offer.owner
    owner.setAttribute('data-context-open', '')
    const close = () => change(false)
    const scroll = (e: Event) => {
      const target = e.target === document ? document.scrollingElement : e.target
      if (target instanceof Element) {
        if (target.closest('[data-slot=context-menu-content],[data-slot=context-menu-sub-content]')) return
        // A scroll that brought the target into view can arrive after the
        // menu opens. Only dismiss it if that viewport actually moved.
        const before = offsets.current?.get(target)
        if (before && target.scrollTop === before.top && target.scrollLeft === before.left) return
      }
      close()
    }
    const observer = new MutationObserver(() => {
      if (!owner.isConnected) close()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', close)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('blur', close)
    return () => {
      observer.disconnect()
      owner.removeAttribute('data-context-open')
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('blur', close)
    }
  }, [open, offer])
  return (
    <ContextMenu modal={false} open={open} onOpenChange={change}>
      <ContextMenuTrigger
        asChild
        onContextMenu={(event) => {
          opening.current = { x: event.clientX, y: event.clientY }
          offsets.current = scrollOffsets(event.target)
        }}
      >
        <Surface prepare={prepare}>
          <CloseMenu.Provider value={change}>{children}</CloseMenu.Provider>
        </Surface>
      </ContextMenuTrigger>
      <ContextMenuContent
        // Flip beside the pointer when one side can fit the widest menu.
        // On narrow screens shift inside the viewport in both axes.
        collisionStrategy={window.innerWidth < 752 ? 'shift' : 'flip'}
        sticky="always"
        regionLabel={tr('Контекстное меню')}
        aria-label={tr('Другие действия')}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDownCapture={() => {
          opening.current = null
        }}
        onPointerUpCapture={(event) => {
          // Radix treats a release over an item as a drag to that command.
          // On small screens the menu can shift under a stationary pointer.
          const at = opening.current
          opening.current = null
          if (at && Math.hypot(event.clientX - at.x, event.clientY - at.y) <= 3) event.preventDefault()
        }}
        onEscapeKeyDown={leaveMenuGroup}
        onCloseAutoFocus={offer?.onCloseAutoFocus ?? keepActiveFocus}
      >
        {offer && <MenuItems context items={offer.items} />}
      </ContextMenuContent>
    </ContextMenu>
  )
}
