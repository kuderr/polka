import {
  currentConnection,
  message,
  pageEntry,
  readTabs,
  skipReason,
  sendBatches,
  sendCurrent,
} from './bridge.js'
import { clearForScreenshot, feedback, resultLines, resultMenu, updateMenu } from './feedback.js'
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
  resultMenu()
  for (const [id, key, contexts, documentUrlPatterns] of [
    ['save', 'save', ['page']],
    ['tagged', 'saveTagged', ['page']],
    ['moment', 'moment', ['page', 'video'], videos],
    ['quote', 'quote', ['selection']],
    ['link', 'link', ['link']],
    ['image', 'image', ['image']],
    ['shot', 'screenshot', ['page', 'selection']],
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

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.cfg) void updateMenu([]).catch(() => {})
})

// Keep unexpected server and browser diagnostics in the extension settings.
const knownErrors = [
  'noTabPermission',
  'noServerPermission',
  'invalidKey',
  'unavailable',
  'connectionChanged',
  'needPage',
  'openTab',
  'changedPage',
  'tooLarge',
  'quoteFull',
  'privateVideo',
  'videoAccess',
  'videoNotReady',
  'waitForAd',
  'unsupportedVideo',
].map((key) => message(key))
async function failure(tab, err, reasons) {
  await chrome.storage.local.set({ lastError: err.message })
  const detail = knownErrors.includes(err.message) ? err.message : message('notConfirmed')
  await feedback(tab, '!', reasons || [detail], 'error')
}

// Keep the pre-picker selection in memory only. Opening a new tab changes
// Chromium's highlighted tabs, and the same options page can be open twice.
const reviews = new Map()
chrome.runtime.onMessage.addListener((request, sender, reply) => {
  const review = reviews.get(request?.review)
  if (!review || sender.tab?.windowId !== review.windowId) return
  reviews.delete(request.review)
  currentConnection(review.cfg).then(
    () => reply({ records: review.records, error: review.error, warning: review.warning }),
    (err) => reply({ error: err.message })
  )
  return true
})

async function openReview(windowId, cfg, records, error, warning) {
  const id = crypto.randomUUID()
  reviews.set(id, { windowId, cfg, records, error, warning })
  setTimeout(() => reviews.delete(id), 30000)
  await chrome.tabs.create({ windowId, url: chrome.runtime.getURL('options.html?review=' + id) })
}

async function collect(tab, cfg, selected, review) {
  const windowId = tab.windowId
  let tabs
  try {
    tabs = await readTabs(review ? { windowId } : { windowId, highlighted: true })
  } catch (err) {
    if (!review) throw err
    return openReview(windowId, cfg, [], err.message)
  }
  // Never send a different selection if the user switched tabs at the prompt.
  const highlighted = review ? tabs.filter((t) => t.highlighted) : tabs
  if (highlighted.length !== selected.size || highlighted.some((t) => !selected.has(t.id)))
    throw Error(message('changedPage'))
  const skipped = { protectedTabs: 0, unsupported: 0 }
  const safe = tabs.filter((tab) => {
    const reason = skipReason(tab)
    if (reason && selected.has(tab.id)) skipped[reason]++
    return !reason
  })
  const reasons = Object.entries(skipped)
    .filter(([, count]) => count)
    .map(([reason, count]) => message(reason, String(count)))
  if (review)
    return openReview(
      windowId,
      cfg,
      safe.map(({ title, url, highlighted }) => ({ title, url, highlighted })),
      undefined,
      reasons.join('\n')
    )

  if (!safe.length) return failure(tab, Error(reasons.join('\n')), reasons)
  const result = await sendBatches(
    safe.map(({ title, url }) => ({ title, url })),
    cfg
  )
  await chrome.storage.local.remove('lastError')
  const lines = [...resultLines(result), ...reasons]
  const partial = reasons.length > 0 || (result.count > 0 && result.repeated > 0)
  let label = result.count ? String(result.count) : '='
  if (partial) label = tabs.length < 10 ? result.count + '/' + tabs.length : '!'
  await feedback(tab, label, lines, partial ? 'partial' : result.count ? 'ok' : 'duplicate')
}

function tabAction(tab, review = false) {
  // In MV3 the permission gesture survives a first-level Chrome callback,
  // but not an await or a nested query. Start both checks in that gesture.
  let settings, highlighted
  function ready() {
    if (chrome.runtime.lastError) return failure(tab, Error(chrome.runtime.lastError.message))
    if (!settings || !highlighted) return
    if (!settings.cfg) return options()
    const selected = new Set(highlighted.map((t) => t.id))
    if (!selected.has(tab.id)) return failure(tab, Error(message('changedPage')))
    if (selected.size === 1) return clip(tab, review ? 'tagged' : 'save', {}, settings.cfg)
    return collect(tab, settings.cfg, selected, review).catch((err) => failure(tab, err))
  }
  chrome.storage.local.get('cfg', (result) => {
    settings = result
    ready()
  })
  chrome.tabs.query({ windowId: tab.windowId, highlighted: true }, (tabs) => {
    highlighted = tabs
    ready()
  })
}

async function clip(tab, kind = 'save', info = {}, connection) {
  if (!tab) return
  if (kind === 'settings') return options()
  const cfg = connection || (await chrome.storage.local.get('cfg')).cfg
  if (!cfg) return options()
  try {
    // The command or context click grants activeTab. Pass only the tab ID, never a URL,
    // title or connection key in the extension page's address.
    if (kind === 'tagged') {
      if (!Number.isInteger(tab.id) || tab.id < 0) throw Error(message('openTab'))
      await chrome.tabs.create({
        windowId: tab.windowId,
        url: chrome.runtime.getURL('options.html?save=' + tab.id),
      })
      return
    }
    const entry = kind === 'moment' ? await videoEntry(tab) : pageEntry(tab, kind, info)
    if (kind === 'shot') {
      const { url } = entry
      const active = async () => (await chrome.tabs.query({ active: true, windowId: tab.windowId }))[0]
      await clearForScreenshot(tab.id)
      const before = await active()
      if (before?.id !== tab.id || before.url !== url) throw Error(message('openTab'))
      const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 81 })
      const after = await active()
      if (after?.id !== tab.id || after.url !== url) throw Error(message('changedPage'))
      entry.screenshot = image
    }
    const r = await sendCurrent([entry], cfg)
    await chrome.storage.local.remove('lastError')
    const updated = kind === 'shot' || entry.body
    if (r.count) await feedback(tab, '✓', [message('added', '1')])
    else if (updated) await feedback(tab, '✓', [message('updated')])
    else await feedback(tab, '=', [message('repeated', '1')], 'duplicate')
  } catch (err) {
    await failure(tab, err)
  }
}
chrome.action.onClicked.addListener((tab) => tabAction(tab))
chrome.contextMenus.onClicked.addListener((i, t) => {
  if (!i.menuItemId.startsWith('result')) return clip(t, i.menuItemId, i)
})
chrome.commands.onCommand.addListener(async (command, tab) => {
  // Keep the existing command ID so Chromium preserves custom shortcuts on upgrade.
  if (command === 'collection') {
    const source = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
    if (source) tabAction(source, true)
    return
  }
  const kind = { moment: 'moment', screenshot: 'shot' }[command]
  if (kind) await clip(tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0], kind)
})
