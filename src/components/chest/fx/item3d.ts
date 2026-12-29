import { Box3, BufferAttribute, Color, Group, Mesh, MeshLambertMaterial, Vector3, type Material, type Object3D, type Texture } from 'three'
import type { ItemRef } from '../../../lib/rubies'
import { cosmeticModel } from '../../../lib/characterStage'
import { keepInside } from '../../../lib/darkMaterial'
import { buildCosmetic } from '../../../lib/cosmeticModel'
import { anchorRest, anchorShift } from '../../../lib/cosmeticPlacement'
import { loadCosmeticCatalog, type CosmeticItem } from '../../../lib/gameProfile'
import { artMount } from '../../../lib/itemArtStore'
import { recolorPixels } from '../../../lib/variantRecolor'
import { spriteVox, voxGeometry, type Vox } from './voxels'

/**
 * Вещь на сцене открытия: та же модель, что в примерочной магазина, сама по себе, без игрока.
 * Эффект и эмоция — на самом игроке (hero.ts). Нет модели — картинка каталога, выдавленная в кубики, как предмет
 * Minecraft в руке. Нет и картинки — null: подпись справа всё равно назовёт вещь.
 */

/** Материал, который умеет собираться и рассыпаться по клеткам. */
export interface Cells {
  /** Доля клеток вещи, что уже на месте. */
  show: { value: number }
  /** 1 — кромка сборки горит белым; у недособранной вещи в покое — нет. */
  edge: { value: number }
  /** 1 — недостающие клетки видны сеткой-тенью, 0 — их нет. */
  ghost: { value: number }
  ghostColor: { value: Color }
  /** Доля клеток в полном цвете; остальные — силуэт. */
  lit: { value: number }
  shade: { value: Color }
  cell: { value: number }
  /** Яркость: соседи гаснут, когда вперёд выходит лучшая вещь ×10. */
  dim: { value: number }
  /** Свет из сундука снизу: сила и цвет. */
  heat: { value: number }
  heatTone: { value: Color }
}

export interface Item3D {
  /** По центру в нуле, высотой не больше 1 и шириной не больше 1,3. */
  root: Group
  cells: Cells
  /** Высота вещи в долях её размера: по ней ставим на полку. */
  tall: number
  /** Поворот лицом к зрителю: у крыльев, плаща и вещей за спиной лицо — внешняя сторона. */
  yaw: number
  /** Наклон к зрителю: у камня видна верхняя грань. */
  tilt?: number
  /** Своя жизнь вещи: частицы эффекта, танец. `dt` 0 — стоит как есть. */
  tick?(dt: number): void
  dispose(): void
}

export function newCells(): Cells {
  return { show: { value: 1 }, edge: { value: 1 }, ghost: { value: 0 }, ghostColor: { value: new Color('#090b10') }, lit: { value: 1 }, shade: { value: new Color('#05060a') }, cell: { value: 1 }, dim: { value: 1 }, heat: { value: 0 }, heatTone: { value: new Color(1, 1, 1) } }
}

