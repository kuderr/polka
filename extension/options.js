import {
  message,
  send,
  sendBatches,
  summary,
  parseAddress,
  serverPermission,
  currentConnection,
  pairLocal,
  probe,
  readTabs,
  skipReason,
  tagNames,
} from './bridge.js'
import { resultLines, updateMenu } from './feedback.js'
const $ = (id) => document.getElementById(id)
const params = new URLSearchParams(location.search)
const sourceId = params.get('save')
const review = params.get('review')
if (sourceId !== null || review) history.replaceState(null, '', location.pathname)
const dedicated = !!(review || sourceId)
if (dedicated) $('account').hidden = $('shortcuts').hidden = true
if (dedicated) {
  $('filters').before($('selection'))
  $('tabs').after($('list'))
}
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
const key = $('key')
const localAddress = /^http:\/\/(?:127\.0\.0\.1|localhost):(\d{1,5})\/?$/i
const connectionText = () => (connection ? connection.base + '/#clip=' + connection.clip : key.value.trim())
let revealed = false
function displayKey(show = false) {
  const hasKey = !!connection || (!!key.value && !localAddress.test(key.value.trim()))
  revealed = show && hasKey
  key.readOnly = !!connection
  key.type = hasKey && !revealed && !connection ? 'password' : 'text'
  // Keep the paired key out of the DOM until the user asks to see it.
  if (connection) key.value = revealed ? connectionText() : connection.base + '/#clip=••••••••'
  $('reveal').hidden = !hasKey
  $('reveal').setAttribute('aria-pressed', String(revealed))
  $('reveal').title = message(revealed ? 'hideConnection' : 'showConnection')
  $('reveal').setAttribute('aria-label', $('reveal').title)
}
key.oninput = () => {
  displayKey(revealed)
  let server
  try {
    const cfg = parseAddress(key.value)
    if (serverPermission(cfg)) server = cfg.base
  } catch {
    // A partially typed string is validated on submit.
  }
  report('accessHelp', server ? message('serverAccess', server) : '')
  report('connection', '')
  report('copyStatus', '')
}
key.onfocus = () => {
  if (!connection && key.value === key.defaultValue) key.select()
}
$('reveal').onclick = () => displayKey(!revealed)
window.addEventListener('blur', () => {
  if (revealed) displayKey()
})
$('copy').title = message('copyConnection')
let copiedTimer
$('copy').onclick = async () => {
  const value = connectionText()
  if (!value) return
  clearTimeout(copiedTimer)
  try {
    await navigator.clipboard.writeText(value)
    report('copyStatus', message('copied'))
  } catch {
    report('copyStatus', message('copyFailed'), true)
  }
  copiedTimer = setTimeout(() => report('copyStatus', ''), 3000)
}

