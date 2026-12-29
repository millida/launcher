import { Box3, type Mesh } from 'three'
import { tryCode } from '../../lib/shopTry'
import { chestHero } from '../../lib/guestHero'
import type { ItemRef } from '../../lib/rubies'
import type { Actor } from './reel/live'
import type { Thing } from './reel/prize'
import { launcherCoins, launcherHero, launcherSelf } from './reel/actor'
import { ringCoin, warmCoins } from './coinRing'
import { fitOf, turnAt } from './filmPlan'

/** Рост героя в кадре, блоки: так он снят на дорожке. */
const TALL = 3
/** Камера в развязке стоит правее героя: на столько он повёрнут, чтобы смотреть прямо на игрока, иначе одно крыло прячется за спиной. */
const FACE = 0.15
/** Вещь шире этого: герой отходит от края, чтобы и левое крыло вошло целиком. */
const WIDE = 1.5
const SHIFT = 0.52
/** Взмах раскрывает крылья шире, чем они стоят в модели: без запаса кончик крыла заходил на подпись. */
const FLAP = 1.16
export interface FilmHero extends Actor {
  /** Имя на экране: можно показать вещь со спины. */
  shown(): void
}

/** Этот ролик снят со спины: его сундук отдаёт плащи. */
const FROM_BEHIND = /^capes\b/

/** Запасной: свой герой без вещи, лицом к игроку. */
export async function filmSelf(): Promise<Actor> {
  const a = await launcherSelf(TALL, 300)
  return { ...a, update: (dt) => ((a.root.rotation.y += FACE), a.update(dt)) }
}

/** Живой герой ролика: своя вещь видна целиком, лицом к игроку, крылья и плащ — ещё и со спины. Вещи нет — `coins`: горсть сыплется вокруг героя. */
export async function filmHero(item: ItemRef | undefined, coins: { kind: 'rubies' | 'shards'; amount: number } | null = null, film = ''): Promise<FilmHero> {
  const slot = item?.slot ?? ''
  const guest = chestHero(film)
  if (guest) (await import('./fx/hero')).chestGuest(guest)
  if (!item && coins) {
    warmCoins()
    const a = await launcherCoins(coins.kind, coins.amount, TALL, (n, of) => void ringCoin(n, of))
    const back = FROM_BEHIND.test(film) ? Math.PI + 0.3 : 0
    return { ...a, shown: () => {}, update: (dt) => ((a.root.rotation.y += back + FACE), a.update(dt)) }
  }
  const a = await launcherHero(item ? tryCode(item) : '', slot, TALL)
  const box = new Box3()
  a.root.updateWorldMatrix(true, true)
  a.root.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh || m.userData.aura || !m.visible) return
    m.geometry.computeBoundingBox()
    box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld))
  })
  const side = box.isEmpty() ? 1 : Math.max(box.max.x, -box.min.x) * (slot === 'WINGS' ? FLAP : 1)
  const k = box.isEmpty() ? 1 : fitOf(side, box.max.y)
  // Плащу такой ролик и нужен, остальным вещам он показал бы спину героя.
  const cape = slot === 'CAPE' && FROM_BEHIND.test(film)
  const front = FROM_BEHIND.test(film) && !cape ? Math.PI + 0.3 : 0
  let since = -1
  return {
    ...a,
    shown: () => void (since = 0),
    // Место, рост и поворот каждый кадр ставит дорожка: здесь только поправка к ним, до того как вещь посчитает свой взмах.
    update(dt) {
      if (since >= 0) since += dt
      a.root.rotation.y += cape ? 0 : front + FACE + turnAt(slot, since)
      a.root.scale.multiplyScalar(k)
      if (side > WIDE) a.root.position.x += SHIFT
      a.update(dt)
    },
  }
}

/** One ruby or one shard, large: a chest that gave only coins. */
export async function filmCoin(kind: 'rubies' | 'shards'): Promise<Thing> {
  const [{ voxItem }, vox] = await Promise.all([import('./fx/item3d'), import('./fx/voxels')])
  return voxItem(kind === 'rubies' ? vox.rubyVox() : vox.shardVox())
}
/** The model does not come this long — its picture is cut out of cubes. */
const THING_MS = 4000
/** The same thing by itself: the shadow that turns after the burst. */
export async function filmThing(item: ItemRef): Promise<Thing | null> {
  const thing = await (await import('./fx/item3d')).loadItem3D({ ...item, code: tryCode(item) }, THING_MS)
  return thing && { ...thing, figure: item.slot === 'EMOTE' }
}
