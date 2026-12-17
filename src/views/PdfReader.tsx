import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { BookRecord } from '../lib/db'
import { useReaderDark } from '../lib/readerPrefs'
import { normalizeSearch, normalizeWithMap } from '../lib/text'
import Icon from './Icon'
import OutlineSheet, { type OutlineEntry } from './OutlineSheet'
import ReaderSearch from './ReaderSearch'
import './Reader.css'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

interface Props {
  book: BookRecord
  onBack: () => void
  onProgress: (page: number, info: { totalPages: number }) => void
  onZoom: (zoom: number) => void
}

type Rect = { x: number; y: number; w: number; h: number }
type CropFrac = { x0: number; y0: number; x1: number; y1: number }
interface SearchHit {
  page: number
  snippet: string
  term: string
}

const MIN_ZOOM = 1
const MAX_ZOOM = 3
const ZOOM_STEP = 0.25
const PROBE_MAX = 420
const BASE_PAD_X = 12
const BASE_PAD_Y = 10
const PAGE_PAD = 4

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function padRect(rect: Rect, px: number, py: number, pageW: number, pageH: number): Rect {
  const x0 = Math.max(0, rect.x - px)
  const y0 = Math.max(0, rect.y - py)
  const x1 = Math.min(pageW, rect.x + rect.w + px)
  const y1 = Math.min(pageH, rect.y + rect.h + py)
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }
}

function unionRect(a: Rect, b: Rect): Rect {
  const x0 = Math.min(a.x, b.x)
  const y0 = Math.min(a.y, b.y)
  const x1 = Math.max(a.x + a.w, b.x + b.w)
  const y1 = Math.max(a.y + a.h, b.y + b.h)
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Bounding box of the text on a page, in scale-1 viewport coordinates. */
async function textBox(page: any, baseViewport: any): Promise<Rect | null> {
  const content = await page.getTextContent()
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const item of content.items as any[]) {
    if (!item.str || !item.str.trim()) continue
    const m = item.transform as number[]
    const width = item.width || 0
    const lenX = Math.hypot(m[0], m[1]) || 1
    const lenY = Math.hypot(m[2], m[3]) || 1
    const height = item.height || lenY
    const dx = (m[0] / lenX) * width
    const dy = (m[1] / lenX) * width
    // Ascent/descent vectors in PDF user space (y axis points up there).
    const ax = (m[2] / lenY) * height * 0.85
    const ay = (m[3] / lenY) * height * 0.85
    const bx = -(m[2] / lenY) * height * 0.25
    const by = -(m[3] / lenY) * height * 0.25
    for (const [lx, ly] of [[0, 0], [dx, dy]] as const) {
      for (const [ox, oy] of [[0, 0], [ax, ay], [bx, by]] as const) {
        const [vx, vy] = baseViewport.convertToViewportPoint(m[4] + lx + ox, m[5] + ly + oy)
        if (vx < minX) minX = vx
        if (vx > maxX) maxX = vx
        if (vy < minY) minY = vy
        if (vy > maxY) maxY = vy
      }
    }
  }
  if (!isFinite(minX)) return null
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

function itemSliceRect(item: any, baseViewport: any, f0: number, f1: number): Rect | null {
  const m = item.transform as number[]
  const fullWidth = item.width || 0
  const lenX = Math.hypot(m[0], m[1]) || 1
  const lenY = Math.hypot(m[2], m[3]) || 1
  const height = item.height || lenY
  const startX = m[4] + (m[0] / lenX) * fullWidth * f0
  const startY = m[5] + (m[1] / lenX) * fullWidth * f0
  const dx = (m[0] / lenX) * fullWidth * (f1 - f0)
  const dy = (m[1] / lenX) * fullWidth * (f1 - f0)
  const ax = (m[2] / lenY) * height * 0.85
  const ay = (m[3] / lenY) * height * 0.85
  const bx = -(m[2] / lenY) * height * 0.25
  const by = -(m[3] / lenY) * height * 0.25
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [lx, ly] of [[0, 0], [dx, dy]] as const) {
    for (const [ox, oy] of [[0, 0], [ax, ay], [bx, by]] as const) {
      const [vx, vy] = baseViewport.convertToViewportPoint(startX + lx + ox, startY + ly + oy)
      if (vx < minX) minX = vx
      if (vx > maxX) maxX = vx
      if (vy < minY) minY = vy
      if (vy > maxY) maxY = vy
    }
  }
  if (!isFinite(minX)) return null
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/** Rectangles for a term inside a single page's text items (scale-1 viewport coords). */
async function findHighlightRects(page: any, baseViewport: any, term: string): Promise<Rect[]> {
  const needle = normalizeSearch(term)
  if (!needle) return []
  const content = await page.getTextContent()
  const rects: Rect[] = []
  for (const item of content.items as any[]) {
    if (!item.str) continue
    const { text: hay, map } = normalizeWithMap(item.str)
    let idx = hay.indexOf(needle)
    while (idx !== -1) {
      const startOrig = map[idx] ?? 0
      const endNorm = Math.min(hay.length - 1, idx + needle.length - 1)
      const endOrig = (map[endNorm] ?? startOrig) + 1
      const rect = itemSliceRect(item, baseViewport, startOrig / item.str.length, endOrig / item.str.length)
      if (rect) rects.push(rect)
      idx = hay.indexOf(needle, idx + needle.length)
    }
  }
  return rects
}

/**
 * Dark mode for PDF pages: invert only neutral (paper/ink) pixels and only on
 * pages that look like paper. Covers and full-colour pages stay as they are.
 * shortcut: grayscale photos on text pages invert too; mask image regions if that matters.
 */
function invertNeutralPixels(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  try {
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const d = image.data
    let sampled = 0
    let paper = 0
    for (let i = 0; i < d.length; i += 32) {
      if (d[i + 3] === 0) continue
      sampled++
      const r = d[i]
      const g = d[i + 1]
      const b = d[i + 2]
      if ((r + g + b) / 3 > 200 && Math.max(r, g, b) - Math.min(r, g, b) <= 28) paper++
    }
    if (!sampled || paper / sampled < 0.45) return
    const dark = [18, 21, 24]
    const light = [232, 235, 238]
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue
      const r = d[i]
      const g = d[i + 1]
      const b = d[i + 2]
      if (Math.max(r, g, b) - Math.min(r, g, b) > 28) continue
      const inv = 1 - (r + g + b) / 765
      d[i] = dark[0] + (light[0] - dark[0]) * inv
      d[i + 1] = dark[1] + (light[1] - dark[1]) * inv
      d[i + 2] = dark[2] + (light[2] - dark[2]) * inv
    }
    ctx.putImageData(image, 0, 0)
  } catch {
    // If pixel access fails, the page stays as rendered instead of breaking the view.
  }
}

