// Static bilingual marketing pages. No app data, server or runtime packages required.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'

const site = fileURLToPath(new URL('../site/', import.meta.url))
const { version } = JSON.parse(await readFile(join(site, '../package.json'), 'utf8'))
const repo = 'https://github.com/kuderr/polka'
const homepage = 'https://kuderr.github.io/polka/'
const docs = repo + '/blob/main/docs/'
const release = repo + '/releases/latest'
const download = release + '/download/'
const source = repo + '/archive/refs/heads/main.zip'
const shapes = {
  arrow: 'M6 18 18 6M6 6h12v12',
  right: 'M3.5 12h16M13 5l7 7-7 7',
  down: 'M12 3.5v16M5 13l7 7 7-7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4',
  shelf: 'M4 4v16M9 4v16M14 5l5 15',
  screen: 'M4 5h16v12H4zM8 20h8M12 17v3',
  board: 'M4 3.5h6v6H4zM14 14h6v6h-6zM13 6.5h2a2 2 0 0 1 2 2v2.5M7 12.5V15a2 2 0 0 0 2 2h2',
  list: 'm3 6 1.7 1.7L8 4.5M11.5 6H21M3 13l1.7 1.7L8 11.5M11.5 13H21M3 20l1.7 1.7L8 18M11.5 20H21',
  expand: 'M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6',
  close: 'M5 5l14 14M19 5 5 19',
  replay: 'M4 5v6h6M4 11a8.2 8.2 0 1 1 1.7 6.2',
  menu: 'M3.5 8h17m-17 8h17',
  code: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  browser: 'M2.5 4h19v16h-19zM2.5 9h19M6 6.5h.2M9 6.5h.2',
  server: 'M3 4h18v6H3zM3 14h18v6H3zM6 7h1M6 17h1',
  copy: 'M8 8h12v13H8zM15 5V3H4v12h1',
  check: 'm4 12 5 5L20 6',
  hotkey:
    'M14.75 9.25h2.75a2.75 2.75 0 1 0-2.75-2.75v11a2.75 2.75 0 1 0 2.75-2.75h-11a2.75 2.75 0 1 0 2.75 2.75v-11A2.75 2.75 0 1 0 6.5 9.25z',
  star: 'M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10Z',
}
function icon(name, size = 20) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[name]}"/></svg>`
}

