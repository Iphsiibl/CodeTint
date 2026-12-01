import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

const container = document.getElementById('root')
if (!container) throw new Error('missing #root')

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

/**
 * Register the worker that keeps the app shell loadable offline.
 *
 * Production builds only: the dev server serves modules on demand, and a
 * cache in front of it would hide an edit. The URL is resolved against the
 * document's base, and the worker's scope follows its own directory, so the
 * app keeps working from any sub-path.
 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => {
      // A page without the worker still works while online: a failed
      // registration is not a reason to break it.
    })
  })
}
