// Шаг при добавлении вещи в каталог: видна ли её картинка на своей карточке (пороги — src/lib/pictureCheck.ts).
//   bun run check:item RARE новая-вещь.png ещё-одна.png   — картинка с диска до загрузки в каталог, редкость первой;
//   bun run check:item ICE_WINGS GOTHIC_COAT              — вещи каталога со всеми расцветками;
//   bun run check:item                                    — всё, что появилось в каталоге после сборки пачки (bun run pack:items).
// Нужен python3 с Pillow, как и сборке пачки. Код выхода 1 — картинку надо переснять: крупнее, светлее или целиком в кадре.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { packReader, previewKey } from '../src/lib/itemPackFile.ts'
import { finishPicture, pictureFaults } from '../src/lib/pictureCheck.ts'

const RARITY = /^(COMMON|UNCOMMON|RARE|EPIC|LEGENDARY|MYTHIC|RELIC)$/
/** Лента знамени 1920×250 — не картинка карточки: её заменяет объёмный снимок (scripts/item-art-pack.mjs). */
const MAX_SIDE = 640
const args = process.argv.slice(2)
const rarity = args.find((a) => RARITY.test(a)) ?? 'COMMON'
const names = args.filter((a) => !RARITY.test(a))

function decode(bytes) {
  const code = 'import sys,io,struct;from PIL import Image;im=Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGBA");sys.stdout.buffer.write(struct.pack("<II",*im.size)+im.tobytes())'
  const r = spawnSync('python3', ['-c', code], { input: bytes, maxBuffer: 1 << 28 })
  if (r.status !== 0) throw new Error('не читается: ' + String(r.stderr).trim().split('\n').pop())
  return { w: r.stdout.readUInt32LE(0), h: r.stdout.readUInt32LE(4), px: new Uint8ClampedArray(r.stdout.subarray(8)) }
}

/** Картинки каталога: общая и своя у каждой расцветки. Знамёна профиля рисует сайт, у них карточка своя. */
async function fromCatalog(pick) {
  const { items } = await fetch('https://api.millida.net/v2/cosmetics/catalog').then((r) => r.json())
  const seen = new Set()
  return items.flatMap((c) =>
    [[c.id, c.preview, c.rarity], ...(c.variants ?? []).filter((v) => v?.name).map((v) => [v.code || c.id + '~' + v.name, v.preview, v.rarity ?? c.rarity])]
      .filter(([code, url]) => url && !c.staffOnly && c.slot !== 'BANNER' && !seen.has(url) && pick(c.id, code, url) && seen.add(url))
      .map(([name, url, rarity]) => ({ name, url, rarity })),
  )
}

const files = names.filter((n) => existsSync(n)).map((name) => ({ name, rarity, bytes: readFileSync(name) }))
const codes = names.filter((n) => !existsSync(n))
let jobs = files
if (codes.length) jobs = jobs.concat(await fromCatalog((id, code) => codes.includes(id) || codes.includes(code)))
if (!names.length) {
  const packed = new Set()
  packReader((head) => head.rows.forEach((r) => packed.add(r[2] + r[0])), () => {}).push(new Uint8Array(readFileSync(new URL('../src/data/item-art/items.bin', import.meta.url))))
  jobs = await fromCatalog((_, __, url) => !packed.has('p' + previewKey(url)))
}

let bad = 0
for (const job of jobs) {
  let verdict
  try {
    const bytes = job.bytes ?? Buffer.from(await fetch(job.url, { headers: { accept: 'image/png' } }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('CDN ответил ' + r.status)))))
    const { w, h, px } = decode(bytes)
    if (Math.max(w, h) > MAX_SIDE) verdict = 'лента крупнее карточки, покажется объёмный снимок'
    else {
      const faults = pictureFaults(finishPicture(px, w, h, job.rarity))
      if (faults.length) bad += 1
      verdict = faults.length ? 'ПЛОХО: ' + faults.join(', ') : 'хорошо'
    }
    if (job.url) await new Promise((ok) => setTimeout(ok, 350))
  } catch (e) {
    bad += 1
    verdict = 'ПЛОХО: ' + e.message
  }
  console.log(`${verdict} — ${job.name} (${job.rarity})`)
}
if (codes.length && !jobs.length) (bad += 1), console.log('ПЛОХО: в каталоге нет ' + codes.join(', '))
console.log(`проверено ${jobs.length}, плохих ${bad}`)
process.exit(bad ? 1 : 0)
