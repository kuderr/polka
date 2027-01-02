import { useEffect, useLayoutEffect, useRef } from 'react'
import { native, quickMode } from '../api'
import { isEditable } from '../model'
import { tabCommand, tabIndex } from '../shortcuts'
import type { PlaceTabs } from './usePlaceTabs'

type Command = 'new' | 'close' | 'restore'
const overlays =
  '[data-state="open"]:is([role=menu],[role=listbox],[role=dialog],[role=alertdialog],[data-slot=popover-content])'

export function useTabCommands(tabs: PlaceTabs, blocked: boolean) {
  const latest = useRef({ tabs, blocked })
  useLayoutEffect(() => {
    latest.current = { tabs, blocked }
  })
  useEffect(() => {
    if (quickMode) return
    let composing = false
    const start = () => {
      composing = true
    }
    const finish = () => {
      composing = false
    }
    function run(action: Command) {
      const { tabs, blocked } = latest.current
      if (document.querySelector(overlays)) {
        // Give the topmost dialog its regular cancellation path, including
        // discard confirmation for dirty drafts and guards on pending writes.
        if (action === 'close')
          (document.activeElement ?? document).dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
          )
        return
      }
      if (blocked || (!tabs.allowed && action !== 'close')) return
      if (action === 'new') tabs.pick(true)
      else if (action === 'restore') tabs.restore()
      else tabs.close()
    }
    function key(event: KeyboardEvent) {
      if (composing) return
      const action = tabCommand(event)
      if (!action || document.querySelector('[data-listening]')) return
      if (typeof action === 'number') {
        const { tabs: model, blocked } = latest.current
        if (blocked || !model.allowed || !model.multiple || document.querySelector(overlays)) return
        // A shelf query travels with the tab. Do not steal a number chord
        // from an editor, where switching away can also commit a draft.
        if (
          isEditable(event.target) &&
          !(event.target instanceof Element && event.target.closest('.quick-search'))
        )
          return
        const open = model.tabs.open
        const tab = open[tabIndex(action, open.length)]
        if (!tab) return
        event.preventDefault()
        model.open(tab.to)
        return
      }
      event.preventDefault()
      run(action)
    }
    // macOS consumes native menu accelerators before WKWebView. Other
    // desktops dispatch physical key events to this same window handler.
    const menu =
      native &&
      import('@tauri-apps/api/event').then(({ listen }) =>
        listen<Command>(
          'polka-tab-command',
          ({ payload }) => {
            if (composing || !['new', 'close', 'restore'].includes(payload)) return
            // AppKit consumed the chord. Let the recorder display its ordinary
            // conflict or reservation message without invoking the command.
            if (document.querySelector('[data-listening]')) {
              const close = payload === 'close'
              window.dispatchEvent(
                new KeyboardEvent('keydown', {
                  code: close ? 'KeyW' : 'KeyT',
                  key: close ? 'w' : 't',
                  metaKey: true,
                  shiftKey: payload === 'restore',
                  cancelable: true,
                })
              )
            } else run(payload)
          },
          { target: 'main' }
        )
      )
    // Board search and inline editors stop bubbling to contain local keys.
    // Handle tab chords before those editors, leaving recording to Settings.
    window.addEventListener('keydown', key, true)
    window.addEventListener('compositionstart', start)
    window.addEventListener('compositionend', finish)
    window.addEventListener('blur', finish)
    return () => {
      if (menu) void menu.then((unlisten) => unlisten())
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('compositionstart', start)
      window.removeEventListener('compositionend', finish)
      window.removeEventListener('blur', finish)
    }
  }, [])
}
