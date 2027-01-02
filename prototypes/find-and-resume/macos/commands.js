// Loaded only by the optional AppKit host. Always invoke the same controls as the pointer.
{
  let composing = false
  addEventListener('compositionstart', () => (composing = true), true)
  addEventListener('compositionend', () => (composing = false), true)
  window.polkaMacStudy = async (command) => {
    if (composing) return false
    const dialog = document.querySelector('dialog[open]')
    const action = (root) => root.querySelector('[data-place-action="' + command + '"]')
    if (dialog) {
      if (command === 'close') {
        if (dialog.requestClose) dialog.requestClose()
        else dialog.querySelector('header .icon')?.click()
      }
      if (command === 'new') dialog.querySelector('.placepicker input')?.focus()
      if (command === 'restore') action(dialog)?.click()
      return false
    }
    const backgroundRestore =
      command === 'restore' && document.querySelector('.places .tabtools [data-place-action="restore"]')
    if ((command === 'new' || backgroundRestore) && !document.querySelector('.lab-tabs')) {
      // A background web view can pause animation frames. Wait for the new scene itself.
      await new Promise((resolve) => {
        function done() {
          observer.disconnect()
          clearTimeout(timeout)
          resolve()
        }
        const observer = new MutationObserver(() => {
          if (document.querySelector('.lab-tabs .places')) done()
        })
        const timeout = setTimeout(done, 1500)
        observer.observe(document.querySelector('.lab'), { attributes: true, attributeFilter: ['class'] })
        location.hash = 'tabs'
      })
    }
    const panel = document.querySelector('.lab-tabs .places')
    const button = panel && action(panel)
    if (button) button.click()
    // Closing a single place falls through to the host window.
    return command === 'close' && !button
  }
}
