'use strict'
const $ = (selector) => document.querySelector(selector)
const all = (selector) => [...document.querySelectorAll(selector)]
function languageMenu() {
  const panel = $('.language')
  const toggle = $('.lang')
  const list = $('.languages')
  const choices = all('.languages a')
  const key = 'polka.site.language'
  const system = $('.system-lang')
  system.hidden = false
  const options = [system, ...choices]
  system.addEventListener('click', () => {
    try {
      localStorage.removeItem(key)
    } catch {
      /* Still follow the browser language. */
    }
    const root = new URL('./', location.href)
    root.hash = location.hash
    if (root.href === location.href) location.reload()
    else location.assign(root.href)
  })

  function close(restore = false) {
    panel.open = false
    if (restore) toggle.focus({ preventScroll: true })
  }
  for (const choice of choices) {
    choice.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
      try {
        localStorage.setItem(key, choice.lang)
      } catch {
        /* The anchor still works with blocked storage. */
      }
      if (choice.lang === document.documentElement.lang) {
        event.preventDefault()
        close(true)
      } else {
        choice.hash = location.hash
      }
    })
  }
  for (const type of ['focusin', 'click'])
    document.addEventListener(type, (event) => {
      if (panel.open && !panel.contains(event.target)) close()
    })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && panel.open) close(true)
  })
  panel.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const index = options.indexOf(event.target)
    const next = {
      ArrowDown: index + 1,
      ArrowUp: index === -1 ? options.length - 1 : index - 1,
      Home: 0,
      End: options.length - 1,
    }[event.key]
    if (next === undefined || (!panel.open && ['Home', 'End'].includes(event.key))) return
    event.preventDefault()
    panel.open = true
    options[(next + options.length) % options.length].focus({ preventScroll: true })
    if (list.scrollHeight > list.clientHeight) {
      document.activeElement.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }
  })
}
languageMenu()

// A shared link to a guide step should reveal the answer, including on reload.
function reveal(hash) {
  const part = document.getElementById(hash.slice(1))
  if (part?.matches('details.explain')) part.open = true
}
reveal(location.hash)
window.addEventListener('hashchange', () => reveal(location.hash))
for (const link of all('a[href^="#"]')) link.addEventListener('click', () => reveal(link.hash))

function suggestBuild() {
  const os = navigator.userAgentData?.platform || navigator.platform || ''
  const desktop =
    !/(Android|iPhone|iPad|iPod|CrOS)/i.test(navigator.userAgent) &&
    !(os.startsWith('Mac') && navigator.maxTouchPoints > 1)
  const platform =
    desktop &&
    (/^Win/i.test(os)
      ? ['windows', 'Windows']
      : /^Mac/i.test(os)
        ? ['macos', 'macOS']
        : /Linux/i.test(os) && /x86_64|amd64/i.test(navigator.platform)
          ? ['linux', 'Linux']
          : null)
  if (platform) {
    const anchor = $('#' + platform[0] + ' .files a')
    anchor.classList.add('recommended')
    $('#get').href = anchor.href
    $('#get span').textContent = $('#get').dataset.platform.replace('{os}', platform[1])
  } else {
    $('.platforms').href = $('#source .files a').href
    $('.platforms').firstChild.textContent = $('.platforms').dataset.source + ' '
  }
  if (desktop && /^Mac/i.test(os)) {
    for (const key of all('.ctrl')) key.textContent = '⌘'
    for (const key of all('.alt')) key.textContent = '⌥'
    for (const group of all('.shortcut, .key-guide dd'))
      group.setAttribute('aria-label', [...group.children].map((key) => key.textContent).join(' '))
  }
}
suggestBuild()

const menu = $('.menu')
const nav = $('#nav')
function openMenu(open) {
  if (open) $('.language').open = false
  nav.classList.toggle('open', open)
  menu.setAttribute('aria-expanded', String(open))
}
menu.addEventListener('click', () => {
  openMenu(!nav.classList.contains('open'))
  if (nav.classList.contains('open')) nav.querySelector('a').focus({ preventScroll: true })
})
document.addEventListener('click', (e) => {
  if (!menu.contains(e.target)) openMenu(false)
})
document.addEventListener('focusin', (e) => {
  if (!nav.contains(e.target) && !menu.contains(e.target)) openMenu(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav.classList.contains('open')) {
    openMenu(false)
    menu.focus()
  }
})
matchMedia('(min-width: 761px)').addEventListener('change', () => openMenu(false))

