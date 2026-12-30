import test from 'node:test'
import assert from 'node:assert/strict'
import { clients, clientName, connectionFor } from '../src/mcp.ts'

const command = 'E:\\Полка на диске\\Polka.exe'
const opts = { command, windows: true, readOnly: false }
test('Installed-client argument separators, transport and scope', () => {
  for (const [client, expected] of [
    ['codex', "codex mcp add polka '--' \"" + command + '" --mcp'],
    ['claude', "claude mcp add --scope user --transport stdio polka '--' \"" + command + '" --mcp'],
    ['gemini', 'gemini mcp add --scope user polka "' + command + "\" '--' --mcp"],
    ['copilot', "copilot mcp add polka '--' \"" + command + '" --mcp'],
    ['opencode', "opencode mcp add polka '--' \"" + command + '" --mcp'],
  ])
    assert.equal(connectionFor(client, opts).text, expected)
  const code = connectionFor('vscode', opts).text
  assert.ok(code.startsWith("code --add-mcp '"))
  assert.deepEqual(JSON.parse(code.slice(16, -1).replaceAll('\\"', '"')), {
    name: 'polka',
    type: 'stdio',
    command,
    args: ['--mcp'],
  })
  assert.equal(clientName('unknown'), 'codex')
  assert.equal(clientName('constructor'), 'codex')
  for (const id of Object.keys(clients)) assert.equal(clientName(id), id)
})
test('Each client can limit access and can target a custom local profile without a key', () => {
  const profile = 'D:\\Учёба и работа'
  for (const id of Object.keys(clients)) {
    for (const readOnly of [false, true]) {
      const v = connectionFor(id, {
        ...opts,
        profile,
        readOnly,
        key: 'TEST_SECRET',
        base: 'http://invalid.local',
      })
      assert.equal(v.text.includes('--read-only'), readOnly)
      assert.ok(v.text.includes('--mcp'))
      assert.ok(v.text.includes('POLKA_DATA'))
      if (id === 'vscode') {
        const config = JSON.parse(v.text.slice(16, -1).replaceAll('\\"', '"'))
        assert.equal(config.env.POLKA_DATA, profile)
      } else assert.ok(v.text.includes('Учёба и работа'))
      assert.ok(!/TEST_SECRET|invalid\.local/.test(v.text))
      if (v.kind === 'json') {
        assert.deepEqual(JSON.parse(v.text), {
          mcpServers: {
            polka: {
              command,
              args: readOnly ? ['--mcp', '--read-only'] : ['--mcp'],
              env: { POLKA_DATA: profile },
            },
          },
        })
      }
    }
    assert.ok(!connectionFor(id, opts).text.includes('POLKA_DATA'))
  }
})
test('POSIX quoting, PowerShell paths, configuration fallback for special characters', () => {
  assert.equal(
    connectionFor('codex', { command: "/opt/John's Tools/$desk/Polka", windows: false, readOnly: true }).text,
    "codex mcp add polka -- '/opt/John'\\''s Tools/$desk/Polka' --mcp --read-only"
  )
  assert.ok(
    connectionFor('claude', { ...opts, command: 'D:\\$New\\Polka.exe' }).text.includes(
      "'D:\\$New\\Polka.exe'"
    )
  )
  for (const id of Object.keys(clients)) {
    for (const s of ['E:\\One&Two\\polka.exe', 'E:\\100%\\polka.exe', 'x\nextra']) {
      const info = connectionFor(id, { ...opts, command: s })
      assert.notEqual(info.kind, 'command')
      if (info.kind === 'json') JSON.parse(info.text)
    }
  }
})
