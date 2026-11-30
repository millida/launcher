// Рендер новогодней 8-bit музыки лобби из MIDI общественного достояния (CC0, Wikimedia Commons):
//   Jingle Bells.mid (припев и куплет Пьерпонта, 1857), We Wish You A Merry Christmas.mid (традиционная).
// Лидер pulse 25 %, вторая партия pulse 12,5 %, бас triangle, ударные noise, бубенцы саней на каждую долю,
// глокеншпиль на акцентах. Порядок: припев Jingle Bells -> We Wish You a Merry Christmas -> припев Jingle Bells (петля).
// Запуск: node scripts/render-festive-chip.mjs out.wav [--check]
//   ffmpeg -i out.wav -af loudnorm=I=-22:TP=-2,aresample=44100 -ac 1 -c:a libvorbis -q:a 3 public/music/chip-christmas.ogg
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { parseMidi, noteName } from './midi-lite.mjs'

const dir = join(dirname(fileURLToPath(import.meta.url)), 'festive-midi')
const SR = 44100
const BPM = 152
const BEAT = 60 / BPM
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12)

const jb = parseMidi(join(dir, 'Jingle_Bells.mid'))
const ww = parseMidi(join(dir, 'We_Wish_You_A_Merry_Christmas.mid'))

/** Отрезок MIDI: ноты дорожки track в [from, to) сдвинуты так, чтобы from стал out0 (в долях). */
const cut = (m, track, from, to, out0, clipEnd = true) =>
  m.tracks[track].notes
    .filter((n) => n.at >= from - 1e-6 && n.at < to - 1e-6)
    .map((n) => ({ ...n, at: n.at - from + out0, len: clipEnd ? Math.min(n.len, to - n.at) : n.len }))

// Раскладка по долям выходного времени
const CH_A = [1, 65] // припев Jingle Bells, первый раз
const CH_B = [129, 193] // припев Jingle Bells, второй раз (финал на тонике)
const WW = [1, 49] // We Wish You a Merry Christmas: «We wish you…» и «Good tidings…»
const t1 = 0
const t2 = t1 + (CH_A[1] - CH_A[0])
const t3 = t2 + (WW[1] - WW[0])
const TOTAL = t3 + (CH_B[1] - CH_B[0])

const lead = [...cut(jb, 1, CH_A[0], CH_A[1], t1), ...cut(ww, 1, WW[0], WW[1], t2), ...cut(jb, 1, CH_B[0], CH_B[1], t3)]
const second = [...cut(jb, 2, CH_A[0], CH_A[1], t1), ...cut(ww, 2, WW[0], WW[1], t2), ...cut(jb, 2, CH_B[0], CH_B[1], t3)]
const bass = [...cut(jb, 4, CH_A[0], CH_A[1], t1), ...cut(ww, 4, WW[0], WW[1], t2), ...cut(jb, 4, CH_B[0], CH_B[1], t3)]

// Объективная проверка: первый такт мелодии из MIDI против нот, которые уйдут в рендер.
const firstBar = (arr) => arr.filter((n) => n.at < 4).map((n) => noteName(n.midi) + '@' + n.at.toFixed(2) + '/' + n.len.toFixed(2))
console.log('MIDI Jingle Bells, дорожка 1, такт 1:', firstBar(jb.tracks[1].notes.map((n) => ({ ...n, at: n.at - 1 }))).join(' '))
console.log('Рендер, лидер, такт 1:        ', firstBar(lead).join(' '))
console.log('Рендер, лидер, частоты Гц:    ', lead.filter((n) => n.at < 4).map((n) => hz(n.midi).toFixed(1)).join(' '))
console.log('MIDI We Wish, дорожка 1, затакт + такт:', ww.tracks[1].notes.slice(0, 7).map((n) => noteName(n.midi) + '@' + n.at.toFixed(2)).join(' '))
console.log('Рендер, секция We Wish:           ', lead.filter((n) => n.at >= t2 && n.at < t2 + 7).map((n) => noteName(n.midi) + '@' + (n.at - t2 + 1).toFixed(2)).join(' '))
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
const midiBar = jb.tracks[1].notes.filter((n) => n.at < 5).map((n) => n.midi)
const outBar = lead.filter((n) => n.at < 4).map((n) => n.midi)
if (!same(midiBar, outBar)) throw new Error('first bar mismatch')
console.log('первый такт совпадает с MIDI: да,', outBar.length, 'нот; темп', BPM, 'bpm; длина', (TOTAL * BEAT).toFixed(1), 'с')

const total = Math.ceil((TOTAL + 4) * BEAT * SR)
const out = new Float32Array(total)
const grid = (t) => Math.round(t * SR)

