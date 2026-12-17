import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { BookRecord } from '../lib/db'
import { formatRelative, formatSize } from '../lib/format'
import Icon from './Icon'
import './LibraryView.css'

const FILTERS = ['Todos', 'Leyendo', 'En cola', 'Terminados', 'Favoritos'] as const
type Filter = (typeof FILTERS)[number]

interface Props {
  books: BookRecord[]
  loading: boolean
  importing: boolean
  onOpen: (book: BookRecord) => void
  onImport: () => void
  onUpdate: (id: string, patch: Partial<BookRecord>) => void
  onDelete: (id: string) => void
}

function bookFraction(book: BookRecord): number {
  if (book.haveRead) return 1
  if (typeof book.percent === 'number' && book.percent > 0) return Math.min(1, book.percent)
  if (book.format === 'pdf' && book.totalPages && book.progress >= 0) {
    return Math.min(1, (book.progress + 1) / book.totalPages)
  }
  return 0
}

function progressLabel(book: BookRecord): string {
  if (book.format === 'pdf') {
    if (book.progress > 0 || book.totalPages) {
      const pct = book.totalPages ? ` · ${Math.round(bookFraction(book) * 100)} %` : ''
      return `pág. ${book.progress + 1}${pct}`
    }
    return 'PDF'
  }
  const pct = typeof book.percent === 'number' && book.percent > 0 ? `${Math.round(book.percent * 100)} %` : ''
  return pct || 'EPUB'
}

