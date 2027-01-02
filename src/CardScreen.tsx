import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as KeyEvent,
  type ReactNode,
} from 'react'
import { Maximize, Minimize } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tr } from './i18n'
import { Hint, ModalVisible } from './ui'
import { resolveShortcut, useShortcuts, withShortcut } from './shortcuts'
import { enterCardFullscreen } from './cardFullscreen'

type Screen = { full: boolean; toggle: () => void }
const CardScreenContext = createContext<Screen | null>(null)

// The dialog owns the screen, including while its keyed card or viewer changes.
// Never persist the OS window state as part of the library or the info preference.
export function CardScreen({ children }: { children: ReactNode }) {
  const visible = useContext(ModalVisible)
  const [full, setFull] = useState(false)
  const restore = useRef<(() => void) | undefined>(undefined)
  function leave() {
    restore.current?.()
    restore.current = undefined
    setFull(false)
  }
  useLayoutEffect(() => {
    if (!visible) leave()
    return () => {
      restore.current?.()
      restore.current = undefined
    }
  }, [visible])
  function toggle() {
    if (!visible) return
    if (full) return leave()
    setFull(true)
    restore.current = enterCardFullscreen(leave)
  }
  return <CardScreenContext.Provider value={{ full, toggle }}>{children}</CardScreenContext.Provider>
}

export function useCardScreen() {
  const screen = useContext(CardScreenContext)!
  function onKeyDownCapture(event: KeyEvent<HTMLDivElement>) {
    const target = event.target
    if (
      resolveShortcut(event.nativeEvent) !== 'zenCard' ||
      !(target instanceof Element) ||
      target.closest('[role=dialog]') !== event.currentTarget ||
      target.closest('[role=menu], [role=listbox], [role=slider], [data-slot=popover-content]') ||
      document.querySelector(
        '[data-state=open]:is([role=menu],[role=listbox],[role=alertdialog],[data-slot=popover-content])'
      )
    )
      return
    event.preventDefault()
    event.stopPropagation()
    screen.toggle()
  }
  function onEscapeKeyDown(e: KeyboardEvent) {
    if (e.defaultPrevented) return
    if (e.repeat || e.isComposing || e.keyCode === 229 || e.key === 'Process') {
      e.preventDefault()
      return
    }
    if (screen.full) {
      e.preventDefault()
      screen.toggle()
    }
  }
  return { ...screen, onKeyDownCapture, onEscapeKeyDown }
}

export function ScreenButton() {
  const { full, toggle } = useContext(CardScreenContext)!
  const label = full ? tr('Выйти из полноэкранного режима') : tr('Карточка во весь экран')
  const binding = useShortcuts().zenCard
  return (
    <Hint label={withShortcut(label, 'zenCard')}>
      <Button
        className="card-screen-toggle"
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-keyshortcuts={binding === 'KeyZ' ? 'Z' : undefined}
        onMouseDown={(e) => {
          if (e.button === 0) e.preventDefault()
        }}
        onClick={toggle}
      >
        {full ? <Minimize /> : <Maximize />}
      </Button>
    </Hint>
  )
}
