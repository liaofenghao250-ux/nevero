export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

export function formatRelative(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000)
  if (seconds < 60) return 'AHORA'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `HACE ${minutes} MIN`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `HACE ${hours} H`
  const days = Math.floor(hours / 24)
  if (days < 30) return `HACE ${days} D`
  return new Date(timestamp).toLocaleDateString('es-ES')
}

export function titleFromFileName(name: string): string {
  return name.replace(/\.(pdf|epub)$/i, '').trim() || 'Documento'
}

export function formatFromFileName(name: string): 'pdf' | 'epub' {
  return name.toLowerCase().endsWith('.epub') ? 'epub' : 'pdf'
}
