import { useEffect, useMemo, useRef, useState } from 'react'
import { normalizeSearch } from '../lib/text'
import Icon from './Icon'

export interface OutlineEntry {
  id: string
  label: string
  level: number
}

interface Props {
  entries: OutlineEntry[]
  loading?: boolean
  emptyText?: string
  onSelect: (id: string) => void
  onClose: () => void
}

export default function OutlineSheet({
  entries,
  loading = false,
  emptyText = 'Este documento no trae índice.',
  onSelect,
  onClose
}: Props) {
  const [filter, setFilter] = useState('')
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    closeRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const visible = useMemo(() => {
    const q = normalizeSearch(filter.trim())
    if (!q) return entries
    return entries.filter((entry) => normalizeSearch(entry.label).includes(q))
  }, [entries, filter])

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet outline-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Índice del libro"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-head">
          <h2 className="sheet-title">Índice</h2>
          <button ref={closeRef} className="sheet-close" onClick={onClose} aria-label="Cerrar índice">
            <Icon name="close" />
          </button>
        </div>
        {loading ? (
          <p className="outline-empty">Cargando índice…</p>
        ) : entries.length === 0 ? (
          <p className="outline-empty">{emptyText}</p>
        ) : (
          <>
            {entries.length > 20 && (
              <div className="search-box outline-filter">
                <Icon name="search" size={18} />
                <input
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Filtrar índice"
                  aria-label="Filtrar índice"
                />
              </div>
            )}
            <div className="outline-list">
              {visible.length === 0 ? (
                <p className="outline-empty">Sin coincidencias en el índice.</p>
              ) : (
                visible.map((entry) => (
                  <button
                    key={entry.id}
                    className="outline-item"
                    style={{ paddingLeft: `${12 + Math.min(entry.level, 4) * 14}px` }}
                    onClick={() => onSelect(entry.id)}
                  >
                    {entry.label}
                  </button>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
