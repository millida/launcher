import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Euler,
  Group,
  Mesh,
  MeshLambertMaterial,
  Texture,
  NearestFilter,
  Object3D,
  Quaternion,
  SRGBColorSpace,
  TextureLoader,
} from 'three'
import { readCosmeticMesh } from './cosmeticGeometry'
import { poseOf, readAnimations, type AnimationClip } from './cosmeticAnimation'
import { anchorShift, buildRig, type CosmeticAnchor, type RigBone } from './cosmeticPlacement'
import { Fade, setLeaver } from './cosmeticFade'
import { cosmeticInflate } from './cosmeticSlots'
import type { EmoteSequence } from './emoteSequence'
import { hiddenJoints, type PieceCover } from './cosmeticCover'
import { darkLookOf, edgeMaterial, edgeMesh, fullestFrame, innerTexture, liftDark } from './darkMaterial'

/** Столько кадров ленты в секунду показывает игра. */
export const ATLAS_FPS = 20

const radians = (degrees: number) => (degrees * Math.PI) / 180

const REST_TURN = new Euler(0, 0, 0, 'ZYX')
const POSE_TURN = new Euler(0, 0, 0, 'ZYX')
const REST_Q = new Quaternion()
const POSE_Q = new Quaternion()

/**
 * Покой кости и поворот из анимации - два разных поворота, и складывать их
 * углами нельзя: сумма углов равна повороту только когда оба идут вокруг одной
 * оси. У нижней пары «двойных» крыльев покой - чистое рысканье, а анимация
 * крутит по всем трём осям, и сложение уносило кончик крыла на шестнадцать
 * пикселей модели вверх - половину роста игрока. Верхняя пара крутится почти
 * по той же оси, что и её покой, поэтому выглядела правильной, а нижняя
 * задиралась вверх.
 *
 * Поворот анимации ложится поверх покоя в собственных осях кости - так его и
 * задаёт художник.
 */
export function poseJoint(joint: Object3D, rest: [number, number, number], turn: [number, number, number]) {
  REST_TURN.set(radians(rest[0]), radians(rest[1]), radians(rest[2]), 'ZYX')
  POSE_TURN.set(radians(turn[0]), radians(turn[1]), radians(turn[2]), 'ZYX')
  joint.quaternion.copy(REST_Q.setFromEuler(REST_TURN)).multiply(POSE_Q.setFromEuler(POSE_TURN))
}

const ATLAS_SLACK = 0.02
const ATLAS_MOST = 512

const wholePixels = (value: number) => {
  const rounded = Math.round(value)
  return rounded > 0 && Math.abs(value - rounded) < 0.001 ? rounded : 0
}

const sameScale = (imageWidth: number, textureWidth: number, imageHeight: number, textureHeight: number) => {
  const width = wholePixels(textureWidth)
  const height = wholePixels(textureHeight)
  if (width <= 0 || height <= 0 || imageWidth % width !== 0 || imageHeight % height !== 0) return false
  const across = imageWidth / width
  return across >= 2 && across === imageHeight / height
}

/**
 * Mirror of the mod's TextureFrames.of: a frame is exactly as tall as the
 * unwrap even when the strip is wider than it, so the count comes from the
 * height first. Counting by aspect ratio gave 18 frames instead of 32 on a
 * 144x2560 strip and cut every frame through the middle of the next one.
 */
export function atlasFrames(
  imageWidth: number,
  imageHeight: number,
  textureWidth: number,
  textureHeight: number,
): number {
  if (!(imageWidth > 0) || !(imageHeight > 0) || !(textureWidth > 0) || !(textureHeight > 0)) return 1
  if (sameScale(imageWidth, textureWidth, imageHeight, textureHeight)) return 1
  const whole = wholePixels(textureHeight)
  if (whole > 0 && imageHeight % whole === 0) {
    const count = imageHeight / whole
    if (count >= 2 && count <= ATLAS_MOST) return count
    if (count === 1) return 1
  }
  const frameHeight = (imageWidth * textureHeight) / textureWidth
  if (!(frameHeight > 0)) return 1
  const count = Math.round(imageHeight / frameHeight)
  if (count < 2 || count > ATLAS_MOST) return 1
  if (Math.abs(imageHeight / count - frameHeight) > ATLAS_SLACK * frameHeight) return 1
  return count
}

/**
 * Mirror of the mod's TextureFrames.widthShare: a strip wider than the unwrap
 * by a non-whole factor keeps the unwrap at its left edge in real pixels.
 */
