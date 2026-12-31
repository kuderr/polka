import { message, send, sendCurrent, summary, parseAddress, tagNames, usable } from './bridge.js'
import { containsAccessData } from './privacy.js'
const $ = (id) => document.getElementById(id)
const sourceId = new URLSearchParams(location.search).get('save')
if (sourceId !== null) history.replaceState(null, '', location.pathname)
document.documentElement.lang = chrome.i18n.getUILanguage()
for (const el of document.querySelectorAll('[data-msg]')) el.textContent = message(el.dataset.msg)
for (const el of document.querySelectorAll('[data-label]'))
  el.setAttribute('aria-label', message(el.dataset.label))
for (const el of document.querySelectorAll('[data-placeholder]'))
  el.placeholder = message(el.dataset.placeholder)

function report(id, text, err = false) {
  $(id).textContent = text
  $(id).classList.toggle('bad', err)
}

const edge =
  /Edg\//.test(navigator.userAgent) ||
  navigator.userAgentData?.brands.some(({ brand }) => brand === 'Microsoft Edge')
const shortcutPage = (edge ? 'edge' : 'chrome') + '://extensions/shortcuts'
$('customize').onclick = async () => {
  try {
    await chrome.tabs.create({ url: shortcutPage })
  } catch {
    report('shortcutHelp', message('openShortcuts', shortcutPage))
  }
}

async function bindings() {
  try {
    const commands = await chrome.commands.getAll()
    for (const key of document.querySelectorAll('[data-command]')) {
      const shortcut = commands.find((c) => c.name === key.dataset.command)?.shortcut
      key.textContent = shortcut || message('unassigned')
      key.classList.toggle('inactive', !shortcut)
    }
  } catch {
    report('shortcutHelp', message('openShortcuts', shortcutPage))
  }
}
window.addEventListener('focus', bindings)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void bindings()
})
void bindings()

let connection
function showConnection(cfg) {
  if (connection?.base !== cfg?.base || connection?.clip !== cfg?.clip) {
    clearTabs()
    $('key').value = ''
    connection = cfg
  }
  $('paired').hidden = $('batch').hidden = !cfg
  $('pairing').hidden = !!cfg
  report('server', cfg?.base || '')
}
const read = async () => {
  const { cfg, lastError } = await chrome.storage.local.get(['cfg', 'lastError'])
  showConnection(cfg)
  if (lastError) report('connection', lastError, true)
}
function connecting(busy) {
  for (const id of ['key', 'connect', 'unlink', 'list']) $(id).disabled = busy
  $('link').setAttribute('aria-busy', String(busy))
}
$('link').onsubmit = async (e) => {
  e.preventDefault()
  if ($('connect').disabled) return
  connecting(true)
  report('connection', message('checking'))
  let cfg
  try {
    cfg = parseAddress($('key').value)
    if (
      cfg.base.startsWith('https://') &&
      !(await chrome.permissions.request({ origins: [cfg.base + '/*'] }))
    )
      throw Error(message('noServerPermission'))
    await send([], cfg)
    await chrome.storage.local.set({ cfg, lastError: '' })
    cfg = undefined
    $('key').value = ''
    await read()
    report('connection', message('connected'))
  } catch (e) {
    await forget(cfg)
    report('connection', e.message, true)
  } finally {
    connecting(false)
  }
}
$('unlink').onclick = async () => {
  connecting(true)
  try {
    const { cfg } = await chrome.storage.local.get('cfg')
    await chrome.storage.local.remove(['cfg', 'lastError'])
    clearTabs()
    await forget(cfg)
    await read()
    report('connection', message('disconnected'))
  } catch (err) {
    report('connection', err.message, true)
  } finally {
    connecting(false)
    if (!$('pairing').hidden) $('key').focus()
  }
}
async function forget(cfg) {
  if (cfg?.base.startsWith('https://'))
    await chrome.permissions.remove({ origins: [cfg.base + '/*'] }).catch(() => {})
}

