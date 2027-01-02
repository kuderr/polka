import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { copy, locales, pagePath, picturePath } from './site-languages.mjs'
import { serverVisual } from './site-server.mjs'

const features = Object.fromEntries(
  await Promise.all(
    locales.map(async (lang) => [lang, (await import(`./features/${lang.toLowerCase()}.mjs`)).default])
  )
)
export const articlePath = (kind, lang) => kind + '-' + lang.toLowerCase() + '.html'

function shot(lang, slug, title, icon, file = picturePath(lang, slug)) {
  return `<a class="zoom shot-${slug}" href="${file}" aria-label="${copy[lang].gallery.zoom} · ${title}">
   <img width="1440" height="900" src="${file}" alt="${title}" loading="lazy">
   <span class="expand">${icon('expand', 18)}</span>
 </a>`
}

export function teaser(lang, icon) {
  const c = copy[lang],
    url = articlePath('features', lang)
  return `<div class="highlight-heading"><h2>${features[lang].title}</h2><a class="features-link" href="${url}">${c.pages.explore} ${icon('arrow', 18)}</a></div>
 <div class="highlights">${['gallery', 'detail', 'focus']
   .map((id) => {
     const [title] = features[lang].subjects[id]
     return `<article>${shot(lang, id, title, icon)}<h3><a href="${url}#${id}">${title} ${icon('arrow', 17)}</a></h3></article>`
   })
   .join('\n')}</div>`
}

const mark = (s) =>
  s.replace(
    /(?:access|capture)\.key|Polka-Server\.zip|Polka-Setup\.exe|127\.0\.0\.1(?::\d+)?|\b(?:Ctrl|Strg|Alt|Shift)(?:\+[A-Za-z0-9]+)+\b|\b(?:Ctrl|Strg|Enter|Esc|Space|I|Z)\b/g,
    (key) =>
      `<code>${key.replace(/^(Ctrl|Strg|Alt)/, (k) => `<span class="${k === 'Alt' ? 'alt' : 'ctrl'}">${k}</span>`)}</code>`
  )

// Localized stills and video posters use separate asset directories.
const screen = (lang, name) => `media/preview/${lang.toLowerCase()}/${name}.webp`
const { commands } = JSON.parse(
  await readFile(new URL('../extension/manifest.json', import.meta.url), 'utf8')
)
const extension = {
  page: '_execute_action',
  tags: 'saveWithTags',
  screenshot: 'saveScreenshot',
  video: 'saveTimestamp',
}
const bindings = {
  capture: ['Ctrl', 'Shift', 'Space'],
  paste: ['Ctrl', 'V'],
  search: ['Ctrl', 'K'],
  sidebar: ['Ctrl', 'B'],
  view: ['Alt', '1–4'],
  copy: ['Shift', 'M'],
  save: ['Ctrl', 'Enter'],
  reference: ['Alt', 'Shift', 'R'],
  tabs: ['Ctrl', 'T'],
  tabNumber: ['Ctrl', '1–8'],
  lastTab: ['Ctrl', '9'],
  closeTab: ['Ctrl', 'W'],
  reopenTab: ['Ctrl', 'Shift', 'T'],
  images: ['I'],
  fullscreen: ['Z'],
}

const keycaps = (keys) =>
  keys
    .map(
      (name) =>
        `<kbd${['Ctrl', 'Alt', 'Shift'].includes(name) ? ` class="${name.toLowerCase()}"` : ''}>${name}</kbd>`
    )
    .join('')
const keyRow = (label, keys, id) =>
  `<div${id ? ` id="keys-${id}"` : ''}><dt>${label}</dt><dd aria-label="${keys.join(' ')}">${keycaps(keys)}</dd></div>`
