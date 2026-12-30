'use strict'
// Use the original local GIF. ImageDecoder lets us pause on the current frame.
// Browsers without it use native GIF playback and return to the still on stop.
;(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const dialog = document.querySelector('dialog')
  const all = new Map()
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) all.get(entry.target)(entry.intersectionRatio >= 0.18)
    },
    { threshold: [0, 0.18] }
  )

  for (const box of document.querySelectorAll('.tour')) {
    const controls = box.querySelector('.tour-buttons')
    const toggle = box.querySelector('.tour-toggle')
    const replay = box.querySelector('.tour-replay')
    const poster = box.querySelector('.zoom img')
    let visible = false,
      expanded = null,
      manual = null,
      playing = false
    let decoder,
      native,
      frame = 0,
      timer,
      job = 0,
      loader
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 600
    canvas.setAttribute('aria-hidden', 'true')
    const context = canvas.getContext('2d', { alpha: false })
    function drawSurface() {
      const still = expanded ? expanded.querySelector('img') : poster
      still.after(native || canvas)
    }
    function clear() {
      clearTimeout(timer)
      loader?.abort()
      decoder?.close()
      decoder = null
      canvas.remove()
      native?.remove()
      native = null
      frame = 0
    }
    async function play(id) {
      try {
        if (!decoder) {
          if (!window.ImageDecoder || !context) throw new Error('Use native GIF')
          loader = new AbortController()
          const response = await fetch(box.dataset.gif, { signal: loader.signal })
          if (!response.ok) throw new Error('GIF unavailable')
          const data = await response.arrayBuffer()
          if (id !== job) return
          decoder = new ImageDecoder({ type: 'image/gif', data })
          await decoder.tracks.ready
        }
        if (id !== job) return
        const start = performance.now()
        const { image } = await decoder.decode({ frameIndex: frame })
        try {
          if (id !== job) return
          context.drawImage(image, 0, 0)
          if (!canvas.isConnected) drawSurface()
          frame = (frame + 1) % decoder.tracks.selectedTrack.frameCount
          const ms = (image.duration || 100000) / 1000
          timer = setTimeout(() => play(id), Math.max(20, ms - (performance.now() - start)))
        } finally {
          image.close()
        }
      } catch {
        if (id !== job) return
        clear()
        native = new Image()
        native.alt = ''
        native.className = 'native-gif'
        native.onload = () => {
          if (id === job) drawSurface()
        }
        native.onerror = () => {
          if (id === job) {
            manual = false
            sync()
            controls.hidden = true
          }
        }
        native.src = box.dataset.gif
      }
    }
    function sync(restart = false) {
      const onScreen = (expanded || (visible && !dialog.open)) && !document.hidden
      const next = Boolean(onScreen && (manual ?? !reduced.matches))
      if (!onScreen || restart) clear()
      if (next === playing && !restart) return
      playing = next
      job++
      clearTimeout(timer)
      toggle.setAttribute('aria-pressed', String(playing))
      const label = playing ? toggle.dataset.pause : toggle.dataset.play
      toggle.setAttribute('aria-label', label)
      toggle.title = label
      if (playing) play(job)
      else if (native || !canvas.isConnected) clear()
    }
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
    all.set(box, (value) => {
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
      if (canvas.isConnected || native?.isConnected) drawSurface()
      sync()
    })
    dialog.addEventListener('close', () => {
      if (expanded) {
        expanded = null
        box.append(controls)
        if (decoder || native) drawSurface()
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
