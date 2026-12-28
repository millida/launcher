import { artMount } from '../src/lib/itemArtStore.ts'
import { previewKey } from '../src/lib/itemPackFile.ts'

/** Things that are never shot in 3D (itemArtLazy.ts, ART_FLAT): the pack has no shot of them either. */
const NO_SHOT = new Set(['PUPPY', 'MILLIDA_GREAT_DRAGON_WINGS', 'MILLIDA_STELLAR_HAT'])

/** The head of the pack: «MIP1», length, JSON (src/lib/itemPackFile.ts). */
export function packRows(file) {
  if (file.readUInt32LE(0) !== 0x3150494d) throw new Error('not an item pack')
  return JSON.parse(file.subarray(8, 8 + file.readUInt32LE(4)).toString('utf8')).rows
}

/**
 * How many shop cards have a fitting picture in the pack. Without one the card goes to the CDN, and wings, capes and pets
 * are shot in 3D on the PC of the player while the shop is being scrolled.
 */
export function packFit(rows, catalog) {
  const previews = new Set(rows.filter((r) => r[2] === 'p').map((r) => r[0]))
  const shots = new Map(rows.filter((r) => r[2] === 'a').map((r) => [r[0], r[3]]))
  const fit = { previews: { all: 0, ok: 0, missing: [] }, shots: { all: 0, ok: 0, missing: [] } }
  const count = (to, ok, id) => {
    to.all++
    if (ok) to.ok++
    else to.missing.push(id)
  }
  for (const c of catalog) {
    if (c.staffOnly || !c.preview) continue
    const key = previewKey(c.preview)
    count(fit.previews, previews.has(key), c.id)
    if (artMount(c.slot) !== 'solo' || !c.model || NO_SHOT.has(c.id)) continue
    const of = shots.get(c.id)
    count(fit.shots, shots.has(c.id) && (!of || of === key), c.id)
  }
  return fit
}

export const share = (x) => (x.all ? x.ok / x.all : 1)
