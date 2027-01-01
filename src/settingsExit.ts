import { reduced } from './Motion'

// Release the real dialog, focus trap and scroll lock in the closing commit.
// Only an inert visual copy follows the sheet out, including its scroll position.
export function animateSettingsExit(panel: HTMLDivElement) {
  if (!panel.isConnected || document.hidden || reduced() || !panel.animate) return
  const layer = document.createElement('div')
  layer.className = 'preferences-exit'
  layer.inert = true
  layer.setAttribute('aria-hidden', 'true')
  const copy = document.createElement('div')
  copy.className = 'preferences bg-background'
  for (const child of panel.children) copy.append(child.cloneNode(true))
  for (const el of copy.querySelectorAll('[id]')) el.removeAttribute('id')
  for (const input of copy.querySelectorAll<HTMLInputElement>('input[type=password],input[type=file]')) {
    input.removeAttribute('value')
    input.value = ''
  }
  const style = getComputedStyle(panel)
  copy.style.transform = style.transform
  // A second press can interrupt the entrance before the scrim finishes.
  const overlay = panel.previousElementSibling
  const opacity = overlay?.matches('[data-slot=dialog-overlay]')
    ? Number(getComputedStyle(overlay).opacity)
    : 1
  copy.style.opacity = String(Math.min(1, Number(style.opacity) / (opacity || 1)))
  layer.append(copy)
  document.body.append(layer)
  for (const selector of ['.settings', '.settings-side']) {
    const target = copy.querySelector(selector)
    if (target) target.scrollTop = panel.querySelector(selector)?.scrollTop ?? 0
  }

  const options = { duration: 150, easing: 'ease-in', fill: 'both' as const }
  copy.animate([{ translate: '0px' }, { translate: '26px' }], options)
  const fade = layer.animate([{ opacity }, { opacity: 0 }], options)
  const controller = new AbortController()
  const remove = () => {
    controller.abort()
    layer.remove()
  }
  fade.onfinish = fade.oncancel = remove
  // WebKit can pause animations indefinitely in a background window.
  document.addEventListener('visibilitychange', remove, { signal: controller.signal })
  for (const event of ['pointerdown', 'keydown'])
    window.addEventListener(event, remove, { capture: true, signal: controller.signal })
}
