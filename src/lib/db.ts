import { openDB, type DBSchema } from 'idb'

export type BookFormat = 'pdf' | 'epub'

export interface BookRecord {
  id: string
  title: string
  author?: string
  format: BookFormat
  size: number
  blob: Blob
  fileName?: string
  sha256?: string
  cover?: string
  progress: number
  totalPages?: number
  percent?: number
  pdfZoomV3?: number
  epubCfi?: string
  favorite: boolean
  toRead: boolean
  haveRead: boolean
  lastReadAt?: number
  createdAt: number
  updatedAt: number
}

interface NeveroDB extends DBSchema {
  books: {
    key: string
    value: BookRecord
    indexes: { 'by-created': number }
  }
}

const dbPromise = openDB<NeveroDB>('nevero', 1, {
  upgrade(db) {
    const store = db.createObjectStore('books', { keyPath: 'id' })
    store.createIndex('by-created', 'createdAt')
  }
})

export async function listBooks(): Promise<BookRecord[]> {
  const db = await dbPromise
  const books = await db.getAll('books')
  return books.sort((a, b) => b.createdAt - a.createdAt)
}

export async function getBook(id: string): Promise<BookRecord | undefined> {
  const db = await dbPromise
  return db.get('books', id)
}

export async function putBook(book: BookRecord): Promise<void> {
  const db = await dbPromise
  await db.put('books', book)
}

/**
 * Atomic read-modify-write. Progress and zoom updates pass touch=false so
 * reading does not reorder the library by "updated".
 */
export async function updateBook(
  id: string,
  patch: Partial<BookRecord>,
  touch = true
): Promise<BookRecord | undefined> {
  const db = await dbPromise
  const tx = db.transaction('books', 'readwrite')
  const current = await tx.store.get(id)
  if (!current) {
    await tx.done
    return undefined
  }
  const updated: BookRecord = {
    ...current,
    ...patch,
    updatedAt: touch ? Date.now() : current.updatedAt
  }
  await tx.store.put(updated)
  await tx.done
  return updated
}

export async function deleteBook(id: string): Promise<void> {
  const db = await dbPromise
  await db.delete('books', id)
}
