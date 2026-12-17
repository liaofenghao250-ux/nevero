import { useCallback, useEffect, useRef, useState } from 'react'
import LibraryView from './views/LibraryView'
import SearchView from './views/SearchView'
import SettingsView from './views/SettingsView'
import PdfReader from './views/PdfReader'
import EpubReader from './views/EpubReader'
import {
  deleteBook,
  listBooks,
  putBook,
  updateBook,
  type BookRecord
} from './lib/db'
import { formatFromFileName, titleFromFileName } from './lib/format'
import { inspectBookFile } from './lib/bookImport'
import './App.css'

type Tab = 'library' | 'search' | 'settings'

interface Notice {
  text: string
  tone: 'ok' | 'warn' | 'error'
}

export default function App() {
  const [tab, setTab] = useState<Tab>('library')
  const [books, setBooks] = useState<BookRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [readerBook, setReaderBook] = useState<BookRecord | null>(null)
  const [installPrompt, setInstallPrompt] = useState<any>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [importing, setImporting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const importingRef = useRef(false)

  const refresh = useCallback(async () => {
    try {
      setBooks(await listBooks())
    } catch {
      setNotice({ text: 'No se pudo leer la biblioteca de este dispositivo.', tone: 'error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    const request = navigator.storage?.persist?.()
    request?.catch(() => {})
  }, [refresh])

  useEffect(() => {
    if (!notice || importing) return
    const timer = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(timer)
  }, [notice, importing])

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  // Hardware/browser back closes the reader instead of leaving the app.
  useEffect(() => {
    const onPop = () => {
      if (readerBook) {
        setReaderBook(null)
        refresh()
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [readerBook, refresh])

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || importingRef.current) return
    importingRef.current = true
    setImporting(true)
    const list = Array.from(files)
    let added = 0
    let duplicates = 0
    let failed = 0
    const errors: string[] = []
    try {
      try {
        await navigator.storage?.persist?.()
      } catch {
        // Persistence is best-effort.
      }
      const existing = await listBooks()
      const hashes = new Set(existing.map((book) => book.sha256).filter(Boolean) as string[])
      const keys = new Set<string>()
      for (const book of existing) {
        keys.add(`${book.fileName ?? ''}|${book.size}`)
        keys.add(`${book.title}|${book.size}`)
      }
      for (let index = 0; index < list.length; index++) {
        const file = list[index]
        setNotice({ text: `Importando ${index + 1} de ${list.length}: ${file.name}`, tone: 'ok' })
        const lower = file.name.toLowerCase()
        if (!lower.endsWith('.pdf') && !lower.endsWith('.epub')) {
          failed++
          errors.push(`${file.name}: formato no admitido`)
          continue
        }
        const format = formatFromFileName(file.name)
        const fallbackTitle = titleFromFileName(file.name)
        try {
          const info = await inspectBookFile(file, format, fallbackTitle)
          const keyByName = `${file.name}|${file.size}`
          const keyByTitle = `${fallbackTitle}|${file.size}`
          if ((info.sha256 && hashes.has(info.sha256)) || keys.has(keyByName) || keys.has(keyByTitle)) {
            duplicates++
            continue
          }
          const now = Date.now()
          const record: BookRecord = {
            id: crypto.randomUUID(),
            title: info.title || fallbackTitle,
            format,
            size: file.size,
            blob: file,
            fileName: file.name,
            progress: 0,
            favorite: false,
            toRead: false,
            haveRead: false,
            createdAt: now,
            updatedAt: now
          }
          if (info.author) record.author = info.author
          if (info.cover) record.cover = info.cover
          if (info.sha256) record.sha256 = info.sha256
          await putBook(record)
          added++
          if (info.sha256) hashes.add(info.sha256)
          keys.add(keyByName)
          keys.add(keyByTitle)
        } catch (err: any) {
          failed++
          const message =
            err?.name === 'QuotaExceededError'
              ? 'sin espacio en el dispositivo'
              : err?.message ?? 'no se pudo leer'
          errors.push(`${file.name}: ${message}`)
        }
      }
      await refresh()
      const parts: string[] = []
      if (added) parts.push(`${added} añadido${added === 1 ? '' : 's'}`)
      if (duplicates) parts.push(`${duplicates} duplicado${duplicates === 1 ? '' : 's'}`)
      if (failed) parts.push(`${failed} con error`)
      const summary = parts.length ? parts.join(' · ') : 'No se importó ningún archivo'
      const detail = errors.length
        ? ` — ${errors.slice(0, 2).join(' · ')}${errors.length > 2 ? ` · +${errors.length - 2} más` : ''}`
        : ''
      setNotice({
        text: summary + detail,
        tone: failed ? (added ? 'warn' : 'error') : duplicates && !added ? 'warn' : 'ok'
      })
    } catch (err: any) {
      setNotice({ text: `No se pudo importar: ${err?.message ?? 'error inesperado'}`, tone: 'error' })
    } finally {
      importingRef.current = false
      setImporting(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const update = useCallback(
    async (id: string, patch: Partial<BookRecord>, options?: { touch?: boolean }) => {
      setBooks((current) => current.map((book) => (book.id === id ? { ...book, ...patch } : book)))
      try {
        await updateBook(id, patch, options?.touch ?? true)
      } catch {
        setNotice({ text: 'No se pudo guardar el cambio en el dispositivo.', tone: 'error' })
        await refresh()
      }
    },
    [refresh]
  )

  const remove = useCallback(async (id: string) => {
    try {
      await deleteBook(id)
      setBooks((current) => current.filter((book) => book.id !== id))
    } catch {
      setNotice({ text: 'No se pudo quitar el libro de la biblioteca.', tone: 'error' })
    }
  }, [])

  const openImport = () => {
    if (!importingRef.current) inputRef.current?.click()
  }

  const openBook = useCallback((book: BookRecord) => {
    if (history.state?.nevero !== 'reader') {
      history.pushState({ nevero: 'reader' }, '')
    }
    setReaderBook(book)
  }, [])

  const closeReader = useCallback(() => {
    if (history.state?.nevero === 'reader') {
      history.back()
    } else {
      setReaderBook(null)
      refresh()
    }
  }, [refresh])

  const install = async () => {
    if (!installPrompt) return
    installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }

  if (readerBook) {
    return (
      <>
        {readerBook.format === 'pdf' ? (
          <PdfReader
            book={readerBook}
            onBack={closeReader}
            onProgress={(page, info) =>
              update(
                readerBook.id,
                {
                  progress: page,
                  totalPages: info.totalPages,
                  percent: info.totalPages ? (page + 1) / info.totalPages : 0,
                  lastReadAt: Date.now()
                },
                { touch: false }
              )
            }
            onZoom={(zoom) => update(readerBook.id, { pdfZoomV3: zoom }, { touch: false })}
          />
        ) : (
          <EpubReader
            book={readerBook}
            onBack={closeReader}
            onProgress={(cfi, info) =>
              update(
                readerBook.id,
                { epubCfi: cfi, percent: info.percent, lastReadAt: Date.now() },
                { touch: false }
              )
            }
          />
        )}
      </>
    )
  }

  return (
    <div className="app">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.epub,application/pdf,application/epub+zip"
        multiple
        hidden
        onChange={(event) => handleFiles(event.target.files)}
      />

      <main className="app-content">
        {tab === 'library' && (
          <LibraryView
            books={books}
            loading={loading}
            importing={importing}
            onOpen={openBook}
            onImport={openImport}
            onUpdate={update}
            onDelete={remove}
          />
        )}
        {tab === 'search' && (
          <SearchView books={books} onOpen={openBook} onImport={openImport} />
        )}
        {tab === 'settings' && (
          <SettingsView canInstall={Boolean(installPrompt)} onInstall={install} />
        )}
      </main>

      {notice && (
        <div className={`app-notice ${notice.tone}`} role="status" aria-live="polite">
          {notice.text}
        </div>
      )}

      <nav className="tab-bar" aria-label="Navegación principal">
        <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')} aria-current={tab === 'library' ? 'page' : undefined}>
          <span className="tab-icon" aria-hidden="true">▤</span>
          <span>Biblioteca</span>
        </button>
        <button className={tab === 'search' ? 'active' : ''} onClick={() => setTab('search')} aria-current={tab === 'search' ? 'page' : undefined}>
          <span className="tab-icon" aria-hidden="true">⌕</span>
          <span>Buscar</span>
        </button>
        <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')} aria-current={tab === 'settings' ? 'page' : undefined}>
          <span className="tab-icon" aria-hidden="true">⚙</span>
          <span>Ajustes</span>
        </button>
      </nav>
    </div>
  )
}