/** Never crop tighter than the median text block of the document. */
async function computeBaseCrop(pdf: any): Promise<{ crop: CropFrac; aspect: number } | null> {
  const n = pdf.numPages
  if (n < 3) return null
  const samples = new Set<number>()
  for (let i = 0; i < 8; i++) {
    const p = Math.round(3 + ((n - 4) * i) / 7)
    if (p >= 1 && p <= n) samples.add(p)
  }
  const boxes: { box: Rect; w: number; h: number }[] = []
  for (const pageNumber of samples) {
    try {
      const page = await pdf.getPage(pageNumber)
      const vp = page.getViewport({ scale: 1 })
      const box = await textBox(page, vp)
      if (!box) continue
      if (box.w < vp.width * 0.35 || box.h < vp.height * 0.3) continue
      boxes.push({ box, w: vp.width, h: vp.height })
    } catch {
      // Skip pages that fail to load while sampling.
    }
  }
  if (boxes.length === 0) return null
  const crop: CropFrac = {
    x0: Math.max(0, median(boxes.map(({ box, w }) => box.x / w)) - BASE_PAD_X / median(boxes.map(({ w }) => w))),
    x1: Math.min(1, median(boxes.map(({ box, w }) => (box.x + box.w) / w)) + BASE_PAD_X / median(boxes.map(({ w }) => w))),
    y0: Math.max(0, median(boxes.map(({ box, h }) => box.y / h)) - BASE_PAD_Y / median(boxes.map(({ h }) => h))),
    y1: Math.min(1, median(boxes.map(({ box, h }) => (box.y + box.h) / h)) + BASE_PAD_Y / median(boxes.map(({ h }) => h)))
  }
  const aspect = median(boxes.map(({ w, h }) => w / h))
  return { crop, aspect }
}

