// Указатель к роликам: node index.mjs <ролик> <папка готового> — где в каждом файле каждый кадр, настройки декодера, звук, дорожка героя
import fs from 'node:fs'; import path from 'node:path'
const [id, dir] = process.argv.slice(2), I = JSON.parse(fs.readFileSync(path.join(id, 'info.json'))), { fps, segs } = I
const box = (b, name) => { const a = b.indexOf(name); return a < 0 ? null : b.subarray(a + 4, a - 4 + b.readUInt32BE(a - 4)) }
const rev = (x) => { let r = 0; for (let i = 0; i < 32; i++) r = (r * 2 + ((x >>> i) & 1)) >>> 0; return r }
const KIND = {
  avc: (b) => { const d = box(b, 'avcC'); return d && { codec: 'avc1.' + d.subarray(1, 4).toString('hex'), desc: d.toString('base64') } },
  hevc: (b) => { const d = box(b, 'hvcC'); if (!d) return null; let c = [...d.subarray(6, 12)]; while (c.length && !c.at(-1)) c.pop(); return { codec: `hvc1.${['', 'A', 'B', 'C'][d[1] >> 6]}${d[1] & 31}.${rev(d.readUInt32BE(2)).toString(16)}.${d[1] & 32 ? 'H' : 'L'}${d[12]}${c.map((x) => '.' + x.toString(16).toUpperCase()).join('')}`, desc: d.toString('base64') } },
  // Настройки AV1 лежат в самом ключевом кадре.
  av1: (b) => { const d = box(b, 'av1C'); return d && { codec: `av01.${d[1] >> 5}.${String(d[1] & 31).padStart(2, '0')}${d[2] & 128 ? 'H' : 'M'}.${d[2] & 64 ? 10 : '08'}`, desc: '' } },
}
const cuts = []
for (const [suffix, kind, w, h] of [['-h', 'hevc', I.w, I.h], ['-a', 'av1', I.w, I.h], ['', 'avc', 1856, 1160], ['-s', 'avc', 1280, 800], ['-m', 'avc', 848, 530]]) {
  const name = id + suffix + '.mp4', file = path.join(dir, name); if (!fs.existsSync(file)) { console.log('нет', name); continue }
  const b = fs.readFileSync(file), pk = JSON.parse(fs.readFileSync(file + '.packets.json')).packets, first = Math.min(...pk.map((p) => +p.pts_time))
  const c = { src: name, w, h, ...KIND[kind](b.subarray(0, 4e6)), off: pk.map((p) => +p.pos), len: pk.map((p) => +p.size), pts: pk.map((p) => Math.round((+p.pts_time - first) * fps)), keys: pk.flatMap((p, i) => (p.flags.startsWith('K') ? [i] : [])) }
  const bad = segs.filter((s) => !c.keys.includes(s.from) || c.pts[s.from] !== s.from); if (bad.length) throw new Error(`${name}: нет ключевого кадра в начале ${bad.map((s) => s.name)}; ключевые ${c.keys}`)
  for (const s of segs) for (let i = s.from; i < s.from + s.count; i++) if (c.pts[i] < s.from || c.pts[i] >= s.from + s.count) throw new Error(`${name}: кадр ${i} ушёл в чужой кусок`)
  if (pk.length !== I.frames) throw new Error(`${name}: кадров ${pk.length} вместо ${I.frames}`)
  cuts.push(c); console.log(name, c.codec, (b.length / 1e6).toFixed(1), 'МБ,', ((b.length * 8 * fps) / pk.length / 1e6).toFixed(1), 'Мбит/с')
}
const boom = segs.find((s) => s.name === 'boom'), r3 = (x) => Math.round(x * 1000) / 1000
const cues = I.cues.map((c) => { const f = (c.t / 1000) * fps, s = [...segs].reverse().find((s) => f >= s.from - 0.5) ?? segs[0]; const { t, ...x } = c; return { ...x, seg: s.name, t: +Math.max(0, (f - s.from) / fps).toFixed(3) } })
const FRONT = { wither: { spark: '#58c8ff', bolt: true }, end: { spark: '#ff9ab0' }, portal: { spark: '#ff8a2e' }, newyear: { spark: '#ffd27a' }, wings: { spark: '#ffe0a8' }, pets: { spark: '#d8ff8a' }, effects: { spark: '#8fb4ff', bolt: true }, capes: { spark: '#ffd27a' }, shards: { spark: '#d9a6ff' }, starter: { spark: '#d8ff8a' }, emotes: { spark: '#ff8ae0' }, hats: { spark: '#8affc0' } }   // у «Крыльев» сценами своих искр перед героем нет: они сняты в самом ролике
const pack = { v: 2, id, fps, segs, cues, focus: I.focus.filter((_, i) => i % 4 === 0).map(r3), track: I.track.body ? { ...I.track, rows: I.track.rows.map((r) => r.map((x, i) => (i < 30 ? Math.round(x * 1e4) / 1e4 : r3(x)))) } : { from: I.track.from, rate: fps / 2, rows: I.track.rows.filter((_, i) => i % 2 === 0).map((r) => r.map((x, i) => (i < 12 ? Math.round(x * 1e5) / 1e5 : r3(x)))), lights: I.track.lights }, tall: I.tall, named: r3((I.named - boom.from) / fps), front: FRONT[id], cuts, poster: id + '.jpg' }
fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(pack)); console.log('указатель', (JSON.stringify(pack).length / 1e3).toFixed(0), 'КБ, имя на', pack.named, 'с')
