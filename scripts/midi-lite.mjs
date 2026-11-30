// Минимальный разбор стандартного MIDI-файла (формат 0/1): ноты с тиками, темп, размер. Без зависимостей.
import { readFileSync } from 'node:fs'

export function parseMidi(path) {
  const b = readFileSync(path)
  let p = 0
  const u32 = () => ((p += 4), b.readUInt32BE(p - 4))
  const u16 = () => ((p += 2), b.readUInt16BE(p - 2))
  if (b.toString('latin1', 0, 4) !== 'MThd') throw new Error('not a MIDI file')
  p = 4
  u32()
  const format = u16()
  const ntrk = u16()
  const ppq = u16()
  const tracks = []
  let tempo = 500000
  let sig = [4, 4]
  for (let t = 0; t < ntrk; t++) {
    if (b.toString('latin1', p, p + 4) !== 'MTrk') throw new Error('bad track')
    p += 4
    const end = p + u32() + 0
    const start = p
    const endAt = start + b.readUInt32BE(start - 4)
    let tick = 0
    let run = 0
    const open = new Map()
    const notes = []
    let name = ''
    const vlq = () => {
      let v = 0
      for (;;) {
        const c = b[p++]
        v = (v << 7) | (c & 127)
        if (!(c & 128)) return v
      }
    }
    while (p < endAt) {
      tick += vlq()
      let st = b[p]
      if (st < 128) st = run
      else p++
      if (st === 0xff) {
        const type = b[p++]
        const len = vlq()
        if (type === 0x51) tempo = (b[p] << 16) | (b[p + 1] << 8) | b[p + 2]
        else if (type === 0x58) sig = [b[p], 2 ** b[p + 1]]
        else if (type === 0x03) name = b.toString('latin1', p, p + len)
        p += len
      } else if (st === 0xf0 || st === 0xf7) {
        p += vlq()
      } else {
        run = st
        const hi = st & 0xf0
        const ch = st & 15
        const d1 = b[p++]
        const d2 = hi === 0xc0 || hi === 0xd0 ? 0 : b[p++]
        const key = ch * 128 + d1
        if (hi === 0x90 && d2 > 0) open.set(key, { tick, vel: d2 })
        else if (hi === 0x80 || (hi === 0x90 && d2 === 0)) {
          const o = open.get(key)
          if (o) {
            notes.push({ at: o.tick / ppq, len: (tick - o.tick) / ppq, midi: d1, ch, vel: o.vel })
            open.delete(key)
          }
        }
      }
    }
    p = endAt
    tracks.push({ name, notes: notes.sort((x, y) => x.at - y.at || y.midi - x.midi) })
  }
  return { format, ppq, bpm: 60000000 / tempo, sig, tracks }
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const noteName = (m) => NAMES[m % 12] + (Math.floor(m / 12) - 1)

if (process.argv[1]?.endsWith('midi-lite.mjs') && process.argv[2]) {
  const m = parseMidi(process.argv[2])
  console.log(process.argv[2], 'ppq', m.ppq, 'bpm', m.bpm.toFixed(0), 'sig', m.sig.join('/'))
  m.tracks.forEach((t, i) => console.log('track', i, JSON.stringify(t.name), 'notes', t.notes.length, t.notes.slice(0, 14).map((n) => noteName(n.midi) + '@' + n.at.toFixed(2) + '/' + n.len.toFixed(2)).join(' ')))
}
