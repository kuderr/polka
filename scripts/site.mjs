// Static localized marketing pages. No app data, server or runtime packages required.
import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { article, teaser, articlePath, previewGuide, tour, tourCaption } from './site-articles.mjs'
import { guide } from './site-guide.mjs'
import { copyButton, panels } from './site-panels.mjs'
import { copy, header, locales, pagePath, picturePath } from './site-languages.mjs'

const site = fileURLToPath(new URL('../site/', import.meta.url))
const { version } = JSON.parse(await readFile(join(site, '../package.json'), 'utf8'))
const { commands } = JSON.parse(await readFile(join(site, '../extension/manifest.json'), 'utf8'))
const repo = 'https://github.com/kuderr/polka'
const homepage = 'https://kuderr.github.io/polka/'
const releases = repo + '/releases'
const release = releases + '/latest'
const changelog = repo + '/blob/main/CHANGELOG.md'
const download = release + '/download/'
const source = repo + '/archive/refs/heads/main.zip'
// Pages may cache assets for longer than the HTML that uses them.
// Fingerprint each file independently so unrelated assets remain cacheable.
const browserAssets = new Map()
for (const name of await readdir(site)) {
  if (!/\.(css|js|json)$/.test(name)) continue
  const digest = createHash('sha256')
    .update(await readFile(join(site, name)))
    .digest('hex')
  browserAssets.set(name, name + '?v=' + digest.slice(0, 12))
}
const shapes = {
  globe:
    'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c5.4 5.7 5.4 14.3 0 20M12 2c-5.4 5.7-5.4 14.3 0 20',
  chevron: 'm6 9 6 6 6-6',
  book: 'M12 6C9 4 6 4 2.5 4.5v14C6 18 9 18 12 20c3-2 6-2 9.5-1.5v-14C18 4 15 4 12 6Zm0 0v14',
  arrow: 'M6 18 18 6M6 6h12v12',
  down: 'M12 3.5v16M5 13l7 7 7-7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4',
  shelf: 'M4 4v16M9 4v16M14 5l5 15',
  screen: 'M4 5h16v12H4zM8 20h8M12 17v3',
  keyboard:
    'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  board: 'M4 3.5h6v6H4zM14 14h6v6h-6zM13 6.5h2a2 2 0 0 1 2 2v2.5M7 12.5V15a2 2 0 0 0 2 2h2',
  list: 'm3 6 1.7 1.7L8 4.5M11.5 6H21M3 13l1.7 1.7L8 11.5M11.5 13H21M3 20l1.7 1.7L8 18M11.5 20H21',
  expand: 'M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6',
  close: 'M5 5l14 14M19 5 5 19',
  pause: 'M8 5v14M16 5v14',
  replay: 'M3 11a9 9 0 1 1 2.4 7.3M3 4v7h7',
  play: 'M7 5.3c0-1.1 1-1.7 2-1.1l11 6.7a1.3 1.3 0 0 1 0 2.2L9 19.8a1.3 1.3 0 0 1-2-1.1Z',
  menu: 'M3.5 8h17m-17 8h17',
  code: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  browser: 'M2.5 4h19v16h-19zM2.5 9h19M6 6.5h.2M9 6.5h.2',
  server: 'M3 4h18v6H3zM3 14h18v6H3zM6 7h1M6 17h1',
  find: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  note: 'M6 3h12a2 2 0 0 1 2 2v10l-6 6H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm8 18v-6h6M8 8h8M8 12h5',
  copy: 'M8 8h12v13H8zM15 5V3H4v12h1',
  check: 'm4 12 5 5L20 6',
  star: 'M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z',
}
function icon(name, size = 20) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[name]}"/></svg>`
}

