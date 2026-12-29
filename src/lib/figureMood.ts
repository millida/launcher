import type { SkinAnimation } from '../vendor/mine3d'

/**
 * Сняли всё — ёжится и обнимает себя руками: замёрз (владелец 17.12.2026: персонаж гардероба — питомец, каждое движение —
 * ответ на поступок игрока). Остальные ответы на наряд — у живого героя (motion/pet/wear.ts).
 */
export const COLD_MS = 2800

/** Редкая вещь: герой её ещё и разглядывает. */
export const RARE = new Set(['EPIC', 'LEGENDARY', 'MYTHIC'])

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const smooth = (v: number) => {
  const x = clamp01(v)
  return x * x * (3 - 2 * x)
}

abstract class MoodAnimation implements SkinAnimation {
  speed = 1
  paused = false
  progress = 0
  readonly controlsLegs = true
  update(player: any, dt: number): void {
    if (this.paused) return
    this.animate(player, this.progress)
    this.progress += dt * this.speed
  }
  protected abstract animate(player: any, s: number): void
}

/** Сняли всё: обнимает себя, плечи вверх, мелкая дрожь, колени вместе. */
export class ColdShiver extends MoodAnimation {
  protected animate(player: any, s: number): void {
    const dur = COLD_MS / 1000
    const k = smooth(s / 0.3) * (1 - smooth((s - (dur - 0.45)) / 0.45))
    if (k <= 0) return
    const shake = Math.sin(s * 58) * 0.5 + Math.sin(s * 41) * 0.5
    player.rotation.z += shake * 0.018 * k
    player.position.y += -0.15 * k
    player.skin.body.rotation.x += 0.14 * k
    player.skin.head.rotation.x += 0.22 * k
    player.skin.head.rotation.z += shake * 0.03 * k
    player.skin.leftArm.rotation.x += -1.25 * k
    player.skin.rightArm.rotation.x += -1.15 * k
    player.skin.leftArm.rotation.z += (-0.55 + shake * 0.04) * k
    player.skin.rightArm.rotation.z += (0.55 - shake * 0.04) * k
    player.skin.leftLeg.rotation.z += -0.05 * k
    player.skin.rightLeg.rotation.z += 0.05 * k
  }
}

/** Был одет, не осталось ничего. */
export const undressed = (was: readonly string[], now: readonly string[]) => was.length > 0 && !now.length
