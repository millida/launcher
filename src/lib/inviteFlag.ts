import { knownHead, loadHead, steveFace } from './heads'
import { putLocalCosmetic } from './localCosmetics'
import { loadImg } from './skinArms'
import geometry from './inviteFlag.geo.json'

/** The flag for invited friends: its material is the reached step, the cloth carries the friends' faces. */
export type FlagMaterial = 'wood' | 'copper' | 'iron' | 'gold' | 'diamond' | 'netherite'

/** Faces that fit a cloth, their size in the texture and the gap; every size is a multiple of the 8 texels of a face. */
const CLOTHS = [
  { seats: 1, cols: 1, size: 40, gap: 0 },
  { seats: 3, cols: 2, size: 24, gap: 4 },
  { seats: 5, cols: 2, size: 24, gap: 3 },
  { seats: 10, cols: 3, size: 16, gap: 3 },
  { seats: 25, cols: 5, size: 8, gap: 4 },
  { seats: 50, cols: 7, size: 8, gap: 0 },
] as const
/** The cloth in the 256×256 texture: its outer and its inner side. */
export const CLOTH = { w: 64, h: 88, at: [[36, 36], [104, 36]] } as const
const TEXTURE = 256
const MODEL = 'geometry.invite_flag'
/** The light of the shots stands in front of the hero, and the cloth faces away from it: the flag adds this share of its own colour. */
const OWN_LIGHT = 0.85
export const FLAG_SEATS_MAX = CLOTHS[CLOTHS.length - 1]!.seats

/** Where each face stands on the cloth: rows centred, the last short one too. More friends than seats: the first ones stay. */
export function flagFaces(friends: number): { x: number; y: number; size: number }[] {
  const n = Math.max(0, Math.min(FLAG_SEATS_MAX, Math.floor(friends)))
  if (!n) return []
  const { cols, size, gap } = CLOTHS.find((c) => c.seats >= n)!
  const span = (count: number) => count * size + (count - 1) * gap
  const top = Math.floor((CLOTH.h - span(Math.ceil(n / cols))) / 2)
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols)
    const inRow = Math.min(cols, n - row * cols)
    return { x: Math.floor((CLOTH.w - span(inRow)) / 2) + (i % cols) * (size + gap), y: top + row * (size + gap), size }
  })
}

export interface FlagFriend {
  nickname: string | null
  /** Counted friends are in full colour, the ones still playing their hour are dim. */
  counted: boolean
}

/** The shot is kept on disk by this code, so it names everything the picture depends on. */
export function flagCode(material: FlagMaterial, friends: readonly FlagFriend[]): string {
  let h = 5381
  for (const ch of friends.slice(0, FLAG_SEATS_MAX).map((f) => (f.counted ? '+' : '-') + (f.nickname ?? '')).join('|')) h = ((h * 33) ^ ch.codePointAt(0)!) >>> 0
  return 'INVITE_FLAG_' + material.toUpperCase() + '_' + h.toString(36)
}

async function flagTexture(material: FlagMaterial, friends: readonly FlagFriend[]): Promise<{ url: string; glow: string; missing: number }> {
  const base = await loadImg('/invite/flag-' + material + '.png')
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = TEXTURE
  const g = canvas.getContext('2d')!
  g.imageSmoothingEnabled = false
  g.drawImage(base, 0, 0)
  let missing = 0
  await Promise.all(
    flagFaces(friends.length).map(async ({ x, y, size }, i) => {
      const f = friends[i]!
      const url = knownHead(f.nickname ?? undefined) ?? (await loadHead(f.nickname ?? undefined, undefined, size))
      let face = url ? await loadImg(url).catch(() => null) : null
      if (!face) {
        // The seat of a friend is never empty: until the face comes, Steve stands there as everywhere else.
        missing += 1
        face = await loadImg(steveFace()).catch(() => null)
        if (!face) return
      }
      g.globalAlpha = f.counted ? 1 : 0.4
      for (const [cx, cy] of CLOTH.at) g.drawImage(face, cx + x, cy + y, size, size)
    }),
  )
  const url = canvas.toDataURL('image/png')
  g.globalAlpha = 1 - OWN_LIGHT
  g.fillStyle = '#000'
  g.fillRect(0, 0, TEXTURE, TEXTURE)
  return { url, glow: canvas.toDataURL('image/png'), missing }
}

/** Puts the flag among the items of the launcher; the answer is its code for `outfitShot`. */
export async function makeInviteFlag(material: FlagMaterial, friends: readonly FlagFriend[]): Promise<string> {
  const { url, glow, missing } = await flagTexture(material, friends)
  // A face that did not load is asked again next time: a shot without it must not stay on disk as the finished one.
  const code = flagCode(material, friends) + (missing ? '_' + missing : '')
  putLocalCosmetic({ id: code, name: '', slot: 'BACK', model: MODEL, access: 'FREE', texture: url, emissive: glow }, { geometry })
  return code
}
