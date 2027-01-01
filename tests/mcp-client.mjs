import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { exe, dir } from './fixture.mjs'

const clientInfo = { name: 'polka-integration', version: '1' }
const children = []
export const roles = [
  'library_overview search_materials read_material batch_read_materials read_study_list read_board render_board validate_board auto_layout_board list_board_versions list_tags',
  'add_materials create_folder create_study_list append_to_list create_board create_tag',
  'patch_board update_board update_material move_materials update_folder move_folder update_study_list reorder_study_list set_study_progress update_tag set_material_tags',
  'delete_board restore_board_version delete_materials delete_folder delete_study_list delete_tag merge_tags restore_items',
].map((v) => v.split(' '))

export async function inspectTools(send, level) {
  const { tools } = await send('tools/list')
  assert.deepEqual(tools.map((t) => t.name).sort(), roles.slice(0, level).flat().sort())
  for (const tool of tools) {
    assert.ok(tool.inputSchema && tool.description)
    assert.equal(tool.annotations.readOnlyHint, roles[0].includes(tool.name))
  }
  return tools
}

export async function connectToMcp(db, { current = false, readonly = false, access } = {}) {
  const root = db.root
  const child = spawn(
    process.env.POLKA_MCP_EXE || exe('polka-server'),
    ['--mcp', ...(access ? ['--access', access] : []), ...(readonly ? ['--read-only'] : [])],
    {
      env: { ...process.env, POLKA_DATA: root },
      cwd: dir,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    }
  )
  const lines = createInterface({ input: child.stdout })
  let seq = 0,
    log = ''
  child.stderr.on('data', (d) => (log += d))
  children.push(child)
  const pending = new Map()
  lines.on('line', (line) => {
    const msg = JSON.parse(line)
    if (msg.id != null) pending.get(msg.id)?.(msg)
  })
  function send(method, params = {}, notification = false) {
    const id = ++seq
    if (current)
      params = {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': clientInfo,
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      }
    const data = { jsonrpc: '2.0', ...(!notification && { id }), method, params }
    if (notification) {
      child.stdin.write(JSON.stringify(data) + '\n')
      return
    }
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(Error(method + ' timeout ' + (child.exitCode ?? 'running') + ' ' + log.slice(0, 250))),
        20000
      )
      pending.set(id, (m) => {
        clearTimeout(timeout)
        pending.delete(id)
        if (m.error) reject(Error(method + ' ' + JSON.stringify(m.error)))
        else resolve(m.result)
      })
      child.stdin.write(JSON.stringify(data) + '\n')
    })
  }
  if (!current) {
    const init = await send('initialize', { protocolVersion: '2025-11-25', clientInfo, capabilities: {} })
    assert.equal(init.serverInfo.name, 'polka')
    assert.ok(init.capabilities.tools)
    assert.ok(init.capabilities.prompts)
    assert.match(init.instructions, /left to right/)
    send('notifications/initialized', {}, true)
  } else {
    const status = await send('server/discover')
    assert.ok(JSON.stringify(status).includes('polka'))
  }
  const call = async (name, args = {}, expectError = false) => {
    const response = await send('tools/call', { name, arguments: args })
    assert.equal(
      !!response.isError,
      expectError,
      name + ': ' + JSON.stringify(response.content).slice(0, 350)
    )
    assert.ok(!JSON.stringify(response).includes(db.key) && !JSON.stringify(response).includes(db.clip))
    return response.structuredContent || JSON.parse(response.content[0].text)
  }
  return { call, send }
}
export async function closeMcpClients() {
  for (const child of children) {
    if (child.exitCode !== null) continue
    const timeout = setTimeout(() => child.kill(), 1600)
    const done = new Promise((resolve) => child.once('exit', resolve))
    child.stdin.end()
    await done
    clearTimeout(timeout)
  }
}