const browserRows = (labels) => {
  assert.deepEqual(Object.keys(labels), Object.keys(extension))
  return `<dl>${Object.entries(extension)
    .map(([id, action]) => keyRow(labels[id], commands[action].suggested_key.default.split('+'), id))
    .join('\n')}</dl>`
}
const macKeys = '<noscript><p>macOS · Ctrl → ⌘ · Alt → ⌥ · Shift → ⇧</p></noscript>'

export function keySummary(lang, icon) {
  const { label, more, summary, browser, extension: extensionLabel } = copy[lang].shortcuts
  const exampleLink = (id, label) =>
    `<a class="key-demo" href="${articlePath('features', lang)}#${id}" title="${features[lang].examples[id][0]}">${label}${icon('play', 14)}</a>`
  return `<div class="key-guide" id="shortcuts" tabindex="-1">
    <div class="key-heading">
      <h2 id="quick-title">${label}</h2>
      <a class="key-more" href="${articlePath('features', lang)}#shortcuts">${more} ${icon('arrow', 17)}</a>
    </div>
    <div class="key-summary">
      <section aria-labelledby="window-keys">
        <h3 id="window-keys">${summary.window}</h3>
        <dl>
          ${keyRow(exampleLink('quick', summary.capture), bindings.capture)}
          ${keyRow(exampleLink('reference', summary.reference), bindings.reference)}
        </dl>
      </section>
      <section aria-labelledby="web-keys" aria-describedby="extension-keys">
        <div class="key-source">
          <h3 id="web-keys">${summary.browser}</h3>
          <span id="extension-keys">${exampleLink('browser', extensionLabel)}</span>
        </div>
        ${browserRows(browser)}
      </section>
    </div>
    ${macKeys}
  </div>`
}

function shortcutArticle(lang, icon, number) {
  const { shortcuts } = copy[lang]
  const rows = (...ids) =>
    `<dl>${ids.map((id) => keyRow(shortcuts.commands[id], bindings[id], id)).join('\n')}</dl>`
  return `<section class="topic key-guide" id="shortcuts" aria-labelledby="heading-shortcuts">
    <div class="topic-head"><span>${number}</span><h2 id="heading-shortcuts">${shortcuts.label}</h2></div>
    ${macKeys}
    <div class="key-columns">
      <div>
        <section aria-labelledby="edit-keys">
          <h3 id="edit-keys">${shortcuts.edit}</h3>
          ${rows('capture', 'paste', 'copy', 'save')}
        </section>
        <section aria-labelledby="browse-keys">
          <h3 id="browse-keys">${shortcuts.browse}</h3>
          ${rows('search', 'sidebar', 'images', 'fullscreen', 'reference')}
        </section>
      </div>
      <div>
        <section id="browser-keys" aria-labelledby="extension-keys">
          <h3 id="extension-keys">${shortcuts.extension}</h3>
          ${browserRows(shortcuts.browser)}
        </section>
        <section aria-labelledby="desktop-keys">
          <h3 id="desktop-keys">${shortcuts.desktop}</h3>
          ${rows('tabs', 'tabNumber', 'lastTab', 'closeTab', 'reopenTab', 'view')}
        </section>
      </div>
    </div>
  </section>`
}

