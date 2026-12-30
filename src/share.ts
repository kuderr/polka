import { tr } from './i18n.ts'
import { toast } from 'sonner'
import { copyOrSelect } from './ManualCopy'
import { markdown } from './markdown'
import type { Item, Step } from './model'

export async function copyMarkdown(items: readonly Item[], steps?: readonly Step[]) {
  const text = markdown(items, steps)
  if (!text) {
    toast(tr('Нет материалов для копирования'))
    return
  }
  if (await copyOrSelect(text)) toast.success(tr('Скопировано в Markdown'))
}
