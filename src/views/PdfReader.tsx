import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { BookRecord } from '../lib/db'
import './Reader.css'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

interface Props {
  book: BookRecord
  onBack: () => void
  onProgress: (page: number) => void
  onZoom: (zoom: number) => void
}

type Rect = { x: number; y: number; w: number; h: number }
type CropFrac = { x0: number; y0: number; x1: number; y1: number }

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
  const [zoom, setZoom] = useState(() => {
    const saved = book.pdfZoomV2
    return saved && saved >= MIN_ZOOM && saved <= MAX_ZOOM ? saved : 1
  })
  const [cropMargins, setCropMargins] = useState(true)
  const [containerSize, setContainerSize] = useState(() => ({
    w: window.innerWidth,
    h: Math.max(320, window.innerHeight - 240)
  }))
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const touchStartX = useRef<number | null>(null)
  const baseCropRef = useRef<{ crop: CropFrac; aspect: number } | null>(null)
  const cropCacheRef = useRef<Map<number, Rect>>(new Map())

  useEffect(() => {
    let cancelled = false
    let loadingTask: any
    baseCropRef.current = null
    cropCacheRef.current = new Map()
    async function load() {
      try {
        const data = await book.blob.arrayBuffer()
        loadingTask = pdfjsLib.getDocument({ data })
        const doc = await loadingTask.promise
        const base = await computeBaseCrop(doc)
        if (cancelled) {
          loadingTask.destroy()
          return
        }
        baseCropRef.current = base
        setPdf(doc)
        setNumPages(doc.numPages)
      } catch (err: any) {
        setError(err?.message ?? 'No se pudo abrir el PDF')
      }
    }
    load()
    return () => {
      cancelled = true
      loadingTask?.destroy()
    }
  }, [book.id])

  useEffect(() => {
    if (!pdf) return
    onProgress(page)
  }, [page])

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
    if (!pdf || !canvasRef.current) return
    let cancelled = false
    let activeTask: any = null
    const pageNumber = page + 1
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
        const el = containerRef.current
        if (el) {
          requestAnimationFrame(() => {
            if (cancelled) return
            el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2)
            el.scrollTop = 0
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
  }, [pdf, page, zoom, containerSize.w, containerSize.h, cropMargins])

  const go = (next: number) => {
    if (next < 0 || next >= numPages) return
    setPage(next)
  }

  const changeZoom = (delta: number) => {
    setZoom((current) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((current + delta) * 100) / 100)))
  }

  return (
    <div className="reader-screen">
      <header className="reader-top">
        <button className="reader-back" onClick={onBack} aria-label="Volver">←</button>
        <div className="reader-heading">
          <strong>{book.title}</strong>
          <span className="meta">{error ? 'PDF' : `PDF · PÁG. ${page + 1} / ${numPages || '…'}`}</span>
        </div>
      </header>

      <div
        className="pdf-container"
        ref={containerRef}
        onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return
          const dx = e.changedTouches[0].clientX - touchStartX.current
          touchStartX.current = null
          // When zoomed, horizontal drags belong to the scroll container.
          if (zoom > 1.01 || Math.abs(dx) < 50) return
          if (dx < 0) go(page + 1)
          else go(page - 1)
        }}
      >
        {error ? (
          <div className="reader-error">{error}</div>
        ) : (
          <canvas ref={canvasRef} className="pdf-canvas" />
        )}
      </div>

      <footer className="reader-bottom pdf-footer">
        <div className="reader-row">
          <button className="reader-nav" onClick={() => go(page - 1)} disabled={page <= 0 || !pdf}>Anterior</button>
          <span className="meta">{numPages ? `${page + 1} / ${numPages}` : 'CARGANDO'}</span>
          <button className="reader-nav" onClick={() => go(page + 1)} disabled={page >= numPages - 1 || !pdf}>Siguiente</button>
        </div>
        <div className="zoom-row">
          <button className="zoom-button" onClick={() => changeZoom(-ZOOM_STEP)} disabled={zoom <= MIN_ZOOM} aria-label="Reducir zoom">−</button>
          <span className="meta zoom-label">{Math.round(zoom * 100)}%</span>
          <button className="zoom-button" onClick={() => changeZoom(ZOOM_STEP)} disabled={zoom >= MAX_ZOOM} aria-label="Aumentar zoom">+</button>
          <button className="zoom-reset" onClick={() => setZoom(1)} disabled={zoom === 1}>Ajustar</button>
          <button
            className={`zoom-reset${cropMargins ? ' is-active' : ''}`}
            onClick={() => setCropMargins((v) => !v)}
            aria-pressed={cropMargins}
          >
            Márgenes
          </button>
        </div>
      </footer>
    </div>
  )
}