function show(tabs, target, type) {
  for (const tab of tabs) {
    const selected = tab === target
    tab.setAttribute(type, String(selected))
    if (type === 'aria-selected') tab.tabIndex = selected ? 0 : -1
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected
  }
}
const tabs = all('[role=tab]')
for (const [i, tab] of tabs.entries()) {
  const image = document.getElementById(tab.getAttribute('aria-controls')).querySelector('img')
  function warmImage() {
    image.loading = 'eager'
  }
  tab.addEventListener('focus', warmImage, { once: true })
  tab.addEventListener('pointerenter', warmImage, { once: true })
  tab.addEventListener('click', () => {
    warmImage()
    show(tabs, tab, 'aria-selected')
  })
  tab.addEventListener('keydown', (e) => {
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const to = tabs[(next + tabs.length) % tabs.length]
    to.focus({ preventScroll: true })
    to.click()
  })
}
const modal = $('dialog')
const viewer = $('.viewer')
const watch = $('.watch')
const viewerLabel = modal.getAttribute('aria-label')
if (modal.showModal) watch.setAttribute('aria-haspopup', 'dialog')
watch.addEventListener('click', (event) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !modal.showModal) return
  event.preventDefault()
  const video = document.createElement('video')
  // Probe the actual H.264 High profile and keep VP9 for decoder failures.
  const sources = []
  if (video.canPlayType('video/mp4; codecs="avc1.640028"')) sources.push(watch.href)
  if (video.canPlayType('video/webm; codecs="vp9"')) sources.push(watch.dataset.webm)
  function playNext() {
    if (!modal.open || !video.isConnected) return
    const source = sources.shift()
    if (!source) {
      video.replaceWith($('#tour-files').content.cloneNode(true))
      viewer.querySelector('a').focus()
      return
    }
    video.src = source
    video.play().catch((error) => {
      // Autoplay restrictions still allow manual play. Media errors have their own event.
      if (error.name === 'NotSupportedError' && !video.error && video.getAttribute('src') === source)
        playNext()
    })
  }
  const caption = document.createElement('p')
  caption.id = 'tour-caption'
  caption.textContent = watch.dataset.caption
  const label = watch.textContent.trim()
  video.setAttribute('aria-label', label)
  video.setAttribute('aria-describedby', caption.id)
  video.playsInline = true
  video.controls = true
  video.muted = true
  video.addEventListener('error', playNext)
  viewer.removeAttribute('tabindex')
  viewer.replaceChildren(video, caption)
  modal.setAttribute('aria-label', label)
  watch.focus({ preventScroll: true })
  modal.showModal()
  playNext()
})
for (const link of all('.zoom, [data-screen]')) {
  if (!modal.showModal) continue
  link.setAttribute('aria-haspopup', 'dialog')
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const image = link.querySelector('img')?.cloneNode() ?? new Image()
    if (link.hasAttribute('data-screen')) {
      image.src = link.href
      image.alt = link.textContent.trim()
      image.width = 1440
      image.height = 900
    }
    image.loading = 'eager'
    modal.setAttribute('aria-label', viewerLabel)
    // WebKit needs an explicit tab stop to scroll a large screenshot by keyboard.
    viewer.tabIndex = 0
    viewer.replaceChildren(image)
    // Set the return point explicitly for taps in WebKit.
    link.focus({ preventScroll: true })
    modal.showModal()
    viewer.scrollTo(0, 0)
  })
}
$('.close').addEventListener('click', () => modal.close())
modal.addEventListener('click', (e) => {
  if (e.target === modal) modal.close()
})
modal.addEventListener('close', () => {
  if (modal.open) return
  const video = viewer.querySelector('video')
  if (video) {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
  viewer.replaceChildren()
})

function enableCopy(copy, content) {
  const label = copy.querySelector('span')
  const original = label.textContent
  let feedback
  function reset() {
    clearTimeout(feedback)
    label.textContent = original
    copy.classList.remove('done', 'manual')
  }
  copy.addEventListener('click', async () => {
    const selected = content()
    reset()
    try {
      await navigator.clipboard.writeText(selected.textContent)
      if (selected.hidden) return
      copy.classList.add('done')
      label.textContent = copy.dataset.copied
    } catch {
      if (selected.hidden) return
      const range = document.createRange()
      range.selectNodeContents(selected)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(range)
      copy.classList.add('manual')
      label.textContent = copy.dataset.selected
    }
    feedback = setTimeout(reset, 2400)
  })
  return reset
}
const prompts = all('.prompts button')
const resetPrompt = enableCopy($('.sample .copy'), () => $('.prompt-text p:not([hidden])'))
for (const button of prompts) {
  button.addEventListener('click', () => {
    resetPrompt()
    show(prompts, button, 'aria-pressed')
  })
}
const codex = $('#mcp input')
for (const block of all('.install-command')) {
  const [plain, registered] = block.querySelectorAll('code')
  const reset = enableCopy(block.querySelector('.copy'), () => (codex.checked ? registered : plain))
  function update() {
    plain.hidden = codex.checked
    registered.hidden = !codex.checked
    reset()
  }
  codex.addEventListener('change', update)
  update()
}
if (codex) codex.closest('label').hidden = false

// Render a short sequence only after a gesture. A still is sufficient to read
// the page, including on slow connections, without JS and with reduced motion.
function enableFolder() {
  const button = $('.folder')
  const cover = $('.cover')
  const canvas = $('.model canvas')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const dataSaver = navigator.connection?.saveData
  let current = null
  let preload = null
  let release
  let frameId
  function stop() {
    current = null
    cancelAnimationFrame(frameId)
    cover.style.visibility = ''
    canvas.hidden = true
    button.classList.remove('playing')
    button.removeAttribute('aria-busy')
    clearTimeout(release)
    release = setTimeout(() => {
      preload = null
    }, 12000)
  }
  function neutral() {
    for (const prop of ['--x', '--y', '--hover']) button.style.removeProperty(prop)
  }
  function update() {
    stop()
    neutral()
    button.disabled = reduced.matches
  }
  update()
  reduced.addEventListener('change', update)
  function load() {
    if (!preload) {
      const stride = dataSaver ? 4 : 1
      const frames = Array.from({ length: 32 / stride }, (_, i) => {
        const image = new Image()
        image.decoding = 'async'
        image.src = i ? 'motion/' + i * stride + '.webp' : 'media/closed.webp'
        return image
      })
      frames.push(cover)
      preload = Promise.all(
        frames.map(async (frame) => {
          await frame.decode()
          return frame
        })
      ).catch(() => {
        preload = null
        return null
      })
    }
    return preload
  }
  button.addEventListener('pointermove', (e) => {
    if (reduced.matches || e.pointerType !== 'mouse') return
    const box = button.getBoundingClientRect()
    button.style.setProperty('--x', (0.5 - (e.clientY - box.top) / box.height) * 9 + 'deg')
    button.style.setProperty('--y', ((e.clientX - box.left) / box.width - 0.5) * 12 + 'deg')
    button.style.setProperty('--hover', '-5px')
  })
  button.addEventListener('pointerleave', neutral)
  // Wait for activation. A pointerdown can also start a scroll or a long press.
  button.addEventListener('click', async () => {
    if (current || button.disabled) return
    const run = Symbol()
    current = run
    clearTimeout(release)
    button.classList.add('playing')
    button.setAttribute('aria-busy', 'true')
    const frames = await load()
    if (current !== run) return
    const ctx = canvas.getContext('2d')
    if (!ctx || !frames || reduced.matches) {
      stop()
      return
    }
    const start = performance.now()
    const draw = (time) => {
      if (current !== run) return
      const ms = time - start
      if (ms > 1410) {
        stop()
        return
      }
      const t = ms < 545 ? Math.max(ms / 545, 0) : 1 - Math.max((ms - 650) / 760, 0)
      const spread = 0.5 + 0.5 * Math.cos(t * Math.PI)
      const frame = frames[Math.round((frames.length - 1) * spread)]
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(frame, 0, 0, canvas.width, canvas.height)
      cover.style.visibility = 'hidden'
      canvas.hidden = false
      frameId = requestAnimationFrame(draw)
    }
    frameId = requestAnimationFrame(draw)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
}
enableFolder()
