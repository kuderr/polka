// On a new version, keep the previous Pages deployment until the tag is public.
import { readFile, appendFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { assets, checkDownloads } from './check-docs.mjs'

await checkDownloads()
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
  for (const asset of [...assets, 'THIRD_PARTY.txt']) {
    assert(files.has(asset), 'Missing public release asset · ' + asset)
  }
  console.log('Release assets checked for', version)
  if (GITHUB_OUTPUT) await appendFile(GITHUB_OUTPUT, 'publish=true\n')
}
