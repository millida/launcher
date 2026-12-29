// Группы A/B: стабильная по id (аккаунт Millida или установка), без библиотек.
// b = новое поведение, a = как было.

export type Arm = 'a' | 'b'
export type AbExp = 'host_banner' | 'host_friends_tile'
export const AB_EXPS: AbExp[] = ['host_banner', 'host_friends_tile']

const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0)

/** MD5 строки (UTF-8) в hex. */
export function md5(input: string): string {
  const bytes = new TextEncoder().encode(input)
  const n = bytes.length
  const total = (((n + 8) >> 6) + 1) << 6
  const buf = new Uint8Array(total)
  buf.set(bytes)
  buf[n] = 0x80
  const dv = new DataView(buf.buffer)
  dv.setUint32(total - 8, (n * 8) >>> 0, true)
  dv.setUint32(total - 4, Math.floor((n * 8) / 4294967296), true)
  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476
  for (let off = 0; off < total; off += 64) {
    let a = a0
    let b = b0
    let c = c0
    let d = d0
    for (let i = 0; i < 64; i++) {
      let f: number
      let g: number
      if (i < 16) {
        f = (b & c) | (~b & d)
        g = i
      } else if (i < 32) {
        f = (d & b) | (~d & c)
        g = (5 * i + 1) % 16
      } else if (i < 48) {
        f = b ^ c ^ d
        g = (3 * i + 5) % 16
      } else {
        f = c ^ (b | ~d)
        g = (7 * i) % 16
      }
      const s = S[(i >> 4) * 4 + (i % 4)]!
      const sum = (a + (f >>> 0) + K[i]! + dv.getUint32(off + g * 4, true)) >>> 0
      a = d
      d = c
      c = b
      b = (b + ((sum << s) | (sum >>> (32 - s)))) >>> 0
    }
    a0 = (a0 + a) >>> 0
    b0 = (b0 + b) >>> 0
    c0 = (c0 + c) >>> 0
    d0 = (d0 + d) >>> 0
  }
  const out = new DataView(new ArrayBuffer(16))
  ;[a0, b0, c0, d0].forEach((v, i) => out.setUint32(i * 4, v, true))
  return Array.from(new Uint8Array(out.buffer), (x) => x.toString(16).padStart(2, '0')).join('')
}

/** Чистая функция: группа по эксперименту и id. */
export function armOf(exp: string, id: string): Arm {
  return parseInt(md5(exp + ':' + id).slice(0, 8), 16) % 2 ? 'b' : 'a'
}

/** Демо (`?preview=user&ab=a|b`, только dev): группа задана в адресе. */
function forced(): Arm | null {
  try {
    if (!import.meta.env.DEV || typeof location === 'undefined') return null
    const q = new URLSearchParams(location.search)
    if (q.get('preview') !== 'user') return null
    const v = q.get('ab')
    return v === 'a' || v === 'b' ? v : null
  } catch {
    return null
  }
}

/** Кто смотрит: аккаунт Millida, если вошёл, иначе установка. */
function abId(): string {
  try {
    const active = localStorage.getItem('m-active') || ''
    const list = JSON.parse(localStorage.getItem('m-accounts') || '[]')
    const acc = Array.isArray(list) ? list.find((a: { id?: string; kind?: string; uuid?: string }) => a?.id === active) : null
    if (acc && (acc.kind === 'millida' || acc.kind === 'tg')) return String(acc.id)
    // Играл под аккаунтом Millida, теперь — офлайн-ником с его UUID (state/playAs): группа опыта та же.
    if (acc?.kind === 'offline' && acc.uuid) {
      const own = list.find((a: { id?: string; kind?: string }) => a?.kind === 'millida' || a?.kind === 'tg')
      if (own?.id) return String(own.id)
    }
    return localStorage.getItem('m-install-id') || 'anon'
  } catch {
    return 'anon'
  }
}

export function abArm(exp: AbExp | string): Arm {
  return forced() ?? armOf(exp, abId())
}

/** Все группы разом — для телеметрии. */
export function abArms(): Record<AbExp, Arm> {
  return { host_banner: abArm('host_banner'), host_friends_tile: abArm('host_friends_tile') }
}
