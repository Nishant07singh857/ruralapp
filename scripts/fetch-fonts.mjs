#!/usr/bin/env node
// Fetch the self-hosted Indic font subsets at BUILD time.
//
// globals.css declares @font-face for public/fonts/noto-<script>-400.woff2
// (10 variable-font files), but the woff2 binaries were never committed
// (binary assets cannot ride the GitHub connector snapshot push), so
// production 404'd every font and fell back to system stacks. This script
// downloads the exact Noto Sans subsets (OFL 1.1, see public/fonts/OFL.txt)
// from Google Fonts CSS API into public/fonts/ before `next build` copies
// public/ into the standalone output. Files are gitignored.
//
// Fail-soft by design: any network/parse failure warns and exits 0 —
// the build must never break because fonts could not be fetched; the
// CSS font-display:swap + system Indic fallback stack still renders.
// Already-present files are skipped, so repeat builds are offline-fast.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// script (file stem + Google subset name) -> Google family
export const FONT_FAMILIES = {
  latin: 'Inter',
  devanagari: 'Noto Sans Devanagari',
  bengali: 'Noto Sans Bengali',
  tamil: 'Noto Sans Tamil',
  telugu: 'Noto Sans Telugu',
  kannada: 'Noto Sans Kannada',
  malayalam: 'Noto Sans Malayalam',
  gujarati: 'Noto Sans Gujarati',
  gurmukhi: 'Noto Sans Gurmukhi',
  oriya: 'Noto Sans Oriya',
}
// One variable-font file per script; globals.css declares
// font-weight: 400 800 on each. Latin is Inter (variable weight axis
// only — the Linear/Stripe-class UI face: tight display tracking,
// tabular figures). The optical-size axis is deliberately NOT fetched:
// it inflated the preloaded latin file 48 KB -> 73 KB on the LCP path
// for a barely-visible cut difference at UI sizes. Indic scripts stay
// Noto Sans per-script subsets, downloaded by the browser only when
// that script renders.
export const FONT_WEIGHTS = [400]

// Premium display serif pair for headings ("Swasth Display" in
// globals-base.css): Fraunces variable (Latin, OFL) + Tiro Devanagari
// Hindi (Devanagari headings, OFL). Same fail-soft contract: if the
// fetch fails, headings fall back to Swasth Sans / Georgia serif.
export const DISPLAY_FONTS = [
  {
    file: 'fraunces-latin-var.woff2',
    subset: 'latin',
    cssUrl:
      'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500..700&display=swap',
  },
  {
    file: 'tiro-devanagari-400.woff2',
    subset: 'devanagari',
    cssUrl:
      'https://fonts.googleapis.com/css2?family=Tiro+Devanagari+Hindi&display=swap',
  },
]

/** Parse one family's css2 response into { subset: { weight: woff2Url } }. */
export function parseFontCss(css) {
  const out = {}
  const blockRe = /\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]+)\}/g
  for (const m of css.matchAll(blockRe)) {
    const [, subset, body] = m
    const weight = Number(body.match(/font-weight:\s*(\d+)/)?.[1])
    const url = body.match(/url\((https:[^)]+\.woff2)\)/)?.[1]
    if (!weight || !url) continue
    ;(out[subset] ??= {})[weight] = url
  }
  return out
}

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

async function main() {
  const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'fonts')
  mkdirSync(outDir, { recursive: true })
  let fetched = 0
  let present = 0
  for (const [script, family] of Object.entries(FONT_FAMILIES)) {
    const fileFor = (w) =>
      script === 'latin' ? 'inter-latin-var.woff2' : `noto-${script}-${w}.woff2`
    const wanted = FONT_WEIGHTS.filter((w) => !existsSync(join(outDir, fileFor(w))))
    if (wanted.length === 0) {
      present += FONT_WEIGHTS.length
      continue
    }
    try {
      const cssUrl =
        script === 'latin'
          ? 'https://fonts.googleapis.com/css2?family=Inter:wght@400..800&display=swap'
          : `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@400;700&display=swap`
      const css = await (await fetch(cssUrl, { headers: { 'User-Agent': UA } })).text()
      const subsets = parseFontCss(css)
      for (const w of wanted) {
        const url = subsets[script]?.[w]
        if (!url) throw new Error(`no ${script} subset @${w} in css2 response`)
        const buf = Buffer.from(await (await fetch(url)).arrayBuffer())
        if (buf.subarray(0, 4).toString('latin1') !== 'wOF2') {
          throw new Error(`downloaded ${script}-${w} is not woff2`)
        }
        writeFileSync(join(outDir, fileFor(w)), buf)
        fetched += 1
      }
    } catch (err) {
      console.warn(`[fonts] ${family}: ${err.message} — keeping system-font fallback`)
    }
  }
  for (const d of DISPLAY_FONTS) {
    if (existsSync(join(outDir, d.file))) { present += 1; continue }
    try {
      const css = await (await fetch(d.cssUrl, { headers: { 'User-Agent': UA } })).text()
      const url = Object.values(parseFontCss(css)[d.subset] ?? {})[0]
      if (!url) throw new Error(`no ${d.subset} subset in css2 response`)
      const buf = Buffer.from(await (await fetch(url)).arrayBuffer())
      if (buf.subarray(0, 4).toString('latin1') !== 'wOF2') throw new Error(`${d.file} is not woff2`)
      writeFileSync(join(outDir, d.file), buf)
      fetched += 1
    } catch (err) {
      console.warn(`[fonts] display ${d.file}: ${err.message} — keeping serif fallback`)
    }
  }
  console.log(`[fonts] ${fetched} fetched, ${present} already present (public/fonts)`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => console.warn(`[fonts] skipped: ${err.message}`))
}
