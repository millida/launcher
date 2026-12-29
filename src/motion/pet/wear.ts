import type { ClipId } from './clips'

/** Надетая вещь: код и место на герое. */
export interface Worn {
  id: string
  slot: string
}

/** Чем герой показывает вещь; остальное просто осматривает. */
const SHOWS: Record<string, ClipId> = {
  CAPE: 'cape', BACK: 'cape', WINGS: 'wings', HAT: 'hat', HEAD: 'hat', HAIR: 'hat', EARS: 'hat', PET: 'stroke', HAND: 'slash', WEAPON: 'slash',
}
/** Эти вещи — за спиной: чтобы их увидели, он оборачивается вокруг себя. */
const BEHIND = new Set(['CAPE', 'BACK', 'WINGS'])

/** Что изменилось в наряде и что герой об этом покажет. `last` — прошлый показ: дважды подряд одно и то же не делает. */
export function wearing(was: readonly Worn[], now: readonly Worn[], last: ClipId | null = null): { clip: ClipId; twirl: boolean } | null {
  const fresh = now.filter((x) => x.slot !== 'EMOTE' && !was.some((w) => w.id === x.id)).pop()
  if (fresh) {
    const slot = fresh.slot.toUpperCase()
    const clip = ([SHOWS[slot] ?? 'admire', 'admire', 'joy'] as const).find((id) => id !== last)!
    return { clip, twirl: BEHIND.has(slot) }
  }
  return was.some((w) => w.slot !== 'EMOTE' && !now.some((x) => x.id === w.id)) ? { clip: 'shrug', twirl: false } : null
}
