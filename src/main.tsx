import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Varela Round — self-hosted rounded sans-serif used by the app
// wordmark. Imported here (not via @import in index.css) so Vite
// inlines the font file into the bundle and the app remains
// single-file / offline-capable.
import '@fontsource/varela-round/400.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
