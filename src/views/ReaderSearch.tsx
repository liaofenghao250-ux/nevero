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
  status?: string | null
  onCancel?: () => void
  capped?: boolean
  emptyNote?: string | null
}

export default function ReaderSearch({
  query,
  onQuery,
  onSubmit,
  onClose,
  searching,
  searched,
  hits,
  status,
  onCancel,
  capped = false,
  emptyNote
}: Props) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }

  return (
    <section className="reader-search" role="search" aria-label="Buscar en el libro">
      <form
        className="reader-search-bar"
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            if (searching && onCancel) onCancel()
            else onClose()
          }
        }}
      >
        <input
          type="search"
          enterKeyHint="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Buscar en el libro"
          aria-label="Texto a buscar en el libro"
          autoFocus
        />
        {searching ? (
          <button className="zoom-reset" type="button" onClick={onCancel ?? onClose}>Cancelar</button>
        ) : (
          <>
            <button className="zoom-reset" type="submit" disabled={!query.trim()}>Buscar</button>
            <button className="zoom-reset" type="button" onClick={onClose}>Cerrar</button>
          </>
        )}
      </form>
      <div className="reader-search-results" aria-live="polite">
        {searching && <p className="reader-search-note">{status ?? 'Buscando…'}</p>}
        {!searching && searched && hits.length === 0 && (
          <p className="reader-search-note">{emptyNote ?? 'Sin resultados'}</p>
        )}
        {!searching && hits.length > 0 && (
          <p className="reader-search-note">
            {hits.length} {hits.length === 1 ? 'resultado' : 'resultados'}
            {capped ? ' · mostrando los primeros 200' : ''}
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
