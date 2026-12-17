import { useMemo, useState } from 'react'
import type { BookRecord } from '../lib/db'
import { formatSize } from '../lib/format'
import { normalizeSearch } from '../lib/text'
import Icon from './Icon'

interface Props {
  books: BookRecord[]
  onOpen: (book: BookRecord) => void
  onImport: () => void
}

export default function SearchView({ books, onOpen, onImport }: Props) {
  const [query, setQuery] = useState('')
  const results = useMemo(() => {
    const q = normalizeSearch(query.trim())
    if (!q) return []
    return books.filter(
      (book) =>
        normalizeSearch(book.title).includes(q) ||
        (book.author ? normalizeSearch(book.author).includes(q) : false)
    )
  }, [books, query])

  return (
    <div className="screen">
      <header className="screen-header">
        <div>
          <h1>Buscar</h1>
          <p className="meta">POR TÍTULO O AUTOR</p>
        </div>
      </header>

      <div className="search-box">
        <Icon name="search" size={18} />
        <input
          type="search"
          enterKeyHint="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Título o autor"
          aria-label="Buscar por título o autor"
          autoFocus
        />
      </div>

      {query.trim() === '' ? (
        <div className="empty">
          <span className="empty-line" />
          <h2>Busca en tu biblioteca</h2>
          <p>Encuentra un libro por su título o su autor.</p>
          {books.length === 0 && <button className="primary" onClick={onImport}>Importar un libro</button>}
        </div>
      ) : results.length === 0 ? (
        <div className="empty">
          <h2>Sin coincidencias</h2>
          <p>Prueba con otro título o autor.</p>
        </div>
      ) : (
        <div className="book-list">
          {results.map((book) => (
            <button key={book.id} className="search-result" onClick={() => onOpen(book)}>
              <strong>{book.title}</strong>
              <span className="meta">
                {[book.author, book.format.toUpperCase(), formatSize(book.size)].filter(Boolean).join(' · ')}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
