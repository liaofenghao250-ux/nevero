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
  onZoom: (zoom: number) => void
}

export default function PdfReader({ book, onBack, onProgress, onZoom }: Props) {
  const [pdf, setPdf] = useState<any>(null)
  const [page, setPage] = useState(book.progress ?? 0)
  const [numPages, setNumPages] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(() => {
    const saved = book.pdfZoom
    return saved && saved >= 0.75 && saved <= 3 ? saved : 1.25
  })
  const [containerWidth, setContainerWidth] = useState(() => window.innerWidth)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const touchStartX = useRef<number | null>(null)
  const renderTaskRef = useRef<any>(null)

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
    onZoom(zoom)
  }, [zoom])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const measure = () => {
      const width = element.clientWidth
      setContainerWidth(width > 80 ? width : window.innerWidth)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!pdf || !canvasRef.current) return
    let cancelled = false
    async function render() {
      try {
        const pdfPage = await pdf.getPage(page + 1)
        if (cancelled || !canvasRef.current) return
        const canvas = canvasRef.current
        const width = containerWidth > 80 ? containerWidth : window.innerWidth
        const base = pdfPage.getViewport({ scale: 1 })
        // Fit the page to the screen first, then apply the user's zoom.
        const fitScale = Math.max(0.2, (width - 32) / base.width)
        const viewport = pdfPage.getViewport({ scale: fitScale * zoom })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${viewport.width}px`
        canvas.style.height = `${viewport.height}px`
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        renderTaskRef.current?.cancel()
        setError(null)
        const task = pdfPage.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        } as any)
        renderTaskRef.current = task
        await task.promise
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) {
          setError(err?.message ?? 'No se pudo renderizar la página')
        }
      }
    }
    render()
    return () => {
      cancelled = true
      renderTaskRef.current?.cancel()
    }
  }, [pdf, page, zoom, containerWidth])

  const go = (next: number) => {
    if (next < 0 || next >= numPages) return
    setPage(next)
  }

  const changeZoom = (delta: number) => {
    setZoom((current) => Math.min(3, Math.max(0.75, Math.round((current + delta) * 100) / 100)))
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
          // When zoomed, horizontal drags belong to the scroll container.
          if (zoom > 1.01 || Math.abs(dx) < 50) return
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

      <footer className="reader-bottom pdf-footer">
        <div className="reader-row">
          <button className="reader-nav" onClick={() => go(page - 1)} disabled={page <= 0 || !pdf}>Anterior</button>
          <span className="meta">{numPages ? `${page + 1} / ${numPages}` : 'CARGANDO'}</span>
          <button className="reader-nav" onClick={() => go(page + 1)} disabled={page >= numPages - 1 || !pdf}>Siguiente</button>
        </div>
        <div className="zoom-row">
          <button className="zoom-button" onClick={() => changeZoom(-0.25)} aria-label="Reducir zoom">−</button>
          <span className="meta zoom-label">{Math.round(zoom * 100)}%</span>
          <button className="zoom-button" onClick={() => changeZoom(0.25)} aria-label="Aumentar zoom">+</button>
          <button className="zoom-reset" onClick={() => setZoom(1)} disabled={zoom === 1}>Ajustar</button>
        </div>
      </footer>
    </div>
  )
}
