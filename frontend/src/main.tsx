import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { queryClient } from './lib/queryClient'
import { Toaster } from '@/components/ui/sonner'
import { ThemeApplier } from '@/hooks/useSite'
import { App as NativeApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void (async () => {
      const version = 'kapaglobal-v3'
      const registration = await navigator.serviceWorker.getRegistration('/')
      const currentScript = registration?.active?.scriptURL
        || registration?.waiting?.scriptURL
        || registration?.installing?.scriptURL

      if (registration && !currentScript?.includes(`pwa=${version}`)) {
        await registration.unregister()
        const oldCaches = await caches.keys()
        await Promise.all(
          oldCaches
            .filter((name) => name.startsWith('kapaglobal-pwa-'))
            .map((name) => caches.delete(name)),
        )
      }

      await navigator.serviceWorker.register(`/sw.js?pwa=${version}`, { updateViaCache: 'none' })
    })().catch((error: unknown) => {
      console.error('Service worker registration failed', error)
    })
  })
}

if (Capacitor.isNativePlatform()) {
  void NativeApp.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) {
      window.history.back()
    } else {
      void NativeApp.exitApp()
    }
  }).catch((error: unknown) => {
    console.error('Android back-button handler registration failed', error)
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ThemeApplier />
        <App />
        <Toaster />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
