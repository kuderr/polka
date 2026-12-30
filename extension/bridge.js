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
export function usable(url) {
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && u.href.length < 16384
  } catch {
    return false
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
export async function send(items, settings) {
  const cfg = settings || (await chrome.storage.local.get('cfg')).cfg
  if (!cfg) throw Error(message('connectFirst'))
  const payload = items.length ? { items } : { op: 'verify' }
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
