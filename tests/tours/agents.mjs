import assert from 'node:assert/strict'
import { clients, connectionFor, setupPrompt } from '../../src/mcp.ts'

export default async function agents({ page, B, hold, click, move, point, wait }) {
  const dialog = page.getByRole('dialog')
  const picker = dialog.locator('.agent-picker')
  const command = dialog.locator('.connection-code')
  const prompt = dialog.locator('.prompt-code')
  const demo = { command: 'C:\\Apps\\Polka\\Polka.exe', windows: true, readOnly: false }

  async function checkPreset(client) {
    await command.waitFor()
    assert.equal(await picker.textContent(), clients[client])
    assert.ok((await command.textContent()) === connectionFor(client, demo).text)
    assert.ok((await prompt.textContent()) === setupPrompt(client, demo))
  }

  // Keep the copy acknowledgement in this tab, without touching either OS clipboard API.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    const adapter = window.__TAURI_INTERNALS__
    const invoke = adapter.invoke
    adapter.invoke = async (name, args, options) => {
      if (name !== 'plugin:clipboard-manager|write_text') return invoke(name, args, options)
      window.tourCopiedPrompt = args.text
    }
  })

  await hold(1)
  await click(B('Настройки', page.locator('.drawer')), 0.6)
  const section = B('Агенты · MCP', dialog)
  await section.waitFor()
  await wait(250)
  await hold(0.6)
  await click(section, 0.5)
  await checkPreset('codex')
  await hold(0.6)
  await click(picker, 0.4)
  const claude = page.getByRole('option', { name: clients.claude, exact: true })
  await claude.waitFor()
  await wait(180)
  await hold(0.7)
  await click(claude, 0.3)
  await page.getByRole('listbox').waitFor({ state: 'hidden' })
  await checkPreset('claude')
  await hold(0.7)
  await click(B('Скопировать промпт', dialog), 0.4)
  assert.ok(await prompt.evaluate((element) => window.tourCopiedPrompt === element.textContent))
  await dialog.locator('.copy-done').waitFor()
  await move(await point(prompt, 0.97, 1.08), 0.3)
  await hold(1.5)
}
