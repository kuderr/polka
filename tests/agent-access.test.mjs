import test from 'node:test'
import assert from 'node:assert/strict'
import { accessLevels, clients, connectionFor, setupPrompt } from '../src/mcp.ts'

test('MCP setup supports all access levels without credentials or network endpoints', () => {
  for (const id of Object.keys(clients)) {
    for (const access of accessLevels) {
      for (const windows of [true, false]) {
        const options = {
          command: windows ? 'C:\\Apps\\Polka Library\\polka.exe' : '/Applications/Polka Library/polka',
          profile: windows ? 'D:\\Библиотека' : '/tmp/Библиотека',
          windows,
          readOnly: false,
          access,
          key: 'TEST_PRIVATE',
          token: 'TEST_TOKEN',
          base: 'https://example.invalid',
        }
        const config = connectionFor(id, options)
        const prompt = setupPrompt(id, options)
        assert.ok(prompt.includes(config.text))
        assert.ok(prompt.includes('--access') && prompt.includes(access))
        assert.ok(!/TEST_PRIVATE|TEST_TOKEN|example\.invalid/.test(prompt))
        if (config.kind === 'json') {
          const server = JSON.parse(config.text).mcpServers.polka
          assert.deepEqual(server.args, ['--mcp', '--access', access])
          assert.deepEqual(server.env, { POLKA_DATA: options.profile })
        } else if (id === 'vscode') {
          const command = JSON.parse(config.text.slice(16, -1).replaceAll('\\"', '"'))
          assert.deepEqual(command.args, ['--mcp', '--access', access])
        } else {
          assert.ok(config.text.endsWith('--mcp --access ' + access))
        }
        const restricted = connectionFor(id, { ...options, readOnly: true })
        assert.ok(restricted.text.includes('--read-only'))
        assert.ok(!restricted.text.includes('--access'))
      }
    }
  }
})

test('Unrecognized access flags never reach shell commands or client configuration', () => {
  const options = { command: 'polka-server', windows: false, readOnly: false, access: 'full --extra' }
  for (const id of Object.keys(clients)) assert.throws(() => connectionFor(id, options), /Invalid MCP access/)
})
