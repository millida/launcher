import {
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LessDepth,
  Mesh,
  MeshBasicMaterial,
  ShaderChunk,
  SRGBColorSpace,
  Vector2,
  type BufferGeometry,
  type MeshLambertMaterial,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { EDGE_ALPHA, EDGE_RGB, brightness, FLOOR, KEEP_HUE, LIGHT, SCENE, measureDark, type DarkLook } from './darkLook'

/**
 * Тёмная вещь в объёмной сцене: тени приподняты кривой darkLook, у краёв контровой свет, по силуэту — светлая кромка.
 * Подключается к материалу вещи после замера её картинки; у светлых вещей шейдер остаётся прежним.
 */

/** Толщина кромки, CSS-пиксели сцены. Снимок, который потом сжимают, просит больше: canvas.dataset.edge. */
const EDGE_PX = 1.5
/** Имя сетки кромки: по нему снимок узнаёт тёмную вещь. */
export const DARK_EDGE = 'millida-dark-edge'
const EDGE_COLOR = new Color().setRGB(EDGE_RGB[0] / 255, EDGE_RGB[1] / 255, EDGE_RGB[2] / 255, SRGBColorSpace)

type Picture = CanvasImageSource & { width: number; height: number }
const looks = new WeakMap<object, DarkLook | null>()

function pixels(image: Picture, height: number): Uint8ClampedArray | null {
  if (typeof document === 'undefined' || !image.width || !image.height) return null
  try {
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = height
    const g = canvas.getContext('2d', { willReadFrequently: true })
    if (!g) return null
    g.drawImage(image, 0, 0)
    return g.getImageData(0, 0, canvas.width, canvas.height).data
  } catch {
    // Картинка с чужого сервера без CORS: точки не прочитать, вещь остаётся как есть.
    return null
  }
}

const fullest = new WeakMap<object, number>()

/**
 * Кадр ленты, по которому снимается вещь с движущейся картинкой: первый, а если он почти пуст (разряд молнии ещё не дошёл) —
 * самый заполненный. Небольшой перевес не считается: у меча самый полный кадр — белая вспышка поверх клинка.
 */
const FULLER = 1.25
export function fullestFrame(image: unknown, frames: number): number {
  if (!image) return 0
  const known = fullest.get(image)
  if (known !== undefined) return known
  const picture = image as Picture
  const px = pixels(picture, picture.height)
  const step = px ? Math.floor(px.length / frames) : 0
  let best = 0
  let first = 0
  let most = -1
  for (let f = 0; f < frames && px; f += 1) {
    let sum = 0
    for (let i = f * step; i < (f + 1) * step; i += 4) sum += (px[i + 3] as number) * (0.3 + brightness(px[i] as number, px[i + 1] as number, px[i + 2] as number))
    if (!f) first = sum
    if (sum > most) {
      most = sum
      best = f
    }
  }
  if (most < first * FULLER) best = 0
  fullest.set(image, best)
  return best
}

/** Развёртка вещи: координаты вершин по шесть на грань, число кадров ленты и доля ширины картинки, которую занимает рисунок. */
export interface Worn {
  uvs: ArrayLike<number>[]
  frames: number
  share: number
}

/** Гасит точки, которых на вещи нет: у чёрных усов на листе лежит ещё и чужой светлый рисунок, и усы светлыми не были. */
function keepWorn(px: Uint8ClampedArray, w: number, frame: number, { uvs, share }: Worn): void {
  const used = new Uint8Array(w * frame)
  for (const uv of uvs)
    for (let q = 0; q + 11 < uv.length; q += 12) {
      const us = [0, 2, 4, 6, 8, 10].map((k) => (uv[q + k] as number) * share * w)
      const vs = [1, 3, 5, 7, 9, 11].map((k) => (1 - (uv[q + k] as number)) * frame)
      const x1 = Math.min(w, Math.ceil(Math.max(...us) - 0.01))
      const y1 = Math.min(frame, Math.ceil(Math.max(...vs) - 0.01))
      for (let y = Math.max(0, Math.floor(Math.min(...vs) + 0.01)); y < y1; y += 1) used.fill(1, y * w + Math.max(0, Math.floor(Math.min(...us) + 0.01)), y * w + x1)
    }
  // Развёртка выходит за картинку (повтор рисунка): судим по всей картинке, как раньше.
  if (!used.includes(1)) return
  for (let i = 0; i < px.length / 4; i += 1) if (!used[i % used.length]) px[i * 4 + 3] = 0
}

/** Замер картинки вещи, один на картинку. */
export function darkLookOf(image: unknown, glow: unknown, worn: Worn): DarkLook | null {
  if (!image) return null
  const known = looks.get(image)
  if (known !== undefined) return known
  const picture = image as Picture
  // У ленты кадров хватает начала: кадры отличаются мелочами, а лента бывает в тысячи точек.
  const frame = Math.round(picture.height / worn.frames)
  const start = (of: Picture) => pixels(of, frame * Math.min(4, worn.frames))
  const px = start(picture)
  if (px) keepWorn(px, picture.width, frame, worn)
  const lit = glow ? start(glow as Picture) : null
  const look = px ? measureDark(px, SCENE, lit && lit.length === px.length ? lit : null) : null
  looks.set(image, look)
  return look
}

const LIFT_PARS = /* glsl */ `
uniform vec4 uDark;
uniform vec2 uTexel;
float darkEdge = 0.0;
float darkPart = 0.0;
`

/** Точка картинки: яркость по кривой liftOf, край рисунка (рядом прозрачная точка) на ступень светлее. */
const LIFT = /* glsl */ `
#include <map_fragment>
#ifdef USE_MAP
{
  vec3 c = pow( diffuseColor.rgb, vec3( 0.4545 ) );
  float b = 0.75 * max( c.r, max( c.g, c.b ) ) + 0.25 * dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  float k = uDark.x * ( 1.0 - smoothstep( LIGHT_A, LIGHT_B, b ) );
  #ifdef USE_EMISSIVEMAP
    vec3 e = texture2D( emissiveMap, vEmissiveMapUv ).rgb;
    k *= 1.0 - clamp( max( e.r, max( e.g, e.b ) ) * 1.6, 0.0, 1.0 );
  #endif
  darkPart = k;
  float lifted = b <= uDark.z
    ? FLOOR_L * clamp( 0.6 + 0.4 * b / max( uDark.y, 0.004 ), 0.6, 1.0 ) + ( uDark.w - FLOOR_L ) * clamp( ( b - uDark.y ) / ( uDark.z - uDark.y ), 0.0, 1.0 )
    : uDark.w + ( b - uDark.z ) / ( 1.0 - uDark.z ) * ( 1.0 - uDark.w );
  float near = min( min( texture2D( map, vMapUv + vec2( uTexel.x, 0.0 ) ).a, texture2D( map, vMapUv - vec2( uTexel.x, 0.0 ) ).a ), min( texture2D( map, vMapUv + vec2( 0.0, uTexel.y ) ).a, texture2D( map, vMapUv - vec2( 0.0, uTexel.y ) ).a ) );
  darkEdge = near < 0.05 ? k : 0.0;
  float want = mix( b, max( b, lifted ), k ) + darkEdge * EDGE_LIFT;
  vec3 kept = c * ( want / max( b, 0.004 ) );
  vec3 plain = vec3( 0.95, 0.985, 1.08 ) * want;
  vec3 shown = mix( plain, kept, mix( KEEP_HUE * smoothstep( 0.0, 0.06, b ), 1.0, smoothstep( 0.12, 0.3, b ) ) );
  diffuseColor.rgb = pow( clamp( mix( c, shown, step( 0.0001, want - b ) ), 0.0, 1.0 ), vec3( 2.2 ) );
}
#endif
`

/** Контровой свет: грани, повёрнутые от зрителя, и верх вещи светлее — читаются складки и толщина. */
const RIM = /* glsl */ `
{
  vec3 toEye = normalize( vViewPosition );
  float graze = 1.0 - abs( dot( normalize( normal ), toEye ) );
  float rim = smoothstep( 0.35, 0.95, graze );
  // Сторона, куда не достаёт ни один источник, не проваливается обратно в чёрное.
  outgoingLight = max( outgoingLight, diffuseColor.rgb * darkPart * SHADE_FLOOR );
  outgoingLight += diffuseColor.rgb * darkPart * RIM_GAIN * rim + RIM_COLOR * ( RIM_ADD * rim * darkPart );
}
#include <opaque_fragment>
`

/** Тонмаппинг сцены вычитает из тёмного постоянную долю и топит его в чёрном; тёмной вещи остаётся только сжатие бликов. */
const TONE = /* glsl */ `
#if defined( TONE_MAPPING )
{
  vec3 lit = gl_FragColor.rgb;
  float peak = max( lit.r, max( lit.g, lit.b ) );
  vec3 soft = peak > 0.76 ? lit * ( ( 1.0 - 0.0576 / ( peak - 0.52 ) ) / peak ) : lit;
  gl_FragColor.rgb = mix( toneMapping( lit ), soft, min( 1.0, darkPart * 2.0 ) );
}
#endif
`

const num = (v: number) => v.toFixed(4)
const TUNE = {
  FLOOR_L: num(FLOOR),
  KEEP_HUE: num(KEEP_HUE),
  EDGE_LIFT: num(0.12),
  RIM_GAIN: num(0.5),
  LIGHT_A: num(LIGHT[0]),
  LIGHT_B: num(LIGHT[1]),
  RIM_ADD: num(0.02),
  SHADE_FLOOR: num(0.8),
  RIM_COLOR: 'vec3( 0.62, 0.7, 0.9 )',
}
const tuned = (glsl: string) => Object.entries(TUNE).reduce((s, [k, v]) => s.replaceAll(k, v), glsl)

/**
 * Координата картинки берётся внутри грани: на срезе пикселя она выходила за край и цепляла соседний рисунок —
 * у чёрной вещи этих точек не видно, у осветлённой вокруг фигуры висели бы штрихи.
 */
const inner = (glsl: string, chunk: 'uv_pars_vertex' | 'uv_pars_fragment') =>
  glsl.replace(`#include <${chunk}>`, ShaderChunk[chunk].replace(/varying vec2 v(Map|EmissiveMap)Uv/g, 'centroid $&'))

/**
 * The same rule for a shader somebody else writes: `onBeforeCompile` is one, and whoever sets his own over `innerTexture` calls this
 * from it. The prize of a chest did not, and dotted lines hung in the air around it (the owner, 29.12.2026).
 */
export function keepInside(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = inner(shader.vertexShader, 'uv_pars_vertex')
  shader.fragmentShader = inner(shader.fragmentShader, 'uv_pars_fragment')
}

/** Обычная вещь: рисунок тот же, но без чёрточек соседнего рисунка вокруг неё. */
export function innerTexture(material: MeshLambertMaterial): void {
  material.onBeforeCompile = keepInside
  material.customProgramCacheKey = () => 'millida-inner'
}

/** Включает осветление у материала вещи. Вызывать после того, как картинка пришла. */
export function liftDark(material: MeshLambertMaterial, look: DarkLook): void {
  const image = material.map?.image as Picture | undefined
  const uniforms = {
    uDark: { value: [look.power, look.low, look.high, look.top] },
    uTexel: { value: new Vector2(1 / (image?.width || 64), 1 / (image?.height || 64)) },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = inner(shader.vertexShader, 'uv_pars_vertex')
    shader.fragmentShader = inner(shader.fragmentShader, 'uv_pars_fragment')
      .replace('#include <common>', '#include <common>\n' + LIFT_PARS)
      .replace('#include <map_fragment>', tuned(LIFT))
      .replace('#include <opaque_fragment>', tuned(RIM))
      .replace('#include <tonemapping_fragment>', TONE)
  }
  material.customProgramCacheKey = () => 'millida-dark'
  material.needsUpdate = true
}

const SIDES = new Float32Array([1, 0, -1, 0, 0, 1, 0, -1])
const sizeNow = new Vector2()

/**
 * Светлая кромка: та же сетка четыре раза, сдвинутая на толщину кромки, на дальнем плане кадра — видна только там,
 * где за вещью пусто, то есть ровно по силуэту. Копии ложатся друг на друга: точку красит только первая, иначе
 * полупрозрачная кромка выходила бы пятнами.
 */
export function edgeMaterial(map: Texture, look: DarkLook): MeshBasicMaterial {
  const material = new MeshBasicMaterial({ map, alphaTest: 0.5 * EDGE_ALPHA, opacity: EDGE_ALPHA, transparent: true, side: 2, depthFunc: LessDepth, toneMapped: false })
  const uniforms = { uEdge: { value: new Vector2() }, uEdgeColor: { value: EDGE_COLOR } }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = inner(shader.vertexShader, 'uv_pars_vertex')
      .replace('#include <common>', '#include <common>\nattribute vec2 edgeSide;\nuniform vec2 uEdge;\nvarying float vFacing;')
      .replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.xy += edgeSide * uEdge * gl_Position.w;\ngl_Position.z = gl_Position.w * 0.99999;\nvFacing = abs( dot( normalize( normalMatrix * normal ), normalize( mvPosition.xyz ) ) );')
    shader.fragmentShader = inner(shader.fragmentShader, 'uv_pars_fragment')
      .replace('#include <common>', '#include <common>\nuniform vec3 uEdgeColor;\nvarying float vFacing;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n// Плоский слой, видимый ребром, дал бы вокруг вещи штрихи в пустоте.\nif ( vFacing < 0.15 ) discard;\ndiffuseColor.rgb = uEdgeColor;')
  }
  material.customProgramCacheKey = () => 'millida-dark-edge'
  material.userData.look = look
  material.userData.fit = (renderer: WebGLRenderer) => {
    const px = (Number(renderer.domElement.dataset?.edge) || EDGE_PX) * look.edge
    renderer.getSize(sizeNow)
    uniforms.uEdge.value.set((2 * px) / Math.max(1, sizeNow.x), (2 * px) / Math.max(1, sizeNow.y))
  }
  return material
}

export function edgeMesh(of: BufferGeometry, material: MeshBasicMaterial): Mesh {
  const geometry = new InstancedBufferGeometry()
  geometry.instanceCount = SIDES.length / 2
  geometry.setAttribute('position', of.getAttribute('position'))
  geometry.setAttribute('normal', of.getAttribute('normal'))
  geometry.setAttribute('uv', of.getAttribute('uv'))
  geometry.setAttribute('edgeSide', new InstancedBufferAttribute(SIDES, 2))
  const mesh = new Mesh(geometry, material)
  mesh.name = DARK_EDGE
  mesh.renderOrder = -1
  const fit = material.userData.fit as (renderer: WebGLRenderer) => void
  mesh.onBeforeRender = (renderer) => fit(renderer)
  return mesh
}
