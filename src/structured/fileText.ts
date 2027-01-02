export const maxText = 4 * 1024 * 1024

export function structuredFormat(filename: string) {
  switch (filename.split('.').pop()?.toLowerCase()) {
    case 'md':
    case 'markdown':
      return 'markdown'
    case 'csv':
      return 'csv'
    case 'tsv':
      return 'tsv'
    case 'json':
      return 'json'
    case 'jsonl':
    case 'ndjson':
      return 'jsonl'
  }
}

export type Format = NonNullable<ReturnType<typeof structuredFormat>>

export function textFormat(filename: string) {
  const format = structuredFormat(filename)
  if (format) return format
  const ext = filename.split('.').pop()?.toLowerCase() || ''
  if (['txt', 'log', 'cpp', 'h', 'rs', 'ts', 'srt', 'vtt'].includes(ext)) return 'text'
}

// Some spreadsheets export UTF-16 text with a byte order mark. Don't guess
// a legacy code page and silently turn names or numeric fields into junk.
export async function decodeText(data: Blob, prefix = false) {
  if (data.size > maxText) return
  const bytes = new Uint8Array(await data.arrayBuffer())
  const bom = bytes[0] * 256 + bytes[1]
  const encoding = bom === 0xfffe ? 'utf-16le' : bom === 0xfeff ? 'utf-16be' : 'utf-8'
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: prefix })
    if (!text.includes('\0')) return text
  } catch {
    // The reader can still save the unmodified attachment.
  }
}
