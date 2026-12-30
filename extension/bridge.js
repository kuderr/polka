export function parseAddress(text) {
  const u = new URL(text.trim())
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
    throw Error('Скопируй именно подключение для расширения из настроек Polka.')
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
export async function send(items, settings) {
  const cfg = settings || (await chrome.storage.local.get('cfg')).cfg
  if (!cfg) throw Error('Сначала подключи Polka в параметрах расширения.')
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
    throw Error('Нет связи с Polka. Открой приложение и повтори.')
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok || (!items.length && !j.ok) || (items.length && typeof j.count !== 'number'))
    throw Error(j.error || 'Polka не подтвердила добавление.')
  return j
}
export const summary = (r) => 'Добавлено · ' + r.count + (r.repeated ? '   Уже на полке · ' + r.repeated : '')
