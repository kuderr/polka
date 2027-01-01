import { useState, useEffect } from 'react'
import { copy } from './api'
import { Textarea } from '@/components/ui/textarea'
import { Modal } from './ui'
import { tr } from './i18n.ts'

// Only explicitly requested exports use this fallback. Never put a connection
// key in this dialog, and discard the temporary text as soon as it closes.
const eventName = 'polka-copy-manually'
export async function copyOrSelect(text: string, active: () => boolean = () => true) {
  if (!active()) return false
  try {
    await copy(text)
    // An accepted clipboard write cannot be recalled; only its UI is gated.
    return active()
  } catch {
    if (active()) window.dispatchEvent(new CustomEvent(eventName, { detail: text }))
    return false
  }
}

export function ManualCopy() {
  const [text, set] = useState('')
  useEffect(() => {
    const show = (event: Event) => set((event as CustomEvent<string>).detail)
    window.addEventListener(eventName, show)
    return () => window.removeEventListener(eventName, show)
  }, [])
  if (!text) return null
  return (
    <Modal
      title={tr('Скопируй выделенный текст')}
      description={tr('Браузер или система не разрешили запись в буфер. Скопируй текст вручную.')}
      close={() => set('')}
    >
      <Textarea
        aria-label={tr('Скопируй выделенный текст')}
        readOnly
        autoFocus
        dir="auto"
        className="font-mono min-h-32 max-h-[50dvh] text-sm"
        onFocus={(e) => e.currentTarget.select()}
        value={text}
      />
    </Modal>
  )
}
