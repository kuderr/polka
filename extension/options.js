import { send, summary, parseAddress, usable } from './bridge.js'
const $ = (id) => document.getElementById(id)
function report(id, t, err = false) {
  $(id).textContent = t
  $(id).classList.toggle('bad', err)
}
const read = async () => {
  const { cfg, lastError } = await chrome.storage.local.get(['cfg', 'lastError'])
  $('unlink').hidden = !cfg
  report('server', cfg ? 'Подключение · ' + cfg.base : '')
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
  report('connection', 'Проверяем подключение…')
  try {
    const cfg = parseAddress($('key').value)
    if (
      cfg.base.startsWith('https://') &&
      !(await chrome.permissions.request({ origins: [cfg.base + '/*'] }))
    )
      throw Error('Нет разрешения на подключение к серверу')
    await send([], cfg)
    const previous = (await chrome.storage.local.get('cfg')).cfg
    if (previous?.base !== cfg.base) {
      clearTabs()
      await forget(previous)
    }
    await chrome.storage.local.set({ cfg, lastError: '' })
    $('key').value = ''
    await read()
    report('connection', 'Polka подключена')
  } catch (e) {
    report('connection', e.message, true)
  } finally {
    connecting(false)
  }
}
$('unlink').onclick = async () => {
  const { cfg } = await chrome.storage.local.get('cfg')
  await chrome.storage.local.remove(['cfg', 'lastError'])
  clearTabs()
  await forget(cfg)
  await read()
  report('connection', 'Подключение удалено')
}
async function forget(cfg) {
  if (cfg?.base.startsWith('https://'))
    await chrome.permissions.remove({ origins: [cfg.base + '/*'] }).catch(() => {})
}
const tabs = []
function clearTabs() {
  $('tabs').replaceChildren()
  tabs.length = 0
  $('filters').hidden = true
  $('send').hidden = true
  $('search').value = ''
  report('status', '')
}
function update() {
  const visible = tabs.filter((t) => !t.label.hidden)
  const chosen = visible.filter((t) => t.box.checked).length
  const total = tabs.filter((t) => t.box.checked).length
  $('toggle').disabled = !visible.length
  $('toggle').checked = !!visible.length && chosen === visible.length
  $('toggle').indeterminate = chosen > 0 && chosen < visible.length
  $('counter').textContent = 'Выбрано ' + total + ' из ' + tabs.length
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
$('list').onclick = async () => {
  try {
    if (!(await chrome.permissions.request({ permissions: ['tabs'] })))
      throw Error('Доступ к вкладкам не разрешён.')
    let records
    try {
      records = await chrome.tabs.query({ currentWindow: true })
    } finally {
      await chrome.permissions.remove({ permissions: ['tabs'] }).catch(() => {})
    }
    clearTabs()
    for (const tab of records.filter((t) => usable(t.url))) {
      const l = document.createElement('label'),
        box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = !!tab.highlighted
      const text = document.createElement('span'),
        host = document.createElement('small')
      text.textContent = tab.title || tab.url
      host.textContent = new URL(tab.url).hostname
      text.append(host)
      box.onchange = update
      l.append(box, text)
      l.title = tab.url
      $('tabs').append(l)
      tabs.push({
        box,
        label: l,
        search: ((tab.title || '') + ' ' + tab.url).toLowerCase(),
        item: { title: tab.title, url: tab.url },
      })
    }
    $('send').hidden = $('filters').hidden = !tabs.length
    update()
    report('status', tabs.length ? '' : 'В этом окне нет обычных веб-страниц.')
  } catch (err) {
    report('status', err.message, true)
  }
}
$('send').onclick = async () => {
  const selected = tabs.filter((t) => t.box.checked)
  if (!selected.length) return report('status', 'Выбери хотя бы одну вкладку.')
  for (const field of document.querySelectorAll('button,input')) field.disabled = true
  let count = 0,
    repeated = 0
  try {
    for (let i = 0; i < selected.length; i += 250) {
      const batch = selected.slice(i, i + 250)
      const r = await send(batch.map((t) => t.item))
      count += r.count
      repeated += r.repeated
      for (const row of batch) row.box.checked = false
    }
    clearTabs()
    report('status', summary({ count, repeated }))
  } catch (err) {
    report('status', (count || repeated ? summary({ count, repeated }) + '. ' : '') + err.message, true)
  } finally {
    for (const field of document.querySelectorAll('button,input')) field.disabled = false
    update()
  }
}

// The browser can display the form while the storage read is still pending.
try {
  await read()
} catch {
  report('connection', 'Не удалось прочитать настройки. Подключи Polka заново.', true)
}
connecting(false)
if ($('unlink').hidden) $('key').focus()
