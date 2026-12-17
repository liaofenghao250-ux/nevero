import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import ePub from 'epubjs'
import type { BookFormat } from './db'

export interface BookInspection {
  title: string
  author?: string
  cover?: string
  sha256?: string
}

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

const PDF_TIMEOUT = 'El PDF tardó demasiado en abrirse'
const EPUB_ERROR = 'EPUB dañado, incompleto o con DRM'

const GENERIC_AUTHORS = new Set(['unknown', 'administrator', 'user', 'usuario', 'microsoft'])

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined
  try {
    const digest = await crypto.subtle.digest('SHA-256', buffer)
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return undefined
  }
}

function cleanTitle(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const title = raw.replace(/\s+/g, ' ').trim()
  if (title.length < 2 || title.length > 140) return undefined
  if (/\.(docx?|indd|html?)$/i.test(title)) return undefined
  if (/^microsoft word/i.test(title)) return undefined
  if (/^(https?:\/\/|www\.)\S+$/i.test(title)) return undefined
  return title
}

function cleanAuthor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const author = raw.replace(/\s+/g, ' ').trim()
  if (!author) return undefined
  if (GENERIC_AUTHORS.has(author.toLowerCase())) return undefined
  return author
}

function jpegFromCanvas(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/jpeg', 0.72)
}

async function renderPdfCover(doc: pdfjsLib.PDFDocumentProxy): Promise<string | undefined> {
  try {
    const page = await doc.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const scale = 180 / base.width
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: ctx, viewport } as any).promise
    return jpegFromCanvas(canvas)
  } catch {
    return undefined
  }
}

async function inspectPdf(
  bytes: Uint8Array,
  sizeBytes: number
): Promise<{ title?: string; author?: string; cover?: string }> {
  // Asignado dentro del closure del timeout; el assertion evita que TS lo estreche a null.
  let loadingTask = null as ReturnType<typeof pdfjsLib.getDocument> | null
  let doc: pdfjsLib.PDFDocumentProxy | null = null
  // Large files get more time to open on slow phones (60 s per GB on top of 12 s).
  const openTimeout = 12000 + Math.round((sizeBytes / (1024 * 1024 * 1024)) * 60000)
  try {
    const opened = await withTimeout(
      (async () => {
        loadingTask = pdfjsLib.getDocument({ data: bytes })
        const loaded = await loadingTask.promise
        const meta = await loaded.getMetadata()
        return { loaded, meta }
      })(),
      openTimeout,
      PDF_TIMEOUT
    )
    doc = opened.loaded
    const info = opened.meta.info as { Title?: unknown; Author?: unknown }
    const title = cleanTitle(info?.Title)
    const author = cleanAuthor(info?.Author)
    let cover: string | undefined
    try {
      // A slow cover must not reject an otherwise valid book.
      cover = await withTimeout(renderPdfCover(doc), 5000, 'cover')
    } catch {
      cover = undefined
    }
    return { title, author, cover }
  } catch (err) {
    if (err instanceof Error && err.message === PDF_TIMEOUT) throw new Error(PDF_TIMEOUT)
    const name = err instanceof Error ? err.name : ''
    if (name === 'PasswordException') throw new Error('PDF protegido con contraseña')
    throw new Error('PDF dañado o no válido')
  } finally {
    if (loadingTask) loadingTask.destroy().catch(() => {})
  }
}

function drawCover(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number
): string | undefined {
  if (!sourceWidth || !sourceHeight) return undefined
  const width = 160
  const height = 240
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  const scale = Math.max(width / sourceWidth, height / sourceHeight)
  const drawWidth = sourceWidth * scale
  const drawHeight = sourceHeight * scale
  ctx.drawImage(source, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight)
  return jpegFromCanvas(canvas)
}

async function coverFromUrl(url: string): Promise<string | undefined> {
  const response = await fetch(url)
  if (!response.ok) return undefined
  const blob = await response.blob()
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob)
    try {
      return drawCover(bitmap, bitmap.width, bitmap.height)
    } finally {
      bitmap.close()
    }
  }
  const objectUrl = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('cover'))
      el.src = objectUrl
    })
    return drawCover(img, img.naturalWidth, img.naturalHeight)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

async function inspectEpub(
  buffer: ArrayBuffer,
  sizeBytes: number
): Promise<{ title?: string; author?: string; cover?: string }> {
  // epubjs no trae tipos propios en este proyecto; el módulo es un any declarado.
  let book: any = null
  let coverUrl: string | null = null
  const readyTimeout = 10000 + Math.round((sizeBytes / (1024 * 1024 * 1024)) * 60000)
  try {
    book = ePub(buffer)
    await withTimeout(Promise.resolve(book.ready), readyTimeout, EPUB_ERROR)
    const metadata = await book.loaded.metadata
    const title = cleanTitle(metadata?.title)
    const author = cleanAuthor(metadata?.creator)
    try {
      // Let epub.js finish its resource replacement chain before destroy().
      await withTimeout(Promise.resolve(book.resources?.replacements?.()), 2000, EPUB_ERROR)
    } catch {
      // Not essential for metadata/cover.
    }
    let cover: string | undefined
    try {
      coverUrl = await withTimeout(Promise.resolve(book.coverUrl()), 5000, EPUB_ERROR)
      if (coverUrl) cover = await coverFromUrl(coverUrl)
    } catch {
      cover = undefined
    }
    return { title, author, cover }
  } catch (err) {
    if (err instanceof Error && err.message === EPUB_ERROR) throw err
    throw new Error(EPUB_ERROR)
  } finally {
    if (coverUrl?.startsWith('blob:')) URL.revokeObjectURL(coverUrl)
    try {
      book?.destroy()
    } catch {}
  }
}

export async function inspectBookFile(
  file: File,
  format: BookFormat,
  fallbackTitle: string
): Promise<BookInspection> {
  const buffer = await file.arrayBuffer()
  const sha256 = await sha256Hex(buffer)
  const parsed =
    format === 'pdf'
      ? await inspectPdf(new Uint8Array(buffer), file.size)
      : await inspectEpub(buffer, file.size)
  const result: BookInspection = {
    title: parsed.title ?? fallbackTitle,
    sha256
  }
  if (parsed.author) result.author = parsed.author
  if (parsed.cover) result.cover = parsed.cover
  return result
}
