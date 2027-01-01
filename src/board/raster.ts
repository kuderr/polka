// Read the dimensions before giving an imported original to the browser's
// decoder. Animated images and unknown or incomplete headers keep their preview.
export function rasterSize(bytes: Uint8Array, extension: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4))
  const length = bytes.length
  if (extension === 'png' && length >= 33) {
    if (
      view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 ||
      tag(12) !== 'IHDR'
    )
      return
    for (let i = 33; i + 8 <= length; i += 12 + view.getUint32(i)) {
      if (tag(i + 4) === 'acTL') return
      if (tag(i + 4) === 'IDAT') return { w: view.getUint32(16), h: view.getUint32(20) }
    }
  }
  if (extension === 'jpeg' && length >= 4 && view.getUint16(0) === 0xffd8) {
    let i = 2
    while (i + 4 <= length && bytes[i++] === 0xff) {
      while (i < length && bytes[i] === 0xff) i++
      const marker = bytes[i++]
      if (marker === 0xda || marker === 0xd9 || i + 2 > length) return
      const size = view.getUint16(i)
      if (size < 2 || i + size > length) return
      if (marker >= 0xc0 && marker <= 0xc2 && size >= 8)
        return { w: view.getUint16(i + 5), h: view.getUint16(i + 3) }
      i += size
    }
  }
  if (extension === 'webp' && length >= 30 && tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    if (tag(12) === 'VP8X' && !(bytes[20] & 2)) {
      const size = (i: number) => 1 + view.getUint16(i, true) + (bytes[i + 2] << 16)
      return { w: size(24), h: size(27) }
    }
    if (tag(12) === 'VP8 ' && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42)
      return { w: view.getUint16(26, true) & 0x3fff, h: view.getUint16(28, true) & 0x3fff }
    if (tag(12) === 'VP8L' && bytes[20] === 47) {
      const bits = view.getUint32(21, true)
      return { w: 1 + (bits & 0x3fff), h: 1 + ((bits >>> 14) & 0x3fff) }
    }
  }
  if (extension === 'bmp' && length >= 54 && view.getUint16(0) === 0x424d && view.getUint32(14, true) >= 40)
    return { w: view.getInt32(18, true), h: Math.abs(view.getInt32(22, true)) }
}

// Polka's PNG thumbnails start with IHDR, IDAT. For JPEG they start with
// JFIF, SOF0. Let the browser handle other layouts (e.g. EXIF orientation).
export async function thumbnailSize(blob: Blob) {
  const length = 41 // through the first PNG data chunk's type
  if (blob.size <= length) return
  const header = new Uint8Array(await blob.slice(0, length).arrayBuffer())
  const view = new DataView(header.buffer)
  let size
  if (header[0] === 137) size = rasterSize(header, 'png')
  else if (
    view.getUint32(2) === 0xffe00010 &&
    String.fromCharCode(...header.subarray(6, 10)) === 'JFIF' &&
    view.getUint16(20) === 0xffc0
  )
    size = rasterSize(header, 'jpeg')
  if (size && size.w > 0 && size.w <= 780 && size.h > 0 && size.h <= 620) return size
}

// The server shrinks covers to 780 × 620. Smaller thumbnails already have
// the source dimensions, so opening the original cannot improve sharpness.
export function needsDetail(w: number, h: number, preview: { naturalWidth: number; naturalHeight: number }) {
  const { naturalWidth: pw, naturalHeight: ph } = preview
  return (pw >= 780 || ph >= 620) && Math.min(w / pw, h / ph) > 1.15
}
