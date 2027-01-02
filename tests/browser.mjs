import { chromium, firefox, webkit } from 'playwright-core'

export function launchBrowser({ classicScrollbars = false } = {}) {
  const name = process.env.POLKA_TEST_BROWSER || 'chromium'
  const engine = [chromium, firefox, webkit].find((browser) => browser.name() === name)
  if (!engine) throw Error('Unsupported POLKA_TEST_BROWSER ' + name)
  return engine.launch({
    ...(engine === chromium ? { channel: process.env.CHROME_CHANNEL || 'chrome' } : {}),
    ...(engine === chromium && classicScrollbars ? { args: ['--disable-features=OverlayScrollbar'] } : {}),
    headless: true,
  })
}

// macOS WebKit reserves plain Tab for text controls. Option+Tab traverses
// the full tab order, including buttons, without changing system preferences.
export function pressTab(page, backward = false) {
  const full = process.platform === 'darwin' && page.context().browser()?.browserType().name() === 'webkit'
  return page.keyboard.press((backward ? 'Shift+' : '') + (full ? 'Alt+Tab' : 'Tab'))
}

export async function dragTo(source, target, options) {
  await source.dragTo(target, options)
  const page = source.page()
  // Playwright WebKit can finish an HTML drag without releasing its virtual pointer.
  // Without pointerup its next click omits pointerdown, even on a plain HTML button.
  if (page.context().browser()?.browserType().name() === 'webkit') await page.mouse.up()
}

export function pasteText(page, text) {
  return page.evaluate((value) => {
    // Firefox creates its own clipboardData. Populate the event after construction.
    const event = new ClipboardEvent('paste', {
      clipboardData: new DataTransfer(),
      bubbles: true,
      cancelable: true,
    })
    event.clipboardData.setData('text/plain', value)
    if (event.clipboardData.getData('text/plain') !== value) throw Error('Empty test clipboard')
    document.body.dispatchEvent(event)
  }, text)
}