// Validate before rendering so a missing language entry fails the build.
// Plain text only. Layout, links and markup live here, outside the copy.
function verify(value, expected, path) {
  if (typeof expected === 'string') {
    assert(typeof value === 'string' && value.trim(), 'Missing text · ' + path)
    assert(!/[<>&"]/.test(value), 'Unsupported markup · ' + path)
    return
  }
  assert.equal(Array.isArray(value), Array.isArray(expected), path)
  assert.deepEqual(Object.keys(value).sort(), Object.keys(expected).sort(), path)
  for (const key of Object.keys(expected)) verify(value[key], expected[key], path + '.' + key)
}

// The neutral entry page has useful English content without scripts. On normal
// visits decide before CSS or media load. Language-specific links never redirect.
function choosePage(pages) {
  let saved
  try {
    saved = localStorage.getItem('polka.site.language')
  } catch {
    /* Storage is optional. */
  }
  const requested = new URLSearchParams(location.search).get('lang')
  const candidates = [requested, saved, ...(navigator.languages || []), navigator.language]
  for (const candidate of candidates) {
    if (!candidate) continue
    const code = candidate.toLowerCase().replaceAll('_', '-')
    const match =
      Object.keys(pages).find((key) => key.toLowerCase() === code) ||
      Object.keys(pages).find((key) => key.split('-')[0] === code.split('-')[0])
    if (!match) continue
    if (match !== document.documentElement.lang) location.replace(pages[match] + location.hash)
    return
  }
}
const link = (url, label) => `<a class="text-link" href="${url}">${label} ${icon('arrow', 16)}</a>`
const brand = (label) =>
  `<a class="brand" href="#top" aria-label="Polka · ${label}"><img src="mark.svg" width="37" height="37" alt="">Polka</a>`
const screens = [
  ['cards', 'shelf'],
  ['board', 'board'],
  ['study', 'list'],
]
const prompts = ['today', 'sources', 'study', 'board']
function page(lang, entry = false, kind = '', content = null) {
  const path = (code) => (kind ? articlePath(kind, code) : pagePath(code))
  const home = kind ? pagePath(lang) : ''
  const url = (code) => homepage + path(code)
  const start = kind ? kind + '.html' : ''
  const preferenceScript =
    '(' +
    choosePage.toString().replaceAll('\r\n', '\n') +
    ')(' +
    JSON.stringify(Object.fromEntries(locales.map((l) => [l, path(l)]))) +
    ')'
  const policyHash = createHash('sha256').update(preferenceScript).digest('base64')
  const language = copy[lang]
  const sections = panels(lang, guide[lang], language, icon, repo)
  const title = kind ? content.title + ' · Polka' : language.title
  const description = kind ? content.lead : language.description
  const { pages, nav, hero, gallery, shortcuts, agents, downloads, footer, viewer } = language
  const share = `${homepage}media/share-${lang.toLowerCase()}.png`
  const targets = [
    [
      'windows',
      'screen',
      'Windows',
      'x64 · WebView2',
      [
        [downloads.installer, 'Polka-Setup.exe'],
        [downloads.portable, 'Polka.exe'],
      ],
    ],
    ['macos', 'screen', 'macOS', 'Apple Silicon · Intel', [['DMG', 'Polka-macOS-universal.dmg']]],
    ['linux', 'screen', 'Linux', 'Debian 12 · x64', [['DEB', 'Polka-linux-amd64.deb']]],
    ['extension', 'browser', downloads.extension, 'Chrome · Edge', [['ZIP', 'Polka-Extension.zip']]],
    ['server', 'server', downloads.server, 'Linux · systemd', [['ZIP', 'Polka-Server.zip']]],
    [
      'source',
      'code',
      downloads.source,
      'GitHub · ZIP',
      [
        ['v' + version, 'Polka-Source.zip'],
        ['main', source],
      ],
    ],
  ]
  const [first, rest, emphasis] = hero.lines
  const bindings = [
    ['Ctrl', 'Shift', 'Space'],
    ['Ctrl', 'V'],
    ['Ctrl', 'K'],
    ['Ctrl', 'B'],
    ['Ctrl', '1–4'],
    ['Shift', 'M'],
    ['Ctrl', 'Enter'],
  ]
  const extension = Object.values(commands).map((cmd) => cmd.suggested_key.default.split('+'))
  assert.equal(bindings.length, shortcuts.commands.length)
  assert.equal(extension.length, shortcuts.browser.length)
  const keycaps = (keys) =>
    keys
      .map(
        (name) =>
          `<kbd${['Ctrl', 'Alt'].includes(name) ? ` class="${name.toLowerCase()}"` : ''}>${name}</kbd>`
      )
      .join('')
  const rows = (labels, shortcuts) =>
    `<dl>${shortcuts.map((keys, i) => `<div><dt>${labels[i]}</dt><dd aria-label="${keys.join(' ')}">${keycaps(keys)}</dd></div>`).join('\n')}</dl>`
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self';${entry ? ` script-src 'self' 'sha256-${policyHash}';` : ''} style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <meta name="referrer" content="no-referrer">
  ${entry ? '<script>' + preferenceScript + '</script>\n  ' : ''}<meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${url(lang)}">
  ${locales.map((code) => `<link rel="alternate" hreflang="${code}" href="${url(code)}">`).join('\n  ')}
  <link rel="alternate" hreflang="x-default" href="${homepage}${start}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="${language.og}">
  ${locales
    .filter((code) => code !== lang)
    .map((code) => `<meta property="og:locale:alternate" content="${copy[code].og}">`)
    .join('\n  ')}
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:url" content="${url(lang)}">
  <meta property="og:image" content="${share}">
  <meta property="og:image:alt" content="${first} ${rest}${emphasis}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#f8f8f4">
  <link rel="icon" type="image/svg+xml" href="mark.svg">
  <link rel="preload" href="fonts/inter-${lang === 'ru' ? 'cyrillic' : 'latin'}.woff2" as="font" type="font/woff2" crossorigin>
  ${kind ? '<link rel="stylesheet" href="articles.css"><script defer src="articles.js"></script>' : '<link rel="preload" href="media/folder.webp" as="image">'}
  <link rel="stylesheet" href="style.css">
  <noscript><style>.menu,.chooser,.prompts,.copy{display:none}.prompt-text p::before{display:none}.showcase noscript{display:block;text-align:center;padding:1em}.showcase noscript a{text-decoration:underline}</style></noscript>
  <script src="site.js" defer></script>
  ${kind === 'server' ? '<link rel="stylesheet" href="server.css">' : '<script src="tours.js" defer></script>'}
  <script src="disclosures.js" defer></script>
</head>
<body id="top" data-entry="${start}">
  <a class="skip" href="${home}#downloads">${nav.skip}</a>
  <header class="header wrap">
    ${kind ? brand(nav.top).replace('href="#top"', `href="${home}"`) : brand(nav.top)}
    <nav id="nav" aria-label="${nav.label}">
      <a href="${home}#demo">${nav.demo}</a>
      <a href="${home}#storage">${guide[lang].storage.nav}</a>
      <a href="${home}#agents">${nav.agents}</a>
      <a href="${home}#downloads">${nav.download}</a>
    </nav>
    <div class="top-tools">
      <details class="resources">
        <summary class="resources-toggle">${icon('book', 17)}<span>${header[lang]}</span>${icon('chevron', 14)}</summary>
        <div class="resource-links" role="group" aria-label="${header[lang]}">
          <a href="${articlePath('features', lang)}"${kind === 'features' ? ' aria-current="page"' : ''}>${icon('board', 18)}${pages.features}</a>
          <a href="${home}#shortcuts">${icon('keyboard', 18)}${shortcuts.label}</a>
          <a href="${articlePath('server', lang)}"${kind === 'server' ? ' aria-current="page"' : ''}>${icon('server', 18)}${pages.server}</a>
        </div>
      </details>
      <details class="language">
        <summary class="lang" aria-label="${language.short} · ${nav.language} · ${language.name}" title="${nav.language}">${icon('globe', 17)}${language.short}${icon('chevron', 14)}</summary>
        <div class="languages" role="group" aria-label="${nav.language}">
          <button type="button" class="system-lang" hidden>${nav.system} ${icon('screen', 16)}</button>
          ${locales.map((code) => `<a href="${path(code)}" hreflang="${code}" lang="${code}"${code === lang ? ' aria-current="page"' : ''}>${copy[code].name}${code === lang ? icon('check', 16) : ''}</a>`).join('\n          ')}
        </div>
      </details>
      <a class="github" href="${repo}" aria-label="GitHub">
        <img src="media/github.svg" width="21" height="21" alt=""><span>GitHub</span>${icon('arrow', 15)}
      </a>
      <button class="menu" type="button" aria-expanded="false" aria-label="${nav.menu}" aria-controls="nav">${icon('menu', 23)}${icon('close', 22)}</button>
    </div>
  </header>
  <main>
    ${
      kind
        ? article(kind, lang, content, icon, version, changelog)
        : `<section class="hero wrap" aria-labelledby="headline">
      <div class="lead">
        <a href="${release}" class="version"><i></i>Polka ${version} ${icon('arrow', 14)}</a>
        <h1 id="headline">${first}<br>${rest}<em>${emphasis}<svg class="stroke" viewBox="0 0 205 18" preserveAspectRatio="none" aria-hidden="true"><path d="M4 13Q75 -1 199 8" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/></svg></em></h1>
        <p>${hero.lead}</p>
        <div class="hero-actions">
          <a class="primary" id="get" href="#downloads" data-platform="${hero.os}">${icon('download', 21)}<span>${downloads.title}</span></a>
          <a class="platforms" href="#downloads" data-source="${hero.zip}">${hero.platforms} ${icon('down', 16)}</a>
        </div>
        <div class="meta">${hero.benefits.join(' <b>·</b> ')}</div>
      </div>
      <div class="object">
        <button type="button" class="folder" aria-label="${hero.replay}" disabled>
          <span class="shadow"></span>
          <span class="model"><img class="cover" width="1500" height="1350" src="media/folder.webp" alt="${hero.image}" fetchpriority="high" draggable="false"><canvas hidden width="920" height="828" aria-hidden="true"></canvas></span>
        </button>
      </div>
    </section>
    <section id="demo" class="showcase wrap" aria-label="${nav.demo}">
      <div class="demo-toolbar">
        <div class="chooser" role="tablist" aria-label="${gallery.label}">
          ${screens.map(([slug, shape], i) => `<button role="tab" id="tab-${slug}" aria-selected="${!i}" aria-controls="view-${slug}" tabindex="${i ? -1 : 0}">${icon(shape, 19)}${gallery[slug][0]}</button>`).join('\n          ')}
        </div>
      </div>
      <div class="stage">
        ${screens
          .map(([slug], i) => {
            const id = slug === 'cards' ? 'shelf' : slug
            return `<div id="view-${slug}" role="tabpanel" aria-labelledby="tab-${slug}"${i ? ' hidden' : ''}>
          <figure>
            ${tour(lang, id, icon)}
            <figcaption>${tourCaption(lang, id)}</figcaption>
          </figure>
        </div>`
          })
          .join('\n        ')}
      </div>
      <noscript><a href="${picturePath(lang, 'board')}">${gallery.board[0]}</a> · <a href="${picturePath(lang, 'study')}">${gallery.study[0]}</a></noscript>
    </section>
    <section class="keys wrap" aria-labelledby="quick-title">
      ${teaser(lang, icon)}
      <div class="key-guide" id="shortcuts" tabindex="-1">
        <h2 id="quick-title">${shortcuts.label}</h2>
        <div class="key-columns">
          <section aria-labelledby="released-keys">
            <h3 id="released-keys">Polka ${version}</h3>
            ${rows(shortcuts.commands, bindings)}
            <details class="explain" id="browser-keys">
              <summary>${shortcuts.extension}${icon('chevron', 17)}</summary>
              <div>${rows(shortcuts.browser, extension)}</div>
            </details>
          </section>
          ${previewGuide(lang, icon, keycaps)}
        </div>
      </div>
    </section>
    ${sections.storage}
    <section class="agents wrap" id="agents" aria-labelledby="agents-title">
      <div class="agent-text">
        <div class="flourish">${icon('star', 32)}${icon('star', 15)}</div>
        <h2 id="agents-title">${agents.title}</h2>
        <p>${agents.lead}</p>
        <p>${agents.privacy}</p>
        ${sections.connect}
      </div>
      <div class="prompt-area">
        <div class="prompts" role="group" aria-label="${agents.label}">
          ${prompts.map((key, i) => `<button aria-pressed="${!i}" type="button" aria-controls="prompt-${key}">${agents[key][0]}</button>`).join('\n          ')}
        </div>
        <div class="sample">
          <div class="prompt-text" aria-live="polite">
            ${prompts.map((key, i) => `<p id="prompt-${key}"${i ? ' hidden' : ''}>${agents[key][1]}</p>`).join('\n            ')}
          </div>
          ${copyButton(icon, agents)}
        </div>
      </div>
    </section>
    ${sections.speed}
    <section id="downloads" class="downloads wrap" aria-labelledby="download-title">
      <div class="intro">
        <h2 id="download-title">${downloads.title}&nbsp;<small>v${version}</small></h2>
        <div class="sub-links">${link(releases, downloads.releases)} ${link(changelog, footer.changes)} ${link(download + 'SHA256SUMS.txt', 'SHA-256')}</div>
      </div>
      <div class="systems">
        ${targets
          .map(
            ([key, shape, label, sub, links]) => `<div class="platform" id="${key}">
          ${icon(shape, 22)}
          <div><h3>${label}</h3><span>${sub}</span>${key === 'server' ? `<a class="server-help" href="${articlePath('server', lang)}#server">${pages.server} ${icon('arrow', 14)}</a>` : ''}</div>
          <div class="files">${links.map(([kind, path]) => `<a href="${path === source ? source : download + path}" aria-label="${label} · ${kind}">${kind} ${icon('download', 16)}</a>`).join('')}</div>
        </div>`
          )
          .join('\n        ')}
        <p class="notice">${downloads.notice} <a class="text-link" href="#install">${downloads.install} ${icon('down', 16)}</a></p>
      </div>
    </section>
    ${sections.guide}`
    }
  </main>
  <footer class="footer wrap">
    ${kind ? brand(nav.top).replace('href="#top"', `href="${home}"`) : brand(nav.top)}
    <nav aria-label="${footer.label}">
      <a href="${home}#storage">${guide[lang].storage.nav}</a>
      <a href="${home}#agents">${nav.agents}</a>
      <a href="${home}#guide">${footer.guide}</a>
      <a href="${changelog}">${footer.changes}</a>
      <a href="${repo}/issues">${footer.issues}</a>
      <a href="${repo}/blob/main/LICENSE">${footer.license}</a>
      ${link(repo, 'GitHub')}
    </nav>
  </footer>
  <dialog aria-label="${viewer.label}"><button type="button" class="close" aria-label="${viewer.close}">${icon('close', 23)}</button><div class="viewer"></div></dialog>
</body>
</html>
`
}
for (const file of ['index', ...locales]) {
  const entry = file === 'index'
  const lang = entry ? 'en' : file
  verify(copy[lang], copy.ru, lang)
  for (const key of ['available', 'demos'])
    assert.equal(
      copy[lang].downloads[key].split('{version}').length,
      2,
      lang + ' · ' + key + ' version token'
    )
  verify(guide[lang], guide.ru, lang + '.guide')
  assert.equal(copy[lang].hero.os.split('{os}').length, 2, lang + ' · missing platform token')
  for (const kind of ['', 'features', 'server']) {
    const name = kind
      ? entry
        ? kind + '.html'
        : articlePath(kind, lang)
      : entry
        ? 'index.html'
        : pagePath(lang)
    let content = null
    if (kind) {
      const directory = kind === 'features' ? 'features' : 'tutorial'
      const get = async (code) => (await import(`./${directory}/${code.toLowerCase()}.mjs`)).default
      content = await get(lang)
      verify(content, await get('ru'), lang + '.' + kind)
      if (kind === 'features')
        assert.equal(content.preview.notice.split('{version}').length, 2, lang + ' · preview version token')
    }
    const output = page(lang, entry, kind, content)
      .replace(/((?:src|href)=")([\w-]+\.(?:js|css|json))"/g, (_, attr, name) => {
        assert(browserAssets.has(name), 'Unversioned page asset ' + name)
        return attr + browserAssets.get(name) + '"'
      })
      .replace(/[ \t]+$/gm, '')
    if (process.argv.includes('--check'))
      assert.equal(await readFile(join(site, name), 'utf8'), output, 'Run npm run site to update ' + name)
    else await writeFile(join(site, name), output)
    console.log(name, 'Polka', version)
  }
}
