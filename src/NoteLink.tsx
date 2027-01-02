import { tr } from './i18n.ts'
import { Fragment, type ReactNode } from 'react'
import { Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { copy, explain, openLink, referenceMode } from './api'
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
  if (referenceMode) return <span title={url}>{children}</span>
  const open = () => openAddress(url)
  return (
    <ContextActions items={() => [{ name: tr('Открыть'), icon: <ExternalLink />, on: open }, copyLink(url)]}>
      <button type="button" className="inline-link" title={url} onClick={open}>
        {children}
      </button>
    </ContextActions>
  )
}

export type DecorateText = (text: string, href?: string) => ReactNode
export function linkedText(text: string, decorate: DecorateText = (value) => value) {
  if (text.length > 120000) return decorate(text)
  const parts = text.split(/(\[[^\]\n]{1,500}\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"]+)/gi)
  return (
    <>
      {parts.map((part, i) => {
        const block = part.match(/^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/i)
        const url = block ? block[2] : part.replace(/[.,!;:]+$/, '')
        if (!webURL(url)) return <Fragment key={i}>{decorate(part)}</Fragment>
        return (
          <Fragment key={i}>
            <InlineLink url={url}>{decorate(block?.[1] || url, url)}</InlineLink>
            {!block && decorate(part.slice(url.length))}
          </Fragment>
        )
      })}
    </>
  )
}

export function LinkedText({ text }: { text: string }) {
  return linkedText(text)
}
