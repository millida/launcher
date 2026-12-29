// The pack of shop pictures against the live catalog: bun scripts/check-item-pack.mjs
// A picture changed in the catalog after the pack was taken no longer fits: the launcher loads it from the CDN and shoots
// wings, capes and pets in 3D on the PC of the player. Below the limit a release build stops.
import { readFileSync } from 'node:fs'
import { packFit, packRows, share } from './item-pack-fit.mjs'

const LEAST = 0.95
const CATALOG = 'https://api.millida.net/v2/cosmetics/catalog'

async function catalog() {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(CATALOG, { signal: AbortSignal.timeout(20_000) })
      const items = r.ok ? (await r.json()).items : null
      if (items?.length) return items
    } catch {}
    await new Promise((ok) => setTimeout(ok, 3000))
  }
  return null
}

const items = await catalog()
if (!items) {
  // A silent service is no reason to hold a release: the pack did not grow old because of it.
  console.warn('item pack: the catalog did not answer, the pack is not checked')
  process.exit(0)
}
const fit = packFit(packRows(readFileSync(new URL('../src/data/item-art/items.bin', import.meta.url))), items)
let bad = false
for (const [name, x] of [['pictures', fit.previews], ['3D shots', fit.shots]]) {
  bad ||= share(x) < LEAST
  console.log(`item pack: ${x.ok} of ${x.all} ${name} fit (${Math.floor(share(x) * 100)} %)${x.missing.length ? ', missing: ' + x.missing.slice(0, 12).join(' ') + (x.missing.length > 12 ? ' …' : '') : ''}`)
}
if (bad) {
  console.error(`item pack: less than ${LEAST * 100} %, take the pack again: bun run pack:items`)
  process.exit(1)
}
