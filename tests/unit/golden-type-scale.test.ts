import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * GOLDEN RATIO 1.618 type scale gate (2026-12-29, owner direction):
 * decide the main heading first, divide by 1.618 for smaller sizes,
 * multiply by 1.618 for larger. Laptop chain 68 -> 42 -> 26 -> 16,
 * mobile chain 53 -> 32 -> 20 -> 16 (reading floor). Every font
 * size in the app is one ladder step; no random sizes may return.
 */
const LADDER_PX = [12, 14, 16, 18, 20, 26, 32, 42, 53, 68, 110]

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(tsx|ts|css)$/.test(name)) out.push(p)
  }
  return out
}

describe('golden ratio 1.618 type scale', () => {
  it('major steps divide by ~1.618 (laptop 68/42/26/16, mobile 53/32/20)', () => {
    for (const [big, small] of [[68, 42], [42, 26], [26, 16], [53, 32], [32, 20]] as const) {
      expect(big / small).toBeGreaterThan(1.58)
      expect(big / small).toBeLessThan(1.66)
    }
  })

  it('tokens in globals-base.css are exactly the ladder', () => {
    const css = readFileSync('src/app/globals-base.css', 'utf8')
    const tokens = [...css.matchAll(/--text-(?:2xs|xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|7xl):\s*([0-9.]+)rem/g)]
      .map((m) => Math.round(parseFloat(m[1]) * 16))
    expect(tokens).toEqual([12, 14, 16, 16, 18, 20, 26, 32, 42, 53, 68, 110])
  })

  it('no arbitrary text-[size] classes anywhere in src', () => {
    const offenders: string[] = []
    for (const file of walk('src')) {
      const s = readFileSync(file, 'utf8')
      if (/text-\[[0-9.]+(rem|px)\]/.test(s) || /text-\[clamp\(/.test(s)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })

  it('every inline/CSS font-size is a ladder step', () => {
    const offenders: string[] = []
    for (const file of walk('src')) {
      const s = readFileSync(file, 'utf8')
      for (const m of s.matchAll(/fontSize:\s*([0-9.]+)/g)) {
        if (!LADDER_PX.includes(parseFloat(m[1]))) offenders.push(`${file}: fontSize ${m[1]}`)
      }
      for (const m of s.matchAll(/font-size:\s*([0-9.]+)(px|rem)/g)) {
        const px = m[2] === 'rem' ? parseFloat(m[1]) * 16 : parseFloat(m[1])
        if (!LADDER_PX.includes(Math.round(px))) offenders.push(`${file}: font-size ${m[0]}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
