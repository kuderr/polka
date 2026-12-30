import { tr } from './i18n.ts'
import { Fragment, type ReactNode } from 'react'
import { Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { copy, explain, openLink } from './api'
import { containsSecret, webURL } from './model'
import { copyOrSelect } from './ManualCopy'
import { ContextActions } from './ContextActions'
import type { Action } from './ui'

export function openAddress(url: string) {
  void openLink(url).catch((e) => toast.error(explain(e)))
}

export function copyLink(url: string): Action {
  return {
    name: tr('Скопировать ссылку'),
    icon: <Copy />,
    on: async () => {
      try {
        // Keep private links out of the manual clipboard fallback.
        if (containsSecret(url)) await copy(url)
        else if (!(await copyOrSelect(url))) return
        toast.success(tr('Ссылка скопирована'))
      } catch (e) {
        toast.error(explain(e))
      }
    },
  }
}

export function InlineLink({ url, children }: { url: string; children: ReactNode }) {
  const open = () => openAddress(url)
  return (
    <ContextActions items={() => [{ name: tr('Открыть'), icon: <ExternalLink />, on: open }, copyLink(url)]}>
      <button type="button" className="inline-link" title={url} onClick={open}>
        {children}
      </button>
    </ContextActions>
  )
}

export function LinkedText({ text }: { text: string }) {
  if (text.length > 120000) return text
  const parts = text.split(/(\[[^\]\n]{1,500}\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"]+)/gi)
  return (
    <>
      {parts.map((part, i) => {
        const block = part.match(/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/i)
        const url = block ? block[2] : part.replace(/[.,!;:]+$/, '')
        if (!webURL(url)) return part
        return (
          <Fragment key={i}>
            <InlineLink url={url}>{block?.[1] || url}</InlineLink>
            {!block && part.slice(url.length)}
          </Fragment>
        )
      })}
    </>
  )
}
