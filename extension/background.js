import { send, summary, usable } from './bridge.js'
const options = () => chrome.runtime.openOptionsPage()
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await chrome.contextMenus.removeAll()
  for (const [id, title, contexts] of [
    ['save', 'Сохранить страницу', ['page']],
    ['quote', 'Сохранить выделение со ссылкой', ['selection']],
    ['link', 'Сохранить ссылку', ['link']],
    ['image', 'Сохранить адрес изображения', ['image']],
    ['shot', 'Сохранить страницу со снимком', ['page', 'selection']],
    ['batch', 'Выбрать несколько вкладок…', ['page']],
    ['settings', 'Параметры Polka', ['page']],
  ])
    chrome.contextMenus.create({ id, title, contexts })
  if (reason === 'install') await options()
})
async function badge(tabId, ok, label, title) {
  if (tabId === undefined) return
  await chrome.action.setBadgeBackgroundColor({ tabId, color: ok ? '#256c4b' : '#b83729' })
  await chrome.action.setBadgeText({ tabId, text: label })
  await chrome.action.setTitle({ tabId, title })
  setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {}), 4500)
}
async function clip(tab, kind = 'save', info = {}) {
  if (!tab) return
  if (kind === 'settings' || kind === 'batch') return options()
  if (!(await chrome.storage.local.get('cfg')).cfg) return options()
  try {
    const url = kind === 'link' ? info.linkUrl : kind === 'image' ? info.srcUrl : tab.url
    if (!usable(url)) throw Error('Нужна обычная веб-страница HTTP или HTTPS.')
    const entry = { url }
    if (url === tab.url && tab.title) entry.title = tab.title
    if (info.selectionText) entry.body = info.selectionText.slice(0, 200000)
    if (kind === 'shot') {
      const active = async () => (await chrome.tabs.query({ active: true, windowId: tab.windowId }))[0]
      const before = await active()
      if (before?.id !== tab.id || before.url !== url) throw Error('Открой вкладку для снимка.')
      const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 81 })
      const after = await active()
      if (after?.id !== tab.id || after.url !== url) throw Error('Изменилась вкладка. Повтори снимок.')
      entry.screenshot = image
    }
    const r = await send([entry])
    await chrome.storage.local.remove('lastError')
    const updated = kind === 'shot' || entry.body
    await badge(
      tab.id,
      true,
      r.count || updated ? '✓' : '=',
      !r.count && updated ? 'Карточка обновлена' : summary(r)
    )
  } catch (err) {
    await chrome.storage.local.set({ lastError: err.message })
    await badge(tab.id, false, '!', err.message)
  }
}
chrome.action.onClicked.addListener((t) => clip(t))
chrome.contextMenus.onClicked.addListener((i, t) => clip(t, i.menuItemId, i))
chrome.commands.onCommand.addListener(async (c, tab) => {
  if (c === 'collection') return options()
  if (c === 'screenshot')
    await clip(tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0], 'shot')
})
