import { useEffect, useRef, useState } from 'react'
import ePub from 'epubjs'
import type { BookRecord } from '../lib/db'
import {
  EPUB_FONT_MAX,
  EPUB_FONT_MIN,
  EPUB_FONT_STEP,
  useEpubPrefs,
  type EpubTheme
} from '../lib/readerPrefs'
import { normalizeSearch, searchSectionText } from '../lib/text'
import Icon from './Icon'
import OutlineSheet from './OutlineSheet'
import ReaderSearch from './ReaderSearch'
import './Reader.css'

interface Props {
  book: BookRecord
  onBack: () => void
  onProgress: (cfi: string, info: { percent: number }) => void
}

interface TocItem {
  id: string
  label: string
  href: string
  level: number
}

const EPUB_THEMES: Record<EpubTheme, { bg: string; ink: string; link: string }> = {
  paper: { bg: '#F4F1EA', ink: '#17191A', link: '#2A6F7A' },
  sepia: { bg: '#EFE3CB', ink: '#2B2419', link: '#7A4E1D' },
  dark: { bg: '#15191C', ink: '#E3E7EA', link: '#7CC7D6' }
}

const THEME_LABELS: Record<EpubTheme, string> = {
  paper: 'Papel',
  sepia: 'Sepia',
  dark: 'Oscuro'
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function flattenToc(items: any[], level = 0, out: TocItem[] = []): TocItem[] {
  for (const item of items) {
    const href = typeof item?.href === 'string' ? item.href : ''
    const label = typeof item?.label === 'string' ? item.label.trim() : ''
    if (href && label) out.push({ id: `${out.length}-${href}`, label, href, level })
    if (Array.isArray(item?.subitems)) flattenToc(item.subitems, level + 1, out)
  }
  return out
}

function registerThemes(rendition: any) {
  for (const name of Object.keys(EPUB_THEMES) as EpubTheme[]) {
    const colors = EPUB_THEMES[name]
    rendition.themes.register(`nevero-${name}`, {
      html: { background: colors.bg },
      body: {
        background: colors.bg,
        color: colors.ink,
        'font-family': 'Literata, Georgia, serif',
        'line-height': '1.65',
        padding: '20px 18px'
      },
      p: { 'font-family': 'Literata, Georgia, serif' },
      a: { color: colors.link }
    })
  }
}

export default function EpubReader({ book, onBack, onProgress }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const renditionRef = useRef<any>(null)
  const bookRef = useRef<any>(null)
  const searchTokenRef = useRef(0)
  const searchHighlightRef = useRef<string | null>(null)
  const tocEntriesRef = useRef<TocItem[]>([])
  const tocLoadedRef = useRef(false)
  const pendingJumpRef = useRef<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [ready, setReady] = useState(false)
  const { theme, setTheme, fontSize, setFontSize } = useEpubPrefs()
  const [percent, setPercent] = useState(0)
  const [chapterLabel, setChapterLabel] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<{ cfi: string; excerpt: string; section: number }[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [searchStatus, setSearchStatus] = useState<string | null>(null)
  const [searchCapped, setSearchCapped] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [tocEntries, setTocEntries] = useState<TocItem[]>([])
  const [tocLoading, setTocLoading] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    let currentHref = ''
    const initialTheme = theme
    const initialFont = fontSize
    renditionRef.current = null
    bookRef.current = null
    pendingJumpRef.current = null
    searchHighlightRef.current = null
    tocEntriesRef.current = []
    tocLoadedRef.current = false
    setReady(false)
    setError(null)
    setPercent(0)
    setChapterLabel('')
    setSearchOpen(false)
    setOutlineOpen(false)
    setSettingsOpen(false)
    setResults([])
    setSearched(false)
    setSearching(false)
    setSearchStatus(null)
    setTocEntries([])
    async function load() {
      try {
        const buffer = await book.blob.arrayBuffer()
        if (cancelled || !containerRef.current) return
        const epubBook = ePub(buffer)
        bookRef.current = epubBook
        await withTimeout(Promise.resolve(epubBook.ready), 8000, 'El EPUB tardó demasiado en abrirse')
        if (cancelled || !containerRef.current) return
        const rendition = epubBook.renderTo(containerRef.current, {
          width: '100%',
          height: '100%',
          flow: 'paginated',
          spread: 'none'
        })
        renditionRef.current = rendition
        registerThemes(rendition)
        rendition.themes.select(`nevero-${initialTheme}`)
        const spineItems: any[] = epubBook?.spine?.spineItems || []
        const spineLength = Math.max(1, spineItems.length)
        const hrefLabels = new Map<string, string>()
        rendition.on('relocated', (location: any) => {
          const cfi = location?.start?.cfi
          const index = typeof location?.start?.index === 'number' ? location.start.index : 0
          const displayed = location?.start?.displayed
          const within = displayed && displayed.total ? ((displayed.page || 1) - 1) / displayed.total : 0
          const pct = Math.max(0, Math.min(1, (index + within) / spineLength))
          setPercent(pct)
          const href = String(location?.start?.href || '').split('#')[0]
          currentHref = href
          setChapterLabel(hrefLabels.get(href) || '')
          if (typeof cfi === 'string' && cfi.length > 0) onProgress(cfi, { percent: pct })
        })
        rendition.hooks.content.register((contents: any) => {
          const doc = contents?.document
          if (!doc) return
          doc.addEventListener('click', (event: MouseEvent) => {
            const target = event.target as HTMLElement | null
            const link = target?.closest?.('a')
            if (link) {
              const href = link.getAttribute('href') || ''
              if (/^(https?:)?\/\//i.test(href)) event.preventDefault()
              return
            }
            const win = doc.defaultView
            const frameEl = win?.frameElement as HTMLElement | null
            const frameRect = frameEl?.getBoundingClientRect()
            const visibleWidth = win?.parent?.innerWidth || window.innerWidth
            // The iframe is as wide as all columns combined; map the click to the visible viewport.
            const screenX = event.clientX + (frameRect?.left ?? 0)
            if (visibleWidth <= 0) return
            if (screenX < visibleWidth * 0.25) rendition.prev()
            else if (screenX > visibleWidth * 0.75) rendition.next()
          })
        })
        const loadToc = async () => {
          try {
            const nav = await Promise.resolve(epubBook.loaded.navigation)
            const entries = flattenToc(nav?.toc || [])
            tocEntriesRef.current = entries
            for (const entry of entries) {
              const href = entry.href.split('#')[0]
              if (href && !hrefLabels.has(href)) hrefLabels.set(href, entry.label)
            }
            if (!cancelled) {
              setTocEntries(entries)
              if (currentHref) setChapterLabel(hrefLabels.get(currentHref) || '')
            }
          } catch {
            tocEntriesRef.current = []
            if (!cancelled) setTocEntries([])
          } finally {
            tocLoadedRef.current = true
          }
        }
        loadToc()
        let displayed = false
        if (book.epubCfi) {
          try {
            await withTimeout(Promise.resolve(rendition.display(book.epubCfi)), 10000, 'display')
            displayed = true
          } catch (err: any) {
            if (err?.message === 'display') {
              // A timed-out display may still be running; never start a second one on top.
              throw new Error('El EPUB tardó demasiado en abrirse')
            }
            displayed = false
          }
        }
        if (!displayed) {
          await withTimeout(Promise.resolve(rendition.display()), 10000, 'display')
        }
        if (cancelled) return
        rendition.themes.fontSize(`${initialFont}%`)
        setReady(true)
      } catch (err: any) {
        if (cancelled) return
        const message =
          err?.message === 'El EPUB tardó demasiado en abrirse'
            ? err.message
            : 'No se pudo abrir el EPUB: archivo dañado, incompleto o con DRM.'
        setError(message)
      }
    }
    load()
    return () => {
      cancelled = true
      searchTokenRef.current++
      try { renditionRef.current?.destroy() } catch { /* noop */ }
      try { bookRef.current?.destroy() } catch { /* noop */ }
      renditionRef.current = null
      bookRef.current = null
    }
  }, [book.id, reloadKey])

  useEffect(() => {
    const rendition = renditionRef.current
    if (!rendition || !ready) return
    try {
      rendition.themes.select(`nevero-${theme}`)
    } catch {
      // Keep the current theme if the rendition is not ready to restyle.
    }
  }, [theme, ready])

  useEffect(() => {
    const rendition = renditionRef.current
    if (!rendition || !ready) return
    try {
      rendition.themes.fontSize(`${fontSize}%`)
    } catch {
      // Ignore font-size failures on unusual EPUBs.
    }
  }, [fontSize, ready])

  useEffect(() => {
    if (!ready) return
    const frame = requestAnimationFrame(() => {
      try { renditionRef.current?.resize() } catch { /* noop */ }
      const jump = pendingJumpRef.current
      if (jump) {
        pendingJumpRef.current = null
        renditionRef.current?.display(jump).catch(() => {})
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [searchOpen, settingsOpen, outlineOpen, ready])

  useEffect(() => {
    if (!ready) return
    let timer: number | undefined
    const onResize = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        try { renditionRef.current?.resize() } catch { /* noop */ }
      }, 150)
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('orientationchange', onResize)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [ready])

  useEffect(() => {
    if (!settingsOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settingsOpen])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (outlineOpen || settingsOpen || searchOpen) return
      if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault()
        renditionRef.current?.prev()
      } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault()
        renditionRef.current?.next()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [outlineOpen, settingsOpen, searchOpen])

  const cancelSearch = () => {
    searchTokenRef.current++
    setSearching(false)
    setSearchStatus(null)
    setSearched(false)
  }

  const closeSearch = () => {
    if (searching) cancelSearch()
    setSearchOpen(false)
  }

  const searchBook = async () => {
    const raw = query.trim()
    const epubBook = bookRef.current
    if (!raw || !epubBook) return
    const needle = normalizeSearch(raw)
    if (!needle) return
    const token = ++searchTokenRef.current
    const out: { cfi: string; excerpt: string; section: number }[] = []
    setSearching(true)
    setSearched(false)
    setSearchCapped(false)
    setSearchStatus('Preparando búsqueda…')
    setResults([])
    try {
      try {
        await Promise.resolve(epubBook.ready)
      } catch {
        // Continue with the loaded spine.
      }
      const items: any[] = epubBook?.spine?.spineItems || []
      for (let index = 0; index < items.length; index++) {
        if (token !== searchTokenRef.current) return
        const item = items[index]
        setSearchStatus(`Buscando sección ${index + 1} / ${items.length}…`)
        try {
          await item.load(epubBook.load.bind(epubBook))
          if (token !== searchTokenRef.current) return
          const matches = searchSectionText(item, needle)
          for (const match of matches) {
            out.push({ cfi: match.cfi, excerpt: match.excerpt, section: index + 1 })
            if (out.length >= 200) break
          }
        } catch {
          // Skip chapters that fail to load or search.
        } finally {
          try { item.unload() } catch { /* noop */ }
        }
        if (out.length >= 200) {
          setSearchCapped(true)
          break
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    } catch {
      // Show whatever was found if the book fails mid-search.
    }
    if (token !== searchTokenRef.current) return
    setResults(out)
    setSearching(false)
    setSearchStatus(null)
    setSearched(true)
  }

  const openResult = (result: { cfi: string }) => {
    // epub.js moves to a point CFI more reliably than to a range CFI.
    const pointCfi = result.cfi.replace(/^(epubcfi\([^,]+),([^,]+),[^)]+\)$/, '$1$2)')
    const rendition = renditionRef.current
    if (rendition) {
      try {
        if (searchHighlightRef.current) {
          rendition.annotations.remove(searchHighlightRef.current, 'highlight')
          searchHighlightRef.current = null
        }
        rendition.annotations.highlight(
          result.cfi,
          {},
          undefined,
          'nevero-search-hit',
          { fill: '#d9a05b', 'fill-opacity': '0.35' }
        )
        searchHighlightRef.current = result.cfi
      } catch {
        // Highlighting is best-effort; jumping still works.
      }
    }
    if (searchOpen) {
      // Let the layout resize for the closed search panel before moving.
      pendingJumpRef.current = pointCfi
      setSearchOpen(false)
    } else {
      rendition?.display(pointCfi).catch(() => {})
    }
  }

  const openOutline = async () => {
    if (searching) cancelSearch()
    setSearchOpen(false)
    setOutlineOpen(true)
    if (tocLoadedRef.current) return
    const epubBook = bookRef.current
    if (!epubBook) return
    setTocLoading(true)
    try {
      const nav = await Promise.resolve(epubBook.loaded.navigation)
      const entries = flattenToc(nav?.toc || [])
      tocEntriesRef.current = entries
      setTocEntries(entries)
    } catch {
      tocEntriesRef.current = []
      setTocEntries([])
    } finally {
      tocLoadedRef.current = true
      setTocLoading(false)
    }
  }

  const selectOutline = async (id: string) => {
    const entry = tocEntriesRef.current.find((item) => item.id === id)
    if (!entry) return
    setOutlineOpen(false)
    try {
      await renditionRef.current?.display(entry.href)
    } catch {
      // Unresolvable chapter href: stay on the current page.
    }
  }

  const colors = EPUB_THEMES[theme]

  return (
    <div className="reader-screen">
      <header className="reader-top">
        <button className="reader-back" onClick={onBack} aria-label="Volver">
          <Icon name="back" size={22} />
        </button>
        <div className="reader-heading">
          <strong>{book.title}</strong>
          <span className="meta">
            {error ? 'EPUB' : `EPUB${ready ? ` · ${Math.round(percent * 100)} %` : ''}`}
          </span>
        </div>
        <div className="reader-actions">
          <button
            className={`reader-tool icon${outlineOpen ? ' is-active' : ''}`}
            onClick={openOutline}
            aria-label="Índice del libro"
            aria-expanded={outlineOpen}
            title="Índice"
          >
            <Icon name="list" />
          </button>
          <button
            className={`reader-tool icon${searchOpen ? ' is-active' : ''}`}
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            aria-label="Buscar dentro del libro"
            aria-expanded={searchOpen}
            title="Buscar"
          >
            <Icon name="search" />
          </button>
          <button
            className={`reader-tool icon reader-tool-text${settingsOpen ? ' is-active' : ''}`}
            onClick={() => setSettingsOpen(true)}
            aria-label="Ajustes de lectura: tema y tamaño de texto"
            aria-expanded={settingsOpen}
            title="Tema y letra"
          >
            Aa
          </button>
        </div>
      </header>

      {searchOpen && (
        <ReaderSearch
          query={query}
          onQuery={setQuery}
          onSubmit={searchBook}
          onClose={closeSearch}
          searching={searching}
          searched={searched}
          status={searchStatus}
          onCancel={cancelSearch}
          capped={searchCapped}
          hits={results.map((result, index) => ({
            key: `${result.cfi}-${index}`,
            label: `Sección ${result.section}`,
            snippet: result.excerpt,
            onSelect: () => openResult(result)
          }))}
        />
      )}

      {error ? (
        <div className="reader-error" role="alert">
          <p>{error}</p>
          <div className="reader-error-actions">
            <button className="ghost" onClick={onBack}>Volver</button>
            <button className="primary" onClick={() => setReloadKey((key) => key + 1)}>Reintentar</button>
          </div>
        </div>
      ) : (
        <div className="epub-wrap">
          <div className="epub-container" ref={containerRef} style={{ background: colors.bg }} />
          {!ready && (
            <div className="reader-status epub-status" style={{ background: colors.bg, color: colors.ink }}>
              Cargando EPUB…
            </div>
          )}
        </div>
      )}

      <footer className="reader-bottom">
        <button className="reader-nav" onClick={() => renditionRef.current?.prev()} disabled={!ready}>Anterior</button>
        <span className="meta reader-chapter" title={chapterLabel || undefined}>
          {error ? 'ERROR' : ready ? chapterLabel || `${Math.round(percent * 100)} %` : 'CARGANDO'}
        </span>
        <button className="reader-nav" onClick={() => renditionRef.current?.next()} disabled={!ready}>Siguiente</button>
      </footer>

      {outlineOpen && (
        <OutlineSheet
          entries={tocEntries}
          loading={tocLoading}
          onSelect={selectOutline}
          onClose={() => setOutlineOpen(false)}
        />
      )}

      {settingsOpen && (
        <div className="sheet-backdrop" onClick={() => setSettingsOpen(false)}>
          <div
            className="sheet reader-settings-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="epub-settings-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-head">
              <h2 id="epub-settings-title" className="sheet-title">Lectura</h2>
              <button
                className="sheet-close"
                onClick={() => setSettingsOpen(false)}
                aria-label="Cerrar ajustes de lectura"
              >
                <Icon name="close" />
              </button>
            </div>
            <p className="section-label settings-inline-label">TEMA</p>
            <div className="segmented" role="group" aria-label="Tema de lectura">
              {(Object.keys(THEME_LABELS) as EpubTheme[]).map((name) => (
                <button
                  key={name}
                  className={theme === name ? 'is-active' : ''}
                  onClick={() => setTheme(name)}
                  aria-pressed={theme === name}
                >
                  {THEME_LABELS[name]}
                </button>
              ))}
            </div>
            <p className="section-label settings-inline-label">TAMAÑO DE TEXTO</p>
            <div className="font-stepper">
              <button
                className="zoom-button"
                onClick={() => setFontSize((size) => Math.max(EPUB_FONT_MIN, size - EPUB_FONT_STEP))}
                disabled={fontSize <= EPUB_FONT_MIN}
                aria-label="Reducir tamaño de texto"
              >
                −
              </button>
              <span className="meta zoom-label">{fontSize}%</span>
              <button
                className="zoom-button"
                onClick={() => setFontSize((size) => Math.min(EPUB_FONT_MAX, size + EPUB_FONT_STEP))}
                disabled={fontSize >= EPUB_FONT_MAX}
                aria-label="Aumentar tamaño de texto"
              >
                +
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
