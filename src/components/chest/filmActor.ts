import { Box3, type Mesh } from 'three'
import { tryCode } from '../../lib/shopTry'
import type { ItemRef } from '../../lib/rubies'
import type { Actor } from './reel/live'
import { launcherHero } from './reel/actor'
import { fitOf, turnAt } from './filmPlan'

/** Рост героя в кадре, блоки: так он снят на дорожке. */
const TALL = 3
/** Камера в развязке стоит правее героя: на столько он повёрнут, чтобы смотреть прямо на игрока, иначе одно крыло прячется за спиной. */
const FACE = 0.15
/** Вещь шире этого: герой отходит от края, чтобы и левое крыло вошло целиком. */
const WIDE = 1.5
const SHIFT = 0.52
export interface FilmHero extends Actor {
  /** Имя на экране: можно показать вещь со спины. */
  shown(): void
}

/** Этот ролик снят со спины: его сундук отдаёт плащи. */
const FROM_BEHIND = /^capes\b/

/** Живой герой ролика: своя вещь видна целиком, лицом к игроку, крылья и плащ — ещё и со спины. Вещи нет — `coins`, картинка монеты над головой. */
export async function filmHero(item: ItemRef | undefined, coins = '', film = ''): Promise<FilmHero> {
  const slot = item?.slot ?? ''
  const a = await launcherHero(item ? tryCode(item) : '', slot, TALL, undefined, item ? undefined : coins)
  const box = new Box3()
  a.root.updateWorldMatrix(true, true)
  a.root.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh || m.userData.aura || !m.visible) return
    m.geometry.computeBoundingBox()
    box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld))
  })
  const side = box.isEmpty() ? 1 : Math.max(box.max.x, -box.min.x)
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
