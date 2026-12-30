import fs from 'node:fs/promises'
import path from 'node:path'
import net from 'node:net'
import { rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
export const dir = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
export const result = path.join(dir, 'tests', 'results')
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export const target = process.env.CARGO_TARGET_DIR || path.join(dir, 'src-tauri/target')
export const exe = (name) => path.join(target, 'release', name + (process.platform === 'win32' ? '.exe' : ''))
const owned = new Set()
process.once('exit', () => {
  if (process.env.POLKA_KEEP_TESTS === '1') return
  for (const folder of owned) {
    if (path.dirname(folder) !== result || !/^run-[A-Za-z0-9]{6}$/.test(path.basename(folder))) continue
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
    } catch {
      console.warn('Временный каталог занят', folder)
    }
  }
})
export async function fresh() {
  await fs.mkdir(result, { recursive: true })
  const folder = await fs.mkdtemp(path.join(result, 'run-'))
  owned.add(folder)
  return folder
}
// Non-privileged ports blocked by Fetch, even on loopback. Windows can
// allocate ephemeral ports starting at 1024. See browser_port in lib.rs.
const blocked = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697,
  10080,
])
export async function freePort() {
  const s = net.createServer()
  await new Promise((resolve, reject) => s.once('error', reject).listen(0, '127.0.0.1', resolve))
  try {
    const port = s.address().port
    // Keep an unsuitable port reserved until a replacement is bound.
    if (blocked.has(port)) return await freePort()
    return port
  } finally {
    await new Promise((resolve) => s.close(resolve))
  }
}
export async function start(root, port = 0) {
  if (!port) port = await freePort()
  const address = '127.0.0.1:' + port,
    base = 'http://' + address
  const proc = spawn(exe('polka-server'), [], {
    cwd: dir,
    windowsHide: true,
    env: { ...process.env, POLKA_DATA: root, POLKA_BIND: address },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  proc.stdout.on('data', (t) => (out += t))
  proc.stderr.on('data', (t) => (out += t))
  proc.on('error', (e) => (out += e.message))
  for (let i = 0; i < 130; i++) {
    if (proc.exitCode !== null) throw Error(out)
    try {
      const r = await fetch(base)
      if (!r.ok) throw Error()
      const key = await fs.readFile(path.join(root, 'access.key'), 'utf8'),
        clip = await fs.readFile(path.join(root, 'capture.key'), 'utf8')
      const rpc = async (op, info = {}) => {
        const r = await fetch(base + '/api/rpc', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ op, ...info }),
        })
        if (!r.ok) throw Error(op + ': ' + (await r.text()))
        return await r.json()
      }
      const link = async () => base + '/#pass=' + (await rpc('openWeb')).pass
      return {
        root,
        proc,
        base,
        key,
        clip,
        rpc,
        port,
        link,
        url: await link(),
        stop: async () => {
          if (proc.exitCode === null && !proc.killed) {
            const done = new Promise((r) => proc.once('exit', r))
            proc.kill()
            await done
          }
        },
      }
    } catch {
      await wait(80)
    }
  }
  proc.kill()
  throw Error('Server did not start ' + out)
}
