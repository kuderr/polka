'use strict'

{
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const active = new Map()
  const duration = 320
  const timing = { duration, fill: 'both', easing: 'cubic-bezier(.42, 0, .35, 1)' }

  for (const details of document.querySelectorAll('details.explain')) {
    const summary = details.querySelector(':scope > summary')
    const answer = details.querySelector(':scope > div')
    const arrow = summary?.querySelector('svg')
    if (!details.animate || !summary || !answer || !arrow) continue

    // Keep the native content rendered until the last frame of a collapse.
    // Removing the temporary effects gives the browser back its auto height.
    let opening, size, effects, observer
    function settle(open = opening) {
      details.open = open
      observer?.disconnect()
      for (const effect of effects) effect.cancel()
      size = effects = observer = null
      details.style.removeProperty('overflow')
      details.style.removeProperty('overflow-clip-margin')
      // Apply the native closed/open arrow before restoring its CSS transition.
      arrow.getBoundingClientRect()
      arrow.style.removeProperty('transition')
      active.delete(details.id)
    }

    function prepare() {
      arrow.style.transition = 'none'
      details.open = true
      const height = (el) => el.getBoundingClientRect().height
      const borders = height(details) - height(summary) - height(answer)
      const frames = () => {
        const closed = height(summary) + borders
        return { height: [closed + 'px', closed + height(answer) + 'px'] }
      }
      details.style.overflow = 'clip'
      // Keep the summary's keyboard outline while clipping the answer itself.
      details.style.overflowClipMargin = '8px'
      size = details.animate(frames(), timing)
      effects = [
        size,
        answer.animate({ opacity: [0, 1], clipPath: ['inset(0 0 100%)', 'inset(0)'] }, timing),
        arrow.animate({ transform: ['rotate(0deg)', 'rotate(180deg)'] }, timing),
      ]
      if (!opening) for (const effect of effects) effect.currentTime = duration
      size.onfinish = (event) => {
        if (event.target === size && size.playState === 'finished') settle()
      }
      if (window.ResizeObserver) {
        observer = new ResizeObserver(() => size?.effect.setKeyframes(frames()))
        observer.observe(summary)
        observer.observe(answer)
      }
      active.set(details.id, settle)
    }

    // Mouse, touch, Enter and Space all activate the summary through click.
    summary.addEventListener('click', (event) => {
      if (event.defaultPrevented || reduced.matches || event.target.closest('a,button')) return
      event.preventDefault()
      opening = size ? !opening : !details.open
      if (!size) prepare()
      // play() at a finished endpoint would rewind to the opposite end.
      if (size.currentTime === (opening ? duration : 0)) return settle()
      for (const animation of effects) {
        animation.playbackRate = opening ? 1 : -duration / 280
        animation.play()
      }
    })
  }

  // A guide link can reopen a section during its closing animation, including
  // when the same fragment is clicked twice and no hashchange is dispatched.
  const reveal = (hash) => active.get(hash.slice(1))?.(true)
  window.addEventListener('hashchange', () => reveal(location.hash))
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]')
    if (link) reveal(link.hash)
  })
  reduced.addEventListener('change', () => {
    if (reduced.matches) for (const settle of active.values()) settle()
  })
}
