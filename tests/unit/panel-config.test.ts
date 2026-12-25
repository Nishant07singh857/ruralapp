import { describe, expect, it, vi, beforeEach } from 'vitest'

const store = new Map<string, string>()
vi.mock('@/lib/db', () => ({
  db: {
    $queryRaw: async (_strings: any, key: string) =>
      store.has(key) ? [{ value: store.get(key) }] : [],
    $executeRaw: async (_strings: any, key: string, value: string) => {
      store.set(key, value)
      return 1
    },
  },
}))

import { isAshaPanelEnabled, setAshaPanelEnabled } from '@/lib/panel-config'

describe('ASHA panel admin switch', () => {
  beforeEach(() => store.clear())
  it('defaults enabled, admin can disable and re-enable (data preserved)', async () => {
    expect(await isAshaPanelEnabled()).toBe(true)
    await setAshaPanelEnabled(false, 'admin-1')
    expect(await isAshaPanelEnabled()).toBe(false)
    await setAshaPanelEnabled(true, 'admin-1')
    expect(await isAshaPanelEnabled()).toBe(true)
  })
})