export function atlasWidthShare(imageWidth: number, textureWidth: number): number {
  if (!(imageWidth > 0) || !(textureWidth > 0)) return 1
  const times = imageWidth / textureWidth
  if (Math.abs(times - Math.round(times)) < 0.0001) return 1
  const share = textureWidth / imageWidth
  return share > 0 && share <= 1 ? share : 1
}

/**
 * Клип, который просит каталог. У ста шестидесяти девяти вещей их несколько -
 * покой, ходьба, бег, - и первый попавшийся показывает вещь в чужом движении.
 */
export function pickClip(
  clips: Record<string, AnimationClip>,
  name?: string,
): AnimationClip | null {
  if (name && clips[name]) return clips[name] as AnimationClip
  const idle = Object.keys(clips).find((key) => key.toLowerCase().includes('idle'))
  if (idle) return clips[idle] as AnimationClip
  const first = Object.values(clips)[0]
  return (first as AnimationClip) ?? null
}

export interface CosmeticPiece {
  anchor: CosmeticAnchor
  object: Object3D
  /**
   * Puts the bones of the whole item where its clock says. Drawing does this too, but only after
   * the matrices of that frame are computed, so a single shot taken without it shows the props one
   * frame behind the player.
   */
  pose(): void
  /** Length of the clip the item idles on, seconds; 0 — it does not move. */
  length: number
  /** Replaces the clip time: the shop keeps wings in the open part of their flap. null — the clip runs as it is. */
  bend(map: ((seconds: number) => number) | null): void
}

/**
 * Торец плоского листа: на картинке ему отведена линия нулевой толщины, и он берёт точки соседнего рисунка. Прибавка к
 * размеру (cosmeticInflate) раздвигала торец на сотые доли пикселя, и над огнём висели чёрточки.
 */
function strayEdge(uvs: readonly number[]): boolean {
  const flat = (at: 0 | 1) => [2, 4, 6].every((k) => Math.abs((uvs[at + k] as number) - (uvs[at] as number)) < 1e-6)
  return flat(0) || flat(1)
}

/**
 * The corners of a face take the picture this far inside its piece, in points of the picture. On the very border the card rounds to
 * the point next door, and a dot of another face hung over the item; so small a step is under half a pixel even on a full screen.
 */
const INSIDE = 1 / 256

