import { rim } from '../kino/rim'
import { Star } from '../kino/wearer'
import type { Actor } from './live'

/** Герой лаунчера: свой скин, выпавшая вещь из каталога, запасной вариант без сети. `coins` — вещи нет, над головой картинка монеты. Сайт даёт вместо него своего. */
export async function launcherHero(code: string, slot: string, tall: number, paint?: string, coins?: string): Promise<Actor> {
  const s = new Star(tall)
  await Promise.race([coins ? s.coins(coins) : s.load(code, slot, paint), new Promise((ok) => setTimeout(ok, 7000))])
  return {
    root: s.root,
    pose(p) {
      s.pose(p.arms, p.lit)
      s.u.uFlap.value = p.flap
      s.u.uGain.value = p.gain
      s.u.uSheen.value = p.sheen
      s.u.uThru.value = p.thru
      s.u.uThruC.value.copy(p.thruC)
    },
    rim(c, k, x, y, z) {
      rim.uRimC.value.copy(c)
      rim.uRimK.value = k
      rim.uRimD.value.set(x, y, z)
    },
    update: (dt) => s.update(dt),
    dispose: () => s.worn?.item.dispose(),
  }
}
