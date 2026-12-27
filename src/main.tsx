import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Providers } from './app/providers'
import { startUpdates } from './lib/app-update'
import { trackVisibleArea } from './lib/visible-area'
import './index.css'

startUpdates()
trackVisibleArea()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers />
  </StrictMode>,
)
