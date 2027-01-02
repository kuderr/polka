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
    /(?:access|capture)\.key|Polka-Server\.zip|Polka-Setup\.exe|127\.0\.0\.1(?::\d+)?|\b(?:Ctrl|Strg|Alt|Shift)(?:\+[A-Za-z0-9]+)+\b|\b(?:Ctrl|Strg|Enter|Esc|Space|Q)\b/g,
    (key) =>
      `<code>${key.replace(/^(Ctrl|Strg|Alt)/, (k) => `<span class="${k === 'Alt' ? 'alt' : 'ctrl'}">${k}</span>`)}</code>`
  )

// Keep screenshots from the development build separate from the versioned tours.
const screen = (lang, name) => `media/preview/${lang.toLowerCase()}/${name}.webp`
const previewKeys = {
  reference: ['Alt', 'Shift', 'R'],
  tabs: ['Ctrl', 'T'],
  images: ['Q'],
}

export function previewGuide(lang, icon, keycaps) {
  const { preview } = features[lang]
  return `<section id="preview-keys" aria-labelledby="preview-keys-title">
    <h3 id="preview-keys-title">${preview.title}</h3>
    ${Object.entries(previewKeys)
      .map(([id, keys]) => {
        const [title, help] = preview.shortcuts[id]
        const reference = id === 'reference'
        return `<details class="explain" id="keys-${id}"${reference ? ' open' : ''}>
          <summary><span>${title}</span><span class="key-chord" role="group" aria-label="${keys.join(' ')}">${keycaps(keys)}</span>${icon('chevron', 17)}</summary>
          <div><p>${mark(help)}</p>
            ${reference ? `<a class="text-link" data-screen href="${screen(lang, 'settings')}">${preview.settings} ${icon('expand', 15)}</a>` : ''}
          </div>
        </details>`
      })
      .join('\n')}
    <a class="text-link" href="${articlePath('features', lang)}#preview">${preview.explore} ${icon('arrow', 16)}</a>
  </section>`
}

function previewArticle(lang, icon, number, version) {
  const { preview } = features[lang]
  return `<section id="preview" class="topic" aria-labelledby="heading-preview">
    <div class="topic-head"><span>${number}</span><h2 id="heading-preview">${preview.title}</h2></div>
    <p>${preview.notice.replace('{version}', version)} <a class="article-link" href="${pagePath(lang)}#preview-keys">${copy[lang].shortcuts.label} ${icon('arrow', 16)}</a></p>
    ${Object.entries(preview.examples)
      .map(([id, [title, alt, list]]) => {
        const extra = { reference: 'picker', selection: 'preview' }[id]
        return `<section class="topic-content" id="preview-${id}" aria-labelledby="heading-${id}">
        <div>
          <h3 id="heading-${id}">${title}</h3>
          <ul>${list.map((line) => `<li>${mark(line)}</li>`).join('\n')}</ul>
          ${extra ? `<a class="article-link" data-screen href="${screen(lang, extra)}">${preview.screens[extra]} ${icon('expand', 16)}</a>` : ''}
        </div>
        <div class="topic-media">${shot(lang, id, alt, icon, screen(lang, id))}</div>
      </section>`
      })
      .join('\n')}
  </section>`
}
export const tourCaption = (lang, id) => features[lang].subjects[id][1]
export function tour(lang, id, icon) {
  const poster = { capture: 'cards', shelf: 'cards', storage: 'library', agents: 'preferences' }[id] || id
  const [title] = features[lang].subjects[id],
    { play, pause, replay } = copy[lang].tour
  const file = `tours/${id}-${lang.toLowerCase()}`
  return `<div class="tour" data-video="${file}">
    ${shot(lang, poster, title, icon)}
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
  const tourVersion = '1.4.0'
  const entries = Object.entries(server ? data.sections : data.subjects)
  const contents = entries.map(([id, [title]]) => [id, title])
  if (!server) contents.push(['preview', data.preview.title])
  const links = {
    capture: [home + '#shortcuts', copy[lang].shortcuts.label],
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
     <p class="release-label">${downloads[server ? 'available' : 'demos'].replace('{version}', server ? version : tourVersion)} <a href="${changelog}">${copy[lang].footer.changes}</a></p>
   </div>
   <div class="reader">
    <nav class="contents" aria-label="${data.title}">${contents.map(([id, title], i) => `<a href="#${id}"><span>${number(i)}</span>${title}</a>`).join('\n')}</nav>
    <div class="topics">
    ${entries
      .map(([id, [title, lead, list]], i) => {
        const image = server ? serverVisual(id, lang, data.labels, icon, shot) : tour(lang, id, icon)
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
       </div>
     </section>`
      })
      .join('\n')}
    ${server ? '' : previewArticle(lang, icon, number(entries.length), version)}
    <div class="article-end"><a class="primary" href="${home}#downloads">${icon('download', 20)}${downloads.title}</a><a href="#top" class="article-link">${nav.top} ↑</a></div>
    </div>
   </div>
 </div>`
}
