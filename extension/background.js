import { message, send, summary, usable } from './bridge.js'
import { videoEntry } from './video.js'
const options = () => chrome.runtime.openOptionsPage()

// Limit the extra menu item to pages that are likely to support timed links.
const videos = [
  '*://*.youtube.com/*',
  '*://*.youtube-nocookie.com/*',
  '*://youtu.be/*',
  '*://*.vimeo.com/*',
  ...['mp4', 'm4v', 'webm', 'ogv', 'mov'].map((ext) => '*://*/*.' + ext + '*'),
]
async function menus() {
  await chrome.contextMenus.removeAll()
  for (const [id, key, contexts, documentUrlPatterns] of [
    ['save', 'save', ['page']],
    ['moment', 'moment', ['page', 'video'], videos],
    ['quote', 'quote', ['selection']],
    ['link', 'link', ['link']],
    ['image', 'image', ['image']],
    ['shot', 'screenshot', ['page', 'selection']],
    ['batch', 'collection', ['page']],
    ['settings', 'settings', ['page']],
  ]) {
    chrome.contextMenus.create({ id, title: message(key), contexts, documentUrlPatterns })
  }
}
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await menus()
  if (reason === 'install') await options()
})
// A browser language change takes effect after a restart.
chrome.runtime.onStartup.addListener(menus)

const badges = new Map()
async function badge(tabId, ok, label, title) {
  if (tabId === undefined) return
  clearTimeout(badges.get(tabId))
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: ok ? '#256c4b' : '#b83729' })
    await chrome.action.setBadgeText({ tabId, text: label })
    await chrome.action.setTitle({ tabId, title })
    badges.set(
      tabId,
      setTimeout(() => {
        badges.delete(tabId)
        void chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {})
      }, 4500)
    )
  } catch {
    // The tab may have closed after Polka already confirmed the save.
  }
}
async function clip(tab, kind = 'save', info = {}) {
  if (!tab) return
  if (kind === 'settings' || kind === 'batch') return options()
  if (!(await chrome.storage.local.get('cfg')).cfg) return options()
  try {
    const url = kind === 'link' ? info.linkUrl : kind === 'image' ? info.srcUrl : tab.url
    if (!usable(url)) throw Error(message('needPage'))
    const entry = kind === 'moment' ? await videoEntry(tab) : { url }
    if (kind !== 'moment' && url === tab.url && tab.title) entry.title = tab.title
    if (info.selectionText) entry.body = info.selectionText.slice(0, 200000)
    if (kind === 'shot') {
      const active = async () => (await chrome.tabs.query({ active: true, windowId: tab.windowId }))[0]
      const before = await active()
      if (before?.id !== tab.id || before.url !== url) throw Error(message('openTab'))
      const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 81 })
      const after = await active()
      if (after?.id !== tab.id || after.url !== url) throw Error(message('changedPage'))
      entry.screenshot = image
    }
    const r = await send([entry])
    await chrome.storage.local.remove('lastError')
    const updated = kind === 'shot' || entry.body
    await badge(
      tab.id,
      true,
      r.count || updated ? '✓' : '=',
      !r.count && updated ? message('updated') : summary(r)
    )
  } catch (err) {
    await chrome.storage.local.set({ lastError: err.message })
    await badge(tab.id, false, '!', err.message)
  }
}
chrome.action.onClicked.addListener((t) => clip(t))
chrome.contextMenus.onClicked.addListener((i, t) => clip(t, i.menuItemId, i))
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'collection') return options()
  if (command === 'moment' || command === 'screenshot')
    await clip(
      tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0],
      command === 'moment' ? 'moment' : 'shot'
    )
})
