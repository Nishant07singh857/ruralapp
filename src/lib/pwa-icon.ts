// PWA PNG icons, rendered on demand from the SVG mark.
//
// Why not static files in public/icons/? The manifest + apple-touch-icon
// referenced icon-192.png / icon-512.png / icon-maskable-512.png, but the
// PNGs were never in the repo (binary assets cannot ride the GitHub
// connector snapshot push), so installability checks 404'd in production.
// Rendering from the same SVG geometry with sharp (already a dependency
// for Next image optimization) keeps one source of truth, no binaries in
// git, and the response carries the immutable /icons/* cache header from
// next.config.ts. Rendered buffers are memoized per process.
import sharp from 'sharp'

// Geometry identical to public/icons/icon.svg (rounded) and
// public/icons/icon-maskable.svg (full-bleed). Keep in sync.
function markSvg(maskable: boolean): string {
  const rx = maskable ? '' : ' rx="112"'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512"${rx} fill="#0E6B4F"/><path d="M156 416V256c0-96 50-160 100-160s100 64 100 160v160Z" fill="#FBF6EC"/><circle cx="256" cy="178" r="27" fill="#D9A441"/><path d="M236 234h40v42h42v40h-42v62h-40v-62h-42v-40h42Z" fill="#0E6B4F"/><rect x="118" y="416" width="276" height="19" rx="9.5" fill="#D9A441"/></svg>`
}

const cache = new Map<string, Promise<Buffer>>()

export function renderPwaIcon(size: number, maskable = false): Promise<Buffer> {
  const key = `${size}:${maskable ? 'maskable' : 'any'}`
  let hit = cache.get(key)
  if (!hit) {
    hit = sharp(Buffer.from(markSvg(maskable)))
      .resize(size, size)
      .png()
      .toBuffer()
    cache.set(key, hit)
  }
  return hit
}

export async function pwaIconResponse(size: number, maskable = false): Promise<Response> {
  const png = await renderPwaIcon(size, maskable)
  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Content-Length': String(png.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  })
}
