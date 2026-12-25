import type { SkinAnimation } from '../vendor/mine3d'

/**
 * Персонаж гардероба как питомец (владелец 17.12.2026): «никаких эмоций не вызывает,
 * не танцует, на меня не смотрит». Каждое движение здесь — ответ на поступок игрока,
 * а не случайный клип по таймеру:
 * - надел вещь — подпрыгнул от радости;
 * - надел редкую — подпрыгнул и разглядывает себя;
 * - снял с него всё — ёжится и обнимает себя руками: замёрз.
 * Покой (дыхание, переминание) и взгляд за курсором — HeroIdleAnimation и lib/headLook.
 * Сколько длится каждая реакция — MOOD_MS; потом гардероб возвращает покой.
 */
export type Mood = 'happy' | 'proud' | 'cold'

export const MOOD_MS: Record<Mood, number> = { happy: 1100, proud: 2600, cold: 2800 }

/** Вещь редкая — реакция «proud». */
export const RARE = new Set(['EPIC', 'LEGENDARY', 'MYTHIC'])

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const smooth = (v: number) => {
  const x = clamp01(v)
  return x * x * (3 - 2 * x)
}

/** Прыжок радости: присел, подпрыгнул с кулаком вверх, приземлился, выпрямился. Вся длина — `dur` секунд с начала. */
function hop(player: any, s: number, dur = 1.1): void {
  const u = s / dur
  if (u >= 1) return
  const crouch = u < 0.18 ? smooth(u / 0.18) : u < 0.26 ? 1 - smooth((u - 0.18) / 0.08) : 0
  const air = u >= 0.2 && u < 0.62 ? Math.sin((Math.PI * (u - 0.2)) / 0.42) : 0
  const land = u >= 0.62 && u < 0.8 ? Math.sin((Math.PI * (u - 0.62)) / 0.18) : 0
  const arm = u < 0.15 ? 0 : u < 0.3 ? smooth((u - 0.15) / 0.15) : u < 0.75 ? 1 : 1 - smooth((u - 0.75) / 0.25)
  player.position.y += air * 4.2 - crouch * 0.7 - land * 0.4
  player.skin.body.rotation.x += crouch * 0.18 + land * 0.12 - air * 0.06
  player.skin.head.rotation.x += -0.18 * arm + crouch * 0.1
  player.skin.rightArm.rotation.z += -2.6 * arm
  player.skin.rightArm.rotation.x += -0.2 * arm
  player.skin.leftArm.rotation.z += 0.35 * air
  player.skin.leftLeg.rotation.x += -0.35 * air + crouch * 0.25
  player.skin.rightLeg.rotation.x += 0.25 * air + crouch * 0.25
  player.cape.rotation.x += air * 0.25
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

/** Надел вещь. */
export class HappyHop extends MoodAnimation {
  protected animate(player: any, s: number): void {
    hop(player, s)
  }
}

/** Надел редкую: прыжок, потом поворачивается туда-сюда и смотрит на себя. */
export class ProudLook extends MoodAnimation {
  protected animate(player: any, s: number): void {
    hop(player, s)
    const a = s - 1.0
    if (a <= 0) return
    const k = smooth(a / 0.3) * (1 - smooth((a - 1.3) / 0.3))
    const turn = Math.sin(a * 3.2) * 0.38
    player.skin.body.rotation.y += turn * k
    player.skin.head.rotation.y += turn * 0.6 * k
    player.skin.head.rotation.x += 0.38 * k
    player.skin.leftArm.rotation.z += 0.32 * k
    player.skin.rightArm.rotation.z += -0.32 * k
    player.skin.leftArm.rotation.x += -0.15 * k
    player.skin.rightArm.rotation.x += -0.15 * k
  }
}

/** Сняли всё: обнимает себя, плечи вверх, мелкая дрожь, колени вместе. */
export class ColdShiver extends MoodAnimation {
  protected animate(player: any, s: number): void {
    const dur = MOOD_MS.cold / 1000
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

export function moodAnimation(m: Mood): SkinAnimation {
  return m === 'cold' ? new ColdShiver() : m === 'proud' ? new ProudLook() : new HappyHop()
}

/**
 * Что изменилось в наряде и какая реакция ему положена. `was`/`now` — id вещей,
 * `rarity` — редкость надетой вещи; эмоции не считаются (они играют сами).
 */
export function moodOf(was: string[], now: string[], rarity: (id: string) => string | undefined): Mood | null {
  const added = now.filter((id) => !was.includes(id))
  const removed = was.filter((id) => !now.includes(id))
  if (added.length) return added.some((id) => RARE.has(String(rarity(id) || '').toUpperCase())) ? 'proud' : 'happy'
  if (removed.length && !now.length) return 'cold'
  return null
}
