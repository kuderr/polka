import { message, usable } from './bridge.js'
import { containsAccessData } from './privacy.js'

// Build a stable link to the public page. Never return the player's signed media URL.
function source(url, title = '') {
  const page = new URL(url)
  const host = page.hostname.replace(/^(www\.|m\.)/, '')
  const vimeo = host === 'vimeo.com' || host === 'player.vimeo.com'
  if (containsAccessData(url, vimeo) || containsAccessData(title, vimeo)) return { kind: 'private' }
  const [, route, slug] = page.pathname.split('/')
  let id
  if (host === 'youtu.be') id = route
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (route === 'watch') id = page.searchParams.get('v')
    if (['shorts', 'embed', 'live'].includes(route)) id = slug
  }
  if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) return { kind: 'youtube', id }
  if (host === 'vimeo.com' && /^\d+$/.test(route)) return { kind: 'vimeo', id: route }
  if (host === 'player.vimeo.com' && route === 'video' && /^\d+$/.test(slug))
    return { kind: 'vimeo', id: slug }
  return { kind: 'file' }
}

export function atTime(url, seconds, directFile = false) {
  if (!usable(url) || !Number.isFinite(seconds) || seconds < 0 || !Number.isSafeInteger(Math.floor(seconds)))
    return null
  const { kind, id } = source(url)
  if (kind === 'private') return null
  const time = Math.floor(seconds)
  const mins = Math.floor(time / 60)
  const hours = Math.floor(mins / 60)
  const two = (v) => String(v).padStart(2, '0')
  const label = (hours ? hours + ':' + two(mins % 60) : mins) + ':' + two(time % 60)
  const page = new URL(url)
  if (kind === 'youtube') {
    return { url: 'https://www.youtube.com/watch?v=' + id + '&t=' + time, label }
  }
  if (kind === 'vimeo')
    page.hash = 't=' + (hours ? hours + 'h' : '') + (mins % 60 ? (mins % 60) + 'm' : '') + (time % 60) + 's'
  else if (directFile) page.hash = 't=' + time
  else return null
  return usable(page.href) ? { url: page.href, label } : null
}

// This self-contained function is injected once, only on the explicit timestamp action.
// It runs in the isolated world on the top document. Only the time and media type leave the tab.
export async function readTime({ expected, kind, id }) {
  if (location.href !== expected) return { error: 'changedPage' }
  const direct = document.contentType.startsWith('video/')
  if (kind === 'file' && !direct) return { error: 'unsupportedVideo' }
  if (kind === 'youtube' && document.querySelector('.html5-video-player.ad-showing, .ad-interrupting'))
    return { error: 'waitForAd' }
  // Vimeo can serve its own player inside a separate frame. Ask the matching
  // player directly without requesting permission to read cross-origin frames.
  if (kind === 'vimeo') {
    const origin = 'https://player.vimeo.com'
    const frame = [...document.querySelectorAll('iframe')].find((f) => {
      try {
        const url = new URL(f.src)
        return url.origin === origin && url.pathname === '/video/' + id
      } catch {
        return false
      }
    })
    if (frame?.contentWindow) {
      const time = await new Promise((resolve) => {
        const timer = setTimeout(() => done(null), 1200)
        function done(value) {
          window.removeEventListener('message', onTime)
          clearTimeout(timer)
          resolve(value)
        }
        function onTime(event) {
          if (event.origin !== origin || event.source !== frame.contentWindow) return
          let data = event.data
          if (typeof data === 'string') {
            try {
              data = JSON.parse(data)
            } catch {
              return
            }
          }
          if (data?.method === 'getCurrentTime' && Number.isFinite(data.value)) done(data.value)
        }
        window.addEventListener('message', onTime)
        frame.contentWindow.postMessage({ method: 'getCurrentTime' }, origin)
      })
      return time === null ? { error: 'videoNotReady' } : { time }
    }
  }
  // Ignore preloaded players from adjacent Shorts or feed items.
  let video
  let best = -1
  for (const v of document.querySelectorAll('video')) {
    if (!v.readyState || v.error || !Number.isFinite(v.currentTime)) continue
    const box = v.getBoundingClientRect()
    const width = Math.max(0, Math.min(box.right, innerWidth) - Math.max(box.left, 0))
    const height = Math.max(0, Math.min(box.bottom, innerHeight) - Math.max(box.top, 0))
    if (!width || !height || getComputedStyle(v).visibility === 'hidden') continue
    const score = width * height * (v.paused ? 1 : 2)
    if (score > best) {
      video = v
      best = score
    }
  }
  if (!video || !Number.isFinite(video.duration)) return { error: 'videoNotReady' }
  return { time: video.currentTime, direct }
}

export async function videoEntry(tab) {
  if (!usable(tab.url)) throw Error(message('needPage'))
  const { kind, id } = source(tab.url, tab.title)
  if (kind === 'private') throw Error(message('privateVideo'))
  let info
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readTime,
      args: [{ expected: tab.url, kind, id }],
    })
    info = frame?.result
  } catch {
    throw Error(message('videoAccess'))
  }
  if (!info || info.error) throw Error(message(info?.error || 'videoNotReady'))
  const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId })
  if (active?.id !== tab.id || active.url !== tab.url) throw Error(message('changedPage'))
  const point = atTime(tab.url, info.time, info.direct)
  if (!point) throw Error(message('unsupportedVideo'))
  return { url: point.url, title: point.label + ' · ' + (tab.title || new URL(tab.url).hostname) }
}
