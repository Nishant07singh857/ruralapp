'use client'

import * as React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import {
  Compass, ShieldAlert, ServerCrash, WifiOff, Wrench, Gauge, Home, RefreshCw, LogIn,
  HeartPulse,
} from 'lucide-react'

export type ErrorPageType = '404' | '403' | '500' | 'offline' | 'maintenance' | 'rate-limited'

interface ErrorPageProps {
  type: ErrorPageType
  onRetry?: () => void
  onGoHome?: () => void
  onLogin?: () => void
  onReload?: () => void
}

const ICONS: Record<ErrorPageType, React.ComponentType<{ className?: string }>> = {
  '404': Compass,
  '403': ShieldAlert,
  '500': ServerCrash,
  offline: WifiOff,
  maintenance: Wrench,
  'rate-limited': Gauge,
}

const TITLES: Record<ErrorPageType, string> = {
  '404': 'error.404.title',
  '403': 'error.403.title',
  '500': 'error.500.title',
  offline: 'error.offline.title',
  maintenance: 'error.maintenance.title',
  'rate-limited': 'error.rate.title',
}

const MESSAGES: Record<ErrorPageType, string> = {
  '404': 'error.404.message',
  '403': 'error.403.message',
  '500': 'error.500.message',
  offline: 'error.offline.message',
  maintenance: 'error.maintenance.message',
  'rate-limited': 'error.rate.message',
}

const ACCENT_COLORS: Record<ErrorPageType, { bg: string; fg: string; ring: string }> = {
  '404': { bg: 'bg-amber-100', fg: 'text-amber-700', ring: 'ring-amber-200' },
  '403': { bg: 'bg-rose-100', fg: 'text-rose-700', ring: 'ring-rose-200' },
  '500': { bg: 'bg-rose-100', fg: 'text-rose-700', ring: 'ring-rose-200' },
  offline: { bg: 'bg-amber-100', fg: 'text-amber-700', ring: 'ring-amber-200' },
  maintenance: { bg: 'bg-teal-100', fg: 'text-teal-700', ring: 'ring-teal-200' },
  'rate-limited': { bg: 'bg-amber-100', fg: 'text-amber-700', ring: 'ring-amber-200' },
}

export function ErrorPage({ type, onRetry, onGoHome, onLogin, onReload }: ErrorPageProps) {
  const t = useT()
  const Icon = ICONS[type]
  const colors = ACCENT_COLORS[type]

  const handleGoHome = onGoHome ?? (() => {
    if (typeof window !== 'undefined') {
      // Intentional full-page navigation for error recovery (not client-side nav)
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = '/'
    }
  })
  const handleReload = onReload ?? (() => {
    if (typeof window !== 'undefined') {
      // Loop guard: prevent more than 2 reloads within 10 seconds
      const key = 'swasth-reload-guard'
      const now = Date.now()
      const prev = Number(sessionStorage.getItem(key) || '0')
      if (now - prev < 10000) {
        // Too many reloads — stop to break the loop
        console.warn('[ErrorPage] Reload suppressed to prevent infinite loop')
        return
      }
      sessionStorage.setItem(key, String(now))
      window.location.reload()
    }
  })

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4 py-10">
      <Card className="max-w-md w-full text-center border-border/60 shadow-lg">
        <CardContent className="p-8 space-y-4">
          <div className={`mx-auto h-16 w-16 rounded-full ${colors.bg} ${colors.fg} flex items-center justify-center ring-4 ${colors.ring}`}>
            <Icon className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{t(TITLES[type])}</h1>
          <p className="text-sm text-muted-foreground">{t(MESSAGES[type])}</p>
          <div className="flex flex-wrap gap-2 justify-center pt-2">
            {(type === 'offline' || type === '500' || type === 'rate-limited') && (
              <Button variant="default" onClick={onRetry ?? handleReload}>
                <RefreshCw className="h-4 w-4 mr-1.5" />
                {t('error.retry')}
              </Button>
            )}
            <Button variant="outline" onClick={handleGoHome}>
              <Home className="h-4 w-4 mr-1.5" />
              {t('error.goHome')}
            </Button>
            <Button variant="ghost" onClick={handleReload}>
              <RefreshCw className="h-4 w-4 mr-1.5" />
              {t('error.reload')}
            </Button>
            {onLogin && (
              <Button variant="ghost" onClick={onLogin}>
                <LogIn className="h-4 w-4 mr-1.5" />
                {t('error.login')}
              </Button>
            )}
          </div>
          <div className="text-[11px] text-muted-foreground flex items-center justify-center gap-1.5 pt-3 border-t">
            <HeartPulse className="h-3 w-3 text-primary" />
            {t('app.name')} · {t('app.tagline')}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// Convenience wrappers for use as a top-level screen (with footer / header)
export function ErrorPageScreen({ type, onRetry, onGoHome, onLogin }: ErrorPageProps) {
  const t = useT()
  const setSession = useAppStore((s) => s.setSession)
  const defaultLogin = () => setSession(null)

  return (
    <div className="min-h-screen app-sticky-footer-wrapper bg-gradient-to-br from-emerald-50 via-background to-teal-50">
      <header className="border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
            <HeartPulse className="h-5 w-5" />
          </div>
          <div>
            <div className="font-semibold tracking-tight">{t('app.name')}</div>
            <div className="text-xs text-muted-foreground">{t('app.tagline')}</div>
          </div>
        </div>
      </header>
      <main className="flex-1">
        <ErrorPage type={type} onRetry={onRetry} onGoHome={onGoHome} onLogin={onLogin ?? defaultLogin} />
      </main>
      <footer className="border-t border-border/60 py-4 text-center text-xs text-muted-foreground mt-auto">
        {t('footer.made')} · <span className="font-medium">Swasth Network</span> · {new Date().getFullYear()}
      </footer>
    </div>
  )
}

// React error boundary class component
interface ErrorBoundaryState {
  hasError: boolean
  error?: Error
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary] uncaught:', error, info)
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: undefined })
  }

  render() {
    if (this.state.hasError) {
      return <ErrorPage type="500" onRetry={this.handleRetry} />
    }
    return this.props.children
  }
}

// Hook to detect offline state for >5s
export function useOfflineFor(seconds = 5): boolean {
  const [offline, setOffline] = React.useState(false)
  const [sinceOffline, setSinceOffline] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const update = () => {
      if (!navigator.onLine) {
        setSinceOffline((prev) => prev ?? Date.now())
      } else {
        setSinceOffline(null)
      }
    }
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    const interval = setInterval(() => {
      if (sinceOffline != null) {
        setOffline(Date.now() - sinceOffline >= seconds * 1000)
      } else {
        setOffline(false)
      }
    }, 500)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      clearInterval(interval)
    }
  }, [seconds, sinceOffline])
  return offline
}
