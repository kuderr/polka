// Reject renamed playlists before giving a blob to the media element.
async function container(blob: Blob, type: string) {
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  const head = String.fromCharCode(...bytes)
  switch (type) {
    case 'audio/wav':
      return head.startsWith('RIFF') && head.endsWith('WAVE')
    case 'audio/mp4':
      return head.slice(4, 8) === 'ftyp'
    case 'audio/ogg':
      return head.startsWith('OggS')
    case 'audio/flac':
      return head.startsWith('fLaC')
    case 'audio/mpeg':
    case 'audio/aac':
      return head.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 224) === 224)
    default:
      return false
  }
}

// Compressed size alone doesn't bound decoded samples. Check duration before
// decoding and release the detached metadata reader on cancellation.
async function duration(file: Blob, signal: AbortSignal) {
  const audio = document.createElement('audio')
  audio.muted = true
  audio.preload = 'metadata'
  const url = URL.createObjectURL(file)
  try {
    return await new Promise<number>((resolve) => {
      function finish(event: Event) {
        audio.removeEventListener('error', finish)
        audio.removeEventListener('loadedmetadata', finish)
        signal.removeEventListener('abort', finish)
        resolve(event.type === 'loadedmetadata' ? audio.duration : 0)
      }
      signal.addEventListener('abort', finish, { once: true })
      audio.addEventListener('error', finish)
      audio.addEventListener('loadedmetadata', finish)
      audio.src = url
    })
  } finally {
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  }
}

export async function audioPoster(file: Blob, type: string, signal: AbortSignal) {
  if (!(await container(file, type))) return null
  signal.throwIfAborted()
  const seconds = await duration(file.slice(0, file.size, type), signal)
  if (!(seconds > 0 && seconds <= 90)) return null
  const data = await file.arrayBuffer()
  signal.throwIfAborted()
  const buffer = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(data)
  signal.throwIfAborted()
  if (buffer.duration > 90 || buffer.numberOfChannels > 8) return null

  // Keep the strongest absolute sample across channels in each interval.
  const peaks = new Float32Array(144)
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let i = 0; i < samples.length; i++) {
      const bin = Math.floor((i * peaks.length) / samples.length)
      peaks[bin] = Math.max(peaks[bin], Math.abs(samples[i]))
    }
  }
  const peak = Math.max(...peaks)
  if (!peak || !Number.isFinite(peak)) return null
  const canvas = document.createElement('canvas')
  canvas.width = 1152
  canvas.height = 600
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#142d2b'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#46635c'
  ctx.fillRect(36, 299, 1080, 2)
  ctx.strokeStyle = '#98e2c5'
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  peaks.forEach((value, i) => {
    const x = 40 + i * 7.5
    const h = (value / peak) * 206
    if (!h) return
    ctx.moveTo(x, 300 - h)
    ctx.lineTo(x, 300 + h)
  })
  ctx.stroke()
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
}
