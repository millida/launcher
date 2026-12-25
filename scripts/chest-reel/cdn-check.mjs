// Сверка залитого с описью: node cdn-check.mjs <manifest.json> [https://cdn.millida.net/chest-reels/]
import { createHash } from 'node:crypto'
import fs from 'node:fs'

const m = JSON.parse(fs.readFileSync(process.argv[2])), base = process.argv[3] ?? 'https://cdn.millida.net/' + m.prefix
let ok = 0
for (const f of m.files) {
  const r = await fetch(base + f.path, { headers: { Origin: 'http://tauri.localhost' } }).catch((e) => ({ ok: false, status: e.message, headers: new Headers() }))
  const b = r.ok ? Buffer.from(await r.arrayBuffer()) : null
  const bad = !b ? 'ответ ' + r.status : b.length !== f.size ? 'размер' : createHash('sha256').update(b).digest('hex') !== f.sha256 ? 'содержимое' : r.headers.get('access-control-allow-origin') !== '*' ? 'нет доступа с других адресов' : ''
  if (bad) console.log(f.path, bad)
  else ok++
}
// Плееру нужна середина файла.
const v = m.files.find((f) => f.path.endsWith('.mp4')), part = await fetch(base + v.path, { headers: { Range: 'bytes=1000-1999' } }).catch(() => null)
console.log(`в порядке ${ok} из ${m.files.length}; кусок файла: ${part?.status === 206 ? 'отдаёт' : 'НЕ отдаёт'}`)
process.exit(ok === m.files.length && part?.status === 206 ? 0 : 1)
