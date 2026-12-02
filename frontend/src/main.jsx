import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { primeServerTime } from './lib/serverTime'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api'

// Sync with the server clock first so the first render never uses the device time.
primeServerTime(API_URL).finally(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
