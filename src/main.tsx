import React from 'react'
import ReactDOM from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/instrument-sans/latin-400.css'
import '@fontsource/instrument-sans/latin-500.css'
import '@fontsource/instrument-sans/latin-600.css'
import '@fontsource/literata/latin-400.css'
import '@fontsource/literata/latin-600.css'
import '@fontsource/instrument-serif/latin-400.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import './styles.css'
import App from './App'
import ErrorBoundary from './ErrorBoundary'

registerSW({
  immediate: true,
  onRegisterError(error) {
    console.error('Nevero: no se pudo registrar el service worker', error)
  }
})

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)
