export function normalizeSearch(value: string): string {
  return value
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/** Normalized text plus a map from each normalized char to its index in the original. */
export function normalizeWithMap(text: string): { text: string; map: number[] } {
  let out = ''
  const map: number[] = []
  for (let i = 0; i < text.length; i++) {
    const folded = normalizeSearch(text[i])
    for (let k = 0; k < folded.length; k++) {
      out += folded[k]
      map.push(i)
    }
  }
  return { text: out, map }
}

export interface EpubSearchMatch {
  cfi: string
  excerpt: string
}

/** Accent-insensitive search across the text nodes of an epub.js section. */
export function searchSectionText(item: any, needle: string, limit = 50): EpubSearchMatch[] {
  const doc = item?.document
  const matches: EpubSearchMatch[] = []
  if (!doc || !needle) return matches
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_TEXT, null, false)
  const map: { node: Text; offset: number; rawIndex: number }[] = []
  let norm = ''
  let raw = ''
  let node: Node | null
  while ((node = walker.nextNode())) {
    const textNode = node as Text
    const value = textNode.nodeValue || ''
    if (!value) continue
    const parent = textNode.parentElement
    if (parent && parent.closest('script,style,title,head')) continue
    if (raw.length > 0) {
      raw += ' '
      norm += ' '
      map.push({ node: textNode, offset: 0, rawIndex: raw.length - 1 })
    }
    const base = raw.length
    raw += value
    for (let i = 0; i < value.length; i++) {
      const folded = normalizeSearch(value[i])
      for (let k = 0; k < folded.length; k++) {
        norm += folded[k]
        map.push({ node: textNode, offset: i, rawIndex: base + i })
      }
    }
  }
  if (!norm) return matches
  let index = norm.indexOf(needle)
  while (index !== -1 && matches.length < limit) {
    const start = map[index]
    const end = map[Math.min(map.length - 1, index + needle.length - 1)]
    try {
      const range = doc.createRange()
      range.setStart(start.node, start.offset)
      const nodeLength = end.node.nodeValue?.length ?? end.offset + 1
      range.setEnd(end.node, Math.min(nodeLength, end.offset + 1))
      const cfi = item.cfiFromRange(range)
      if (typeof cfi === 'string' && cfi) {
        const from = Math.max(0, start.rawIndex - 55)
        const to = Math.min(raw.length, end.rawIndex + needle.length + 85)
        let excerpt = raw.slice(from, to).replace(/\s+/g, ' ').trim()
        if (from > 0) excerpt = '…' + excerpt
        if (to < raw.length) excerpt += '…'
        matches.push({ cfi, excerpt })
      }
    } catch {
      // Skip a malformed range and keep searching.
    }
    index = norm.indexOf(needle, index + Math.max(1, needle.length))
  }
  return matches
}