/** Low-resolution pixel scan to find images, scans and full-page art. */
async function probeBox(page: any, baseViewport: any, registerTask: (task: any) => void): Promise<Rect | null> {
  const scale = Math.min(1, PROBE_MAX / Math.max(baseViewport.width, baseViewport.height))
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(viewport.width))
  canvas.height = Math.max(1, Math.ceil(viewport.height))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const task = page.render({ canvas, canvasContext: ctx, viewport } as any)
  registerTask(task)
  await task.promise
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (data[i + 3] > 16 && (data[i] < 238 || data[i + 1] < 238 || data[i + 2] < 238)) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return null
  const x0 = Math.max(0, (minX - 1) / scale)
  const y0 = Math.max(0, (minY - 1) / scale)
  const x1 = Math.min(baseViewport.width, (maxX + 2) / scale)
  const y1 = Math.min(baseViewport.height, (maxY + 2) / scale)
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }
}

async function pageCrop(
  page: any,
  base: { crop: CropFrac; aspect: number } | null,
  registerTask: (task: any) => void
): Promise<Rect> {
  const vp = page.getViewport({ scale: 1 })
  const full: Rect = { x: 0, y: 0, w: vp.width, h: vp.height }
  let tx: Rect | null = null
  try {
    tx = await textBox(page, vp)
  } catch {
    tx = null
  }
  let px: Rect | null = null
  try {
    px = await probeBox(page, vp, registerTask)
  } catch (err: any) {
    if (err?.name === 'RenderingCancelledException') throw err
    px = null
  }
  const found = tx && px ? unionRect(tx, px) : tx ?? px
  const sameShape = base && Math.abs(vp.width / vp.height - base.aspect) / base.aspect < 0.12
  const baseRect: Rect | null = sameShape && base
    ? {
        x: base.crop.x0 * vp.width,
        y: base.crop.y0 * vp.height,
        w: (base.crop.x1 - base.crop.x0) * vp.width,
        h: (base.crop.y1 - base.crop.y0) * vp.height
      }
    : null
  if (!found) return baseRect ?? full
  const padded = padRect(found, PAGE_PAD, PAGE_PAD, vp.width, vp.height)
  return baseRect ? unionRect(baseRect, padded) : padded
}

