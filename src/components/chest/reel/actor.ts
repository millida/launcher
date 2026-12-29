import { rim } from '../kino/rim'
import { Star } from '../kino/wearer'
import type { Actor } from './live'

/** Герой лаунчера: свой скин, выпавшая вещь из каталога, запасной вариант без сети. `coins` — вещи нет, над головой картинка монеты. Сайт даёт вместо него своего. */
export async function launcherHero(code: string, slot: string, tall: number, paint?: string, coins?: string): Promise<Actor> {
  const s = new Star(tall)
  await Promise.race([coins ? s.coins(coins) : s.load(code, slot, paint), new Promise((ok) => setTimeout(ok, 7000))])
  return levers(s, slot === 'WINGS')
}
/** Тот же герой без вещи: ролик с игрой начинается с ним, не дожидаясь приза. */
export async function launcherSelf(tall: number, ms?: number): Promise<Actor> {
  const s = new Star(tall)
  await s.bare(ms)
  return levers(s)
}
/**
 * Выпали одни монеты: свой герой, а вокруг него сыплется горсть. Сколько их — видно числом рядом, монет в кадре не больше полусотни.
 * `onLand` — монета стукнулась о землю: сюда садится звон.
 */
export async function launcherCoins(kind: 'rubies' | 'shards', amount: number, tall: number, onLand?: (n: number, of: number) => void): Promise<Actor> {
  const [a, { Pour }, vox] = await Promise.all([launcherSelf(tall), import('./pour'), import('../fx/voxels')])
  const g = vox.voxGeometry(kind === 'rubies' ? vox.rubyVox() : vox.shardVox())
  g.computeBoundingBox()
  g.scale(...([1, 1, 1].map(() => 1 / (g.boundingBox!.max.y - g.boundingBox!.min.y)) as [number, number, number]))
  const pour = new Pour(g, amount, tall * (kind === 'rubies' ? 0.085 : 0.15), -tall / 2, Math.random, kind === 'rubies' ? '#e0203c' : '#1f86e0')
  pour.onLand = onLand
  a.root.add(pour.root)
  let lit = false
  return {
    ...a,
    pose: (p) => (a.pose({ ...p, arms: Math.min(p.arms, 0.12) }), p.lit > 0.5 && !lit && ((lit = true), pour.start())),
    // Герой поворачивается, а монеты лежат, где упали.
    update: (dt) => (a.update(dt), (pour.root.rotation.y = -a.root.rotation.y), pour.update(dt)),
    dispose: () => (pour.dispose(), a.dispose()),
  }
}
/** `wings` — раскрытие из дорожки касается только крыльев: шапку и плащ оно растянуло бы. */
function levers(s: Star, wings = false): Actor {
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
    limbs(p) {
      s.worn?.limbs?.([...p.head, ...p.rightArm, ...p.leftArm, ...p.rightLeg, ...p.leftLeg])
      s.u.uOpen.value = wings ? p.open : 1
    },
    rim(c, k, x, y, z) {
      rim.uRimC.value.copy(c)
      rim.uRimK.value = k
      rim.uRimD.value.set(x, y, z)
    },
    update: (dt) => s.update(dt),
    wear: (on) => s.worn?.wear(on),
    dispose: () => s.worn?.item.dispose(),
  }
}
