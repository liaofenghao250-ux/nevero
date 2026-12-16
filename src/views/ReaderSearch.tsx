import type { FormEvent } from 'react'

export interface ReaderSearchHit {
  key: string
  label: string
  snippet: string
  onSelect: () => void
}

interface Props {
  query: string
  onQuery: (value: string) => void
  onSubmit: () => void
  onClose: () => void
  searching: boolean
  searched: boolean
  hits: ReaderSearchHit[]
}

export default function ReaderSearch({ query, onQuery, onSubmit, onClose, searching, searched, hits }: Props) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }

  return (
    <section className="reader-search" role="search" aria-label="Buscar en el libro">
      <form className="reader-search-bar" onSubmit={submit}>
        <input
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Buscar en el libro"
          aria-label="Texto a buscar en el libro"
          autoFocus
        />
        <button className="zoom-reset" type="submit" disabled={searching || !query.trim()}>Buscar</button>
        <button className="zoom-reset" type="button" onClick={onClose}>Cerrar</button>
      </form>
      <div className="reader-search-results" aria-live="polite">
        {searching && <p className="reader-search-note">Buscando…</p>}
        {!searching && searched && hits.length === 0 && (
          <p className="reader-search-note">Sin resultados</p>
        )}
        {!searching && hits.length > 0 && (
          <p className="reader-search-note">
            {hits.length} {hits.length === 1 ? 'resultado' : 'resultados'}
          </p>
        )}
        {!searching && hits.map((hit) => (
          <button key={hit.key} type="button" className="reader-search-hit" onClick={hit.onSelect}>
            <span className="meta">{hit.label}</span>
            <span className="reader-search-snippet">{hit.snippet}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