const tabs = []
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.cfg) return
  showConnection(changes.cfg.newValue)
  report('connection', message(connection ? 'connected' : 'disconnected'))
})
function clearTabs(single = false) {
  $('tabs').replaceChildren()
  tabs.length = 0
  $('filters').hidden = $('selection').hidden = true
  $('shortcuts').hidden = $('list').hidden = $('tabHelp').hidden = single
  $('reviewClose').hidden = !single
  $('tabTitle').textContent = single ? message('saveTagged').replace(/…$/, '') : message('tabs')
  $('send').textContent = message(single ? 'save' : 'send')
  $('tags').value = ''
  $('tags').removeAttribute('aria-invalid')
  $('search').value = ''
  report('status', '')
}
$('reviewClose').onclick = () => window.close()
$('tags').oninput = () => {
  if ($('tags').hasAttribute('aria-invalid')) {
    $('tags').removeAttribute('aria-invalid')
    report('status', '')
  }
}
function update() {
  const visible = tabs.filter((t) => !t.label.hidden)
  const chosen = visible.filter((t) => t.box.checked).length
  const total = tabs.filter((t) => t.box.checked).length
  $('toggle').disabled = !visible.length
  $('toggle').checked = !!visible.length && chosen === visible.length
  $('toggle').indeterminate = chosen > 0 && chosen < visible.length
  $('counter').textContent = message('selected', [String(total), String(tabs.length)])
  $('send').disabled = !total
}
$('toggle').onchange = () => {
  for (const t of tabs) if (!t.label.hidden) t.box.checked = $('toggle').checked
  update()
}
$('search').oninput = () => {
  const q = $('search').value.toLowerCase().trim()
  for (const t of tabs) t.label.hidden = !t.search.includes(q)
  update()
}
function listPages(records, single = false) {
  clearTabs(single)
  for (const tab of records) {
    if (!usable(tab.url)) continue
    const hostName = new URL(tab.url).hostname
    const vimeo = /(^|\.)vimeo\.com$/i.test(hostName)
    if (containsAccessData(tab.url, vimeo) || containsAccessData(tab.title || '', vimeo)) continue
    const l = document.createElement(single ? 'div' : 'label'),
      box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = single || !!tab.highlighted
    const text = document.createElement('span'),
      host = document.createElement('small')
    text.textContent = tab.title || tab.url
    host.textContent = hostName
    text.append(host)
    box.onchange = update
    if (!single) l.append(box)
    l.append(text)
    l.title = tab.url
    $('tabs').append(l)
    tabs.push({
      box,
      label: l,
      search: ((tab.title || '') + ' ' + tab.url).toLowerCase(),
      item: { title: tab.title, url: tab.url },
    })
  }
  $('selection').hidden = !tabs.length
  $('filters').hidden = single || !tabs.length
  update()
  if (!tabs.length) return report('status', message(single ? 'pageUnavailable' : 'noTabs'))
  if (single) $('tags').focus()
}
$('list').onclick = async () => {
  if ($('list').disabled || !connection) return
  const target = connection
  $('list').disabled = true
  try {
    if (!(await chrome.permissions.request({ permissions: ['tabs'] })))
      throw Error(message('noTabPermission'))
    let records
    try {
      records = await chrome.tabs.query({ currentWindow: true })
    } finally {
      await chrome.permissions.remove({ permissions: ['tabs'] }).catch(() => {})
    }
    if (target !== connection) return
    listPages(records)
  } catch (err) {
    report('status', err.message, true)
  } finally {
    $('list').disabled = false
  }
}
$('selection').onsubmit = async (e) => {
  e.preventDefault()
  if ($('send').disabled || !connection) return
  const target = connection
  const selected = tabs.filter((t) => t.box.checked)
  if (!selected.length) return report('status', message('selectFirst'))
  const fields = document.querySelectorAll('button:enabled,input:enabled')
  for (const field of fields) field.disabled = true
  let count = 0,
    repeated = 0
  try {
    const tags = tagNames($('tags').value)
    for (let i = 0; i < selected.length; i += 250) {
      const batch = selected.slice(i, i + 250)
      const r = await sendCurrent(
        batch.map((t) => t.item),
        target,
        tags
      )
      if (target !== connection) return
      count += r.count
      repeated += r.repeated
      for (const row of batch) row.box.checked = false
    }
    clearTabs(!$('reviewClose').hidden)
    report('status', summary({ count, repeated }))
  } catch (err) {
    if (target === connection) {
      if (err.message === message('invalidTags')) $('tags').setAttribute('aria-invalid', 'true')
      report('status', (count || repeated ? summary({ count, repeated }) + '. ' : '') + err.message, true)
    }
  } finally {
    for (const field of fields) field.disabled = false
    update()
    if (target === connection) {
      if ($('tags').hasAttribute('aria-invalid')) $('tags').focus()
      if (!$('reviewClose').hidden && $('selection').hidden) $('reviewClose').focus()
      $('status').scrollIntoView({ block: 'nearest' })
    }
  }
}

// The browser can display the form while the storage read is still pending.
try {
  await read()
} catch {
  report('connection', message('settingsError'), true)
}
connecting(false)
if (!$('pairing').hidden) $('key').focus()
else if (sourceId && /^\d+$/.test(sourceId)) {
  const target = connection
  try {
    const tab = await chrome.tabs.get(Number(sourceId))
    if (target === connection) listPages([tab], true)
  } catch {
    if (target === connection) report('status', message('pageUnavailable'), true)
  }
}
