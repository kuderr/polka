import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FileWarning } from 'lucide-react'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { tr } from './i18n'

// PDF.js shares page proxies between a thumbnail and its full-size page.
// Render only mounted pages. Leave scripting, forms and navigation disabled.
export function PdfPage({
  doc,
  number,
  width,
  measure,
  busy,
}: {
  doc: PDFDocumentProxy
  number: number
  width?: number
  measure?: (page: number, ratio: number) => void
  busy?: (working: boolean) => void
}) {
  const screen = useRef<HTMLCanvasElement>(null)
  const [status, set] = useState<'pending' | 'done' | 'error'>('pending')
  // Use the viewport to keep the current frame during zoom changes. Only
  // redraw when a resize crosses a resolution step.
  const pixels = width
    ? Math.min(2560, 512 * Math.ceil((width * Math.max(2, window.devicePixelRatio)) / 512))
    : 224
  useLayoutEffect(() => busy?.(status === 'pending'), [busy, status])
  useEffect(() => {
    const canvas = screen.current!
    let cancelled = false
    let render: RenderTask | undefined
    let page: PDFPageProxy | undefined
    async function paint() {
      try {
        page = await doc.getPage(number)
        if (cancelled) return
        const natural = page.getViewport({ scale: 1 })
        measure?.(number, natural.height / natural.width)
        const scale = Math.min(
          pixels / natural.width,
          (measure ? 3072 : 304) / natural.height,
          Math.sqrt(3_000_000 / (natural.width * natural.height))
        )
        const viewport = page.getViewport({ scale })
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        render = page.render({ canvas, viewport, annotationMode: 0 })
        await render.promise
        if (!cancelled) set('done')
      } catch {
        // A bad page in the overscan window must not close a readable document.
        if (!cancelled) set('error')
      }
    }
    set('pending')
    // Skip thumbnails that are only visible during a long fling.
    const timer = window.setTimeout(paint, measure ? 0 : 55)
    return () => {
      cancelled = true
      clearTimeout(timer)
      render?.cancel()
      page?.cleanup()
      canvas.width = canvas.height = 0
    }
  }, [doc, number, pixels, measure])
  return (
    <>
      <canvas
        ref={screen}
        hidden={status === 'error'}
        data-current={busy ? '' : undefined}
        aria-label={measure ? tr('Страница {page}', { page: number }) : undefined}
        aria-hidden={!measure}
        aria-busy={status === 'pending'}
      />
      {status === 'error' && (
        <span className="pdf-error">
          <FileWarning />
          {measure && tr('Не удалось показать страницу. Можно сохранить исходный файл.')}
        </span>
      )}
    </>
  )
}
