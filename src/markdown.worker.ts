import { marked } from 'marked'

// Parse untrusted notes off the UI thread. Tokens are rendered as ordinary
// React elements. Raw HTML, embeds and arbitrary link protocols are never run.
self.onmessage = ({ data }: MessageEvent<string>) => {
  try {
    const tokens = marked.lexer(data, { gfm: true, breaks: true })
    let budget = 6000
    marked.walkTokens(tokens, (token) => {
      if (--budget < 0 || (token.type === 'table' && token.rows.length * token.header.length > 1500)) {
        throw new RangeError()
      }
    })
    self.postMessage(tokens)
  } catch {
    self.postMessage(null)
  }
}
