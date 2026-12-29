import { AdditiveBlending, Box3, CanvasTexture, CustomBlending, DoubleSide, Group, Mesh, MeshLambertMaterial, NearestFilter, OneFactor, SrcAlphaFactor, SRGBColorSpace, ZeroFactor, type BufferGeometry, type Material, type Object3D } from 'three'
import { SkinObject } from 'skin3d'
import { hasMillidaAccount } from '../../../lib/api'
import { CosmeticEmote, emoteClip } from '../../../lib/cosmeticEmote'
import { readAnimations } from '../../../lib/cosmeticAnimation'
import { buildCosmetic } from '../../../lib/cosmeticModel'
import { BREATH_SHARE, keepWingsOpen } from '../../../lib/wingsOpen'
import { SHOWCASE_WARM_SECONDS, particlesOf } from '../../../lib/cosmeticParticleData'
import { wearParticles } from '../../../lib/cosmeticParticles'
import { duoPair } from '../../../lib/duoPreview'
import { guestLook, MAIN_HERO, partnerHero } from '../../../lib/guestHero'
import { emoteSequence } from '../../../lib/emoteSequence'
import type { CosmeticItem, CosmeticModelFile } from '../../../lib/gameProfile'
import type { LookSkin } from '../../../lib/lobbySkin'
import { keptLookSkin } from '../../../lib/lookCache'
import { NOBODY, ownLook } from '../../../lib/ownLook'
import { getAccount } from '../../../state/accounts'
import { loadSkinImage } from '../../../vendor/mine3d/core/skin-image'
import { loadSkinCanvas } from '../../../vendor/mine3d/core/skin-legacy'
import { stanceOf } from '../../../lib/facing'
import { dropAll, fit, newCells, patch, type Item3D, type Worn } from './item3d'

/**
 * Эффект и эмоция на сцене открытия — на самом игроке. Сами по себе они россыпь точек и пустой скелет:
 * картинка каталога у «Бабочек» показывала развёртку без героя (владелец 23.12.2026).
 */

/** Своего скина дольше не ждём: встаёт гость — он лежит в сборке. До развязки ролика секунд восемь, так что ждать есть когда. */
const SKIN_MS = 4000
/** Воздух вокруг фигуры: аура шире самого игрока. */
const ROOM = 0.84
/** Характерная поза эмоции, когда ей не дают играть, с. */
const STILL_S = 0.9
/** Частицы разгоняются кусками: разом это десятки миллисекунд посреди сцены. */
const WARM_CHUNK = 0.2

/** Герой сундука, который открывают: им стоит гость и запасная фигура. Ролик называет его до первого кадра (filmActor). */
let standIn: LookSkin = MAIN_HERO
export const chestGuest = (look: LookSkin): void => void (standIn = look)

/** Герой на сцене сундука: игрок — в своём скине (lib/ownLook), гость — герой этого сундука. */
async function lookSkin(ms = SKIN_MS): Promise<LookSkin> {
  const nick = getAccount()?.nick
  // Не вошёл — гость из сборки, без похода в сеть.
  if (guestLook(hasMillidaAccount()) || !nick) return standIn
  return ownLook(nick, hasMillidaAccount(), ms)
}

async function skinMap(url: string): Promise<CanvasTexture> {
  const c = document.createElement('canvas')
  loadSkinCanvas(c, await loadSkinImage(url))
  const map = new CanvasTexture(c)
  map.magFilter = map.minFilter = NearestFilter
  map.generateMipmaps = false
  map.colorSpace = SRGBColorSpace
  return map
}

/**
 * Нога отведена — в щель видны верх ноги и низ тела: свет чертит по поясу линию, а рисунок у этих граней свой, другого цвета.
 * Свет туда не достаёт — щель тёмная; цвет берём у соседней грани, спереди переднюю, сзади заднюю. `up` — какая грань, верхняя или нижняя.
 */
function capSeam(g: BufferGeometry, up: 1 | -1) {
  const n = g.getAttribute('normal'), p = g.getAttribute('position'), uv = g.getAttribute('uv')
  const all = Array.from({ length: n.count }, (_, i) => i), cap = all.filter((i) => n.getY(i) * up > 0.9)
  if (!cap.length) return
  g.computeBoundingBox()
  const { min, max } = g.boundingBox!, mid = (min.z + max.z) / 2, half = (min.y + max.y) / 2
  const face = { 1: all.filter((i) => n.getZ(i) > 0.9), [-1]: all.filter((i) => n.getZ(i) < -0.9) } as Record<number, number[]>
  for (const i of cap) {
    const dir = p.getZ(i) > mid ? 1 : -1
    const near = face[dir]!.filter((j) => Math.abs(p.getX(j) - p.getX(i)) < 0.01)
    const edge = near.find((j) => (p.getY(j) - half) * up > 0), deep = near.find((j) => (p.getY(j) - half) * up < 0)
    n.setXYZ(i, 0, -1, 0)
    // Полточки вглубь грани: на самом ребре берётся чужой цвет.
    if (edge !== undefined && deep !== undefined) uv.setXY(i, uv.getX(edge), uv.getY(edge) + (uv.getY(deep) - uv.getY(edge)) / 24)
  }
}

