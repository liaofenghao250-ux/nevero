import { useEffect, useRef, useState } from 'react'
import ePub from 'epubjs'
import type { BookRecord } from '../lib/db'
import { useReaderDark } from '../lib/readerPrefs'
import ReaderSearch from './ReaderSearch'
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
  const [dark, setDark] = useReaderDark()
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<{ cfi: string; excerpt: string; section: number }[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const searchTokenRef = useRef(0)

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
          html: { background: '#F4F1EA' },
          body: {
            background: '#F4F1EA',
            color: '#17191A',
            'font-family': 'Literata, Georgia, serif',
            'line-height': '1.65',
            padding: '20px 18px'
          },
          p: { 'font-family': 'Literata, Georgia, serif' }
        })
        rendition.themes.register('nevero-dark', {
          html: { background: '#15191c' },
          body: {
            background: '#15191c',
            color: '#e3e7ea',
            'font-family': 'Literata, Georgia, serif',
            'line-height': '1.65',
            padding: '20px 18px'
          },
          p: { 'font-family': 'Literata, Georgia, serif' },
          a: { color: '#7cc7d6' }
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

  useEffect(() => {
    const rendition = renditionRef.current
    if (!rendition || !ready) return
    try {
      rendition.themes.select(dark ? 'nevero-dark' : 'nevero')
    } catch {
      // Keep the current theme if the rendition is not ready to restyle.
    }
  }, [dark, ready])

  const searchBook = async () => {
    const q = query.trim()
    const epubBook = bookRef.current
    if (!q || !epubBook) return
    const token = ++searchTokenRef.current
    const out: { cfi: string; excerpt: string; section: number }[] = []
    setSearching(true)
    setSearched(false)
    setResults([])
    try {
      try { await epubBook.ready } catch { /* continue with loaded spine */ }
      const items: any[] = epubBook?.spine?.spineItems || []
      for (const item of items) {
        if (token !== searchTokenRef.current) return
        try {
          await item.load(epubBook.load.bind(epubBook))
          const matches = typeof item.search === 'function' ? item.search(q) : item.find(q)
          for (const match of matches || []) {
            if (!match?.cfi) continue
            out.push({
              cfi: match.cfi,
              excerpt: String(match.excerpt || '').replace(/\s+/g, ' ').trim(),
              section: (typeof item.index === 'number' ? item.index : items.indexOf(item)) + 1
            })
            if (out.length >= 200) break
          }
        } catch {
          // Skip chapters that fail to load or search.
        }
        if (out.length >= 200) break
      }
    } catch {
      // Show whatever was found if the book fails mid-search.
    }
    if (token !== searchTokenRef.current) return
    setResults(out)
    setSearching(false)
    setSearched(true)
  }

  const openResult = async (result: { cfi: string }) => {
    setSearchOpen(false)
    try {
      await renditionRef.current?.display(result.cfi)
    } catch {
      // Ignore a CFI that the rendition cannot display.
    }
  }

  return (
    <div className="reader-screen">
      <header className="reader-top">
        <button className="reader-back" onClick={onBack} aria-label="Volver">←</button>
        <div className="reader-heading">
          <strong>{book.title}</strong>
          <span className="meta">EPUB</span>
        </div>
        <div className="reader-actions">
          <button
            className={`reader-tool${searchOpen ? ' is-active' : ''}`}
            onClick={() => setSearchOpen((value) => !value)}
            aria-label="Buscar dentro del libro"
            aria-expanded={searchOpen}
          >
            <span aria-hidden="true">⌕</span> Buscar
          </button>
          <button
            className={`reader-tool${dark ? ' is-active' : ''}`}
            onClick={() => setDark((value) => !value)}
            aria-pressed={dark}
            aria-label="Modo oscuro del lector"
          >
            <span aria-hidden="true">◐</span> Oscuro
          </button>
        </div>
      </header>

      {searchOpen && (
        <ReaderSearch
          query={query}
          onQuery={setQuery}
          onSubmit={searchBook}
          onClose={() => setSearchOpen(false)}
          searching={searching}
          searched={searched}
          hits={results.map((result, index) => ({
            key: `${result.cfi}-${index}`,
            label: `Sección ${result.section}`,
            snippet: result.excerpt,
            onSelect: () => openResult(result)
          }))}
        />
      )}

      <div className={`epub-container${dark ? ' is-dark' : ''}`} ref={containerRef}>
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
