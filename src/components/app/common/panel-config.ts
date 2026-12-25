'use client'

import * as React from 'react'
import { api } from '@/lib/api-client'

/** ASHA panel switch (admin Settings). Defaults enabled until loaded. */
export function useAshaPanelEnabled(): { enabled: boolean; loaded: boolean; setEnabled: (v: boolean) => Promise<void> } {
  const [enabled, setEnabledState] = React.useState(true)
  const [loaded, setLoaded] = React.useState(false)
  React.useEffect(() => {
    let cancelled = false
    api.get<{ ashaPanelEnabled: boolean }>('/panel-config')
      .then((r) => { if (!cancelled) { setEnabledState(r.ashaPanelEnabled !== false); setLoaded(true) } })
      .catch(() => { if (!cancelled) setLoaded(true) })
    return () => { cancelled = true }
  }, [])
  const setEnabled = React.useCallback(async (v: boolean) => {
    const prev = enabled
    setEnabledState(v)
    try {
      await api.patch('/panel-config', { ashaPanelEnabled: v })
    } catch (e) {
      setEnabledState(prev)
      throw e
    }
  }, [enabled])
  return { enabled, loaded, setEnabled }
}