async function figure(look: LookSkin): Promise<SkinObject> {
  const map = await skinMap(look.skin).catch(async () => {
    // Картинка не скачалась: свой прошлый скин, у гостя — герой сундука.
    const nick = getAccount()?.nick
    look = guestLook(hasMillidaAccount()) || !nick ? standIn : ((await keptLookSkin(nick)) ?? NOBODY)
    return skinMap(look.skin).catch(() => skinMap((look = NOBODY).skin))
  })
  const skin = new SkinObject()
  skin.modelType = look.slim ? 'slim' : 'default'
  const old = new Set<Material>()
  const inner = new MeshLambertMaterial({ map })
  const outer = new MeshLambertMaterial({ map, alphaTest: 0.5, side: DoubleSide })
  // Тело, а не вещь: ветер плаща его не трогает (kino/wearer.ts).
  inner.userData.body = outer.userData.body = true
  for (const part of [skin.head, skin.body, skin.rightArm, skin.leftArm, skin.rightLeg, skin.leftLeg]) {
    part.traverse((n: Object3D) => {
      const m = n as Mesh
      if (!m.isMesh) return
      old.add(m.material as Material)
      m.material = m === part.innerLayer ? inner : outer
    })
  }
  old.forEach((m) => m.dispose())
  for (const [part, up] of [[skin.rightLeg, 1], [skin.leftLeg, 1], [skin.body, -1]] as const) part.traverse((n: Object3D) => (n as Mesh).isMesh && capSeam((n as Mesh).geometry, up))
  return skin
}

type Hit = { item: CosmeticItem; texture: string | null; glow?: string | null; file: CosmeticModelFile | null; img: HTMLImageElement | null }
/** Место фигуры и сама она: эмоция двигает `body` по высоте, пара расставляет `spot`. */
export interface Actor {
  spot: Group
  body: Group
  skin: SkinObject
  act: { skin: Record<string, never>; position: Group['position'] }
}

export async function actor(look: LookSkin): Promise<Actor> {
  const skin = await figure(look)
  const body = new Group()
  const spot = new Group()
  body.add(skin)
  spot.add(body)
  return { spot, body, skin, act: { skin: skin as unknown as Record<string, never>, position: body.position } }
}

export async function onHero({ item, texture, glow, file, img }: Hit): Promise<Item3D | null> {
  const raw = item.slot === 'EFFECT' && texture ? await particlesOf(item.model, file?.animations) : null
  const clips = item.slot === 'EMOTE' && file?.animations ? readAnimations(file.animations) : null
  const chosen = clips && emoteClip(clips, item.animation)
  const pair = clips && duoPair(item.id, clips, chosen)
  const sequence = pair ? pair.sequence : clips && emoteSequence(clips, chosen)
  const solid = !!file?.geometry && !!texture && !!img
  if (!raw && !sequence && !solid) return null
  const hero = await actor(await lookSkin())
  const mate = pair?.partner ? await actor(partnerHero()) : null
  const cells = newCells()
  const inner = new Group()
  inner.add(hero.spot)
  if (mate) inner.add(mate.spot)

  const emote = pair ? pair.playing : sequence ? new CosmeticEmote(sequence, file!.geometry) : null
  const play = (s: number) => {
    emote?.update(hero.act, s)
    if (!mate) return
    pair!.partner!.update(mate.act, s)
    const { a, b } = pair!.stage()
    for (const [who, at] of [[hero, a], [mate, b]] as const) {
      who.spot.position.set(at.x, 0, at.z)
      who.spot.rotation.y = at.yaw
    }
  }
  play(0)
  // Кадр меряем по самому игроку: у вещи с длинным хвостом или аурой он не должен сжиматься.
  const own: Object3D[] = []
  inner.traverse((n) => void ((n as Mesh).isMesh && own.push(n)))
  const part = (anchor: string): Object3D => (hero.skin as unknown as Record<string, Object3D | undefined>)[anchor] ?? hero.body
  if (solid && !pair) {
    const pieces = buildCosmetic(file!.geometry, texture, item.slot, file!.animations, item.animation, emote && sequence ? { sequence, clock: () => emote.progress } : undefined, undefined, glow ?? undefined, img!)
    for (const p of pieces) part(p.anchor).add(p.object)
    pieces[0]?.pose()
  }
  const got = fit(inner, own)
  if (!got) return null
  const { root } = got
  const seen = new Set<Material>()
  root.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh) return
    m.frustumCulled = false
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (!seen.has(x) && seen.add(x)) patch(x, cells)
  })
  cells.cell.value = 2
  const holder = new Group()
  holder.add(root)
  root.scale.setScalar(ROOM)

  const cloud: Object3D[] = []
  const show = raw
    ? wearParticles(raw, file?.geometry, texture!, item.animation ?? undefined, { still: true, warm: 0 }, (anchor, o) => {
        part(anchor).add(o)
        // Размытый ореол вокруг частиц — не из пиксельного мира.
        o.traverse((n) => ((n as Mesh).isMesh && n.renderOrder === 9 ? (n.visible = false) : 0))
        cloud.push(o)
      })
    : null
  if (show)
    for (let at = 0; at < SHOWCASE_WARM_SECONDS; at += WARM_CHUNK) {
      show.advance(WARM_CHUNK)
      await new Promise((ok) => window.setTimeout(ok, 0))
    }
  play(STILL_S)

  return {
    root: holder,
    cells,
    tall: ROOM,
    yaw: 0,
    tick(dt) {
      // Пока герой силуэтом или собирается по кускам, ауры ещё нет.
      const whole = cells.lit.value >= 1 && cells.show.value >= 1
      for (const o of cloud) o.visible = whole
      if (dt <= 0) return
      if (whole) show?.advance(dt / 1000)
      play(dt / 1000)
    },
    dispose() {
      cloud.forEach((o) => o.removeFromParent())
      show?.dispose()
      dropAll(root)
    },
  }
}