/** Вписать шейдер клеток в обычный материал. Порядок клеток — снизу вверх с рваным краем: вещь наполняется, как полоса. */
export function patch(mat: Material, cells: Cells) {
  mat.onBeforeCompile = (s) => {
    keepInside(s)
    Object.assign(s.uniforms, { uShow: cells.show, uEdge: cells.edge, uGhost: cells.ghost, uGhostColor: cells.ghostColor, uLit: cells.lit, uShade: cells.shade, uCell: cells.cell, uDim: cells.dim, uHeat: cells.heat, uHeatTone: cells.heatTone })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aUp;\nvarying vec3 vCell;\nvarying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = position - normal * 0.05;\nvUp = aUp;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCell;
varying float vUp;
uniform float uShow; uniform float uEdge; uniform float uGhost; uniform vec3 uGhostColor; uniform float uLit; uniform vec3 uShade; uniform float uCell; uniform float uDim; uniform float uHeat; uniform vec3 uHeatTone;
float cellOrder() {
  float r = fract(sin(dot(floor(vCell / uCell), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  return clamp((floor(vUp * 16.0) + 0.5) / 16.0 * 0.78 + r * 0.22, 0.001, 0.999);
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
float cellAt = cellOrder();
if (cellAt > uShow) {
  if (uGhost < 0.5 || mod(floor(gl_FragCoord.x / 3.0), 2.0) + mod(floor(gl_FragCoord.y / 3.0), 2.0) < 0.5) discard;
  gl_FragColor.rgb = uGhostColor;
} else {
  // Свет снизу ложится ступенями и красит саму вещь, а не белит её.
  gl_FragColor.rgb += (gl_FragColor.rgb * 0.8 + 0.12) * uHeatTone * uHeat * ceil(max(0.0, 1.0 - vUp * 1.5) * 5.0) / 5.0;
  if (cellAt > uLit) gl_FragColor.rgb = uShade;
  else if (uLit < 1.0 && cellAt > uLit - 0.07) gl_FragColor.rgb = vec3(1.0);
  if (uEdge > 0.5 && uShow < 1.0 && cellAt > uShow - 0.05) gl_FragColor.rgb = vec3(1.0);
}
gl_FragColor.rgb *= uDim;`,
      )
  }
  mat.customProgramCacheKey = () => 'chest-cells'
}

/** Каждой вершине — её высота в вещи, 0…1: по ней клетки встают снизу вверх. */
function heights(inner: Group, box: Box3) {
  const v = new Vector3()
  const tall = Math.max(0.001, box.max.y - box.min.y)
  inner.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh) return
    const pos = m.geometry.getAttribute('position')
    const up = new Float32Array(pos.count)
    for (let i = 0; i < pos.count; i++) up[i] = (v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).y - box.min.y) / tall
    m.geometry.setAttribute('aUp', new BufferAttribute(up, 1))
  })
}

/** Вписать в кадр вещи и поставить по центру. `by` — по каким частям меряем, если не по всей вещи. */
export function fit(inner: Group, by?: Object3D[]): { root: Group; tall: number } | null {
  inner.updateMatrixWorld(true)
  const box = new Box3()
  if (by) by.forEach((n) => box.expandByObject(n))
  else
    inner.traverse((n) => {
      if ((n as Mesh).isMesh && n.visible) box.expandByObject(n)
    })
  if (box.isEmpty()) return null
  heights(inner, box)
  const size = box.getSize(new Vector3())
  const mid = box.getCenter(new Vector3())
  // Вещь стоит лицом: шире, чем высока, — можно на треть.
  const k = 1 / Math.max(size.y, size.x / 1.3, size.z / 1.6, 0.001)
  const root = new Group()
  inner.position.sub(mid)
  const scaled = new Group()
  scaled.scale.setScalar(k)
  scaled.add(inner)
  root.add(scaled)
  return { root, tall: size.y * k }
}

export function dropAll(root: Group) {
  const mats = new Set<Material>()
  root.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh) return
    m.geometry.dispose()
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x)
  })
  for (const x of mats) {
    const l = x as MeshLambertMaterial
    ;[l.map, l.emissiveMap].forEach((t: Texture | null | undefined) => t?.dispose())
    x.dispose()
  }
}

function variantOf(items: CosmeticItem[], ref: ItemRef) {
  const [base, tail] = ref.code.split('~')
  const item = items.find((c) => c.id === ref.code) ?? items.find((c) => c.id === base) ?? items.find((c) => c.id.startsWith(base + '~'))
  if (!item) return null
  const tint = tail ?? ref.variant
  const list = item.variants ?? []
  const own = tint ? list.find((v) => v.code === ref.code || v.name === tint) : undefined
  // Чужую расцветку вместо выпавшей не показываем: дальше сработает картинка.
  if (tint && !own && ref.tintFrom) return null
  return { item, variant: own ?? list[0] }
}

/** Дольше сеть не ждём: сцена покажет блок редкости. */
const PICTURE_MS = 4000
const image = (url: string): Promise<HTMLImageElement | null> =>
  new Promise((done) => {
    window.setTimeout(() => done(null), PICTURE_MS)
    const img = new Image()
    if (!url.startsWith('data:') && !url.startsWith('blob:')) img.crossOrigin = 'anonymous'
    img.onload = () => done(img)
    img.onerror = () => done(null)
    img.src = url
  })

/** Живут только на игроке: сами по себе — россыпь точек. */
const ON_HERO = new Set(['EFFECT', 'EMOTE'])
const BACK = new Set(['WINGS', 'CAPE', 'BACK', 'BANNER'])

/** Герой в этой вещи: сначала без неё и с поднятыми руками, поймал — вещь на нём. */
export interface Worn {
  item: Item3D
  /** Насколько герой с вещью широк от своей середины, в долях роста. */
  wide: number
  /** Насколько вещь поднимается над серединой героя: рога и питомец на голове не режутся краем окна. */
  high: number
  /** Руки: 0 — опущены, 1 — подняты над головой. */
  arms(k: number): void
  /** Повернуть голову: взгляд через плечо, когда на виду спина. */
  look?(yaw: number): void
  /** Герой играет всю сцену: повороты x y z головы, правой и левой руки, правой и левой ноги — пятнадцать чисел подряд. */
  limbs?(v: readonly number[]): void
  wear(on: boolean): void
}

/** null — вещь сама уже на игроке (эффект, эмоция) или модели нет: ловить нечего. `aura` — герой прямо в эффекте. */
export async function loadWorn(ref: ItemRef, ms: number, aura = false): Promise<Worn | null> {
  const load = async (): Promise<Worn | null> => {
    const around = aura && ref.slot === 'EFFECT', dances = aura && ref.slot === 'EMOTE'
    if (!around && !dances && (ON_HERO.has(ref.slot) || !artMount(ref.slot))) return null
    const hit = variantOf((await loadCosmeticCatalog()).items ?? [], ref)
    const texture = hit?.variant?.texture ?? hit?.item.texture
    if (!hit?.item.model || (!texture && !dances)) return null
    const [file, img] = await Promise.all([cosmeticModel(hit.item.model), texture ? image(texture) : null])
    if (dances) return (await import('./hero')).dancer({ item: hit.item, texture: texture ?? null, glow: hit.variant?.emissive ?? hit.item.emissive, file, img })
    if (!texture) return null
    if (around) return (await import('./hero')).aura({ item: hit.item, texture, glow: hit.variant?.emissive ?? hit.item.emissive, file, img })
    if (!file?.geometry || !img) return null
    return (await import('./hero')).wearer({ item: hit.item, texture, glow: hit.variant?.emissive ?? hit.item.emissive, file, img })
  }
  let late = false
  const got = load().catch(failed)
  void got.then((w) => late && w?.item.dispose())
  const first = await Promise.race([got, new Promise<undefined>((ok) => window.setTimeout(() => ok(undefined), ms))])
  late = first === undefined
  return first ?? null
}

async function fromModel(ref: ItemRef): Promise<Item3D | null> {
  const worn = ON_HERO.has(ref.slot)
  if (!worn && !artMount(ref.slot)) return null
  const hit = variantOf((await loadCosmeticCatalog()).items ?? [], ref)
  const texture = hit?.variant?.texture ?? hit?.item.texture
  if (!hit || !hit.item.model) return null
  const [file, img] = await Promise.all([cosmeticModel(hit.item.model), texture ? image(texture) : null])
  const { item, variant } = hit
  if (worn) return (await import('./hero')).onHero({ item, texture: texture ?? null, glow: variant?.emissive ?? item.emissive, file, img })
  if (!file?.geometry || !texture || !img) return null
  const pieces = buildCosmetic(file.geometry, texture, item.slot, file.animations, item.animation, undefined, undefined, variant?.emissive ?? item.emissive, img)
  if (!pieces.length) return null
  const cells = newCells()
  const inner = new Group()
  const seen = new Set<Material>()
  for (const p of pieces) {
    // Части стоят так, как на фигуре в покое: x тот же, высота в игре считается вниз.
    const at = anchorRest(p.anchor)
    const seat = new Group()
    seat.position.set(at[0], -at[1] - anchorShift(p.anchor), -at[2])
    seat.add(p.object)
    inner.add(seat)
    p.object.traverse((n) => {
      const m = n as Mesh
      if (!m.isMesh) return
      m.frustumCulled = false
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (!seen.has(x) && seen.add(x)) patch(x, cells)
    })
  }
  pieces[0]!.pose()
  const box = new Box3().setFromObject(inner)
  const got = fit(inner)
  if (!got) return null
  const { root, tall } = got
  const size = box.getSize(new Vector3())
  cells.cell.value = Math.max(1, Math.round(Math.max(size.x, size.y, size.z) / 13))
  return { root, cells, tall, yaw: BACK.has(item.slot) ? Math.PI : 0, dispose: () => dropAll(root) }
}

/** Предмет из кубиков: валюта и вещи без модели. */
export function voxItem(list: Vox[], tilt = 0): Item3D {
  const cells = newCells()
  const mat = new MeshLambertMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0 })
  patch(mat, cells)
  const inner = new Group()
  inner.add(new Mesh(voxGeometry(list), mat))
  const { root, tall } = fit(inner)!
  cells.cell.value = 2
  return { root, cells, tall, yaw: 0, tilt, dispose: () => dropAll(root) }
}

export async function fromPicture(ref: ItemRef): Promise<Item3D | null> {
  const img = ref.preview ? await image(ref.preview) : null
  // Расцветка без своей картинки: общая перекрашивается, как в карточке магазина.
  const { tintFrom: from, color } = ref
  const vox = img ? spriteVox(img, 34, from && color ? (d) => recolorPixels(d, from, color) : undefined) : null
  return vox ? voxItem(vox) : null
}

const failed = (e: unknown) => {
  console.warn('chest reveal: item model failed', e)
  return null
}

/** Модель, а если не доехала за `ms` или её нет — предмет из картинки. Что пришло позже — выбрасывается. */
export async function loadItem3D(ref: ItemRef, ms: number): Promise<Item3D | null> {
  let late = false
  const model = fromModel(ref).catch(failed)
  void model.then((m) => late && m?.dispose())
  const first = await Promise.race([model, new Promise<undefined>((ok) => window.setTimeout(() => ok(undefined), ms))])
  if (first) return first
  if (first === undefined) late = true
  return fromPicture(ref).catch(failed)
}
