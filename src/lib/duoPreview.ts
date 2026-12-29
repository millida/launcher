// A paired emote in a preview: the player's half, the other half on a default-skin partner, and where both stand.
// Network: only the partner's skin picture, the same request as for any nick.
import type { SkinAnimation, SkinViewEngine } from '../vendor/mine3d'
import type { AnimationClip } from './cosmeticAnimation'
import { CosmeticEmote } from './cosmeticEmote'
import { duoClipName, duoScene } from './duoScenes'
import { DUO_PARTNER_NICK, duoStage, soloSequence, type DuoStage } from './duoStage'
import type { EmoteSequence } from './emoteSequence'
import { nickSkinUrl } from './characterStage'
import { textureSource } from './textureSource'

export interface DuoPair {
  sequence: EmoteSequence
  playing: CosmeticEmote
  /** Null when the file has no second half: the player's half still plays. */
  partner: CosmeticEmote | null
  stage: () => DuoStage
}

/** Each half plays alone and without the model's skeleton, as the mod does: the other clips belong to other scenes. */
export function duoPair(code: string | null | undefined, clips: Record<string, AnimationClip>, chosen: AnimationClip | null): DuoPair | null {
  const scene = duoScene(code)
  if (!scene) return null
  const sequence = soloSequence(clips[duoClipName(scene, 'a')] ?? chosen)
  if (!sequence) return null
  const other = soloSequence(clips[duoClipName(scene, 'b')] ?? null)
  const playing = new CosmeticEmote(sequence, undefined, 'mod')
  return {
    sequence,
    playing,
    partner: other ? new CosmeticEmote(other, undefined, 'mod') : null,
    stage: () => duoStage(scene, sequence.main.length > 0 ? playing.progress % sequence.main.length : 0),
  }
}

/** Puts the second figure on the scene; `setPartner(null)` takes it off. */
export async function showPartner(engine: SkinViewEngine, pair: DuoPair, alive: () => boolean): Promise<void> {
  if (!pair.partner || typeof engine.setPartner !== 'function') return
  const skin = await textureSource(nickSkinUrl(DUO_PARTNER_NICK))
  if (!alive()) return
  await engine.setPartner({
    skin,
    slim: false,
    animation: pair.partner as unknown as SkinAnimation,
    stage: () => {
      const at = pair.stage()
      return { main: at.a, partner: at.b }
    },
  })
}
