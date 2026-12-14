interface Props {
  canInstall: boolean
  onInstall: () => void
}

const SECTIONS = [
  {
    label: 'LECTURA',
    rows: [
      ['Lectura', 'Tema, tipografía, márgenes y paso de página'],
      ['Voz', 'TTS del sistema y audio pregrabado'],
      ['Diccionario y traducción', 'Apps externas para el texto seleccionado']
    ]
  },
  {
    label: 'BIBLIOTECA',
    rows: [
      ['Biblioteca', 'Carpetas, autoescaneo, formatos y papelera'],
      ['Copia', 'Crear, restaurar y destino del backup']
    ]
  },
  {
    label: 'SISTEMA',
    rows: [
      ['Accesibilidad', 'Movimiento reducido y anuncios de página'],
      ['Acerca de', 'Nevero PWA · versión 0.1.0']
    ]
  }
]

export default function SettingsView({ canInstall, onInstall }: Props) {
  return (
    <div className="screen settings-screen">
      <header className="screen-header">
        <div>
          <h1>Ajustes</h1>
          <p className="meta">NEVERO PWA 0.1</p>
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

      {SECTIONS.map((section) => (
        <section key={section.label}>
          <h2 className="section-label">{section.label}</h2>
          {section.rows.map(([title, subtitle]) => (
            <div className="settings-row" key={title}>
              <div>
                <strong>{title}</strong>
                <p>{subtitle}</p>
              </div>
              <span className="chevron" aria-hidden="true">›</span>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
