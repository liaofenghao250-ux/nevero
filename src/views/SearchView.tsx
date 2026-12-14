import { useMemo, useState } from 'react'
import type { BookRecord } from '../lib/db'
import { formatSize } from '../lib/format'

interface Props {
  books: BookRecord[]
  onOpen: (book: BookRecord) => void
  onImport: () => void
}

export default function SearchView({ books, onOpen, onImport }: Props) {
  const [query, setQuery] = useState('')
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return books.filter((b) => b.title.toLowerCase().includes(q))
  }, [books, query])

  return (
    <div className="screen">
      <header className="screen-header">
        <div>
          <h1>Buscar</h1>
          <p className="meta">TODO TU CATÁLOGO</p>
        </div>
      </header>

      <div className="search-box">
        <span aria-hidden="true">⌕</span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Título, autor o texto"
          autoFocus
        />
      </div>

      {query.trim() === '' ? (
        <div className="empty">
          <span className="empty-line" />
          <h2>Busca en tu biblioteca</h2>
          <p>Cuando tengas libros, podrás buscar por título, autor o dentro del texto.</p>
          {books.length === 0 && <button className="primary" onClick={onImport}>Importar un libro</button>}
        </div>
      ) : results.length === 0 ? (
        <div className="empty">
          <h2>Sin coincidencias</h2>
          <p>Prueba con otro título.</p>
        </div>
      ) : (
        <div className="book-list">
          {results.map((book) => (
            <button key={book.id} className="search-result" onClick={() => onOpen(book)}>
              <strong>{book.title}</strong>
              <span className="meta">{book.format.toUpperCase()} · {formatSize(book.size)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
