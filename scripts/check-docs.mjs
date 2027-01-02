// Check repository and website links offline, including file name case on Windows.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { posix as path } from 'node:path'
import { copy, locales, pagePath, picturePath } from './site-languages.mjs'

const website = 'https://kuderr.github.io/polka/'
const download = 'https://github.com/kuderr/polka/releases/latest/download/'
const readme = (lang) => (lang === 'en' ? 'README.md' : 'README.' + lang + '.md')
const text = (file) => readFile(file, 'utf8')

export const assets = [
  'Polka.exe',
  'Polka-Setup.exe',
  'Polka-macOS-universal.dmg',
  'Polka-linux-amd64.deb',
  'Polka-Extension.zip',
  'Polka-Server.zip',
  'Polka-Source.zip',
  'SHA256SUMS.txt',
]

// A version bump must not hide a typo while Pages waits for the release.
export async function checkDownloads() {
  const pages = [
    'site/index.html',
    ...locales.map((lang) => 'site/' + pagePath(lang)),
    ...locales.map(readme),
  ]
  for (const page of pages) {
    const source = await text(page)
    const files = source
      .split(download)
      .slice(1)
      .map((link) => link.match(/^[\w.-]+/)?.[0])
    assert.deepEqual(new Set(files), new Set(assets), page + ' · download targets')
  }
}

const cache = new Map()
async function exists(file) {
  const dir = path.dirname(file)
  if (!cache.has(dir)) {
    if (dir !== '.') await exists(dir)
    cache.set(dir, new Set(await readdir(dir)))
  }
  assert(cache.get(dir).has(path.basename(file)), 'Missing or miscapitalized path · ' + file)
}

function slug(title) {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replaceAll(' ', '-')
}

async function checkLink(from, link) {
  const site = link.startsWith(website)
  if (!site && /^(?:https?:|mailto:)/.test(link)) return
  const [name, id] = decodeURIComponent(site ? link.slice(website.length) : link).split('#')
  const file = site ? 'site/' + (name || 'index.html') : name ? path.join(path.dirname(from), name) : from
  assert(!file.startsWith('..') && !path.isAbsolute(file), from + ' · outside repository · ' + link)
  await exists(file)
  if (!id) return
  const target = await text(file)
  const headings = [...target.matchAll(/^#{1,6}\s+(.+)$/gm)].map(([, title]) => slug(title))
  assert(target.includes('id="' + id + '"') || headings.includes(id), from + ' · missing anchor · ' + link)
}

// Check the container and codec markers without adding an FFmpeg dependency to the docs job.
// Decoding and playback are covered by the browser tests.
async function checkTour(file) {
  await exists(file)
  const data = await readFile(file)
  if (file.endsWith('.mp4')) {
    assert(
      data.toString('latin1', 4, 8) === 'ftyp' && data.includes('avcC'),
      file + ' · expected MP4 with H.264'
    )
  } else {
    assert(
      data.subarray(0, 4).toString('hex') === '1a45dfa3' && data.includes('webm') && data.includes('V_VP9'),
      file + ' · expected WebM with VP9'
    )
  }
}

async function checkDocs() {
  const files = (await readdir('.')).filter((file) => file.endsWith('.md'))
  for (const dir of ['docs', '.agents/skills', '.github/ISSUE_TEMPLATE']) {
    const entries = await readdir(dir, { recursive: true })
    for (const entry of entries)
      if (entry.endsWith('.md')) files.push(dir + '/' + entry.replaceAll('\\', '/'))
  }
  const tours = new Set()
  let count = 0
  for (const file of files) {
    const markdown = await text(file)
    const lang = locales.find((code) => readme(code) === file)
    if (lang || file === 'docs/MCP.md') {
      // Installer URLs occur in copyable shell commands, outside normal Markdown links.
      const blocks = [...markdown.matchAll(/^```(sh|powershell)\r?\n([^]*?)^```/gm)]
      for (const [shell, script] of [
        ['sh', 'install.sh'],
        ['powershell', 'install.ps1'],
      ]) {
        const url = website + script
        assert(
          blocks.some(([, type, code]) => type === shell && code.split(/\s+/).includes(url)),
          file + ' · missing installer command for ' + url
        )
        await checkLink(file, url)
      }
    }
    const source = markdown.replace(/^```[^]*?^```/gm, '')
    const links = [...source.matchAll(/(?:\]\(|(?:href|src|srcset)=")([^)"\s]+)/g)].map(([, link]) => link)
    for (const link of links) await checkLink(file, link)
    count += links.length
    if (!lang) continue
    assert(source.includes('<b>' + copy[lang].name + '</b>'), file + ' · active language')
    for (const other of locales)
      if (other !== lang) assert(links.includes(readme(other)), file + ' · ' + other)
    const locale = lang.toLowerCase()
    for (const page of ['features', 'server']) {
      const url = website + page + '-' + pagePath(lang)
      assert(links.includes(url), file + ' · localized ' + page)
      assert(source.includes('<b>' + copy[lang].pages[page] + '</b>'), file + ' · ' + page + ' label')
    }
    const { subjects, examples } = (await import('./features/' + locale + '.mjs')).default
    assert.equal(Object.keys(subjects).length, 9, file + ' · feature demos')
    assert.deepEqual(Object.keys(examples).sort(), [
      'browser',
      'passage',
      'preview',
      'quick',
      'reader',
      'reference',
      'selection',
    ])
    for (const id of [...Object.keys(subjects), ...Object.keys(examples)]) {
      for (const format of ['mp4', 'webm']) {
        const name = id + '-' + locale + '.' + format
        await checkTour('site/tours/' + name)
        tours.add(name)
      }
    }
    assert(!source.includes('board-light.png'), file + ' · obsolete board image')
    for (const image of ['board', 'cards', 'study', 'preferences']) {
      assert(links.includes('site/' + picturePath(lang, image)), file + ' · localized ' + image)
    }
    for (const id of ['sync', 'connect', 'speed', 'clipper']) {
      assert(links.includes(website + pagePath(lang) + '#' + id), file + ' · ' + id)
    }
  }
  for (const name of await readdir('site/tours')) {
    assert(tours.has(name), 'Unexpected demo file · site/tours/' + name)
  }
  console.log(
    'Docs passed ·',
    files.length,
    'files ·',
    count,
    'references ·',
    locales.length,
    'languages ·',
    tours.size,
    'videos'
  )
}

if (import.meta.main) {
  await checkDownloads()
  await checkDocs()
}
