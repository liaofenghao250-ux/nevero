import { useEffect, useState } from 'react'

const READER_DARK_KEY = 'nevero.readerDark'

/** Device-wide reader color preference, shared by the PDF and EPUB readers. */
export function useReaderDark() {
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem(READER_DARK_KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(READER_DARK_KEY, dark ? '1' : '0')
    } catch {
      // Storage can be blocked in private mode; the toggle still works for this session.
    }
  }, [dark])

  return [dark, setDark] as const
}
