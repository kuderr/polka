import { Fragment, useState, useEffect, useMemo, type ReactNode } from 'react'
import type { Token, Tokens } from 'marked'
import { InlineLink, linkedText, type DecorateText } from './NoteLink'
import { webURL } from './model'

function content(tokens: Token[], decorate: DecorateText, depth = 0): ReactNode {
  if (depth > 20) return decorate(tokens.map((t) => t.raw).join(''))
  const render = (pieces: Token[] = []) => content(pieces, decorate, depth + 1)
  const cell = (c: Tokens.TableCell) => render(c.tokens)
  function block(t: Token): ReactNode {
    switch (t.type) {
      case 'space':
        return null
      case 'br':
        return <br />
      case 'paragraph':
        return depth === 0 && tokens.length === 1 ? render(t.tokens) : <p>{render(t.tokens)}</p>
      case 'text':
        return t.tokens ? render(t.tokens) : decorate(t.text)
      case 'escape':
        return decorate(t.text)
      case 'heading': {
        const Tag = (['h3', 'h4', 'h5', 'h6'] as const)[Math.min(3, t.depth - 1)]
        return <Tag>{render(t.tokens)}</Tag>
      }
      case 'strong':
        return <strong>{render(t.tokens)}</strong>
      case 'em':
        return <em>{render(t.tokens)}</em>
      case 'del':
        return <del>{render(t.tokens)}</del>
      case 'hr':
        return <hr />
      case 'blockquote':
        return <blockquote>{render(t.tokens)}</blockquote>
      case 'code':
        return (
          <pre>
            <code>{decorate(t.text)}</code>
          </pre>
        )
      case 'codespan':
        return <code>{decorate(t.text)}</code>
      case 'link':
      case 'image': {
        const href = t.href
        return webURL(href) ? (
          <InlineLink url={href}>{decorate(t.text || href, href)}</InlineLink>
        ) : (
          decorate(t.raw)
        )
      }
      case 'list': {
        const items = (t.items as Tokens.ListItem[]).map((child, i) => (
          <li key={i}>{render(child.tokens)}</li>
        ))
        return t.ordered ? <ol start={Number(t.start)}>{items}</ol> : <ul>{items}</ul>
      }
      case 'checkbox':
        return t.checked ? '☑ ' : '☐ '
      case 'table': {
        const table = t as Tokens.Table
        return (
          <div className="note-table">
            <table>
              <thead>
                <tr>
                  {table.header.map((c, i) => (
                    <th key={i}>{cell(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((c, j) => (
                      <td key={j}>{cell(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
      default:
        return decorate(t.raw)
    }
  }
  return tokens.map((t, i) => <Fragment key={i}>{block(t)}</Fragment>)
}

export function useCardMarkup(text: string) {
  const [parsed, set] = useState<{ text: string; tokens: Token[] | null } | null>(null)
  const needsWorker = !!text && text.length <= 120000 && /[`*_[~<\n]|^ {0,3}(?:[#>+-]|\d+\.)/.test(text)
  useEffect(() => {
    // Leave large plain text immediate. While parsing, do not mount clickable
    // links that could disappear with keyboard focus or an open context menu.
    if (!needsWorker) return
    let worker: Worker
    try {
      worker = new Worker(new URL('./markdown.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      set({ text, tokens: null })
      return
    }
    const timer = setTimeout(() => finish(null), 1400)
    const stop = () => {
      worker.onmessage = worker.onerror = null
      clearTimeout(timer)
      worker.terminate()
    }
    function finish(tokens: Token[] | null) {
      set({ text, tokens })
      stop()
    }
    worker.onmessage = (e: MessageEvent<Token[] | null>) => finish(e.data)
    worker.onerror = () => finish(null)
    worker.postMessage(text)
    return stop
  }, [text, needsWorker])
  const ready = !needsWorker || text === parsed?.text
  const tokens = text === parsed?.text && parsed.tokens
  return useMemo(
    () => ({
      ready,
      render: (decorate: DecorateText = (value) => value) => (
        <div className={tokens ? 'detail-text note-markdown' : 'detail-text'}>
          {tokens ? content(tokens, decorate) : ready ? linkedText(text, decorate) : text}
        </div>
      ),
    }),
    [text, ready, tokens]
  )
}

export function CardMarkdown({ text }: { text: string }) {
  return useCardMarkup(text).render()
}
