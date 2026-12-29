/**
 * A film ahead of its day: the whole of it goes quietly to the disk and nothing of it stays in memory. The player finds it there by
 * itself. No window, no player and no hero are needed for it.
 */
import { choose, unfit } from './film'
import { endOf, type Pack } from './pack'
import { disk, grab, kept, PART, type Shelf } from './shelf'

const WAIT_MS = 20_000
export const trackExt = () => (document.createElement('audio').canPlayType('audio/ogg; codecs="vorbis"') ? '.ogg' : '.m4a')

/** The recording this machine plays and its last needed byte. null — it plays none: the prize comes without a film. */
async function mine(base: string, id: string, small: boolean) {
  const pack = JSON.parse(new TextDecoder().decode(await grab(`${base}${id}.json`, WAIT_MS))) as Pack
  const cut = (await choose(pack, small)).find((w) => w.how === 'reel' && !unfit(w.cut))?.cut
  return cut ? { name: cut.src, size: endOf(pack, cut, 'rest'), track: pack.sound.src + trackExt() } : null
}
type Have = (names: string[]) => Promise<Map<string, number>>

/** Piece by piece, from where it stopped the last time. true — all of it lies on the disk. */
export async function fill(url: string, name: string, size: number, stop: AbortSignal, rest = 0, shelf: Shelf = disk, have: Have = kept): Promise<boolean> {
  for (let was = -1; !stop.aborted; ) {
    const at = (await have([name])).get(name) ?? 0
    if (at >= size) return true
    // Written, but not there: the disk is full or shut.
    if (at <= was) return false
    was = at
    const n = Math.floor(at / PART), to = Math.min(size, (n + 1) * PART), r = await fetch(url, { headers: { Range: `bytes=${n * PART}-${to - 1}` }, signal: stop })
    if (r.status !== 206) return false
    const part = new Uint8Array(await r.arrayBuffer())
    if (part.length !== to - n * PART) return false
    await shelf.put(name, size, n, part)
    if (rest) await new Promise((ok) => setTimeout(ok, rest))
  }
  return false
}

/** `rest` — milliseconds of silence after each megabyte. Called again, it goes on from the same place. true — the film is ready to play without the network. */
export async function lay(base: string, id: string, small: boolean, stop: AbortSignal, rest = 0): Promise<boolean> {
  const x = await mine(base, id, small).catch(() => null)
  if (!x) return false
  await grab(base + x.track, WAIT_MS).catch(() => {})
  return fill(base + x.name, x.name, x.size, stop, rest).catch(() => false)
}

/** 1 — all of it is on the disk, the sound too; less — so much of the picture; null — this machine plays no films, or there is no pointer to it. */
export async function laid(base: string, id: string, small: boolean): Promise<number | null> {
  const x = await mine(base, id, small).catch(() => null)
  if (!x) return null
  const have = await kept([x.name, x.track]), share = (have.get(x.name) ?? 0) / x.size
  // The last piece of a small file is always shorter than the others: by it a whole one is known.
  return share >= 1 ? ((have.get(x.track) ?? 0) % PART ? 1 : 0.99) : share
}
