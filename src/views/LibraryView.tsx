import { useMemo, useState } from 'react'
import type { BookRecord } from '../lib/db'
import { formatRelative, formatSize } from '../lib/format'
import './LibraryView.css'

const FILTERS = ['Todos', 'Leyendo', 'En cola', 'Terminados', 'Favoritos'] as const
type Filter = (typeof FILTERS)[number]

interface Props {
  books: BookRecord[]
  onOpen: (book: BookRecord) => void
  onImport: () => void
  onUpdate: (id: string, patch: Partial<BookRecord>) => void
  onDelete: (id: string) => void
}

export default function LibraryView({ books, onOpen, onImport, onUpdate, onDelete }: Props) {
  const [filter, setFilter] = useState<Filter>('Todos')
  const [sheetBook, setSheetBook] = useState<BookRecord | null>(null)

  const reading = books.filter((b) => !b.haveRead && (b.progress > 0 || Boolean(b.epubCfi)))
  const filtered = useMemo(() => {
    switch (filter) {
      case 'Leyendo':
        return reading
      case 'En cola':
        return books.filter((b) => b.toRead)
      case 'Terminados':
        return books.filter((b) => b.haveRead)
      case 'Favoritos':
        return books.filter((b) => b.favorite)
      default:
        return books
    }
  }, [books, filter])

  const last = reading[0] ?? books[0]

  return (
    <div className="screen">
      <header className="screen-header">
        <div>
          <h1>Biblioteca</h1>
          <p className="meta">{books.length} DOCUMENTOS · {reading.length} LEYENDO</p>
        </div>
        <button className="icon-button" onClick={onImport} aria-label="Importar">
          +
        </button>
      </header>

      <div className="chip-row" role="tablist" aria-label="Filtros de biblioteca">
        {FILTERS.map((item) => (
          <button
            key={item}
            className={`chip ${filter === item ? 'chip-active' : ''}`}
            onClick={() => setFilter(item)}
            role="tab"
            aria-selected={filter === item}
          >
            {item}
          </button>
        ))}
      </div>

      {books.length === 0 ? (
        <div className="empty">
          <span className="empty-line" />
          <h2>La estantería está vacía</h2>
          <p>Importa un PDF o EPUB, o deja que Nevero mire en Descargas.</p>
          <button className="primary" onClick={onImport}>Importar</button>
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

      <button
        className="continue-bar"
        onClick={() => last && onOpen(last)}
        disabled={!last}
      >
        <span className="continue-label">SIGUE</span>
        <span className="continue-title">{last ? last.title : 'Abre tu primer libro'}</span>
        <span className="continue-page">
          {last
            ? last.format === 'pdf' && last.progress > 0
              ? `pág. ${last.progress + 1}`
              : last.format.toUpperCase()
            : '—'}
        </span>
      </button>

      {sheetBook && (
        <div className="sheet-backdrop" onClick={() => setSheetBook(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h2 className="sheet-title">{sheetBook.title}</h2>
            <p className="meta">{sheetBook.format.toUpperCase()} · {formatSize(sheetBook.size)}</p>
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
              {sheetBook.toRead ? 'Quitar de En cola' : 'Añadir a En cola'}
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
            <button
              className="sheet-action danger"
              onClick={() => {
                if (confirm(`¿Quitar "${sheetBook.title}" de la biblioteca?`)) {
                  onDelete(sheetBook.id)
                }
                setSheetBook(null)
              }}
            >
              Quitar de la biblioteca
            </button>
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
  const status = book.haveRead ? ' · LEÍDO' : book.toRead ? ' · EN COLA' : ''
  const pageLabel = book.format === 'pdf' && book.progress > 0 ? ` · PÁG. ${book.progress + 1}` : ''
  return (
    <div className="book-row" onClick={onOpen} role="button" tabIndex={0}>
      <div className="cover">
        <span>{book.title.slice(0, 1).toUpperCase()}</span>
      </div>
      <div className="book-info">
        <h3>{book.title}</h3>
        <p className="meta">
          {book.format.toUpperCase()} · {formatSize(book.size)}
          {pageLabel}
          {status} · {formatRelative(book.updatedAt)}
        </p>
        <div className="progress-line" />
      </div>
      <div className="book-actions">
        <button
          className="star-button"
          onClick={(e) => {
            e.stopPropagation()
            onToggleFavorite()
          }}
          aria-label={book.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
        >
          {book.favorite ? '★' : '☆'}
        </button>
        <button
          className="more-button"
          onClick={(e) => {
            e.stopPropagation()
            onActions()
          }}
          aria-label="Acciones"
        >
          ⋯
        </button>
      </div>
    </div>
  )
}
