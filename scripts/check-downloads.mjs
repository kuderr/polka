// On a new version, keep the previous Pages deployment until the tag is public.
// Run with --verify to require a matching release and hash anonymous downloads.
import { createHash } from 'node:crypto'
import { readFile, appendFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { assets, checkDownloads } from './check-docs.mjs'

await checkDownloads()
const repo = 'kuderr/polka'
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const verify = process.argv.includes('--verify')
const { GH_TOKEN, GITHUB_OUTPUT } = verify ? {} : process.env
const expected = [...assets, 'THIRD_PARTY.txt']
const response = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
  signal: AbortSignal.timeout(30000),
  headers: {
    Accept: 'application/vnd.github+json',
    ...(GH_TOKEN ? { Authorization: 'Bearer ' + GH_TOKEN } : {}),
  },
})
if (response.status !== 404 && !response.ok) throw Error('Release lookup failed · HTTP ' + response.status)
const latest = response.ok ? await response.json() : null
if (!latest || latest.tag_name !== 'v' + version) {
  if (verify) throw Error(`Expected public release v${version}, found ${latest?.tag_name ?? 'none'}`)
  console.log('Site verified. Waiting for the public release of Polka ' + version)
} else {
  assert(!latest.draft && !latest.prerelease)
  const files = new Set(latest.assets.filter((f) => f.state === 'uploaded' && f.size > 0).map((f) => f.name))
  for (const asset of expected) {
    assert(files.has(asset), 'Missing public release asset · ' + asset)
  }
  console.log('Release assets checked for', version)
  if (verify) await verifyDownloads(latest.assets)
  if (GITHUB_OUTPUT) await appendFile(GITHUB_OUTPUT, 'publish=true\n')
}

async function verifyDownloads(files) {
  const manifest = 'SHA256SUMS.txt'
  const downloads = expected.filter((name) => name !== manifest)
  const hashes = new Map()
  assert.equal(files.length, expected.length, 'Unexpected number of public release assets')
  for (const name of [manifest, ...downloads]) {
    const { size, digest } = files.find((file) => file.name === name)
    if (name === manifest) assert(size <= 16384, 'Oversized checksum manifest')
    const response = await fetch(`https://github.com/${repo}/releases/latest/download/${name}`, {
      signal: AbortSignal.timeout(180000),
    })
    assert(response.ok, `${name} · HTTP ${response.status}`)
    const hash = createHash('sha256')
    let bytes = 0
    let text = ''
    for await (const chunk of response.body) {
      bytes += chunk.length
      assert(bytes <= size, 'Oversized download · ' + name)
      hash.update(chunk)
      if (name === manifest) text += Buffer.from(chunk).toString('latin1')
    }
    assert.equal(bytes, size, 'Incomplete download · ' + name)
    const actual = hash.digest('hex')
    assert.equal('sha256:' + actual, digest, 'GitHub digest mismatch · ' + name)
    if (name === manifest) {
      for (const line of text.trimEnd().split(/\r?\n/)) {
        const entry = /^([a-f0-9]{64})  ([\w.-]+)$/.exec(line)
        assert(entry && !hashes.has(entry[2]), 'Malformed or duplicate checksum entry')
        hashes.set(entry[2], entry[1])
      }
      assert.deepEqual(new Set(hashes.keys()), new Set(downloads), 'Unexpected checksum targets')
    } else {
      assert.equal(actual, hashes.get(name), 'Manifest checksum mismatch · ' + name)
    }
    console.log(`Verified ${name} · ${bytes} bytes · SHA-256 ${actual}`)
  }
}
