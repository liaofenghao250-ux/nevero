import { useCallback, useEffect, useState } from 'react'
import { formatSize } from '../lib/format'
import { useReaderDark } from '../lib/readerPrefs'

interface Props {
  canInstall: boolean
  onInstall: () => void
}

const APP_VERSION = '1.0.0'

export default function SettingsView({ canInstall, onInstall }: Props) {
  const [dark, setDark] = useReaderDark()
  const [storage, setStorage] = useState<{ usage?: number; quota?: number; persisted?: boolean }>({})

  const loadStorage = useCallback(async () => {
    try {
      const estimate = await navigator.storage?.estimate?.()
      const persisted = await navigator.storage?.persisted?.()
      setStorage({ usage: estimate?.usage, quota: estimate?.quota, persisted })
    } catch {
      // Storage estimate is not available in every browser/WebView.
    }
  }, [])

  useEffect(() => {
    loadStorage()
  }, [loadStorage])

  const askPersist = async () => {
    try {
      await navigator.storage?.persist?.()
    } catch {
      // Ignore and just refresh the status.
    }
    loadStorage()
  }

  const storageText =
    storage.usage != null
      ? `${formatSize(storage.usage)} usados${storage.quota ? ` de ${formatSize(storage.quota)}` : ''} · ${
          storage.persisted ? 'protegido contra borrado automático' : 'sin protección'
        }`
      : 'Calculando…'

  return (
    <div className="screen settings-screen">
      <header className="screen-header">
        <div>
          <h1>Ajustes</h1>
          <p className="meta">NEVERO PWA · {APP_VERSION}</p>
        </div>
      </header>

      {canInstall && (
        <div className="install-card">
          <div>
            <strong>Instala Nevero</strong>
            <p>Ábrela desde la pantalla de inicio y úsala sin conexión.</p>
          </div>
          <button className="primary small" onClick={onInstall}>Instalar</button>
        </div>
      )}

      <section>
        <h2 className="section-label">LECTOR</h2>
        <div className="settings-row">
          <div>
            <strong>Modo oscuro en PDF</strong>
            <p>Invierte el papel para leer de noche.</p>
          </div>
          <button
            className={`switch${dark ? ' is-on' : ''}`}
            role="switch"
            aria-checked={dark}
            aria-label="Modo oscuro en PDF"
            onClick={() => setDark(!dark)}
          >
            <span className="switch-track"><span className="switch-knob" /></span>
          </button>
        </div>
        <div className="settings-row">
          <div>
            <strong>Tema y letra en EPUB</strong>
            <p>Se cambian dentro del libro con el botón Aa.</p>
          </div>
        </div>
      </section>

      <section>
        <h2 className="section-label">DATOS</h2>
        <div className="settings-row">
          <div>
            <strong>Almacenamiento</strong>
            <p>{storageText}</p>
          </div>
          {storage.persisted === false && (
            <button className="ghost small" onClick={askPersist}>Proteger</button>
          )}
        </div>
        <div className="settings-row">
          <div>
            <strong>Biblioteca local</strong>
            <p>Los libros se guardan solo en este dispositivo; no hay copia en la nube.</p>
          </div>
        </div>
      </section>

      <section>
        <h2 className="section-label">ACERCA DE</h2>
        <div className="settings-row">
          <div>
            <strong>Nevero</strong>
            <p>Versión {APP_VERSION} · Lector personal de PDF y EPUB.</p>
          </div>
        </div>
      </section>
    </div>
  )
}
