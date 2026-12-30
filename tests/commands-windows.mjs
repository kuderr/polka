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
if (process.platform === 'win32') {
  // VS Code uses a .cmd shim. Check the actual Windows argument boundaries
  // with the same percent-star forwarding, without editing the user's settings.
  await fs.writeFile(path.join(dir, 'arguments.cmd'), '@echo off\r\n@node "%~dp0arguments.cjs" %*\r\n')
  await fs.writeFile(path.join(dir, 'arguments.cjs'), 'console.log(JSON.stringify(process.argv.slice(2)))\n')
  for (const [command, profile] of [
    ['polka-server'],
    ['C:\\Program Files\\Polka\\Polka.exe'],
    ["C:\\Users\\O'Connor\\Моя Полка\\Polka.exe", 'D:\\Моя учёба'],
    ['C:\\Users\\$Display\\Polka.exe', 'E:\\Apps\\Мои данные\\'],
  ]) {
    const recipe = connectionFor('vscode', { command, profile, windows: true, readOnly: false })
    assert.equal(recipe.kind, 'command')
    assert.ok(recipe.text.startsWith('code --add-mcp '))
    commands.push('& "$PSScriptRoot/arguments.cmd" ' + recipe.text.slice(5))
    expected.push([
      '--add-mcp',
      {
        name: 'polka',
        type: 'stdio',
        command,
        args: ['--mcp'],
        ...(profile ? { env: { POLKA_DATA: profile } } : {}),
      },
    ])
  }
}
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
    .map((args) => (args[0] === '--add-mcp' && args.length === 2 ? [args[0], JSON.parse(args[1])] : args))
  assert.deepEqual(argv, expected)
  console.log(shell, 'PASS · CLI wrappers, both modes, argument separators, profile and special paths')
}
