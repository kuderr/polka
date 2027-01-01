import { containsAccessData } from './privacy.js'

// chrome.i18n is available synchronously in both MV3 and the options page.
export const message = (key, values) => globalThis.chrome?.i18n?.getMessage(key, values) ?? key

export function parseAddress(text) {
  let u
  try {
    u = new URL(text.trim())
  } catch {
    throw Error(message('invalidAddress'))
  }
  const clip = new URLSearchParams(u.hash.slice(1)).get('clip')
  if (
    !/^https?:$/.test(u.protocol) ||
    u.username ||
    u.password ||
    u.pathname !== '/' ||
    u.search ||
    (u.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(u.hostname)) ||
    !/^[a-f0-9]{64}$/.test(clip || '')
  ) {
    throw Error(message('invalidAddress'))
  }
  return { base: u.origin, clip }
}

export function serverPermission(cfg) {
  if (cfg?.base.startsWith('https://')) return { origins: [cfg.base + '/*'] }
}

async function localRequest(base, route, body, timeout) {
  try {
    return await fetch(base + '/api/extension/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    })
  } catch {
    throw Error(message('unavailable'))
  }
}

export async function pairLocal(port, code) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error(message('invalidAddress'))
  const base = 'http://127.0.0.1:' + port
  const response = await localRequest(base, 'pair', { code }, 65000)
  if ([403, 409].includes(response.status)) throw Error(message('pairDeclined'))
  const data = await response.json().catch(() => null)
  if (!response.ok || !/^[a-f0-9]{64}$/.test(data?.clip)) throw Error(message('manualHelp'))
  return { base, clip: data.clip, local: true }
}

export async function probe(cfg) {
  // Legacy connections have no proof endpoint. Check reachability without
  // sending the stored credential on a timer.
  if (!cfg.local) {
    const r = await fetch(cfg.base + '/api/connection', {
      method: 'HEAD',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    }).catch(() => null)
    if (r?.status !== 401) throw Error(message('unavailable'))
    return
  }
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('')
  const response = await localRequest(cfg.base, 'probe', { nonce }, 2500)
  const data = await response.json().catch(() => null)
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(cfg.clip),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  )
  if (
    !response.ok ||
    !Array.isArray(data?.proof) ||
    data.proof.length !== 32 ||
    !(await crypto.subtle.verify('HMAC', key, Uint8Array.from(data.proof), encoder.encode(nonce)))
  )
    throw Error(message('invalidKey'))
}
export function usable(url) {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && u.href.length < 16384
  } catch {
    return false
  }
}

export function skipReason(tab) {
  if (!usable(tab.url)) return 'unsupported'
  const vimeo = /(^|\.)vimeo\.com$/i.test(new URL(tab.url).hostname)
  if (containsAccessData(tab.url, vimeo) || containsAccessData(tab.title || '', vimeo)) return 'protectedTabs'
}

// Request access in the initiating user gesture, then release it before
// opening the picker or contacting the library.
export async function readTabs(query) {
  const access = { permissions: ['tabs'] }
  if (!(await chrome.permissions.request(access))) throw Error(message('noTabPermission'))
  try {
    return await chrome.tabs.query(query)
  } finally {
    await chrome.permissions.remove(access).catch(() => {})
  }
}

export function pageEntry(tab, kind, info = {}) {
  const url = kind === 'link' ? info.linkUrl : kind === 'image' ? info.srcUrl : tab.url
  if (!usable(url)) throw Error(message('needPage'))
  const entry = { url }
  if (url === tab.url && tab.title) entry.title = tab.title
  // A selection can accompany other menu actions, including a screenshot.
  if (kind === 'quote' && info.selectionText) entry.body = info.selectionText.slice(0, 200000)
  return entry
}

