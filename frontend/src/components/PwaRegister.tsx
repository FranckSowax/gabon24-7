'use client'

import { useEffect } from 'react'
import { listenForNotificationOpen } from '@/lib/notification-open'

/** Enregistre le service worker (hors-ligne, installable) et ouvre les articles des notifications touchées. Production uniquement. */
export default function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* non bloquant */ })
    }
    const stopListening = listenForNotificationOpen()
    if (document.readyState === 'complete') register()
    else window.addEventListener('load', register)
    return () => {
      window.removeEventListener('load', register)
      stopListening()
    }
  }, [])
  return null
}