/** Поворот героя от прямого взгляда: плащ и вещь за спиной видны сбоку, крылья — оба. */
const YAW = { face: -0.12, open: -0.06, aside: -0.47 } as const

/** Герой, который ловит вещь. Кадр меряем по нему самому: крылья и питомец выходят за него, а он не уменьшается. */
export async function wearer({ item, texture, glow, file, img }: Hit): Promise<Worn | null> {
  const hero = await actor(await lookSkin())
  return dressed(hero, item.slot, () => {
    const pieces = buildCosmetic(file!.geometry, texture!, item.slot, file!.animations, item.animation, undefined, undefined, glow ?? undefined, img!)
    // Награду показываем раскрытой: в цикле взмаха есть кадры, где крылья сложены ребром (штаб 25.12.2026).
    if (item.slot === 'WINGS') keepWingsOpen(item.id, pieces, BREATH_SHARE)
    return pieces
  })
}

/** Запасной герой: скин из самой сборки, без вещи и без сети. Он есть всегда — развязка пустой не бывает. */
export async function bareHero(own = false, ms = SKIN_MS): Promise<Worn | null> {
  return dressed(await actor(own ? await lookSkin(ms) : standIn), 'WINGS', () => null)
}

/** Герой в эффекте: частицы живут вокруг него и зажигаются вместе с ним. `userData.aura` — их материал чужой, не красить. */
export async function aura({ item, texture, glow, file, img }: Hit): Promise<Worn | null> {
  const raw = await particlesOf(item.model)
  // A ring of fire is a model, not a cloud: it is worn like any other thing.
  if (!raw) return file?.geometry && texture && img ? wearer({ item, texture, glow, file, img }) : null
  if (!texture) return null
  const hero = await actor(await lookSkin())
  const w = dressed(hero, item.slot, () => {
    const p = file?.geometry && img ? buildCosmetic(file.geometry, texture, item.slot, file.animations, item.animation, undefined, undefined, glow ?? undefined, img) : []
    return p.length ? p : null
  })
  if (!w) return null
  const parts = hero.skin as unknown as Record<string, Object3D | undefined>
  const cloud: Object3D[] = []
  const show = wearParticles(raw, file?.geometry, texture, item.animation ?? undefined, { still: true, warm: 0 }, (anchor, o) => {
    ;(parts[anchor] ?? hero.body).add(o)
    o.traverse((n) => {
      n.userData.aura = true
      // Размытый ореол — не из пиксельного мира.
      if ((n as Mesh).isMesh && n.renderOrder === 9) n.visible = false
      const m = (n as Mesh).material as Material | undefined
      // Свет прибавляется к кадру, а не закрывает его: на прозрачном холсте поверх видео прозрачность не трогаем.
      if (m?.blending === AdditiveBlending) Object.assign(m, { blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor, fog: false })
    })
    o.visible = false
    cloud.push(o)
  })
  if (!show) return null
  const { tick, dispose, cells } = w.item
  w.item.tick = (dt) => {
    tick?.(dt)
    const on = cells.lit.value >= 1
    for (const o of cloud) o.visible = on
    if (on && dt > 0) show.advance(Math.min(0.05, dt / 1000))
  }
  w.item.dispose = () => {
    cloud.forEach((o) => o.removeFromParent())
    show.dispose()
    dispose()
  }
  return w
}