function pulse(t0, dur, f, duty, vol, decay, buf = out) {
  const s0 = grid(t0)
  const n = Math.floor(dur * SR)
  let ph = 0
  for (let i = 0; i < n; i++) {
    const t = i / SR
    ph += f / SR
    ph -= Math.floor(ph)
    const env = Math.min(1, i / 50) * Math.min(1, (n - i) / 120) * Math.exp(-t * decay)
    const v = Math.round((ph < duty ? 1 : -1) * env * 15) / 15 // 4-битная громкость, как у NES
    if (s0 + i < total) buf[s0 + i] += v * vol
  }
}
function tri(t0, dur, f, vol) {
  const s0 = grid(t0)
  const n = Math.floor(dur * SR)
  let ph = 0
  for (let i = 0; i < n; i++) {
    ph += f / SR
    ph -= Math.floor(ph)
    const v = Math.round((ph < 0.5 ? ph * 4 - 1 : 3 - ph * 4) * 7.5) / 7.5
    const env = Math.min(1, i / 80) * Math.min(1, (n - i) / 300)
    if (s0 + i < total) out[s0 + i] += v * env * vol
  }
}
let seed = 11
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1
function noise(t0, dur, vol, hold, decay) {
  const s0 = grid(t0)
  const n = Math.floor(dur * SR)
  let v = 0
  for (let i = 0; i < n; i++) {
    if (i % hold === 0) v = rnd()
    if (s0 + i < total) out[s0 + i] += v * vol * Math.exp((-i / SR) * decay)
  }
}
/** Бубенец саней: полосовой шум 6–10 кГц (биквад) + два тонких звона 6,3 и 8,9 кГц, ~60 мс. */
function bell(t0, vol) {
  const s0 = grid(t0)
  const n = Math.floor(0.09 * SR)
  const w = (2 * Math.PI * 8200) / SR
  const Q = 1.4
  const alpha = Math.sin(w) / (2 * Q)
  const b0 = alpha, b2 = -alpha, a0 = 1 + alpha, a1 = -2 * Math.cos(w), a2 = 1 - alpha
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < n; i++) {
    const x = rnd()
    const y = (b0 * x + b2 * x2 - a1 * y1 - a2 * y2) / a0
    x2 = x1; x1 = x; y2 = y1; y1 = y
    const t = i / SR
    const ring = Math.sin(2 * Math.PI * 6300 * t) * 0.35 + Math.sin(2 * Math.PI * 8900 * t) * 0.25
    if (s0 + i < total) out[s0 + i] += (y * 2.2 * Math.exp(-t * 85) + ring * Math.exp(-t * 55)) * vol
  }
}
/** Глокеншпиль: синус + негармоничный обертон, быстрый удар, звенящий хвост. */
function glock(t0, f, vol) {
  const s0 = grid(t0)
  const n = Math.floor(0.55 * SR)
  for (let i = 0; i < n; i++) {
    const t = i / SR
    const v = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 7) + Math.sin(2 * Math.PI * f * 2.76 * t) * 0.35 * Math.exp(-t * 16) + Math.sin(2 * Math.PI * f * 5.4 * t) * 0.12 * Math.exp(-t * 30)
    if (s0 + i < total) out[s0 + i] += v * vol * Math.min(1, i / 30)
  }
}

for (const n of lead) {
  pulse(n.at * BEAT, Math.max(0.05, n.len * BEAT * 0.93), hz(n.midi), 0.25, 0.2, 1.6)
  // глокеншпиль на акцентах: долгие ноты и опорные доли (каждая четвёртая доля припева)
  if (n.len >= 1.8 || (n.at < t2 || n.at >= t3 ? Math.abs((n.at % 4)) < 0.01 && n.len >= 0.9 : false)) glock(n.at * BEAT, hz(n.midi + 12), 0.1)
}
for (const n of second) pulse(n.at * BEAT, Math.max(0.05, n.len * BEAT * 0.9), hz(n.midi), 0.125, 0.085, 2.4)
for (const n of bass) tri(n.at * BEAT, Math.max(0.08, n.len * BEAT * 0.9), hz(n.midi), 0.32)

// Ударные и бубенцы: припев — 4/4 (низ на 1 и 3, малый на 2 и 4); «We Wish» — 3/4 с тактом от второй доли файла.
for (let b = 0; b < TOTAL; b++) {
  const t = b * BEAT
  bell(t, 0.17)
  bell(t + BEAT * 0.5, 0.07)
  let k, per
  if (b >= t2 && b < t3) {
    per = 3
    k = (b - t2 - 1 + per * 100) % per // такт ww начинается на 2-й доле файла = t2 + 1
  } else {
    per = 4
    k = b % 4
  }
  if (k === 0 || (per === 4 && k === 2)) noise(t, 0.1, 0.24, 14, 36)
  if ((per === 4 && (k === 1 || k === 3)) || (per === 3 && k === 2)) noise(t, 0.085, 0.17, 2, 38)
  if (per === 3 && k === 1) noise(t, 0.04, 0.07, 3, 60)
}

if (process.argv.includes('--check')) {
  // Высота первой ноты лидера: рендер одной ноты и автокорреляция.
  const test = new Float32Array(total)
  const n = lead[0]
  pulse(0, 0.5, hz(n.midi), 0.25, 1, 1.6, test)
  let best = 0, bestLag = 0
  for (let lag = 20; lag < 400; lag++) {
    let s = 0
    for (let i = 0; i < 8000; i++) s += test[i + 500] * test[i + 500 + lag]
    if (s > best) { best = s; bestLag = lag }
  }
  console.log('автокорреляция первой ноты', noteName(n.midi), 'ожидаем', hz(n.midi).toFixed(1), 'Гц, получили', (SR / bestLag).toFixed(1), 'Гц')
}

const len = Math.round(TOTAL * BEAT * SR)
let peak = 0
for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]))
const pcm = new Int16Array(len)
for (let i = 0; i < len; i++) pcm[i] = Math.max(-32767, Math.min(32767, (out[i] / peak) * 0.9 * 32767))
const buf = Buffer.alloc(44 + len * 2)
buf.write('RIFF', 0)
buf.writeUInt32LE(36 + len * 2, 4)
buf.write('WAVEfmt ', 8)
buf.writeUInt32LE(16, 16)
buf.writeUInt16LE(1, 20)
buf.writeUInt16LE(1, 22)
buf.writeUInt32LE(SR, 24)
buf.writeUInt32LE(SR * 2, 28)
buf.writeUInt16LE(2, 32)
buf.writeUInt16LE(16, 34)
buf.write('data', 36)
buf.writeUInt32LE(len * 2, 40)
Buffer.from(pcm.buffer).copy(buf, 44)
writeFileSync(process.argv[2], buf)