function page(lang) {
  const en = lang === 'en'
  const l = (ru, english) => (en ? english : ru)
  const title = l(
    'Polka — личная библиотека ссылок, заметок и файлов',
    'Polka — your personal reference library'
  )
  const description = l(
    'Сохраняй ссылки, заметки и файлы, связывай их на доске и собирай планы занятий. Бесплатно для Windows, macOS и Linux. Без аккаунта.',
    'Collect links, notes and files, connect them on a board and build your own study plan. Free for Windows, macOS and Linux. No account needed.'
  )
  const brand = `<a class="brand" href="#top" aria-label="Polka · ${l('Наверх', 'Back to top')}"><img src="mark.svg" width="37" height="37" alt="">Polka</a>`
  const screens = [
    [
      'cards',
      'shelf',
      l('Полка', 'Library'),
      l(
        'Перетаскивай карточки между папками или меняй порядок вручную.',
        'Drag cards into folders or rearrange them by hand.'
      ),
      l(
        'Шесть карточек и дерево проекта о свете в Unreal Engine',
        'Six lighting references and a project tree in Polka'
      ),
    ],
    [
      'board',
      'board',
      l('Доска', 'Board'),
      l(
        'Рисуй поверх схемы, добавляй заметки и соединяй источники.',
        'Sketch, add notes and connect references on a canvas.'
      ),
      l(
        'Доска со связями между кадрами, заметками и документацией',
        'A canvas linking landscape shots to notes and documentation'
      ),
    ],
    [
      'study',
      'list',
      l('План занятий', 'Study plan'),
      l(
        'Собери список и продолжай с первого незавершённого шага.',
        'Make a queue and pick up at the first unfinished step.'
      ),
      l('Материал об освещении и три шага на сегодня', 'A lighting tutorial and a three-step study plan'),
    ],
  ]
  const prompts = [
    [
      'today',
      l(
        'Покажи первый незавершённый шаг в списке «На сегодня» в Polka. Что я могу успеть за 15 минут?',
        'Find the first unfinished step in my Polka list for today. What could I do in 15 minutes?'
      ),
    ],
    [
      'sources',
      l(
        'Найди в Polka три источника про свет в Unreal Engine. Для каждого дай ссылку и коротко объясни, чем он полезен.',
        'Find three sources on lighting in Unreal Engine in Polka. Link to each one and explain what it is useful for.'
      ),
    ],
    [
      'study',
      l(
        'Собери из материалов Polka про Lumen план на три вечера. К каждому занятию добавь практику. Пока покажи черновик.',
        'Turn my Polka materials on Lumen into a three-evening plan. Give me one exercise per session. Show me a draft first.'
      ),
    ],
    [
      'board',
      l(
        'Сравни кадры из проекта про освещение в Polka. Предложи, как связать их на доске. Пока ничего не меняй.',
        'Find the reference cards in my lighting project in Polka. Suggest connections for a board. Leave the library unchanged.'
      ),
    ],
  ]
  const targets = [
    [
      'windows',
      'screen',
      'Windows',
      'x64 · WebView2',
      [
        [l('Без установки', 'Portable'), 'Polka.exe'],
        [l('Установщик', 'Installer'), 'Polka-Setup.exe'],
      ],
    ],
    ['macos', 'screen', 'macOS', 'Apple Silicon · Intel', [['DMG', 'Polka-macOS-universal.dmg']]],
    ['linux', 'screen', 'Linux', 'Debian 12 · x64', [['DEB', 'Polka-linux-amd64.deb']]],
    ['extension', 'browser', l('Расширение', 'Extension'), 'Chrome · Edge', [['ZIP', 'Polka-Extension.zip']]],
    [
      'server',
      'server',
      l('Веб-сервер', 'Web server'),
      'Windows · macOS · Linux',
      [['ZIP', 'Polka-Server.zip']],
    ],
    [
      'source',
      'code',
      l('Исходники', 'Source code'),
      'GitHub · ZIP',
      [
        ['v' + version, 'Polka-Source.zip'],
        ['main', source],
      ],
    ],
  ]
  const link = (url, label) => `<a class="text-link" href="${url}">${label} ${icon('arrow', 16)}</a>`
  const dl = l('Скачать', 'Download')
  const langLink = l('en.html', './')
  const gallery = l('Как работает', 'How it works')
  const agents = l('Агенты', 'Agents')
  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <meta name="referrer" content="no-referrer">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${homepage}${en ? 'en.html' : ''}">
  <link rel="alternate" hreflang="ru" href="${homepage}">
  <link rel="alternate" hreflang="en" href="${homepage}en.html">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="${l('ru_RU', 'en_US')}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:url" content="${homepage}${en ? 'en.html' : ''}">
  <meta property="og:image" content="${homepage}media/share-${lang}.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="theme-color" content="#f8f8f4">
  <link rel="icon" type="image/svg+xml" href="mark.svg">
  <link rel="preload" href="fonts/inter-${l('cyrillic', 'latin')}.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="media/folder.webp" as="image">
  <link rel="stylesheet" href="style.css">
  <script src="site.js" defer></script>
</head>
<body id="top">
  <a class="skip" href="#downloads">${l('Перейти к загрузкам', 'Skip to downloads')}</a>
  <header class="header wrap">
    ${brand}
    <nav id="nav" aria-label="${l('Навигация', 'Site navigation')}">
      <a href="#demo">${gallery}</a>
      <a href="#agents">${agents}</a>
      <a href="#downloads">${dl}</a>
    </nav>
    <div class="top-tools">
      <a class="lang" href="${langLink}" lang="${l('en', 'ru')}" hreflang="${l('en', 'ru')}" aria-label="${l('EN · English', 'RU · Русский')}">${l('EN', 'RU')}</a>
      <a class="github" href="${repo}" aria-label="GitHub">
        <img src="media/github.svg" width="21" height="21" alt=""><span>GitHub</span>${icon('arrow', 15)}
      </a>
      <button class="menu" type="button" aria-expanded="false" aria-label="${l('Меню', 'Menu')}" aria-controls="nav">${icon('menu', 23)}${icon('close', 22)}</button>
    </div>
  </header>
  <main>
    <section class="hero wrap" aria-labelledby="headline">
      <div class="lead">
        <a href="${release}" class="version"><i></i>Polka ${version} ${icon('arrow', 14)}</a>
        <h1 id="headline">${l('Все находки<br>на одной <em>полке.', 'All your finds<br>on one <em>shelf.')}<svg class="stroke" viewBox="0 0 205 18" preserveAspectRatio="none" aria-hidden="true"><path d="M4 13Q75 -1 199 8" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round"/></svg></em></h1>
        <p>${l('Сохраняй ссылки, заметки и&nbsp;файлы. Собирай их в&nbsp;проекты, связывай на&nbsp;доске и&nbsp;составляй планы занятий.', 'Save links, notes and files. Organize them into projects, connect them on a board and build your own study plans.')}</p>
        <div class="hero-actions">
          <a class="primary" id="get" href="#downloads">${icon('download', 21)}<span>${dl} Polka</span></a>
          <a class="platforms" href="#downloads">${l('Все платформы', 'All platforms')} ${icon('down', 16)}</a>
        </div>
        <div class="meta">${l('Бесплатно <b>·</b> Без аккаунта <b>·</b> Данные на устройстве', 'Free <b>·</b> Local storage <b>·</b> App in Russian')}</div>
      </div>
      <div class="object">
        <button type="button" class="folder" aria-label="${l('Повторить анимацию папки', 'Replay the folder animation')}" disabled>
          <span class="shadow"></span>
          <span class="model"><img class="cover" width="1500" height="1350" src="media/folder.webp" alt="${l('Мятная папка Polka с двумя снимками леса и наброском освещения', 'A mint folder holding forest photos and a little drawing of the sun')}" fetchpriority="high" draggable="false"><canvas hidden width="920" height="828" aria-hidden="true"></canvas></span>
          <span class="replay">${icon('replay', 18)}</span>
        </button>
      </div>
    </section>
    <section id="demo" class="showcase wrap" aria-label="${gallery}">
      <div class="chooser" role="tablist" aria-label="${l('Экраны Polka', 'Polka screens')}">
      ${screens.map(([slug, shape, label], i) => `<button role="tab" id="tab-${slug}" aria-selected="${!i}" aria-controls="view-${slug}" tabindex="${i ? -1 : 0}">${icon(shape, 19)}${label}</button>`).join('\n      ')}
      </div>
      <div class="stage">
      ${screens
        .map(
          (
            [slug, shape, label, caption, alt],
            i
          ) => `<div id="view-${slug}" role="tabpanel" aria-labelledby="tab-${slug}" ${i ? 'hidden' : ''}>
        <figure>
        <button type="button" class="zoom" aria-label="${l('Увеличить', 'Enlarge')} · ${label}">
          <img width="1440" height="900" src="media/${slug}.png" alt="${alt}" loading="lazy">
          <span class="expand">${icon('expand', 19)}</span>
        </button>
        <figcaption>${caption}</figcaption>
        </figure>
      </div>`
        )
        .join('\n      ')}
      </div>
      <noscript><a href="media/board.png">${screens[1][2]}</a> · <a href="media/study.png">${screens[2][2]}</a></noscript>
    </section>
    <section class="keys wrap" aria-label="${l('Быстрые действия', 'Quick actions')}">
      <article>
        <div class="shortcut" aria-label="Ctrl Shift Space"><kbd class="ctrl">Ctrl</kbd><kbd>Shift</kbd><kbd>Space</kbd></div>
        <h2>${l('Поймай мысль', 'Capture a thought')}</h2>
        <p>${l('Открой быстрый ввод поверх любой программы, пока Polka работает. Добавь текст, файл или ссылку.', 'With Polka running, open quick capture over any app. Drop in a thought, file or link.')}</p>
      </article>
      <article>
        <div class="shortcut" aria-label="Ctrl V"><kbd class="ctrl">Ctrl</kbd><kbd>V</kbd></div>
        <h2>${l('Сохрани всё разом', 'Paste a whole list')}</h2>
        <p>${l('Вставь сразу несколько ссылок. Polka найдёт повторы и загрузит доступные заголовки и обложки в фоне.', 'Paste several links at once. Polka spots duplicates and fetches available titles and previews in the background.')}</p>
      </article>
      <article>
        <div class="shortcut" aria-label="Alt Shift L"><kbd class="alt">Alt</kbd><kbd>Shift</kbd><kbd>L</kbd></div>
        <h2>${l('Забери из браузера', 'Keep the page')}</h2>
        <p>${l('Сохрани открытую вкладку через расширение для Chrome и Edge. Можно добавить цитату или снимок страницы.', 'Clip the current tab with the Chrome and Edge extension. You can also save a quote or a screenshot.')}</p>
      </article>
    </section>
    <section class="agents wrap" id="agents" aria-labelledby="agents-title">
      <div class="agent-text">
        <div class="flourish">${icon('star', 32)}${icon('star', 15)}</div>
        <h2 id="agents-title">${l('Попроси агента', 'Ask your agent')}</h2>
        <p>${l('Подключи Codex, Claude Code, Cursor или другой клиент через MCP. Команда для подключения уже есть в настройках Polka.', 'Connect Codex, Claude Code, Cursor or another client via MCP. Copy the right command from Polka settings.')}</p>
        <p>${l('Можно оставить только чтение. Материалы, которые запрашивает агент, могут попасть в контекст модели.', 'You can grant read-only access. Materials an agent requests may be shared with its model.')}</p>
        ${link(docs + 'MCP.md', l('Как подключить', 'Connect a client'))}
      </div>
      <div class="prompt-area">
        <div class="prompts" role="group" aria-label="${l('Примеры запросов', 'Example prompts')}">
          ${prompts.map(([key], i) => `<button aria-pressed="${!i}" type="button" aria-controls="prompt-${key}">${key}</button>`).join('\n          ')}
        </div>
        <div class="sample">
          <div class="prompt-text" aria-live="polite">
            ${prompts.map(([key, prompt], i) => `<p id="prompt-${key}" ${i ? 'hidden' : ''}>${prompt}</p>`).join('\n            ')}
          </div>
          <button type="button" class="copy">${icon('copy', 17)}${icon('check', 17)}<span aria-live="polite">${l('Скопировать запрос', 'Copy prompt')}</span></button>
        </div>
      </div>
    </section>
    <section id="downloads" class="downloads wrap" aria-labelledby="download-title">
      <div class="intro">
        <h2 id="download-title">${dl} Polka</h2>
        <p>${l('Выбери сборку для своего устройства. Если библиотека уже есть, сохрани резервную копию перед обновлением.', 'The app interface is in Russian. Choose your platform and back up any existing library before updating.')}</p>
        <div class="sub-links">${link(release, l('Страница релиза', 'Latest release'))} ${link(download + 'SHA256SUMS.txt', 'SHA-256')}</div>
      </div>
      <div class="systems">
        ${targets
          .map(
            ([key, shape, label, sub, links]) => `<div class="platform" id="${key}">
          ${icon(shape, 22)}
          <div><h3>${label}</h3><span>${sub}</span></div>
          <div class="files">${links.map(([kind, path]) => `<a href="${path === source ? source : download + path}" aria-label="${label} · ${kind}">${kind} ${icon('download', 16)}</a>`).join('')}</div>
        </div>`
          )
          .join('\n        ')}
        <p class="notice">${l('У сборок Windows нет подписи издателя. Сборка для Mac не проходила нотариальную проверку Apple. Система может заблокировать запуск.', 'Windows builds are unsigned. The macOS build has no Apple notarization. Your system may block the launch.')} ${link(docs + 'GUIDE.md', l('Установка', 'Install guide'))}</p>
      </div>
    </section>
  </main>
  <footer class="footer wrap">
    ${brand}
    <nav aria-label="${l('Дополнительно', 'Resources')}">
      <a href="${docs}GUIDE.md">${l('Руководство', 'Guide')}</a>
      <a href="${repo}/blob/main/CHANGELOG.md">${l('Что нового', 'Changelog')}</a>
      <a href="${repo}/issues">${l('Сообщить об ошибке', 'Report an issue')}</a>
      <a href="${repo}/blob/main/LICENSE">${l('Лицензия MIT', 'MIT license')}</a>
      ${link(repo, 'GitHub')}
    </nav>
  </footer>
  <dialog aria-label="${l('Экран приложения', 'App screen')}"><button type="button" class="close" aria-label="${l('Закрыть', 'Close')}">${icon('close', 23)}</button><div class="viewer"></div></dialog>
</body>
</html>
`
}
for (const lang of ['ru', 'en']) {
  const name = lang === 'en' ? 'en.html' : 'index.html'
  const output = page(lang)
  if (process.argv.includes('--check'))
    assert.equal(await readFile(join(site, name), 'utf8'), output, 'Run npm run site to update ' + name)
  else await writeFile(join(site, name), output)
  console.log(name, 'Polka', version)
}
