import fs from 'node:fs/promises'
await fs.mkdir('src/components/ui', { recursive: true })
for (const name of [
  'button',
  'input',
  'dialog',
  'dropdown-menu',
  'tooltip',
  'textarea',
  'switch',
  'popover',
  'checkbox',
  'command',
  'separator',
]) {
  const res = await fetch('https://ui.shadcn.com/r/styles/new-york-v4/' + name + '.json')
  if (!res.ok) throw Error('Missing component ' + name)
  const item = await res.json()
  const code = item.files[0].content
    .replaceAll('from "cn"', 'from "@/lib/utils"')
    .replaceAll('@/registry/new-york-v4/ui/', '@/components/ui/')
    .replaceAll('>Close<', '>Закрыть<')
  await fs.writeFile('src/components/ui/' + name + '.tsx', code)
}
const res = await fetch('https://raw.githubusercontent.com/shadcn-ui/ui/main/LICENSE.md')
if (res.ok) await fs.writeFile('shadcn.LICENSE', await res.text())
