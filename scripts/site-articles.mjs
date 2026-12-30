import { copy, locales, pagePath, picturePath } from './site-languages.mjs'
import { serverVisual } from './site-server.mjs'

const features = Object.fromEntries(
  await Promise.all(
    locales.map(async (lang) => [lang, (await import(`./features/${lang.toLowerCase()}.mjs`)).default])
  )
)
export const articlePath = (kind, lang) => kind + '-' + lang.toLowerCase() + '.html'

function shot(lang, slug, title, icon) {
  const file = picturePath(lang, slug)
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
    /(?:access|capture)\.key|Polka-Server\.zip|Polka-Setup\.exe|127\.0\.0\.1(?::\d+)?|(?:Ctrl|Strg|Alt|Shift)(?:\+[A-Za-z0-9]+)+/g,
    '<code>$&</code>'
  )
export const tourCaption = (lang, id) => features[lang].subjects[id][1]
export function tour(lang, id, icon) {
  const poster = { capture: 'cards', shelf: 'cards', storage: 'library', agents: 'preferences' }[id] || id
  const [title] = features[lang].subjects[id],
    { play, pause, replay } = copy[lang].tour
  const file = `tours/${id}-${lang.toLowerCase()}.gif`
  return `<div class="tour" data-gif="${file}">
    ${shot(lang, poster, title, icon)}
    <div class="tour-buttons" hidden>
      <button type="button" class="tour-toggle" aria-pressed="false" aria-label="${play}" data-play="${play}" data-pause="${pause}">${icon('play', 17)}${icon('pause', 17)}</button>
      <button type="button" class="tour-replay" aria-label="${replay}">${icon('replay', 17)}</button>
    </div>
    <noscript><a href="${file}">${play} · GIF</a></noscript>
 </div>`
}
function checklist(lang) {
  const p = copy[lang].pages
  return `<fieldset class="task-demo" hidden>
 <legend>${p.demo} · ${p.check}</legend>
 <div><progress max="3" value="1" aria-label="${p.check}"></progress><output aria-live="polite">1 / 3</output></div>
 ${p.tasks.map((label, i) => `<label><input type="checkbox"${i === 0 ? ' checked' : ''}><span>${label}</span></label>`).join('\n')}
 <pre aria-hidden="true"></pre></fieldset>`
}
export function article(kind, lang, data, icon) {
  const { nav, pages, downloads } = copy[lang],
    home = pagePath(lang)
  const server = kind === 'server'
  const entries = Object.entries(server ? data.sections : data.subjects)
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
   </div>
   <div class="reader">
    <nav class="contents" aria-label="${data.title}">${entries.map(([id, [title]], i) => `<a href="#${id}"><span>${number(i)}</span>${title}</a>`).join('\n')}</nav>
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
        ${image ? `<div class="topic-media">${image}${id === 'study' ? checklist(lang) : ''}</div>` : ''}
       </div>
     </section>`
      })
      .join('\n')}
    <div class="article-end"><a class="primary" href="${home}#downloads">${icon('download', 20)}${downloads.title}</a><a href="#top" class="article-link">${nav.top} ↑</a></div>
    </div>
   </div>
 </div>`
}
