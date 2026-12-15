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
import './App.css'

type Tab = 'library' | 'search' | 'settings'

export default function App() {
  const [tab, setTab] = useState<Tab>('library')
  const [books, setBooks] = useState<BookRecord[]>([])
  const [readerBook, setReaderBook] = useState<BookRecord | null>(null)
  const [installPrompt, setInstallPrompt] = useState<any>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const refresh = useCallback(async () => {
    setBooks(await listBooks())
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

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

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    for (const file of Array.from(files)) {
      const format = formatFromFileName(file.name)
      if (!file.name.toLowerCase().endsWith('.pdf') && !file.name.toLowerCase().endsWith('.epub')) continue
      const now = Date.now()
      await putBook({
        id: crypto.randomUUID(),
        title: titleFromFileName(file.name),
        format,
        size: file.size,
        blob: file,
        progress: 0,
        favorite: false,
        toRead: false,
        haveRead: false,
        createdAt: now,
        updatedAt: now
      })
    }
    if (inputRef.current) inputRef.current.value = ''
    await refresh()
  }

  const update = useCallback(async (id: string, patch: Partial<BookRecord>) => {
    await updateBook(id, patch)
    await refresh()
  }, [refresh])

  const remove = useCallback(async (id: string) => {
    await deleteBook(id)
    await refresh()
  }, [refresh])

  const openImport = () => inputRef.current?.click()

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
            onBack={() => {
              setReaderBook(null)
              refresh()
            }}
            onProgress={(page) => update(readerBook.id, { progress: page })}
            onZoom={(zoom) => update(readerBook.id, { pdfZoomV2: zoom })}
          />
        ) : (
          <EpubReader
            book={readerBook}
            onBack={() => {
              setReaderBook(null)
              refresh()
            }}
            onProgress={(cfi) => update(readerBook.id, { epubCfi: cfi })}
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
        onChange={(e) => handleFiles(e.target.files)}
      />

      <main className="app-content">
        {tab === 'library' && (
          <LibraryView
            books={books}
            onOpen={setReaderBook}
            onImport={openImport}
            onUpdate={update}
            onDelete={remove}
          />
        )}
        {tab === 'search' && (
          <SearchView books={books} onOpen={setReaderBook} onImport={openImport} />
        )}
        {tab === 'settings' && (
          <SettingsView canInstall={Boolean(installPrompt)} onInstall={install} />
        )}
      </main>

      <nav className="tab-bar" aria-label="Navegación principal">
        <button className={tab === 'library' ? 'active' : ''} onClick={() => setTab('library')}>
          <span className="tab-icon">▤</span>
          <span>Biblioteca</span>
        </button>
        <button className={tab === 'search' ? 'active' : ''} onClick={() => setTab('search')}>
          <span className="tab-icon">⌕</span>
          <span>Buscar</span>
        </button>
        <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
          <span className="tab-icon">⚙</span>
          <span>Ajustes</span>
        </button>
      </nav>
    </div>
  )
}