/** Герой с эмоцией: руки опустил — и пошёл танцевать. В паре играет свою половину. */
export async function dancer({ item, texture, glow, file, img }: Hit): Promise<Worn | null> {
  const clips = file?.animations ? readAnimations(file.animations) : null
  const sequence = clips && emoteSequence(clips, emoteClip(clips, item.animation))
  if (!sequence) return null
  const hero = await actor(await lookSkin())
  const emote = new CosmeticEmote(sequence, file!.geometry)
  const w = dressed(hero, item.slot, () => {
    const p = file!.geometry && texture && img ? buildCosmetic(file!.geometry, texture, item.slot, file!.animations, item.animation, { sequence, clock: () => emote.progress }, undefined, glow ?? undefined, img) : []
    return p.length ? p : null
  })
  if (!w) return null
  const { tick } = w.item, { arms } = w
  let down = false
  w.arms = (q) => ((down = q < 0.12), arms(q))
  w.item.tick = (dt) => {
    tick?.(dt)
    // Пока летит — обычная поза; встал на землю и загорелся — эмоция с самого начала.
    if (down && w.item.cells.lit.value >= 1) emote.update(hero.act, Math.min(0.05, Math.max(0, dt / 1000)))
  }
  return w
}

function dressed(hero: Actor, slot: string, build: () => ReturnType<typeof buildCosmetic> | null): Worn | null {
  const inner = new Group()
  inner.add(hero.spot)
  const own: Object3D[] = []
  inner.traverse((n) => void ((n as Mesh).isMesh && own.push(n)))
  const skin = hero.skin
  const made = build()
  if (made && !made.length) return dropAll(inner), null
  const pieces = made ?? []
  const parts = skin as unknown as Record<string, Object3D | undefined>
  for (const p of pieces) (parts[p.anchor] ?? hero.body).add(p.object)
  pieces[0]?.pose()
  const got = fit(inner, own)
  if (!got) return null
  const { root, tall } = got
  root.updateMatrixWorld(true)
  const box = new Box3()
  pieces.forEach((p) => box.expandByObject(p.object))
  const wide = box.isEmpty() ? 0.3 : Math.max(0.3, Math.abs(box.min.x), Math.abs(box.max.x))
  const high = box.isEmpty() ? tall / 2 : Math.max(tall / 2, box.max.y)
  const cells = newCells()
  cells.cell.value = 2
  const seen = new Set<Material>()
  root.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh) return
    m.frustumCulled = false
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (!seen.has(x) && seen.add(x)) patch(x, cells)
  })
  let k = 1
  let t = 0
  // Поза из дорожки ролика: дыхание и поднятые руки в неё уже сняты.
  let acted: readonly number[] | null = null
  const bones = [skin.head, skin.rightArm, skin.leftArm, skin.rightLeg, skin.leftLeg]
  const pose = () => {
    if (acted) return bones.forEach((b, i) => b.rotation.set(acted![i * 3]!, acted![i * 3 + 1]!, acted![i * 3 + 2]!))
    // Дыхание: руки чуть расходятся, голова держит взгляд на зрителе.
    const breath = Math.sin(t * 1.9) * 0.03
    skin.rightArm.rotation.set(-k * 2.75, 0, -0.08 - breath - k * 0.22)
    skin.leftArm.rotation.set(-k * 2.75, 0, 0.08 + breath + k * 0.22)
    skin.head.rotation.x = -k * 0.3
    skin.rightLeg.rotation.x = k * 0.25
    skin.leftLeg.rotation.x = -k * 0.25
  }
  pose()
  const wear = (on: boolean) => pieces.forEach((p) => (p.object.visible = on))
  wear(false)
  return {
    item: {
      root,
      cells,
      tall,
      yaw: YAW[stanceOf(slot, [slot]) as keyof typeof YAW],
      tick(dt) {
        t += dt / 1000
        pose()
      },
      dispose: () => dropAll(root),
    },
    wide,
    high,
    arms: (q) => void ((k = q), pose()),
    look: (yaw) => void (skin.head.rotation.y = yaw),
    limbs: (v) => void ((acted = v), pose()),
    wear,
  }
}