/** `du`, `dv` — INSIDE as shares of the picture. */
function boneGeometry(bone: RigBone, du = 0, dv = 0): BufferGeometry | null {
  const quads = bone.quads.filter((quad) => !strayEdge(quad.uvs))
  if (!quads.length) return null
  const positions = new Float32Array(quads.length * 18)
  const uvs = new Float32Array(quads.length * 12)
  let at = 0
  let uvAt = 0
  for (const quad of quads) {
    const middle = (at: 0 | 1) => [0, 2, 4, 6].reduce((sum, k) => sum + (quad.uvs[at + k] as number), 0) / 4
    const mu = middle(0)
    const mv = middle(1)
    // Четырёхугольник в два треугольника: вершины 0-1-2 и 0-2-3.
    for (const corner of [0, 1, 2, 0, 2, 3]) {
      positions[at++] = quad.positions[corner * 3] as number
      positions[at++] = quad.positions[corner * 3 + 1] as number
      positions[at++] = quad.positions[corner * 3 + 2] as number
      const u = quad.uvs[corner * 2] as number
      const v = quad.uvs[corner * 2 + 1] as number
      uvs[uvAt++] = u + Math.sign(mu - u) * du
      // Картинка считается сверху вниз, а Three - снизу вверх.
      uvs[uvAt++] = 1 - (v + Math.sign(mv - v) * dv)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Готовая к показу вещь: части, которые вешаются на кости фигуры.
 *
 * Кости живут как в моде - деревом со своими точками вращения, - поэтому клип
 * анимации двигает их теми же углами, и крыло в окне машет так же, как в игре.
 * Вся ветка стоит в координатах игры, а к части фигуры её разворачивает один
 * поворот на месте крепления: у игры высота считается вниз, а спина смотрит
 * в другую сторону.
 *
 * Рисуем обе стороны граней: у чужих моделей порядок вершин бывает любым, и
 * отсечение задних граней съедало бы половину вещи молча.
 */
/**
 * The clock an emote's own props run on. The figure is posed from the emote's
 * sequence at its own progress; props on a separate clock drifted off the hands
 * and kept moving while the emote was paused.
 */
/**
 * Часы вещей для покадровой съёмки (outfitSnapshot, петли карточек магазина):
 * пока задано, движение вещей и лента кадров текстуры берут время отсюда, а не
 * из performance.now() — так кадр N петли снимается ровно в свой момент.
 *
 * `still` — снимок из одного кадра: лента картинки встаёт на самый заполненный кадр. У разрядов молнии первый кадр почти
 * пустой, и грозовой костюм выходил на карточке обрывками (23.12.2026).
 */
export const cosmeticClock: { now: (() => number) | null; still: boolean } = { now: null, still: false }

export interface EmoteTimeline {
  sequence: EmoteSequence
  clock(): number
}

function pixelated(texture: Texture) {
  texture.magFilter = NearestFilter
  texture.minFilter = NearestFilter
  texture.colorSpace = SRGBColorSpace
}

// WebGL adds emissive colour regardless of alpha, while the game blends the glow map as an overlay:
// the colour hidden under its fully transparent texels must not reach the screen.
function glowing(texture: Texture) {
  pixelated(texture)
  texture.premultiplyAlpha = true
}

export function buildCosmetic(
  model: unknown,
  textureUrl: string,
  slot = '',
  animations?: unknown,
  clipName?: string,
  timeline?: EmoteTimeline,
  cover?: PieceCover,
  glowUrl?: string,
  /** Уже загруженная картинка: вещь встаёт сразу, без белого кадра, пока TextureLoader тянет её снова. */
  preloaded?: HTMLImageElement,
  preloadedGlow?: HTMLImageElement,
): CosmeticPiece[] {
  const mesh = readCosmeticMesh(model, cosmeticInflate(slot))
  if (!mesh) return []

  let frames = 1
  let glow: Texture | null = null
  // The glow map shares the strip of the base picture and may arrive before it:
  // whichever lands second has to leave both on the same frame.
  const alignGlow = () => {
    if (!glow) return
    glow.repeat.copy(texture.repeat)
    glow.offset.copy(texture.offset)
    glow.needsUpdate = true
  }
  // Пока картинка не пришла (или не пришла вовсе), вещь не рисуется: раньше она стояла на фигуре белой болванкой без текстуры.
  let loaded = false
  let shown: MeshLambertMaterial | null = null
  const onLoaded = (ready: Texture) => {
    loaded = true
    if (shown) shown.visible = true
    // Движущиеся вещи хранятся лентой кадров сверху вниз. Считаем кадры по
    // пропорции, а не по высоте: картинка бывает крупнее модели (64 на 128) и
    // это не лента, а рисунок в двойном разрешении.
    const image = ready.image as { width?: number; height?: number } | undefined
    frames = atlasFrames(image?.width ?? 0, image?.height ?? 0, mesh.textureWidth, mesh.textureHeight)
    const share = atlasWidthShare(image?.width ?? 0, mesh.textureWidth)
    if (frames > 1 || share < 1) {
      ready.repeat.set(share, 1 / frames)
      ready.offset.set(0, 1 - 1 / frames)
      ready.needsUpdate = true
    }
    alignGlow()
    lighten()
  }
  // Чёрная вещь осветляется, когда пришли обе её картинки: неон со своей картой свечения чёрным не считается.
  let glowWaits = !!glowUrl && !preloadedGlow
  const glowDone = () => {
    glowWaits = false
    alignGlow()
    lighten()
  }
  const meshes: Mesh[] = []
  let built = false
  let lightened = false
  const lighten = () => {
    if (!loaded || glowWaits || !built || lightened || !shown) return
    lightened = true
    const look = darkLookOf(texture.image, glow?.image, { uvs: meshes.map((m) => m.geometry.getAttribute('uv').array), frames, share: texture.repeat.x })
    if (!look) return
    liftDark(shown, look)
    if (!look.edge) return
    const edge = edgeMaterial(texture, look)
    for (const mesh of meshes) mesh.parent?.add(edgeMesh(mesh.geometry, edge))
  }
  const texture = preloaded ? new Texture(preloaded) : new TextureLoader().load(textureUrl, onLoaded)
  pixelated(texture)
  // Неоновые вещи держат цвет в карте свечения, а основная картинка у них
  // почти чёрная: без неё на фигуре они выходят тёмными пятнами. Лента
  // кадров у свечения та же, что у основной картинки, — двигаем их вместе.
  glow = glowUrl ? (preloadedGlow ? new Texture(preloadedGlow) : new TextureLoader().load(glowUrl, glowDone, undefined, glowDone)) : null
  if (glow) glowing(glow)
  if (glow && preloadedGlow) glow.needsUpdate = true
  if (preloaded) {
    texture.needsUpdate = true
    onLoaded(texture)
  }
  const material = new MeshLambertMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.05,
    side: DoubleSide,
    ...(glow ? { emissive: 0xffffff, emissiveMap: glow } : {}),
  })
  innerTexture(material)
  material.visible = loaded
  shown = material

  const rig = buildRig(mesh)
  const clip = pickClip(readAnimations(animations), clipName)
  const hidden = hiddenJoints(rig.bones, cover)

  const joints: Object3D[] = []
  const roots = new Map<CosmeticAnchor, Group>()
  let drawn = 0

  rig.bones.forEach((bone, index) => {
    const joint = new Object3D()
    joint.name = bone.name
    joint.visible = !hidden[index]
    joint.position.set(bone.offset[0], bone.offset[1], bone.offset[2])
    // Игра крутит кость вокруг z, затем y, затем x - тот же порядок и здесь.
    poseJoint(joint, bone.rotation, [0, 0, 0])
    const geometry = boneGeometry(bone, INSIDE / mesh.textureWidth, INSIDE / mesh.textureHeight)
    if (geometry) {
      const mesh = new Mesh(geometry, material)
      joint.add(mesh)
      meshes.push(mesh)
      if (!hidden[index]) drawn += 1
    }
    joints.push(joint)

    if (bone.parent >= 0) {
      ;(joints[bone.parent] as Object3D).add(joint)
      return
    }
    const anchor = bone.anchor ?? 'root'
    let root = roots.get(anchor)
    if (!root) {
      root = new Group()
      root.name = 'millida-cosmetic'
      // Вся ветка считается в координатах игры: высота вниз, спина к +z.
      root.scale.set(1, -1, -1)
      root.position.y = anchorShift(anchor)
      roots.set(anchor, root)
    }
    root.add(joint)
  })

  if (!drawn) return []
  built = true
  lighten()

  const started = performance.now()
  let bent: ((seconds: number) => number) | null = null
  const bend = (map: typeof bent) => void (bent = map)
  // The cubes of an effect come and go with its particles; clothes are put on at once.
  const fade = slot === 'EFFECT' && !cosmeticClock.now ? new Fade() : null
  if (fade) for (const root of roots.values()) setLeaver(root, (gone) => fade.leave(gone))
  const pose = () => {
    if (fade) material.opacity = material.emissiveIntensity = cosmeticClock.now ? 1 : fade.level()
    const seconds = cosmeticClock.now ? cosmeticClock.now() : (performance.now() - started) / 1000
    if (frames > 1) {
      const at = cosmeticClock.still ? fullestFrame(texture.image, frames) : Math.floor(seconds * ATLAS_FPS) % frames
      const offset = 1 - (at + 1) / frames
      if (texture.offset.y !== offset) {
        // Кадр ленты — это сдвиг рисунка. `needsUpdate` здесь заливал бы всю ленту на видеокарту заново 20 раз в секунду.
        texture.offset.y = offset
        if (glow) glow.offset.y = offset
      }
    }
    const at = timeline ? timeline.clock() : seconds
    const playing = timeline ? timeline.sequence.clipAt(at) : clip
    const time = timeline ? timeline.sequence.timeAt(at) : bent ? bent(seconds) : seconds
    if (!playing) return
    for (let i = 0; i < rig.bones.length; i += 1) {
      const bone = rig.bones[i] as RigBone
      const joint = joints[i] as Object3D
      const bonePose = poseOf(playing, bone.name, time)
      if (!bonePose) continue
      poseJoint(joint, bone.rotation, bonePose.rotation)
      joint.position.set(
        bone.offset[0] + bonePose.position[0],
        bone.offset[1] + bonePose.position[1],
        bone.offset[2] + bonePose.position[2],
      )
      joint.scale.set(bonePose.scale[0], bonePose.scale[1], bonePose.scale[2])
    }
  }

  // A hidden joint is never rendered, so the clock must hang on a drawn one.
  const first = joints.find((joint, index) => !hidden[index] && joint.children.some((child) => (child as Mesh).isMesh))
  const ticker = first ? (first.children.find((child) => (child as Mesh).isMesh) as Mesh) : null
  if (ticker) ticker.onBeforeRender = pose

  // An emote file carries the whole player skeleton, its empty `cape` group
  // included. Handed to the figure, that group counted as a worn cape and hid
  // the account cape, and nothing brought it back once the emote ended.
  return Array.from(roots.entries())
    .filter(([, object]) => holdsMesh(object))
    .map(([anchor, object]) => ({ anchor, object, pose, length: timeline ? 0 : clip?.length ?? 0, bend }))
}

function holdsMesh(root: Object3D): boolean {
  let found = false
  root.traverse((node) => {
    if ((node as Mesh).isMesh) found = true
  })
  return found
}
