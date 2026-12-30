// On a new version, keep the previous Pages deployment until the tag is public.
import { readFile, appendFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { locales, pagePath } from './site-languages.mjs'
const repo = 'kuderr/polka'
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const { GH_TOKEN, GITHUB_OUTPUT } = process.env
const response = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
  headers: {
    Accept: 'application/vnd.github+json',
    ...(GH_TOKEN ? { Authorization: 'Bearer ' + GH_TOKEN } : {}),
  },
})
if (response.status !== 404 && !response.ok) throw Error('Release lookup failed · HTTP ' + response.status)
const latest = response.ok ? await response.json() : null
if (!latest || latest.tag_name !== 'v' + version) {
  console.log('Site verified. Waiting for the public release of Polka ' + version)
} else {
  assert(!latest.draft && !latest.prerelease)
  const files = new Set(latest.assets.filter((f) => f.state === 'uploaded' && f.size > 0).map((f) => f.name))
  for (const page of [...locales.map((lang) => 'site/' + pagePath(lang)), 'README.md', 'README.en.md']) {
    const source = await readFile(page, 'utf8')
    const links = [...source.matchAll(/\/releases\/latest\/download\/([\w.-]+)/g)]
    if (page.startsWith('site/')) assert.equal(new Set(links.map(([, name]) => name)).size, 8, page)
    for (const [, name] of links) assert(files.has(name), page + ' points to a missing asset · ' + name)
  }
  assert(files.has('Polka-Source.zip'))
  console.log('Release assets checked for', version)
  if (GITHUB_OUTPUT) await appendFile(GITHUB_OUTPUT, 'publish=true\n')
}
