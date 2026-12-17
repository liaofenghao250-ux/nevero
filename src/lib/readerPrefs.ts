import { useEffect, useState } from 'react'

const READER_DARK_KEY = 'nevero.readerDark'
const EPUB_THEME_KEY = 'nevero.epubTheme'
const EPUB_FONT_KEY = 'nevero.epubFontSize'

export type EpubTheme = 'paper' | 'sepia' | 'dark'

export const EPUB_FONT_MIN = 85
export const EPUB_FONT_MAX = 145
export const EPUB_FONT_STEP = 10

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage can be blocked in private mode; the preference still works for this session.
  }
}

/** Device-wide PDF dark preference. */
export function useReaderDark() {
  const [dark, setDark] = useState(() => readStored(READER_DARK_KEY) === '1')

  useEffect(() => {
    writeStored(READER_DARK_KEY, dark ? '1' : '0')
  }, [dark])

  return [dark, setDark] as const
}

/** EPUB theme and text size, persisted on the device. */
export function useEpubPrefs() {
  const [theme, setTheme] = useState<EpubTheme>(() => {
    const stored = readStored(EPUB_THEME_KEY)
    if (stored === 'paper' || stored === 'sepia' || stored === 'dark') return stored
    return readStored(READER_DARK_KEY) === '1' ? 'dark' : 'paper'
  })
  const [fontSize, setFontSize] = useState(() => {
    const stored = Number(readStored(EPUB_FONT_KEY))
    if (Number.isFinite(stored) && stored >= EPUB_FONT_MIN && stored <= EPUB_FONT_MAX) {
      return Math.round(stored)
    }
    return 100
  })

  useEffect(() => {
    writeStored(EPUB_THEME_KEY, theme)
  }, [theme])

  useEffect(() => {
    writeStored(EPUB_FONT_KEY, String(fontSize))
  }, [fontSize])

  return { theme, setTheme, fontSize, setFontSize } as const
}
