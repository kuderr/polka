'use strict'
const topics = [...document.querySelectorAll('.topic')]
const anchors = [...document.querySelectorAll('.contents a')]
function showTopic() {
  const limit = Math.min(innerHeight * 0.3, 210)
  const current = topics.findLastIndex((section) => section.getBoundingClientRect().top <= limit)
  const index =
    scrollY + innerHeight >= document.documentElement.scrollHeight - 4
      ? topics.length - 1
      : Math.max(0, current)
  for (const [i, anchor] of anchors.entries()) {
    if (i === index) anchor.setAttribute('aria-current', 'location')
    else anchor.removeAttribute('aria-current')
  }
}
let scheduled = false
function scrollTopic() {
  if (scheduled) return
  scheduled = true
  requestAnimationFrame(() => {
    showTopic()
    scheduled = false
  })
}
addEventListener('scroll', scrollTopic, { passive: true })
addEventListener('resize', scrollTopic)
showTopic()
const demo = document.querySelector('.task-demo')
if (demo) {
  const boxes = [...demo.querySelectorAll('input')]
  function renderTasks() {
    const done = boxes.filter((box) => box.checked).length
    demo.querySelector('output').value = done + ' / ' + boxes.length
    demo.querySelector('progress').value = done
    demo.querySelector('pre').textContent = boxes
      .map((box) => '- [' + (box.checked ? 'x' : ' ') + '] ' + box.nextElementSibling.textContent)
      .join('\n')
  }
  demo.hidden = false
  demo.addEventListener('change', renderTasks)
  renderTasks()
}
