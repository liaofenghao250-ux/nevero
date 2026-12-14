import { useEffect, useRef, useState } from 'react'
import ePub from 'epubjs'
import type { BookRecord } from '../lib/db'
import './Reader.css'

interface Props {
  book: BookRecord
  onBack: () => void
  onProgress: (cfi: string) => void
}

export default function EpubReader({ book, onBack, onProgress }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const renditionRef = useRef<any>(null)
  const bookRef = useRef<any>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const buffer = await book.blob.arrayBuffer()
        if (cancelled || !containerRef.current) return
        const epubBook = ePub(buffer)
        bookRef.current = epubBook
        const rendition = epubBook.renderTo(containerRef.current, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: 'none'
        })
        renditionRef.current = rendition
        rendition.themes.register('nevero', {
          body: {
            background: '#F4F1EA',
            color: '#17191A',
            'font-family': 'Literata, Georgia, serif',
            'line-height': '1.65',
            padding: '20px 18px'
          },
          p: { 'font-family': 'Literata, Georgia, serif' }
        })
        rendition.themes.select('nevero')
        rendition.on('relocated', (location: any) => {
          const cfi = location?.start?.cfi
          if (typeof cfi === 'string' && cfi.length > 0) onProgress(cfi)
        })
        await rendition.display(book.epubCfi || undefined)
        if (!cancelled) setReady(true)
      } catch (err: any) {
        if (!cancelled) setError(err?.message ?? 'No se pudo abrir el EPUB')
      }
    }
    load()
    return () => {
      cancelled = true
      try { renditionRef.current?.destroy() } catch { /* noop */ }
      try { bookRef.current?.destroy() } catch { /* noop */ }
      renditionRef.current = null
      bookRef.current = null
    }
  }, [book.id])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') renditionRef.current?.prev()
      if (event.key === 'ArrowRight') renditionRef.current?.next()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  return (
    <div className="reader-screen">
      <header className="reader-top">
        <button className="reader-back" onClick={onBack} aria-label="Volver">←</button>
        <div className="reader-heading">
          <strong>{book.title}</strong>
          <span className="meta">EPUB</span>
        </div>
      </header>

      <div className="epub-container" ref={containerRef}>
        {error && <div className="reader-error">{error}</div>}
      </div>

      <footer className="reader-bottom">
        <button className="reader-nav" onClick={() => renditionRef.current?.prev()} disabled={!ready}>Anterior</button>
        <span className="meta">{ready ? 'EPUB' : 'CARGANDO'}</span>
        <button className="reader-nav" onClick={() => renditionRef.current?.next()} disabled={!ready}>Siguiente</button>
      </footer>
    </div>
  )
}