// Tags are supplied explicitly. Keep spaces inside a name and leave Unicode
// normalization and matching against the library to Polka.
export function tagNames(text) {
  const names = text
    .split(/[,，、]/u)
    .map((part) => part.trim())
    .filter(Boolean)
  if (text.trim() && !names.length) throw Error(message('invalidTags'))
  if (names.length > 128) throw Error(message('invalidTags'))
  return names.map((value) => {
    const name = value.replace(/^#+/u, '').trim()
    if (!name || name.startsWith('#') || Array.from(name).length > 100 || /[\p{Cc}]/u.test(name))
      throw Error(message('invalidTags'))
    return name
  })
}

// A picker, screenshot or video lookup may outlive its original connection.
// Check the destination again and keep that exact pair for the request.
export async function currentConnection(expected) {
  const { cfg } = await chrome.storage.local.get('cfg')
  if (
    !cfg ||
    !expected ||
    cfg.base !== expected.base ||
    cfg.clip !== expected.clip ||
    cfg.local !== expected.local
  )
    throw Error(message('connectionChanged'))
  return cfg
}

export async function sendCurrent(items, expected, tags) {
  return send(items, await currentConnection(expected), tags)
}

export async function sendBatches(items, target, tags, confirmed) {
  let count = 0,
    repeated = 0
  try {
    for (let i = 0; i < items.length; i += 250) {
      const batch = items.slice(i, i + 250)
      const r = await sendCurrent(batch, target, tags)
      count += r.count
      repeated += r.repeated
      confirmed?.(i, batch.length)
    }
    return { count, repeated }
  } catch (err) {
    if (count || repeated) throw Error(summary({ count, repeated }) + '. ' + err.message)
    throw err
  }
}

// Translate errors sent by older local servers. Preserve unexpected details for troubleshooting.
function failure(status, reason) {
  if (status === 401) return message('invalidKey')
  if (status === 413) return message('tooLarge')
  switch (reason) {
    case 'Слишком большой файл':
    case 'Текст длиннее 1 МБ. Сохраните его файлом':
    case 'Слишком большое изображение для превью':
      return message('tooLarge')
    case 'В заметке не хватает места для новой цитаты. Добавьте её отдельно':
      return message('quoteFull')
    case 'Проверьте теги для сохранения':
      return message('invalidTags')
    case 'Слишком длинный адрес':
    case 'Нужна ссылка HTTP или HTTPS без логина и пароля':
    case 'Проверьте ссылку':
      return message('needPage')
    case 'Не удалось выполнить операцию':
      return message('notConfirmed')
    default:
      return typeof reason === 'string' && reason ? reason : message('notConfirmed')
  }
}
export async function send(items, settings, tags = []) {
  const cfg = settings || (await chrome.storage.local.get('cfg')).cfg
  if (!cfg) throw Error(message('connectFirst'))
  const permission = serverPermission(cfg)
  if (permission && !(await chrome.permissions.contains(permission)))
    throw Error(message('noServerPermission'))
  if (cfg.local) await probe(cfg)
  // An older server treats any request containing `items` as an ordinary
  // capture. Use a distinct field so a tagged save cannot lose its tags.
  const payload = !items.length
    ? { op: 'verify' }
    : tags.length
      ? { op: 'addTagged', tagged_items: items, tag_names: tags }
      : { items }
  let r
  try {
    r = await fetch(cfg.base + '/api/capture', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + cfg.clip, 'Content-Type': 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify(payload),
    })
  } catch {
    throw Error(message('unavailable'))
  }
  const j = await r.json().catch(() => null)
  if (tags.length && r.status === 400 && j?.error === 'Нужно от 1 до 250 материалов')
    throw Error(message('tagsUnsupported'))
  const confirmed = items.length
    ? Number.isSafeInteger(j?.count) &&
      j.count >= 0 &&
      Number.isSafeInteger(j.repeated) &&
      j.repeated >= 0 &&
      j.count + j.repeated === items.length
    : j?.ok === true
  if (!r.ok || !confirmed) throw Error(failure(r.status, j?.error))
  return j
}
export const summary = (r) =>
  message('added', String(r.count)) + (r.repeated ? '   ' + message('repeated', String(r.repeated)) : '')
