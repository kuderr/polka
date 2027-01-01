import { message } from './bridge.js'

export function resultLines({ count, repeated }) {
  const lines = []
  if (count) lines.push(message('added', String(count)))
  if (repeated) lines.push(message('repeated', String(repeated)))
  return lines
}

// Chrome owns the toolbar tooltip and may not open it while the pointer is
// already on the icon. Keep the last result readable on restricted pages too.
// At most one row per outcome (added, duplicate, protected, unavailable).
const rows = ['result-1', 'result-2', 'result-3', 'result-4']
export function resultMenu() {
  const contexts = ['action']
  const title = message('lastSave')
  chrome.contextMenus.create({ id: 'result', contexts, title, visible: false })
  for (const id of rows)
    chrome.contextMenus.create({ id, contexts, parentId: 'result', title, enabled: false, visible: false })
}

export async function updateMenu(lines) {
  await Promise.all(
    rows.map((id, i) =>
      chrome.contextMenus.update(id, lines[i] ? { title: lines[i], visible: true } : { visible: false })
    )
  )
  await chrome.contextMenus.update('result', { visible: !!lines.length })
}

// Runs in the extension's isolated world in the originating tab only. Never
// put page details, keys or server-supplied error text into the document.
function showNotice(expected, lines, duration) {
  if (location.href !== expected || document.hidden || !document.body) return
  globalThis.dismissPolkaNotice?.()
  if (!lines.length) return
  const host = document.createElement('div')
  host.style.cssText = `
    all: initial !important; position: fixed !important; top: 12px !important; right: 12px !important;
    z-index: 2147483647 !important; pointer-events: none !important; user-select: none !important;
  `
  const shadow = host.attachShadow({ mode: 'closed' })
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  const box = document.createElement('div')
  box.setAttribute('role', 'status')
  box.setAttribute('aria-atomic', 'true')
  box.style.cssText = `
    box-sizing: border-box; max-width: min(340px, 100vw - 24px); padding: 12px 16px;
    border: 1px solid ${dark ? '#414547' : '#dedfe0'}; border-radius: 12px;
    background: ${dark ? '#1b1d1f' : '#fff'}; color: ${dark ? '#f2f4f3' : '#202224'};
    box-shadow: 0 4px 20px #0002; font: 14px/1.5 system-ui, sans-serif;
    overflow-wrap: anywhere; text-wrap: balance; direction: ltr;
  `
  shadow.append(box)
  document.body.append(host)
  const name = document.createElement('strong')
  name.style.cssText = 'display: block; font-weight: 650; margin-bottom: 5px'
  name.textContent = 'Polka'
  box.append(name)
  for (const line of lines) {
    const row = document.createElement('div')
    row.style.cssText = 'margin-top: 3px; line-height: 1.4'
    row.textContent = line
    box.append(row)
  }
  const timer = setTimeout(dismiss, duration)
  function dismiss() {
    host.remove()
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', dismiss)
    delete globalThis.dismissPolkaNotice
  }
  globalThis.dismissPolkaNotice = dismiss
  document.addEventListener('visibilitychange', dismiss)
}

export async function clearForScreenshot(tabId) {
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: () => {
        if (!globalThis.dismissPolkaNotice) return
        globalThis.dismissPolkaNotice()
        // Give the browser a frame to repaint before captureVisibleTab.
        return new Promise((resolve) => {
          // Background tabs can stop receiving animation frames. The caller
          // rechecks the active tab and URL before taking the screenshot.
          setTimeout(resolve, 250)
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })
      },
    })
    .catch(() => {})
}

const badges = new Map()
const duration = 6000
export async function feedback(tab, label, lines, state = 'ok') {
  const tabId = tab?.id
  if (tabId === undefined) return
  const previous = badges.get(tabId)
  clearTimeout(previous?.timer)
  badges.delete(tabId)
  void updateMenu(tab.incognito ? [] : lines).catch(() => {})
  const notice = state !== 'ok'
  if ((notice || previous?.notice) && /^https?:/.test(tab.url)) {
    // Script injection can be unavailable even on HTTP pages, e.g. the Web Store.
    void chrome.scripting
      .executeScript({
        target: { tabId },
        func: showNotice,
        args: [tab.url, notice ? lines : [], duration],
      })
      .catch(() => {})
  }
  try {
    const color = state === 'error' ? '#b83729' : state === 'partial' ? '#956000' : '#256c4b'
    await chrome.action.setBadgeBackgroundColor({ tabId, color })
    await chrome.action.setTitle({ tabId, title: lines.join('\n') })
    await chrome.action.setBadgeText({ tabId, text: label })
    const timer = setTimeout(() => {
      badges.delete(tabId)
      void chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {})
    }, duration)
    badges.set(tabId, { timer, notice })
  } catch {
    // The tab may have closed after Polka already confirmed the save.
  }
}
