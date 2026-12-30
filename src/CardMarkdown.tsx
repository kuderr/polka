import { Fragment, useState, useEffect, type ReactNode } from 'react'
import type { Token, Tokens } from 'marked'
import { InlineLink, LinkedText } from './NoteLink'
import { webURL } from './model'

function content(tokens: Token[], depth = 0): ReactNode {
  if (depth > 20) return tokens.map((t) => t.raw).join('')
  const render = (pieces: Token[] = []) => content(pieces, depth + 1)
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
        return t.tokens ? render(t.tokens) : t.text
      case 'escape':
        return t.text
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
            <code>{t.text}</code>
          </pre>
        )
      case 'codespan':
        return <code>{t.text}</code>
      case 'link':
      case 'image': {
        const href = t.href
        return webURL(href) ? <InlineLink url={href}>{t.text || href}</InlineLink> : t.raw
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
        return t.raw
    }
  }
  return tokens.map((t, i) => <Fragment key={i}>{block(t)}</Fragment>)
}

export function CardMarkdown({ text }: { text: string }) {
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
  const ready = text === parsed?.text
  return (
    <div className={ready && parsed.tokens ? 'detail-text note-markdown' : 'detail-text'}>
      {ready && parsed.tokens ? (
        content(parsed.tokens)
      ) : needsWorker && !ready ? (
        text
      ) : (
        <LinkedText text={text} />
      )}
    </div>
  )
}