const examplesByTopic = {
  capture: ['quick', 'browser'],
  shelf: ['selection'],
  gallery: ['preview'],
  detail: ['passage'],
  board: ['reference'],
  study: ['reader'],
}
function exampleArticle(lang, icon, id) {
  const { examples, screens } = features[lang]
  const [title, , list] = examples[id]
  const anchor = id === 'preview' ? 'card' : id
  const extras = id === 'reference' ? ['picker', 'settings'] : []
  return `<section class="topic-content topic-example" id="${anchor}" aria-labelledby="heading-${anchor}">
    <div>
      <h3 id="heading-${anchor}">${title}</h3>
      <ul>${list.map((line) => `<li>${mark(line)}</li>`).join('\n')}</ul>
      ${extras.map((name) => `<a class="article-link" data-screen href="${screen(lang, name)}">${screens[name]} ${icon('expand', 16)}</a>`).join('\n')}
    </div>
    <div class="topic-media">${tour(lang, id, icon)}</div>
  </section>`
}
export const tourCaption = (lang, id) => features[lang].subjects[id][1]
export function tour(lang, id, icon) {
  const poster = { capture: 'cards', shelf: 'cards', storage: 'library', agents: 'preferences' }[id] || id
  const example = features[lang].examples[id]
  const title = example ? example[1] : features[lang].subjects[id][0],
    { play, pause, replay } = copy[lang].tour
  const file = `tours/${id}-${lang.toLowerCase()}`
  return `<div class="tour" data-video="${file}">
    ${shot(lang, poster, title, icon, example ? screen(lang, id) : undefined)}
    <div class="tour-buttons" hidden>
      <button type="button" class="tour-toggle" aria-pressed="false" aria-label="${play}" data-play="${play}" data-pause="${pause}">${icon('play', 17)}${icon('pause', 17)}</button>
      <button type="button" class="tour-replay" aria-label="${replay}">${icon('replay', 17)}</button>
    </div>
    <noscript><a href="${file}.mp4">${play} · MP4</a></noscript>
 </div>`
}
export function article(kind, lang, data, icon, version, changelog) {
  const { nav, pages, downloads } = copy[lang],
    home = pagePath(lang)
  const server = kind === 'server'
  const entries = Object.entries(server ? data.sections : data.subjects)
  const contents = entries.map(([id, [title]]) => [id, title])
  if (!server) contents.push(['shortcuts', copy[lang].shortcuts.label])
  const links = {
    capture: ['#shortcuts', copy[lang].shortcuts.label],
    storage: [articlePath('server', lang), pages.server],
    agents: [home + '#agents', copy[lang].agents.title],
    trouble: [home + '#guide', copy[lang].footer.guide],
  }
  const number = (i) => String(i + 1).padStart(2, '0')
  return `<div class="article-shell wrap ${kind}-article">
   <div class="article-intro">
     <a class="article-return" href="${home}">${icon('arrow', 16)} Polka</a>
     <h1>${data.title}</h1>
     <p>${data.lead}</p>
     <p class="release-label">${server ? downloads.available.replace('{version}', version) : ''} <a href="${changelog}">${copy[lang].footer.changes}</a></p>
   </div>
   <div class="reader">
    <nav class="contents" aria-label="${data.title}">${contents.map(([id, title], i) => `<a href="#${id}"><span>${number(i)}</span>${title}</a>`).join('\n')}</nav>
    <div class="topics">
    ${entries
      .map(([id, [title, lead, list]], i) => {
        const image = server ? serverVisual(id, lang, data.labels, icon, shot) : tour(lang, id, icon)
        const examples = server ? [] : examplesByTopic[id] || []
        const link = links[id]
        const tag = server ? 'ol' : 'ul'
        return `<section id="${id}" class="topic${image ? '' : ' text-only'}" aria-labelledby="heading-${id}">
       <div class="topic-head"><span>${number(i)}</span><h2 id="heading-${id}">${title}</h2></div>
       <p>${mark(lead)}</p>
       <div class="topic-content">
        <div>
         <${tag}>${list.map((item) => `<li>${mark(item)}</li>`).join('\n')}</${tag}>
         ${link ? `<a class="article-link" href="${link[0]}">${link[1]} ${icon('arrow', 16)}</a>` : ''}
        </div>
        ${image ? `<div class="topic-media">${image}</div>` : ''}
       </div>${examples.map((example) => '\n       ' + exampleArticle(lang, icon, example)).join('')}
     </section>`
      })
      .join('\n')}
    ${server ? '' : shortcutArticle(lang, icon, number(entries.length))}
    <div class="article-end"><a class="primary" href="${home}#downloads">${icon('download', 20)}${downloads.title}</a><a href="#top" class="article-link">${nav.top} ↑</a></div>
    </div>
   </div>
 </div>`
}
