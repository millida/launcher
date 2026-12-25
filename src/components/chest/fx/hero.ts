import { CanvasTexture, DoubleSide, Group, Mesh, MeshLambertMaterial, NearestFilter, SRGBColorSpace, type Material, type Object3D } from 'three'
import { SkinObject } from 'skin3d'
import { hasMillidaAccount } from '../../../lib/api'
import { CosmeticEmote, emoteClip } from '../../../lib/cosmeticEmote'
import { readAnimations } from '../../../lib/cosmeticAnimation'
import { buildCosmetic } from '../../../lib/cosmeticModel'
import { SHOWCASE_WARM_SECONDS, particlesOf } from '../../../lib/cosmeticParticleData'
import { wearParticles } from '../../../lib/cosmeticParticles'
import { nickSkinUrl } from '../../../lib/characterStage'
import { duoPair } from '../../../lib/duoPreview'
import { DUO_PARTNER_NICK } from '../../../lib/duoStage'
import { emoteSequence } from '../../../lib/emoteSequence'
import type { CosmeticItem, CosmeticModelFile } from '../../../lib/gameProfile'
import { loadLookSkin, type LookSkin } from '../../../lib/lobbySkin'
import { keptLookSkin } from '../../../lib/lookCache'
import { getAccount } from '../../../state/accounts'
import { MANNEQUIN_URL } from '../../../state/bareSkin'
import { loadSkinImage } from '../../../vendor/mine3d/core/skin-image'
import { loadSkinCanvas } from '../../../vendor/mine3d/core/skin-legacy'
import { dropAll, fit, newCells, patch, type Item3D } from './item3d'

/**
 * Эффект и эмоция на сцене открытия — на самом игроке. Сами по себе они россыпь точек и пустой скелет:
 * картинка каталога у «Бабочек» показывала развёртку без героя (владелец 23.12.2026).
 */

/** Своего скина дольше не ждём: встаёт серый манекен — он лежит в сборке. */
const SKIN_MS = 1200
/** Воздух вокруг фигуры: аура шире самого игрока. */
const ROOM = 0.84
/** Характерная поза эмоции, когда ей не дают играть, с. */
const STILL_S = 0.9
/** Частицы разгоняются кусками: разом это десятки миллисекунд посреди сцены. */
const WARM_CHUNK = 0.2

async function lookSkin(): Promise<LookSkin> {
  const nick = getAccount()?.nick || 'MHF_Steve'
  const kept = await keptLookSkin(nick)
  if (kept) return kept
  const late = new Promise<null>((ok) => window.setTimeout(() => ok(null), SKIN_MS))
  return (await Promise.race([loadLookSkin(nick, hasMillidaAccount()).catch(() => null), late])) ?? { skin: MANNEQUIN_URL, slim: false, cape: null }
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

async function figure(look: LookSkin): Promise<SkinObject> {
  const map = await skinMap(look.skin).catch(() => skinMap(MANNEQUIN_URL))
  const skin = new SkinObject()
  skin.modelType = look.slim ? 'slim' : 'default'
  const old = new Set<Material>()
  const inner = new MeshLambertMaterial({ map })
  const outer = new MeshLambertMaterial({ map, alphaTest: 0.5, side: DoubleSide })
  for (const part of [skin.head, skin.body, skin.rightArm, skin.leftArm, skin.rightLeg, skin.leftLeg]) {
    part.traverse((n: Object3D) => {
      const m = n as Mesh
      if (!m.isMesh) return
      old.add(m.material as Material)
      m.material = m === part.innerLayer ? inner : outer
    })
  }
  old.forEach((m) => m.dispose())
  return skin
}

type Hit = { item: CosmeticItem; texture: string | null; glow?: string | null; file: CosmeticModelFile | null; img: HTMLImageElement | null }
/** Место фигуры и сама она: эмоция двигает `body` по высоте, пара расставляет `spot`. */
interface Actor {
  spot: Group
  body: Group
  skin: SkinObject
  act: { skin: Record<string, never>; position: Group['position'] }
}

async function actor(look: LookSkin): Promise<Actor> {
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
  const mate = pair?.partner ? await actor({ skin: nickSkinUrl(DUO_PARTNER_NICK), slim: false, cape: null }) : null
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
