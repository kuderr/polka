'use strict'
// Defer all media requests until the player becomes visible or the visitor presses Play.
// Keep the same element when zooming to preserve the current frame and pause state.
;(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const dialog = document.querySelector('dialog')
  const syncVisibility = new Map()
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) syncVisibility.get(entry.target)(entry.intersectionRatio >= 0.18)
    },
    { threshold: [0, 0.18] }
  )
  for (const box of document.querySelectorAll('.tour')) {
    const controls = box.querySelector('.tour-buttons')
    const toggle = box.querySelector('.tour-toggle')
    const replay = box.querySelector('.tour-replay')
    const poster = box.querySelector('.zoom img')
    const video = document.createElement('video')
    video.muted = true
    video.defaultMuted = true
    video.playsInline = true
    video.loop = true
    video.hidden = true
    video.setAttribute('aria-hidden', 'true')
    video.disablePictureInPicture = true
    const sources = [
      ['mp4', 'video/mp4; codecs="avc1.640028"'],
      ['webm', 'video/webm; codecs="vp9"'],
    ].filter(([, type]) => video.canPlayType(type))
    if (!sources.length) continue
    let visible = false,
      expanded = null,
      manual = null,
      playing = false,
      serial = 0

    function buttons(on) {
      playing = on
      toggle.setAttribute('aria-pressed', String(on))
      toggle.title = on ? toggle.dataset.pause : toggle.dataset.play
      toggle.setAttribute('aria-label', toggle.title)
    }
    function nextSource() {
      const source = sources.shift()
      if (!source) {
        video.remove()
        controls.hidden = true
        return false
      }
      video.src = box.dataset.video + '.' + source[0]
      return true
    }
    function sync(restart = false) {
      const inView = expanded || (visible && !dialog.open)
      const next = !!(
        inView &&
        !document.hidden &&
        (manual ?? !(reduced.matches || navigator.connection?.saveData))
      )
      const request = ++serial
      buttons(next)
      if (!next) {
        video.pause()
        return
      }
      if (!video.hasAttribute('src')) {
        if (!nextSource()) return
        attach()
      }
      if (restart || video.ended) video.currentTime = 0
      video.play().catch((error) => {
        if (serial !== request || video.error || error.name === 'AbortError') return
        // Some browsers require an explicit gesture even for muted playback.
        manual = false
        buttons(false)
      })
    }
    function attach() {
      if (video.hasAttribute('src')) (expanded?.querySelector('img') || poster).after(video)
    }
    video.addEventListener('loadeddata', () => {
      video.hidden = false
    })
    video.addEventListener('error', () => {
      video.hidden = true
      if (nextSource()) sync()
    })
    toggle.onclick = () => {
      manual = !playing
      sync()
    }
    replay.title = replay.getAttribute('aria-label')
    replay.onclick = () => {
      manual = true
      sync(true)
    }
    controls.hidden = false
    syncVisibility.set(box, (value) => {
      visible = value
      sync()
    })
    observer.observe(box)
    box.addEventListener('expand-tour', (event) => {
      expanded = document.createElement('div')
      expanded.className = 'tour-view'
      expanded.append(event.detail.querySelector('img'))
      event.detail.append(expanded)
      dialog.append(controls)
      attach()
      sync()
    })
    dialog.addEventListener('close', () => {
      if (expanded) {
        expanded = null
        box.append(controls)
        attach()
      }
      sync()
    })
    dialog.addEventListener('toggle', () => sync())
    reduced.addEventListener('change', () => {
      manual = null
      sync()
    })
    document.addEventListener('visibilitychange', () => sync())
  }
})()
