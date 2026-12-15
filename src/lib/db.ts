import { openDB, type DBSchema } from 'idb'

export type BookFormat = 'pdf' | 'epub'

export interface BookRecord {
  id: string
  title: string
  format: BookFormat
  size: number
  blob: Blob
  progress: number
  pdfZoomV2?: number
  epubCfi?: string
  favorite: boolean
  toRead: boolean
  haveRead: boolean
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

export async function updateBook(
  id: string,
  patch: Partial<BookRecord>
): Promise<BookRecord | undefined> {
  const db = await dbPromise
  const current = await db.get('books', id)
  if (!current) return undefined
  const updated = { ...current, ...patch, updatedAt: Date.now() }
  await db.put('books', updated)
  return updated
}

export async function deleteBook(id: string): Promise<void> {
  const db = await dbPromise
  await db.delete('books', id)
}
