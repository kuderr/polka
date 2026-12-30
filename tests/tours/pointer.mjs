// The browser compositor omits the native pointer. Draw just its outline and press feedback at real input events.
export function pointer() {
  const cursor = document.createElement('div')
  cursor.setAttribute('aria-hidden', 'true')
  cursor.style.cssText =
    'pointer-events:none;position:fixed;left:-3px;top:-3px;z-index:2147483647;line-height:0'
  cursor.innerHTML = `<svg width="25" height="30" viewBox="0 0 25 30" style="filter:drop-shadow(0 1px 1.4px #0006);transform-origin:3px 3px">
    <path d="M3 3L20 16.8L12.9 17.6L17 25.8L12.8 27.8L8.7 19.5L3 24Z" fill="#16201f" stroke="white" stroke-width="1.8" stroke-linejoin="round"/>
  </svg>`
  document.documentElement.append(cursor)
  const arrow = cursor.firstElementChild
  for (const event of ['pointermove', 'dragover'])
    window.addEventListener(
      event,
      (e) => {
        cursor.style.transform = 'translate(' + e.clientX + 'px,' + e.clientY + 'px)'
      },
      true
    )
  window.addEventListener(
    'pointerdown',
    () => {
      arrow.style.transform = 'scale(.84)'
      const ring = document.createElement('div')
      ring.style.cssText =
        'position:absolute;inset:-17px auto auto -17px;width:40px;height:40px;border-radius:50%;border:2px solid #197550;box-shadow:0 0 0 1px #fffd'
      cursor.prepend(ring)
      ring
        .animate(
          [
            { transform: 'scale(.3)', opacity: 0.9 },
            { transform: 'scale(1.2)', opacity: 0 },
          ],
          { duration: 340, easing: 'ease-out' }
        )
        .finished.then(() => ring.remove())
    },
    true
  )
  for (const event of ['pointerup', 'dragend', 'pointercancel'])
    window.addEventListener(
      event,
      () => {
        arrow.style.transform = ''
      },
      true
    )
}