export default function LibraryView({
  books,
  loading,
  importing,
  onOpen,
  onImport,
  onUpdate,
  onDelete
}: Props) {
  const [filter, setFilter] = useState<Filter>('Todos')
  const [sheetBook, setSheetBook] = useState<BookRecord | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const sheetCloseRef = useRef<HTMLButtonElement>(null)

  const reading = useMemo(
    () =>
      books
        .filter((book) => !book.haveRead && (book.lastReadAt || book.progress > 0 || book.epubCfi))
        .sort((a, b) => (b.lastReadAt ?? b.updatedAt) - (a.lastReadAt ?? a.updatedAt)),
    [books]
  )

  const filtered = useMemo(() => {
    switch (filter) {
      case 'Leyendo':
        return reading
      case 'En cola':
        return books.filter((book) => book.toRead)
      case 'Terminados':
        return books.filter((book) => book.haveRead)
      case 'Favoritos':
        return books.filter((book) => book.favorite)
      default:
        return books
    }
  }, [books, filter, reading])

  const last = reading[0] ?? null

  useEffect(() => {
    if (!sheetBook) return
    setConfirmDelete(false)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const timer = setTimeout(() => sheetCloseRef.current?.focus(), 0)
    return () => {
      document.body.style.overflow = previousOverflow
      clearTimeout(timer)
    }
  }, [sheetBook])

  useEffect(() => {
    if (!sheetBook) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (confirmDelete) setConfirmDelete(false)
      else setSheetBook(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheetBook, confirmDelete])

  return (
    <div className="screen library-screen">
      <header className="screen-header">
        <div>
          <h1>Biblioteca</h1>
          <p className="meta">{books.length} DOCUMENTOS · {reading.length} LEYENDO</p>
        </div>
        <button
          className="icon-button"
          onClick={onImport}
          disabled={importing}
          aria-label="Importar PDF o EPUB"
        >
          <Icon name="plus" size={26} />
        </button>
      </header>

      {books.length > 0 && (
        <div className="chip-row" role="group" aria-label="Filtros de biblioteca">
          {FILTERS.map((item) => (
            <button
              key={item}
              className={`chip ${filter === item ? 'chip-active' : ''}`}
              onClick={() => setFilter(item)}
              aria-pressed={filter === item}
            >
              {item}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="empty">
          <p>Cargando biblioteca…</p>
        </div>
      ) : books.length === 0 ? (
        <div className="empty">
          <span className="empty-line" />
          <h2>La estantería está vacía</h2>
          <p>Importa un PDF o EPUB desde este dispositivo. Se guardará aquí para leerlo sin conexión.</p>
          <button className="primary" onClick={onImport} disabled={importing}>Importar</button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <h2>No hay libros en este filtro</h2>
          <button className="ghost" onClick={() => setFilter('Todos')}>Ver todos</button>
        </div>
      ) : (
        <div className="book-list">
          {filtered.map((book) => (
            <BookRow
              key={book.id}
              book={book}
              onOpen={() => onOpen(book)}
              onActions={() => setSheetBook(book)}
              onToggleFavorite={() => onUpdate(book.id, { favorite: !book.favorite })}
            />
          ))}
        </div>
      )}

      {last && (
        <button className="continue-bar" onClick={() => onOpen(last)}>
          <span className="continue-label">SIGUE</span>
          <span className="continue-title">{last.title}</span>
          <span className="continue-page">{progressLabel(last)}</span>
        </button>
      )}

      {sheetBook && (
        <div className="sheet-backdrop" onClick={() => setSheetBook(null)}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-head">
              <div className="sheet-heading">
                <h2 id="sheet-title" className="sheet-title">{sheetBook.title}</h2>
                <p className="meta">
                  {sheetBook.author ? `${sheetBook.author} · ` : ''}
                  {sheetBook.format.toUpperCase()} · {formatSize(sheetBook.size)}
                </p>
              </div>
              <button
                ref={sheetCloseRef}
                className="sheet-close"
                onClick={() => setSheetBook(null)}
                aria-label="Cerrar acciones"
              >
                <Icon name="close" />
              </button>
            </div>
            {confirmDelete ? (
              <div className="sheet-confirm">
                <p>¿Quitar «{sheetBook.title}» de la biblioteca? Se borrará también de este dispositivo.</p>
                <div className="sheet-confirm-actions">
                  <button className="ghost" onClick={() => setConfirmDelete(false)}>Cancelar</button>
                  <button
                    className="primary danger-fill"
                    onClick={() => {
                      onDelete(sheetBook.id)
                      setSheetBook(null)
                    }}
                  >
                    Quitar
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  className="sheet-action"
                  onClick={() => {
                    onUpdate(sheetBook.id, { favorite: !sheetBook.favorite })
                    setSheetBook(null)
                  }}
                >
                  {sheetBook.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                </button>
                <button
                  className="sheet-action"
                  onClick={() => {
                    onUpdate(sheetBook.id, { toRead: !sheetBook.toRead, haveRead: false })
                    setSheetBook(null)
                  }}
                >
                  {sheetBook.toRead ? 'Quitar de la cola' : 'Añadir a la cola'}
                </button>
                <button
                  className="sheet-action"
                  onClick={() => {
                    onUpdate(sheetBook.id, { haveRead: !sheetBook.haveRead, toRead: false })
                    setSheetBook(null)
                  }}
                >
                  {sheetBook.haveRead ? 'Marcar como no leído' : 'Marcar como leído'}
                </button>
                <button className="sheet-action danger" onClick={() => setConfirmDelete(true)}>
                  Quitar de la biblioteca
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function BookRow({
  book,
  onOpen,
  onActions,
  onToggleFavorite
}: {
  book: BookRecord
  onOpen: () => void
  onActions: () => void
  onToggleFavorite: () => void
}) {
  const fraction = bookFraction(book)
  const metaParts = [book.format.toUpperCase()]
  const hasProgress =
    book.format === 'pdf'
      ? book.progress > 0 || Boolean(book.totalPages)
      : typeof book.percent === 'number' && book.percent > 0
  if (hasProgress) {
    if (book.format === 'pdf') {
      metaParts.push(`PÁG. ${book.progress + 1}`)
      if (book.totalPages) metaParts.push(`${Math.round(fraction * 100)} %`)
    } else {
      metaParts.push(`${Math.round((book.percent || 0) * 100)} %`)
    }
  } else {
    metaParts.push(formatSize(book.size), formatRelative(book.lastReadAt ?? book.updatedAt))
  }
  if (book.haveRead) metaParts.push('LEÍDO')
  else if (book.toRead) metaParts.push('EN COLA')

  return (
    <div className="book-row">
      <button className="book-open" onClick={onOpen} aria-label={`Abrir ${book.title}`}>
        <span className="cover" aria-hidden="true">
          {book.cover ? (
            <img src={book.cover} alt="" loading="lazy" />
          ) : (
            <span className="cover-letter">{book.title.slice(0, 1).toUpperCase()}</span>
          )}
        </span>
        <span className="book-info">
          <span className="book-title">{book.title}</span>
          {book.author && <span className="book-author">{book.author}</span>}
          <span className="meta">{metaParts.join(' · ')}</span>
          {fraction > 0 && (
            <span
              className="progress-line"
              style={{ '--fill': `${Math.round(fraction * 100)}%` } as CSSProperties}
            />
          )}
        </span>
      </button>
      <div className="book-actions">
        <button
          className={`star-button${book.favorite ? ' is-on' : ''}`}
          onClick={onToggleFavorite}
          aria-label={book.favorite ? `Quitar ${book.title} de favoritos` : `Añadir ${book.title} a favoritos`}
          aria-pressed={book.favorite}
        >
          <Icon name={book.favorite ? 'star-filled' : 'star'} />
        </button>
        <button className="more-button" onClick={onActions} aria-label={`Acciones de ${book.title}`}>
          <Icon name="more" />
        </button>
      </div>
    </div>
  )
}
