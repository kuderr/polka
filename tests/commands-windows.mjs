// PowerShell strips a bare -- before invoking an npm .ps1 wrapper. Check
// the argv received by a stand-in script without installing or running a CLI.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { connectionFor } from '../src/mcp.ts'
import { fresh } from './fixture.mjs'

const dir = await fresh()
const commands = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
]
const expected = []
const prefix = {
  codex: ['mcp', 'add', 'polka'],
  claude: ['mcp', 'add', '--scope', 'user', '--transport', 'stdio', 'polka'],
  gemini: ['mcp', 'add', '--scope', 'user'],
  copilot: ['mcp', 'add'],
  opencode: ['mcp', 'add', 'polka'],
}
for (const client of Object.keys(prefix)) {
  for (const readOnly of [false, true]) {
    const command = readOnly ? "C:\\$User's tools\\Полка\\Polka.exe" : 'C:\\Программы и данные\\Polka.exe'
    const profile = readOnly ? 'D:\\Моя учёба' : undefined
    const recipe = connectionFor(client, { command, windows: true, readOnly, profile })
    assert.equal(recipe.kind, 'command')
    assert.ok(recipe.text.startsWith(client + ' mcp add '))
    commands.push('& "$PSScriptRoot/arguments.ps1" ' + recipe.text.slice(client.length + 1))
    expected.push([
      ...prefix[client],
      ...(profile ? ['--env', 'POLKA_DATA=' + profile] : []),
      ...(['copilot', 'gemini'].includes(client) ? ['polka'] : []),
      ...(client === 'gemini' ? [command, '--'] : ['--', command]),
      '--mcp',
      ...(readOnly ? ['--read-only'] : []),
    ])
  }
}
await fs.writeFile(path.join(dir, 'arguments.ps1'), 'ConvertTo-Json -Compress -InputObject $args\n')
const script = path.join(dir, 'check.ps1')
await fs.writeFile(script, '\ufeff' + commands.join('\r\n') + '\r\n')
for (const shell of process.platform === 'win32' ? ['powershell.exe', 'pwsh'] : ['pwsh']) {
  const output = execFileSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-File', script], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 30000,
  })
  const argv = output
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
  assert.deepEqual(argv, expected)
  console.log(shell, 'PASS · 5 CLI wrappers, both modes, argument separators, profile and special paths')
}
