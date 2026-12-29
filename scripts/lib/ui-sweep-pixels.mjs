// Pixel side of scripts/ui-sweep.mjs: PNG in, "can this label be seen" out. No browser, no dependencies.
import { inflateSync } from 'node:zlib'

/**
 * Below this a label reads as gone. WCAG asks for 3–4.5; the sweep looks for labels that merged with
 * the background, not for a style review, so the bar is low and a finding is always worth a look.
 */
export const CONTRAST_MIN = 1.6
/** A pixel belongs to the glyph when hiding the glyph changes it by at least this much (0–255 per channel). */
const INK_DELTA = 6

/** 8-bit RGB/RGBA without interlace: the only kind Chromium screenshots come in. */
export function decodePng(buf) {
  let at = 8
  let w = 0
  let h = 0
  let channels = 4
  const data = []
  while (at < buf.length) {
    const len = buf.readUInt32BE(at)
    const type = buf.toString('latin1', at + 4, at + 8)
    const body = buf.subarray(at + 8, at + 8 + len)
    if (type === 'IHDR') {
      w = body.readUInt32BE(0)
      h = body.readUInt32BE(4)
      if (body[8] !== 8 || (body[9] !== 2 && body[9] !== 6) || body[12]) throw new Error('unsupported PNG')
      channels = body[9] === 2 ? 3 : 4
    } else if (type === 'IDAT') data.push(body)
    else if (type === 'IEND') break
    at += 12 + len
  }
  const raw = inflateSync(Buffer.concat(data))
  const stride = w * channels
  const px = new Uint8Array(stride * h)
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)]
    for (let i = 0; i < stride; i++) {
      const v = raw[y * (stride + 1) + 1 + i]
      const a = i >= channels ? px[y * stride + i - channels] : 0
      const b = y ? px[(y - 1) * stride + i] : 0
      const c = y && i >= channels ? px[(y - 1) * stride + i - channels] : 0
      let p = 0
      if (filter === 1) p = a
      else if (filter === 2) p = b
      else if (filter === 3) p = (a + b) >> 1
      else if (filter === 4) {
        const e = a + b - c
        const da = Math.abs(e - a)
        const db = Math.abs(e - b)
        const dc = Math.abs(e - c)
        p = da <= db && da <= dc ? a : db <= dc ? b : c
      }
      px[y * stride + i] = (v + p) & 255
    }
  }
  return { w, h, channels, px }
}

const lin = (v) => {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
export const luminance = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)

/** WCAG contrast of two colours, 1 (the same) to 21. */
export function contrastOf(a, b) {
  const la = luminance(...a)
  const lb = luminance(...b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/**
 * Contrast of a glyph against what is behind it: the best tenth of the pixels it paints, because edges are
 * always softened. `1` — nothing changed when the glyph was hidden, so it cannot be seen at all.
 * `null` — the area is outside the picture. A hue difference counts too: red on green of equal brightness is seen.
 */
export function inkContrast(withInk, without, rect) {
  const x0 = Math.max(0, Math.floor(rect.x))
  const y0 = Math.max(0, Math.floor(rect.y))
  const x1 = Math.min(withInk.w, Math.ceil(rect.x + rect.w))
  const y1 = Math.min(withInk.h, Math.ceil(rect.y + rect.h))
  if (x1 - x0 < 2 || y1 - y0 < 2) return null
  const seen = []
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * withInk.w + x) * withInk.channels
      const j = (y * without.w + x) * without.channels
      const a = [withInk.px[i], withInk.px[i + 1], withInk.px[i + 2]]
      const b = [without.px[j], without.px[j + 1], without.px[j + 2]]
      const delta = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))
      if (delta < INK_DELTA) continue
      seen.push(Math.max(contrastOf(a, b), 1 + delta / 110))
    }
  }
  if (seen.length < 4) return 1
  seen.sort((p, q) => q - p)
  return seen[Math.floor(seen.length / 10)]
}
