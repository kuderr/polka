'use strict'
const $ = (selector) => document.querySelector(selector)
const all = (selector) => [...document.querySelectorAll(selector)]
const english = document.documentElement.lang === 'en'
const t = (ru, en) => (english ? en : ru)
if (!english && new URLSearchParams(location.search).get('lang') === 'en') {
  location.replace('en.html' + location.hash)
}

function suggestBuild() {
  const os = navigator.userAgentData?.platform || navigator.platform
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
    $('#get span').textContent = t('Скачать для ', 'Download for ') + platform[1]
  } else {
    $('.platforms').href = $('#source .files a:last-child').href
    $('.platforms').firstChild.textContent = t('Исходники ', 'Source ZIP ')
  }
  if (desktop && /^Mac/i.test(os)) {
    for (const key of all('.ctrl')) key.textContent = '⌘'
    $('.alt').textContent = '⌥'
    for (const group of all('.shortcut'))
      group.setAttribute('aria-label', [...group.children].map((key) => key.textContent).join(' '))
  }
}
suggestBuild()

const menu = $('.menu')
const nav = $('#nav')
function openMenu(open) {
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
for (const button of all('.zoom')) {
  button.addEventListener('click', () => {
    const image = button.querySelector('img').cloneNode()
    image.loading = 'eager'
    if (typeof modal.showModal !== 'function') {
      location.href = image.src
      return
    }
    viewer.replaceChildren(image)
    // WebKit does not always focus a button when it is tapped. Set the
    // return point before entering the dialog, including for keyboard users.
    button.focus({ preventScroll: true })
    modal.showModal()
    viewer.scrollLeft = 0
  })
}
$('.close').addEventListener('click', () => modal.close())
modal.addEventListener('click', (e) => {
  if (e.target === modal) modal.close()
})
modal.addEventListener('close', () => viewer.replaceChildren())

const prompts = all('.prompts button')
const copy = $('.copy')
const label = $('.copy span')
const original = label.textContent
let feedback
function resetCopy() {
  clearTimeout(feedback)
  label.textContent = original
  copy.classList.remove('done')
}
for (const button of prompts) {
  button.addEventListener('click', () => {
    resetCopy()
    show(prompts, button, 'aria-pressed')
  })
}
copy.addEventListener('click', async () => {
  const selected = $('.prompt-text p:not([hidden])')
  resetCopy()
  try {
    await navigator.clipboard.writeText(selected.textContent)
    if (selected.hidden) return
    copy.classList.add('done')
    label.textContent = t('Скопировано', 'Copied')
  } catch {
    if (selected.hidden) return
    const range = document.createRange()
    range.selectNodeContents(selected)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
    label.textContent = t('Выделено · Ctrl/Cmd+C', 'Selected · Ctrl/Cmd+C')
  }
  feedback = setTimeout(resetCopy, 2400)
})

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
  button.addEventListener('pointerdown', () => {
    if (!button.disabled && !dataSaver) load()
  })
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
