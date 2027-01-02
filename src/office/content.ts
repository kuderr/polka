type Line = {
  text: string
  size: number
  bold: boolean
  italic: boolean
  serif: boolean
  color: string | null
  align: 'left' | 'center' | 'right'
}
type Shape = {
  bounds: [number, number, number, number]
  inset: number[]
  angle: number
  fill: string | null
  image: number | null
  oval: boolean
  anchor: 'start' | 'center' | 'end'
  lines: Line[]
}
export type Slide = { background: string | null; image: number | null; shapes: Shape[] }
export type Deck = { kind: 'slides'; width: number; height: number; slides: Slide[]; images: string[] }

export function contrast(hex: string) {
  const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16)
  return channel(1) * 0.299 + channel(3) * 0.587 + channel(5) * 0.114 < 137 ? '#fff' : '#171717'
}

type Block =
  | { kind: 'text'; text: string; level: number }
  | { kind: 'image'; image: number; alt: string }
  | { kind: 'table'; rows: string[][] }
export type Document = { kind: 'document'; blocks: Block[] }
export type Workbook = { kind: 'workbook'; sheets: { name: string; rows: string[][] }[] }
export type Content = (Deck | Document | Workbook) & { images: string[] }

// A photo can appear many times on a slide, in its thumbnail and in a
// document. Give the DOM one short, shared URL for each decoded raster.
export function raster(data: string) {
  const prefix = /^data:(image\/(?:png|jpeg));base64,/.exec(data)
  if (!prefix) throw Error()
  const binary = atob(data.slice(prefix[0].length))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: prefix[1] }))
}
