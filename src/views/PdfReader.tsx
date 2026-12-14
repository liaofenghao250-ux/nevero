import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { BookRecord } from '../lib/db'
import './Reader.css'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

interface Props {
  book: BookRecord
  onBack: () => void
  onProgress: (page: number) => void
}

export default function PdfReader({ book, onBack, onProgress }: Props) {
  const [pdf, setPdf] = useState<any>(null)
  const [page, setPage] = useState(book.progress ?? 0)
  const [numPages, setNumPages] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const touchStartX = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    let loadingTask: any
    async function load() {
      try {
        const data = await book.blob.arrayBuffer()
        loadingTask = pdfjsLib.getDocument({ data })
        const doc = await loadingTask.promise
        if (cancelled) {
          loadingTask.destroy()
          return
        }
        setPdf(doc)
        setNumPages(doc.numPages)
      } catch (err: any) {
        setError(err?.message ?? 'No se pudo abrir el PDF')
      }
    }
    load()
    return () => {
      cancelled = true
      loadingTask?.destroy()
    }
  }, [book.id])

  useEffect(() => {
    if (!pdf) return
    onProgress(page)
  }, [page])

  useEffect(() => {
    if (!pdf || !canvasRef.current) return
    let cancelled = false
    async function render() {
      try {
        const pdfPage = await pdf.getPage(page + 1)
        if (cancelled || !canvasRef.current) return
        const canvas = canvasRef.current
        const containerWidth = containerRef.current?.clientWidth ?? window.innerWidth
        const base = pdfPage.getViewport({ scale: 1 })
        const scale = Math.max(0.2, (containerWidth - 32) / base.width)
        const viewport = pdfPage.getViewport({ scale })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${viewport.width}px`
        canvas.style.height = `${viewport.height}px`
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        await pdfPage.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        } as any).promise
      } catch (err: any) {
        if (!cancelled) setError(err?.message ?? 'No se pudo renderizar la página')
      }
    }
    render()
    return () => {
      cancelled = true
    }
  }, [pdf, page])

  const go = (next: number) => {
    if (next < 0 || next >= numPages) return
    setPage(next)
  }

  return (
    <div className="reader-screen">
      <header className="reader-top">
        <button className="reader-back" onClick={onBack} aria-label="Volver">←</button>
        <div className="reader-heading">
          <strong>{book.title}</strong>
          <span className="meta">{error ? 'PDF' : `PDF · PÁG. ${page + 1} / ${numPages || '…'}`}</span>
        </div>
      </header>

      <div
        className="pdf-container"
        ref={containerRef}
        onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return
          const dx = e.changedTouches[0].clientX - touchStartX.current
          touchStartX.current = null
          if (Math.abs(dx) < 50) return
          if (dx < 0) go(page + 1)
          else go(page - 1)
        }}
      >
        {error ? (
          <div className="reader-error">{error}</div>
        ) : (
          <canvas ref={canvasRef} className="pdf-canvas" />
        )}
      </div>

      <footer className="reader-bottom">
        <button className="reader-nav" onClick={() => go(page - 1)} disabled={page <= 0 || !pdf}>Anterior</button>
        <span className="meta">{numPages ? `${page + 1} / ${numPages}` : 'CARGANDO'}</span>
        <button className="reader-nav" onClick={() => go(page + 1)} disabled={page >= numPages - 1 || !pdf}>Siguiente</button>
      </footer>
    </div>
  )
}