let healthTimer
let healthRevision = 0
async function checkHealth() {
  clearTimeout(healthTimer)
  const revision = ++healthRevision
  const cfg = connection
  if (document.hidden && revealed) displayKey()
  if (document.hidden || !cfg || dedicated) return
  const permission = serverPermission(cfg)
  if (permission) {
    const allowed = await chrome.permissions.contains(permission)
    if (revision !== healthRevision) return
    $('grant').hidden = allowed
    report('accessHelp', allowed ? '' : message('serverAccess', cfg.base))
    if (!allowed) report('connection', message('noServerPermission'), true)
    else if ($('connection').textContent === message('noServerPermission')) report('connection', '')
    return
  }
  const failure = await probe(cfg).then(
    () => null,
    (err) => err.message
  )
  if (revision !== healthRevision) return
  if (
    failure ||
    !$('connection').textContent ||
    [message('unavailable'), message('invalidKey')].includes($('connection').textContent)
  )
    report('connection', failure || message('connected'), !!failure)
  healthTimer = setTimeout(checkHealth, 2500)
}
document.addEventListener('visibilitychange', checkHealth)
for (const event of [chrome.permissions.onRemoved, chrome.permissions.onAdded]) {
  event.addListener(({ origins }) => {
    if (origins?.length && serverPermission(connection)) void checkHealth()
  })
}
function showConnection(cfg) {
  if (connection?.base !== cfg?.base || connection?.clip !== cfg?.clip || connection?.local !== cfg?.local) {
    clearTabs()
    connection = cfg
    key.value = key.defaultValue
    report('copyStatus', '')
    report('accessHelp', '')
    $('grant').hidden = true
  }
  displayKey()
  $('unlink').hidden = $('batch').hidden = !cfg
  $('connect').hidden = $('connectHelp').hidden = !!cfg
  $('account').hidden = !!(dedicated && cfg)
  $('destination').textContent = dedicated && cfg ? cfg.base : ''
  void checkHealth()
}
const read = async () => {
  const { cfg, lastError } = await chrome.storage.local.get(['cfg', 'lastError'])
  showConnection(cfg)
  if (lastError) report('connection', lastError, true)
}
function connecting(busy) {
  for (const id of ['key', 'connect', 'unlink', 'list', 'reveal', 'copy', 'grant']) $(id).disabled = busy
  $('link').setAttribute('aria-busy', String(busy))
}
$('link').onsubmit = async (e) => {
  e.preventDefault()
  if (connection || $('connect').disabled) return
  displayKey()
  connecting(true)
  report('connection', message('checking'))
  let cfg
  try {
    const local = localAddress.exec(key.value.trim())
    if (local) {
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
      report('connection', message('confirmPair', code))
      cfg = await pairLocal(Number(local[1]), code)
    } else {
      cfg = parseAddress(key.value)
    }
    const permission = serverPermission(cfg)
    if (permission && !(await chrome.permissions.request(permission))) {
      cfg = undefined
      throw Error(message('accessDeclined'))
    }
    await send([], cfg)
    if ((await chrome.storage.local.get('cfg')).cfg) throw Error(message('connectionChanged'))
    await chrome.storage.local.set({ cfg, lastError: '' })
    cfg = undefined
    await read()
    report('connection', message('connected'))
  } catch (e) {
    await forget(cfg)
    report('connection', e.message, true)
  } finally {
    connecting(false)
  }
}
$('grant').onclick = async () => {
  const target = connection
  const permission = serverPermission(target)
  if (!permission) return
  connecting(true)
  try {
    if (!(await chrome.permissions.request(permission))) throw Error(message('noServerPermission'))
    await send([], await currentConnection(target))
    if (connection === target) {
      await chrome.storage.local.remove('lastError')
      report('connection', message('connected'))
    }
  } catch (err) {
    if (connection === target) report('connection', err.message, true)
  } finally {
    connecting(false)
    void checkHealth()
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
    if (!connection) key.focus()
  }
}
async function forget(cfg) {
  const permission = serverPermission(cfg)
  if (permission && (await chrome.storage.local.get('cfg')).cfg?.base !== cfg.base)
    await chrome.permissions.remove(permission).catch(() => {})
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
  $('shortcuts').hidden = dedicated
  $('list').hidden = $('tabHelp').hidden = single
  $('reviewClose').hidden = !dedicated
  $('tabTitle').textContent = dedicated
    ? message(single ? 'saveTagged' : 'saveWithTags').replace(/…$/, '')
    : message('tabs')
  $('send').textContent = message(single ? 'save' : 'send')
  $('tags').value = ''
  $('tags').removeAttribute('aria-invalid')
  $('search').value = ''
  report('status', '')
}
$('reviewClose').onclick = () => window.close()
document.addEventListener('keydown', (event) => {
  if (
    !connection ||
    $('reviewClose').hidden ||
    $('reviewClose').disabled ||
    event.isComposing ||
    event.repeat
  )
    return
  if (event.key === 'Escape' && !(event.target === $('search') && $('search').value)) window.close()
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !$('selection').hidden) {
    event.preventDefault()
    $('selection').requestSubmit()
  }
})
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
    if (skipReason(tab)) continue
    const hostName = new URL(tab.url).hostname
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
  if (!tabs.length) {
    report('status', message(single ? 'pageUnavailable' : 'noTabs'))
    if (review) $('list').focus()
    return
  }
  if (dedicated) $('list').hidden = !single
  if (single || (dedicated && !$('send').disabled)) $('tags').focus()
  else $('search').focus()
}
$('list').onclick = async () => {
  if ($('list').disabled || !connection) return
  const target = connection
  $('list').disabled = true
  try {
    const records = await readTabs({ currentWindow: true })
    if (target !== connection) return
    const draft = $('tags').value
    if (sourceId) {
      for (const tab of records) tab.highlighted = String(tab.id) === sourceId
    }
    listPages(records)
    if (sourceId) $('tags').value = draft
  } catch (err) {
    if (target === connection) report('status', err.message, true)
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
  try {
    const tags = tagNames($('tags').value)
    const result = await sendBatches(
      selected.map((t) => t.item),
      target,
      tags,
      (start, size) => {
        if (target !== connection) throw Error(message('connectionChanged'))
        for (const row of selected.slice(start, start + size)) row.box.checked = false
      }
    )
    if (target !== connection) return
    clearTabs(!!sourceId)
    report('status', summary(result))
    void updateMenu(chrome.extension.inIncognitoContext ? [] : resultLines(result)).catch(() => {})
  } catch (err) {
    if (target === connection) {
      if (err.message === message('invalidTags')) $('tags').setAttribute('aria-invalid', 'true')
      report('status', err.message, true)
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
  $('account').hidden = false
  report('connection', message('settingsError'), true)
}
if (connection && review) {
  document.title = message('saveWithTags') + ' · Polka'
  const target = connection
  const result = await chrome.runtime.sendMessage({ review }).catch(() => null)
  $('list').disabled = false
  if (target === connection && result?.records && !result.error) {
    listPages(result.records)
    if (result.warning) report('status', result.warning, true)
  } else if (target === connection) {
    report('status', result?.error || message('pageUnavailable'), true)
    $('list').focus()
  }
} else if (connection && sourceId && /^\d+$/.test(sourceId)) {
  document.title = message('saveTagged') + ' · Polka'
  const target = connection
  try {
    const tab = await chrome.tabs.get(Number(sourceId))
    if (target === connection) listPages([tab], true)
  } catch {
    if (target === connection) report('status', message('pageUnavailable'), true)
  }
}
connecting(false)
if (!connection) key.focus()