export default function PdfReader({ book, onBack, onProgress, onZoom }: Props) {
  const [pdf, setPdf] = useState<any>(null)
  const [page, setPage] = useState(book.progress ?? 0)
  const [numPages, setNumPages] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [zoom, setZoom] = useState(() => {
    const saved = book.pdfZoomV3
    return saved && saved >= MIN_ZOOM && saved <= MAX_ZOOM ? saved : 1
  })
  const [cropMargins, setCropMargins] = useState(true)
  const [dark, setDark] = useReaderDark()
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [searchStatus, setSearchStatus] = useState<string | null>(null)
  const [searchCapped, setSearchCapped] = useState(false)
  const [searchNoText, setSearchNoText] = useState(false)
  const [highlight, setHighlight] = useState<{ page: number; term: string } | null>(null)
  const [highlightRects, setHighlightRects] = useState<{ left: number; top: number; width: number; height: number }[]>([])
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [outlineEntries, setOutlineEntries] = useState<OutlineEntry[]>([])
  const [outlineLoading, setOutlineLoading] = useState(false)
  const [containerSize, setContainerSize] = useState(() => ({
    w: window.innerWidth,
    h: Math.max(320, window.innerHeight - 240)
  }))
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const baseCropRef = useRef<{ crop: CropFrac; aspect: number } | null>(null)
  const cropCacheRef = useRef<Map<number, Rect>>(new Map())
  const searchTokenRef = useRef(0)
  const pendingScrollRef = useRef(false)
  const renderedPageRef = useRef(-1)
  const outlineLoadedRef = useRef(false)
  const outlineDestsRef = useRef<Map<string, any>>(new Map())

  const go = (next: number) => {
    if (next < 0 || next >= numPages) return
    setHighlight((current) => (current ? null : current))
    setError(null)
    setPage(next)
  }

  const changeZoom = (delta: number) => {
    setZoom((current) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((current + delta) * 100) / 100)))
  }

  useEffect(() => {
    let cancelled = false
    let loadingTask: any = null
    let objectUrl: string | null = null
    baseCropRef.current = null
    cropCacheRef.current = new Map()
    renderedPageRef.current = -1
    outlineLoadedRef.current = false
    outlineDestsRef.current = new Map()
    setPdf(null)
    setNumPages(0)
    setError(null)
    setOutlineEntries([])
    setOutlineOpen(false)
    setSearchOpen(false)
    setResults([])
    setSearched(false)
    setSearching(false)
    setSearchStatus(null)
    setHighlight(null)
    async function load() {
      try {
        // Blob URL avoids copying the whole PDF into memory before PDF.js reads it.
        objectUrl = URL.createObjectURL(book.blob)
        loadingTask = pdfjsLib.getDocument({ url: objectUrl })
        const doc = await loadingTask.promise
        const base = await computeBaseCrop(doc)
        if (cancelled) return
        baseCropRef.current = base
        setNumPages(doc.numPages)
        setPage((current) => Math.min(Math.max(0, current), Math.max(0, doc.numPages - 1)))
        setPdf(doc)
      } catch (err: any) {
        if (cancelled) return
        const name = err?.name
        const message =
          name === 'PasswordException'
            ? 'PDF protegido con contraseña'
            : name === 'InvalidPDFException'
              ? 'PDF dañado o no válido'
              : err?.message ?? 'No se pudo abrir el PDF'
        setError(message)
      }
    }
    load()
    return () => {
      cancelled = true
      searchTokenRef.current++
      const task = loadingTask
      const url = objectUrl
      if (task) {
        Promise.resolve()
          .then(() => task.destroy())
          .catch(() => {})
          .finally(() => {
            if (url) URL.revokeObjectURL(url)
          })
      } else if (url) {
        URL.revokeObjectURL(url)
      }
    }
  }, [book.id, reloadKey])

  useEffect(() => {
    if (!pdf || !numPages) return
    onProgress(page, { totalPages: numPages })
  }, [page, numPages, pdf])

  useEffect(() => {
    onZoom(zoom)
  }, [zoom])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const measure = () => {
      const width = element.clientWidth
      const height = element.clientHeight
      setContainerSize({
        w: width > 80 ? width : window.innerWidth,
        h: height > 80 ? height : Math.max(320, window.innerHeight - 240)
      })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (outlineOpen || searchOpen) return
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault()
        go(page + 1)
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault()
        go(page - 1)
      } else if (event.key === '+' || event.key === '=') {
        changeZoom(ZOOM_STEP)
      } else if (event.key === '-') {
        changeZoom(-ZOOM_STEP)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [page, numPages, outlineOpen, searchOpen])

  useEffect(() => {
    if (!pdf || !canvasRef.current) return
    let cancelled = false
    let activeTask: any = null
    const pageNumber = page + 1
    const container = containerRef.current
    const previousCanvas = canvasRef.current
    const prevW = previousCanvas.offsetWidth
    const prevH = previousCanvas.offsetHeight
    const samePage = renderedPageRef.current === pageNumber
    let anchor: { x: number; y: number } | null = null
    if (container && samePage && prevW > 0 && prevH > 0) {
      const er = container.getBoundingClientRect()
      const cr = previousCanvas.getBoundingClientRect()
      anchor = {
        x: er.left + container.clientWidth / 2 - cr.left,
        y: er.top + container.clientHeight / 2 - cr.top
      }
    }
    async function render() {
      try {
        const pdfPage = await pdf.getPage(pageNumber)
        if (cancelled || !canvasRef.current) return
        const baseVp = pdfPage.getViewport({ scale: 1 })
        const full: Rect = { x: 0, y: 0, w: baseVp.width, h: baseVp.height }
        let crop: Rect = full
        if (cropMargins) {
          const cache = cropCacheRef.current
          const cached = cache.get(pageNumber)
          if (cached) {
            crop = cached
          } else {
            crop = await pageCrop(pdfPage, baseCropRef.current, (task) => {
              activeTask = task
            })
            if (cancelled) return
            cache.set(pageNumber, crop)
          }
        }
        if (cancelled || !canvasRef.current) return
        const width = containerSize.w
        const height = containerSize.h
        const availW = Math.max(120, width - 16)
        const availH = Math.max(120, height - 16)
        // Smart fit: the cropped text block fills the screen without panning.
        const fitScale = Math.max(0.05, Math.min(availW / crop.w, availH / crop.h))
        const scale = fitScale * zoom
        const viewport = pdfPage.getViewport({ scale })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const canvas = canvasRef.current
        const outW = Math.max(1, Math.round(crop.w * scale))
        const outH = Math.max(1, Math.round(crop.h * scale))
        canvas.width = Math.round(outW * dpr)
        canvas.height = Math.round(outH * dpr)
        canvas.style.width = `${outW}px`
        canvas.style.height = `${outH}px`
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        setError(null)
        const offsetX = -crop.x * scale
        const offsetY = -crop.y * scale
        const task = pdfPage.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform:
            dpr !== 1
              ? [dpr, 0, 0, dpr, offsetX * dpr, offsetY * dpr]
              : [1, 0, 0, 1, offsetX, offsetY]
        } as any)
        activeTask = task
        await task.promise
        if (cancelled) return
        if (dark) invertNeutralPixels(canvas)
        let nextRects: { left: number; top: number; width: number; height: number }[] = []
        if (highlight && highlight.page === page) {
          try {
            const rects = await findHighlightRects(pdfPage, baseVp, highlight.term)
            nextRects = rects.map((r) => ({
              left: (r.x - crop.x) * scale,
              top: (r.y - crop.y) * scale,
              width: Math.max(2, r.w * scale),
              height: Math.max(2, r.h * scale)
            }))
          } catch {
            nextRects = []
          }
        }
        if (cancelled) return
        setHighlightRects(nextRects)
        renderedPageRef.current = pageNumber
        const shouldScroll = pendingScrollRef.current
        pendingScrollRef.current = false
        const el = containerRef.current
        if (el) {
          const scaleX = prevW > 0 ? outW / prevW : 1
          const scaleY = prevH > 0 ? outH / prevH : 1
          requestAnimationFrame(() => {
            if (cancelled) return
            const first = nextRects[0]
            const currentCanvas = canvasRef.current
            if (shouldScroll && first) {
              el.scrollLeft = Math.max(0, first.left + first.width / 2 - el.clientWidth / 2)
              el.scrollTop = Math.max(0, first.top - el.clientHeight * 0.25)
            } else if (anchor && samePage && currentCanvas) {
              const er = el.getBoundingClientRect()
              const cr = currentCanvas.getBoundingClientRect()
              const targetLeft = er.left + el.clientWidth / 2 - anchor.x * scaleX
              const targetTop = er.top + el.clientHeight / 2 - anchor.y * scaleY
              el.scrollLeft += cr.left - targetLeft
              el.scrollTop += cr.top - targetTop
            } else {
              el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2)
              el.scrollTop = 0
            }
          })
        }
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) {
          setError(err?.message ?? 'No se pudo renderizar la página')
        }
      }
    }
    render()
    return () => {
      cancelled = true
      activeTask?.cancel()
    }
  }, [pdf, page, zoom, containerSize.w, containerSize.h, cropMargins, dark, highlight])

  const cancelSearch = () => {
    searchTokenRef.current++
    setSearching(false)
    setSearchStatus(null)
    setSearched(false)
  }

  const closeSearch = () => {
    if (searching) cancelSearch()
    setSearchOpen(false)
  }

  const searchBook = async () => {
    const raw = query.trim()
    if (!raw || !pdf) return
    const needle = normalizeSearch(raw)
    if (!needle) return
    const token = ++searchTokenRef.current
    const out: SearchHit[] = []
    let pagesWithText = 0
    setSearching(true)
    setSearched(false)
    setSearchStatus(`Buscando en ${pdf.numPages} páginas…`)
    setSearchCapped(false)
    setSearchNoText(false)
    setResults([])
    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        if (token !== searchTokenRef.current) return
        if (pageNumber === 1 || pageNumber % 5 === 0) {
          setSearchStatus(`Buscando pág. ${pageNumber} / ${pdf.numPages}…`)
          await new Promise((resolve) => setTimeout(resolve, 0))
        }
        if (token !== searchTokenRef.current) return
        try {
          const pdfPage = await pdf.getPage(pageNumber)
          const content = await pdfPage.getTextContent()
          let text = ''
          for (const item of content.items as any[]) {
            if (!item.str) continue
            text += item.str + (item.hasEOL ? '\n' : ' ')
          }
          if (text.trim()) pagesWithText++
          const { text: norm, map } = normalizeWithMap(text)
          let index = norm.indexOf(needle)
          let perPage = 0
          while (index !== -1 && perPage < 8 && out.length < 200) {
            const origStart = map[index] ?? 0
            const endNorm = Math.min(norm.length - 1, index + needle.length - 1)
            const origEnd = (map[endNorm] ?? origStart) + 1
            const from = Math.max(0, origStart - 45)
            const to = Math.min(text.length, origEnd + 65)
            let snippet = text.slice(from, to).replace(/\s+/g, ' ').trim()
            if (from > 0) snippet = '…' + snippet
            if (to < text.length) snippet += '…'
            out.push({ page: pageNumber - 1, snippet, term: raw })
            perPage++
            index = norm.indexOf(needle, index + needle.length)
          }
          if (out.length >= 200) {
            setSearchCapped(true)
            break
          }
        } catch {
          // Skip pages whose text layer cannot be read (for example damaged ones).
        }
      }
    } catch {
      // If the document fails mid-search, show whatever was found so far.
    }
    if (token !== searchTokenRef.current) return
    setResults(out)
    setSearching(false)
    setSearchStatus(null)
    setSearched(true)
    if (out.length === 0 && pagesWithText === 0) setSearchNoText(true)
  }

  const openResult = (result: SearchHit) => {
    pendingScrollRef.current = true
    setHighlight({ page: result.page, term: result.term })
    setPage(result.page)
    setSearchOpen(false)
  }

  const openOutline = async () => {
    if (searching) cancelSearch()
    setSearchOpen(false)
    setOutlineOpen(true)
    if (outlineLoadedRef.current || !pdf) return
    setOutlineLoading(true)
    try {
      const raw = await pdf.getOutline()
      const entries: OutlineEntry[] = []
      const dests = new Map<string, any>()
      let counter = 0
      const walk = (items: any[], level: number) => {
        for (const item of items) {
          if (item && item.title && item.dest != null) {
            const id = String(counter++)
            entries.push({ id, label: String(item.title).trim() || 'Sin título', level })
            dests.set(id, item.dest)
          }
          if (Array.isArray(item?.items)) walk(item.items, level + 1)
        }
      }
      walk(Array.isArray(raw) ? raw : [], 0)
      outlineDestsRef.current = dests
      setOutlineEntries(entries)
    } catch {
      setOutlineEntries([])
    } finally {
      outlineLoadedRef.current = true
      setOutlineLoading(false)
    }
  }

  const selectOutline = async (id: string) => {
    try {
      let dest = outlineDestsRef.current.get(id)
      if (typeof dest === 'string') dest = await pdf.getDestination(dest)
      if (Array.isArray(dest) && dest[0] != null) {
        const index = await pdf.getPageIndex(dest[0])
        if (typeof index === 'number' && index >= 0) {
          setOutlineOpen(false)
          go(index)
        }
      }
    } catch {
      // Unresolvable outline destination: keep the sheet open.
    }
  }

  return (
    <div className="reader-screen">
      <header className="reader-top">
        <button className="reader-back" onClick={onBack} aria-label="Volver">
          <Icon name="back" size={22} />
        </button>
        <div className="reader-heading">
          <strong>{book.title}</strong>
          <span className="meta">{error ? 'PDF' : `PDF · PÁG. ${page + 1} / ${numPages || '…'}`}</span>
        </div>
        <div className="reader-actions">
          <button
            className={`reader-tool icon${outlineOpen ? ' is-active' : ''}`}
            onClick={openOutline}
            aria-label="Índice del libro"
            aria-expanded={outlineOpen}
            title="Índice"
          >
            <Icon name="list" />
          </button>
          <button
            className={`reader-tool icon${searchOpen ? ' is-active' : ''}`}
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            aria-label="Buscar dentro del libro"
            aria-expanded={searchOpen}
            title="Buscar"
          >
            <Icon name="search" />
          </button>
          <button
            className={`reader-tool icon${dark ? ' is-active' : ''}`}
            onClick={() => setDark((value) => !value)}
            aria-pressed={dark}
            aria-label={dark ? 'Desactivar modo oscuro' : 'Activar modo oscuro'}
            title="Modo oscuro"
          >
            <Icon name={dark ? 'sun' : 'moon'} />
          </button>
        </div>
      </header>

      {searchOpen && (
        <ReaderSearch
          query={query}
          onQuery={setQuery}
          onSubmit={searchBook}
          onClose={closeSearch}
          searching={searching}
          searched={searched}
          status={searchStatus}
          onCancel={cancelSearch}
          capped={searchCapped}
          emptyNote={
            searchNoText
              ? 'Este PDF no parece tener capa de texto (páginas escaneadas).'
              : null
          }
          hits={results.map((result, index) => ({
            key: `${result.page}-${index}`,
            label: `Pág. ${result.page + 1}`,
            snippet: result.snippet,
            onSelect: () => openResult(result)
          }))}
        />
      )}

      {error ? (
        <div className="reader-error" role="alert">
          <p>{error}</p>
          <div className="reader-error-actions">
            <button className="ghost" onClick={onBack}>Volver</button>
            <button className="primary" onClick={() => setReloadKey((key) => key + 1)}>Reintentar</button>
          </div>
        </div>
      ) : (
        <div
          className="pdf-container"
          ref={containerRef}
          onTouchStart={(event) => {
            touchStartRef.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }
          }}
          onTouchEnd={(event) => {
            const start = touchStartRef.current
            if (!start) return
            touchStartRef.current = null
            const dx = event.changedTouches[0].clientX - start.x
            const dy = event.changedTouches[0].clientY - start.y
            // When zoomed, horizontal drags belong to the scroll container.
            if (zoom > 1.01 || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return
            if (dx < 0) go(page + 1)
            else go(page - 1)
          }}
        >
          {!pdf ? (
            <div className="reader-status">Cargando PDF…</div>
          ) : (
            <div className={`pdf-page${dark ? ' is-dark' : ''}`}>
              <canvas ref={canvasRef} className="pdf-canvas" />
              {highlightRects.map((rect, index) => (
                <span
                  key={index}
                  className="pdf-highlight"
                  style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <footer className="reader-bottom pdf-footer">
        <div className="reader-row">
          <button className="reader-nav" onClick={() => go(page - 1)} disabled={page <= 0 || !pdf}>Anterior</button>
          <span className="meta">{numPages ? `${page + 1} / ${numPages}` : 'CARGANDO'}</span>
          <button className="reader-nav" onClick={() => go(page + 1)} disabled={page >= numPages - 1 || !pdf}>Siguiente</button>
        </div>
        <div className="zoom-row">
          <button className="zoom-button" onClick={() => changeZoom(-ZOOM_STEP)} disabled={zoom <= MIN_ZOOM || !pdf} aria-label="Reducir zoom">−</button>
          <span className="meta zoom-label">{Math.round(zoom * 100)}%</span>
          <button className="zoom-button" onClick={() => changeZoom(ZOOM_STEP)} disabled={zoom >= MAX_ZOOM || !pdf} aria-label="Aumentar zoom">+</button>
          <button className="zoom-reset" onClick={() => setZoom(1)} disabled={zoom === 1}>Ajustar</button>
          <button
            className={`zoom-reset${cropMargins ? ' is-active' : ''}`}
            onClick={() => setCropMargins((value) => !value)}
            aria-pressed={cropMargins}
          >
            Márgenes
          </button>
        </div>
      </footer>

      {outlineOpen && (
        <OutlineSheet
          entries={outlineEntries}
          loading={outlineLoading}
          onSelect={selectOutline}
          onClose={() => setOutlineOpen(false)}
        />
      )}
    </div>
  )
}
