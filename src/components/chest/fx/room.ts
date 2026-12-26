import { Color, DataTexture, RedFormat, InstancedBufferAttribute, InstancedMesh, Matrix4, NearestFilter, ShaderMaterial, Vector4 } from 'three'
import type { Rarity } from '../../../lib/rubies'
import { RELIC_FLOW } from '../../../lib/rarityPalette'
import { GROUND_SPAN, groundMode, groundTexture, type Ground } from './grounds'
import { shadedCube } from './voxels'

/**
 * Комната из блоков: пол и стена. Свет редкости не лежит поверх мыльным пятном — им загораются сами блоки,
 * пикселями в два текселя и ступенями, как уровни света в Minecraft. У каждой редкости свой рисунок на стене.
 * Один InstancedMesh с неподвижными матрицами; кадр меняет только uniform'ы, весь счёт — на видеокарте.
 */
const B = 8
const COLS = 29
const HALF = (COLS - 1) / 2
const FLOOR_FROM = -5
const FLOOR_ROWS = 14
const WALL_ROWS = 13
const COUNT = COLS * (FLOOR_ROWS + WALL_ROWS)
const WAVES = 5
/** Рисунок стены расходится из-за вылетевшей вещи. */
export const EYE = 33

export type Pattern = 'none' | 'rings' | 'vortex' | 'sun' | 'storm' | 'relic'
const PATTERNS: Pattern[] = ['none', 'rings', 'vortex', 'sun', 'storm', 'relic']
export const patternOf = (r: Rarity): Pattern =>
  r === 'RELIC' ? 'relic' : r === 'MYTHIC' ? 'storm' : r === 'LEGENDARY' ? 'sun' : r === 'EPIC' ? 'vortex' : r === 'RARE' ? 'rings' : 'none'

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

/** Камень 8×8: шум и тёмная кромка снизу-справа. */
function stone(): DataTexture {
  const px = new Uint8Array(64)
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const edge = x === 0 || y === 7 ? 1.14 : x === 7 || y === 0 ? 0.6 : 1
      px[y * 8 + x] = Math.min(255, (172 + hash(x * 13 + y * 37) * 50) * edge)
    }
  const t = new DataTexture(px, 8, 8, RedFormat)
  t.magFilter = NearestFilter
  t.minFilter = NearestFilter
  t.needsUpdate = true
  return t
}

const SHARED = /* glsl */ `
uniform float uTime; uniform float uShow; uniform int uPattern; uniform vec2 uEye;
uniform vec4 uWave[${WAVES}]; uniform vec4 uWaveColor[${WAVES}];
float hash1(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
// Расстояние до сундука: по полу и дальше вверх по стене.
float farOf(vec3 p, float wall) { return wall > 0.5 ? 40.0 + length(vec2(p.x, p.y)) * 0.75 : length(p.xz); }
// Рисунок редкости: 0…1 в точке стены.
float paint(vec2 p) {
  vec2 d = p - uEye;
  float r = length(d);
  float a = atan(d.y, d.x);
  if (uPattern == 1) {
    float s = max(abs(d.x), abs(d.y));
    return fract(s / 17.0 - uTime * 0.55) < 0.3 ? max(0.0, 0.95 - s / 74.0) : 0.0;
  }
  if (uPattern == 2) return fract((a * 5.0) / 6.28318 + r * 0.021 - uTime * 0.16) < 0.4 ? max(0.0, 1.0 - r / 82.0) : 0.0;
  if (uPattern == 3) {
    float s = fract(((a + uTime * 0.2) * 10.0) / 6.28318);
    float ray = s < 0.5 ? 1.0 : 0.0;
    float odd = mod(floor(((a + uTime * 0.2) * 10.0) / 6.28318), 2.0);
    return ray * max(0.0, 1.05 - r / (odd < 0.5 ? 96.0 : 58.0));
  }
  if (uPattern == 4) {
    // Молнии: ломаные лучи, каждая мигает своим тактом.
    float zig = abs(fract(r / 26.0) - 0.5) * 0.9;
    float turn = (a * 7.0) / 6.28318 + zig + floor(uTime * 1.6) * 0.37;
    float id = mod(floor(turn), 7.0);
    float on = fract(turn) < 0.34 - r * 0.0022 ? 1.0 : 0.0;
    float blink = hash1(id * 7.0 + floor(uTime * 9.0)) > 0.22 ? 1.0 : 0.3;
    return on * blink * max(0.0, 1.25 - r / 96.0);
  }
  return 0.0;
}
`

/**
 * Свет из щели и земля темы. Настоящих теней нет: форму светового пятна считает сама клетка пола и стены —
 * впереди и по бокам лучи, позади темно, за откинутой крышкой на стене её тень.
 */
const LIGHTS = /* glsl */ `
uniform vec4 uSlit; // открытие крышки 0…1, сила, поворот сундука, высота сундука
uniform vec3 uSlitTone; uniform int uGround; uniform float uGroundShow; uniform vec3 uGroundA; uniform vec3 uGroundB; uniform float uGroundLit; uniform sampler2D uGroundMap;
float slitAt(vec3 p, float wall) {
  float open = uSlit.x;
  if (wall > 0.5) {
    vec2 d = vec2(p.x + 6.0 * open, p.y - 10.0 - uSlit.w);
    float r = length(d);
    float up = smoothstep(-0.25, 0.35, d.y / max(r, 1.0));
    float a = atan(d.x, d.y);
    float ray = 0.22 + 0.78 * step(0.45, hash1(floor(a * 6.0 + 40.0)));
    // Тень крышки: трапеция прямо за ней.
    float lid = step(abs(p.x - 7.0), 13.0 + p.y * 0.12) * step(p.y, 34.0 * open + 4.0);
    return up * ray * max(0.0, 1.1 - r / (34.0 + 64.0 * open)) * (1.0 - 0.8 * lid) * (0.35 + 0.65 * open);
  }
  float s = sin(uSlit.z); float c = cos(uSlit.z);
  vec2 q = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
  float r = length(q);
  float a = atan(q.x, q.y);
  float front = 1.0 - smoothstep(1.7, 2.5, abs(a));
  float ray = 0.3 + 0.7 * step(0.42, hash1(floor(a * 6.0 + 60.0)));
  float near = mix(ray, 1.0, max(0.0, 1.0 - r / 26.0));
  return front * near * pow(max(0.0, 1.0 - r / (30.0 + 74.0 * open)), 1.5) * 1.5;
}
vec3 groundAt(vec3 p, float wall, float far) {
  if (uGround == 2) {
    // Воронка тьмы: спираль втягивается под сундук.
    float r = length(p.xz);
    if (wall > 0.5 || r > uGroundShow * 62.0) return vec3(0.0);
    float a = atan(p.z, p.x);
    float v = fract(a * 0.4775 + r * 0.035 + uTime * 0.45);
    float rim = r > uGroundShow * 62.0 - 5.0 ? 1.0 : 0.0;
    return (v < 0.16 ? uGroundB : v < 0.36 ? uGroundA : vec3(0.0)) * max(0.12, 1.0 - r / 66.0) + uGroundA * rim * 0.7;
  }
  if (uGround == 4) {
    // Танцпол: плиты в два блока зажигаются вразнобой под такт.
    if (wall > 0.5 || far > uGroundShow * 96.0) return vec3(0.0);
    vec2 cell = floor(p.xz / 16.0);
    vec2 in_ = fract(p.xz / 16.0);
    if (in_.x < 0.12 || in_.y < 0.12) return vec3(0.0);
    float h = hash1(cell.x * 3.0 + cell.y * 7.0 + floor(uTime * 2.2) * 5.0);
    return (h > 0.72 ? uGroundB : h > 0.42 ? uGroundA : h > 0.3 ? uTone : uGroundA * 0.12) * max(0.0, 1.0 - far / 96.0) * 0.8;
  }
  bool lava = uGround == 1;
  if (!lava && wall < 0.5) return vec3(0.0);
  // Лава с пола заходит на подножие стены, небо трескается только на стене.
  vec2 at = lava ? vec2(p.x, wall > 0.5 ? -40.0 - p.y : p.z) + ${GROUND_SPAN / 2}.0 : vec2(p.x + ${GROUND_SPAN / 2}.0, p.y);
  vec2 m = texture2D(uGroundMap, at / ${GROUND_SPAN}.0).rg;
  if (m.g < 0.1 || m.r > uGroundShow) return vec3(0.0);
  float fade = lava ? max(0.0, 1.15 - far / 92.0) : 1.0;
  // Жила дышит ступенями, край держится.
  float beat = lava ? 0.8 + 0.1 * floor(3.0 * fract(hash1(floor(at.x / 14.0) + floor(at.y / 14.0) * 7.0) + uTime * 0.55)) : 0.9 + 0.1 * step(0.5, fract(uTime * 1.7));
  // Только что треснувшее — раскалено.
  float fresh = m.r > uGroundShow - 0.12 ? 1.35 : 1.0;
  return (m.g > 0.9 ? uGroundB * beat : m.g > 0.5 ? uGroundA : uGroundA * 0.3) * fade * fresh;
}
`

const VERT = /* glsl */ `
attribute vec3 aSeat; // свой оттенок, 1 — стена, 1 — под сундуком
varying vec3 vAt; varying vec2 vTex; varying float vOwn; varying float vWall; varying float vFace;
${SHARED}
void main() {
  vec4 home = instanceMatrix * vec4(position, 1.0);
  vec3 mid = (instanceMatrix * vec4(0.5, 0.5, 0.5, 1.0)).xyz;
  vOwn = aSeat.x; vWall = aSeat.y; vTex = uv; vFace = color.r;
  vAt = home.xyz;
  float far = farOf(mid, vWall);
  float push = 0.0;
  for (int i = 0; i < ${WAVES}; i++) {
    vec4 w = uWave[i];
    if (w.y <= 0.0) continue;
    float near = 1.0 - abs(far - w.x * w.z) / w.w;
    if (near > 0.0) push += ceil(near * 4.0) / 4.0 * w.y * uWaveColor[i].w;
  }
  if (vWall > 0.5 && uShow > 0.0) push += step(0.2, paint(mid.xy) * uShow) * 2.0;
  push *= 1.0 - aSeat.z;
  if (vWall > 0.5) home.z += push; else home.y += push * 0.6;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(home.xyz, 1.0);
}`

const FRAG = /* glsl */ `
varying vec3 vAt; varying vec2 vTex; varying float vOwn; varying float vWall; varying float vFace;
uniform sampler2D uStone; uniform vec3 uTone; uniform float uLevel; uniform float uGlow; uniform vec3 uRock; uniform vec3 uRelic[3];
uniform float uReach; // дальше этого свет не достаёт: 1 — обычная комната
uniform vec4 uQuiet; // тихое место под подпись: сторона (1 — справа, 2 — снизу), граница, сила
${SHARED}${LIGHTS}
void main() {
  vec3 p = (floor(vAt / 2.0 + 0.01) + 0.5) * 2.0;
  float far = farOf(p, vWall);
  float block = texture2D(uStone, vTex).r * vFace * vOwn;
  float a = max(0.0, ceil((1.0 - far / (104.0 * uReach)) * 8.0) / 8.0);
  vec3 c = uRock * (0.05 + 0.95 * a * a) * uLevel;
  float g = max(0.0, ceil((1.0 - far / (124.0 * uReach)) * 8.0) / 8.0);
  // Дальше от сундука цвет не сереет, а густеет: золото уходит в медь, а не в хаки.
  c += mix(uTone * uTone, uTone, g * g) * uGlow * g * g * (vWall > 0.5 ? 0.42 : 0.8);
  if (uSlit.y > 0.0) {
    float k = floor(slitAt(p, vWall) * uSlit.y * 9.0 + 0.4) / 9.0;
    c += mix(uSlitTone * uSlitTone, uSlitTone, min(1.0, k * 1.6)) * k;
  }
  if (uGround > 0 && uGroundShow > 0.0) c += groundAt(p, vWall, far) * uGroundLit;
  if (vWall > 0.5 && uShow > 0.0) {
    if (uPattern == 5) {
      vec2 d = p.xy - uEye;
      float r = length(d); float q = atan(d.y, d.x);
      float v = fract((r + sin(q * 3.0 + uTime * 0.4) * 9.0 + sin(q * 7.0) * 3.0) / 46.0 - uTime * 0.24);
      vec3 flow = v > 0.9 ? uRelic[2] : v > 0.55 ? uRelic[1] * 1.7 : v > 0.4 ? uRelic[1] * 0.8 : uRelic[0];
      c = mix(c, flow * max(0.16, 1.15 - r / 86.0), uShow);
    } else {
      float k = ceil(paint(p.xy) * 5.0) / 5.0 * uShow;
      c += uTone * k * 0.8;
    }
  }
  for (int i = 0; i < ${WAVES}; i++) {
    vec4 w = uWave[i];
    if (w.y <= 0.0) continue;
    float near = 1.0 - abs(far - w.x * w.z) / w.w;
    // Волна перекрашивает блоки, а не складывается: синяя по оранжевому не даёт розового.
    if (near > 0.0) c = mix(c, uWaveColor[i].rgb, ceil(near * 4.0) / 4.0 * uWaveColor[i].w * 0.9);
  }
  if (uQuiet.z > 0.0) {
    float in_ = uQuiet.x < 1.5 ? p.x - uQuiet.y : uQuiet.y - (vWall > 0.5 ? p.y : -p.z);
    // Снизу темнеет длинной лестницей: короткая читалась как чёрная полоса.
    float dark = uQuiet.x < 1.5 ? ceil(in_ / 5.0) / 3.0 : ceil(in_ / 7.0) / 6.0;
    c *= 1.0 - uQuiet.z * clamp(dark, 0.0, 1.0) * 0.9;
  }
  c *= block;
  // Тёмное золото на камне зеленеет до хаки: чем темнее жёлтый, тем он рыжее.
  float peak = max(c.r, c.g);
  float gold = clamp((min(c.r, c.g) - c.b) / max(peak, 0.001) * 1.6, 0.0, 1.0);
  c.g *= 1.0 - gold * 0.5 * (1.0 - smoothstep(0.02, 0.42, peak));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`

export class Room {
  readonly mesh: InstancedMesh
  /** Свет самой комнаты: 0 — темно, 1 — как обычно. */
  level = 1
  /** Свет редкости от сундука. */
  glow = 0
  /** Насколько проявлен рисунок стены. */
  show = 0
  /** Насколько притушено место под подписью. */
  quiet = 0
  pattern: Pattern = 'none'
  /** Земля темы: рисунок, насколько разошёлся и как ярко горит. */
  private ground = 0
  private groundMap = groundTexture('none')
  spread = 0
  groundLit = 1
  /** Свет из щели: насколько открыта крышка, сила, высота сундука. */
  slitOpen = 0
  slitGain = 0
  slitY = 0
  /** Камень комнаты: у каждой темы свой оттенок. */
  readonly rock = new Color('#39404c')
  readonly slitTone = new Color('#ffffff')
  readonly groundA = new Color('#ff6a1a')
  readonly groundB = new Color('#ffd36a')
  readonly tone = new Color('#9DA3AA')
  private readonly map = stone()
  private readonly geo = shadedCube()
  private readonly mat: ShaderMaterial
  private readonly waves: { at: number; life: number }[] = Array.from({ length: WAVES }, () => ({ at: 0, life: 0 }))
  private next = 0

  constructor() {
    this.geo.translate(0.5, 0.5, 0.5)
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      vertexColors: true,
      uniforms: {
        uTime: { value: 0 },
        uShow: { value: 0 },
        uPattern: { value: 0 },
        uEye: { value: { x: 0, y: EYE } },
        uWave: { value: Array.from({ length: WAVES }, () => new Vector4()) },
        uWaveColor: { value: Array.from({ length: WAVES }, () => new Vector4()) },
        uStone: { value: this.map },
        uTone: { value: this.tone },
        uLevel: { value: 1 },
        uGlow: { value: 0 },
        uRock: { value: this.rock },
        uSlit: { value: new Vector4(0, 0, -0.42, 0) },
        uSlitTone: { value: this.slitTone },
        uGround: { value: 0 },
        uGroundShow: { value: 0 },
        uGroundLit: { value: 1 },
        uGroundA: { value: this.groundA },
        uGroundB: { value: this.groundB },
        uGroundMap: { value: null },
        uReach: { value: 1 },
        uRelic: { value: RELIC_FLOW.a.stops.map((s) => new Color(s)) },
        uQuiet: { value: new Vector4(1, 15, 0, 0) },
      },
    })
    this.mat.uniforms.uGroundMap!.value = this.groundMap
    const mesh = new InstancedMesh(this.geo, this.mat, COUNT)
    mesh.frustumCulled = false
    const seat = new Float32Array(COUNT * 3)
    const m = new Matrix4()
    let i = 0
    const put = (x: number, y: number, z: number, wall: boolean) => {
      // Блок стены вдвое глубже: на изломе между рядами не остаётся щели.
      mesh.setMatrixAt(i, m.makeScale(B, B, wall ? B * 2 : B).setPosition(x, y, wall ? z - B : z))
      // Под сундуком пол стоит на месте: иначе волна прошивает его насквозь.
      seat.set([0.82 + hash(i) * 0.36, wall ? 1 : 0, !wall && Math.hypot(x + B / 2, z + B / 2) < 15 ? 1 : 0], i * 3)
      i++
    }
    for (let r = 0; r < FLOOR_ROWS; r++) for (let c = 0; c < COLS; c++) put((c - HALF - 0.5) * B, -B, (r + FLOOR_FROM) * B, false)
    for (let r = 0; r < WALL_ROWS; r++)
      for (let c = 0; c < COLS; c++) {
        const x = (c - HALF - 0.5) * B
        // Стена загнута к зрителю ступенями по блоку: комната, а не задник.
        const bend = Math.floor(((x + B / 2) / 62) ** 2 * 2) * B
        put(x, r * B, (FLOOR_FROM - 1) * B + bend + (hash(r * 17 + c * 53) > 0.86 ? 2 : 0), true)
      }
    this.geo.setAttribute('aSeat', new InstancedBufferAttribute(seat, 3))
    this.mesh = mesh
  }

  /** Высота, из которой расходится рисунок стены: у подарка — из-за самой награды. */
  eye(y: number) {
    ;(this.mat.uniforms.uEye!.value as { y: number }).y = y
  }

  /** Тихое место под подпись: справа от вещи или под ней. */
  side(right: boolean, from = right ? 12 : 8) {
    const q = this.mat.uniforms.uQuiet!.value as Vector4
    q.x = right ? 1 : 2
    q.y = from
  }

  wave(color: Color, now: number, amp = 3, speed = 0.11, width = 16, life = 900) {
    const i = this.next
    this.next = (i + 1) % WAVES
    this.waves[i] = { at: now, life }
    ;(this.mat.uniforms.uWave!.value as Vector4[])[i]!.set(0, amp, speed, width)
    ;(this.mat.uniforms.uWaveColor!.value as Vector4[])[i]!.set(color.r, color.g, color.b, 1)
  }

  update(now: number) {
    const u = this.mat.uniforms
    u.uTime!.value = now / 1000
    u.uShow!.value = this.show
    u.uPattern!.value = PATTERNS.indexOf(this.pattern)
    u.uLevel!.value = this.level
    u.uGlow!.value = this.glow
    ;(u.uQuiet!.value as Vector4).z = this.quiet
    const slit = u.uSlit!.value as Vector4
    slit.x = this.slitOpen
    slit.y = this.slitGain
    slit.w = this.slitY
    u.uGround!.value = this.ground
    u.uGroundShow!.value = this.spread
    u.uGroundLit!.value = this.groundLit
    for (let i = 0; i < WAVES; i++) {
      const w = this.waves[i]!
      const wave = (u.uWave!.value as Vector4[])[i]!
      const age = now - w.at
      if (!w.life || age >= w.life) {
        wave.y = 0
        continue
      }
      wave.x = age
      ;(u.uWaveColor!.value as Vector4[])[i]!.w = age < 0 ? 0 : 1 - age / w.life
    }
  }

  /** Комната темы: камень, земля и насколько далеко достаёт свет. */
  dress(t: { rock: string; ground: Ground; groundA: string; groundB: string; reach: number }) {
    this.rock.set(t.rock)
    this.groundA.set(t.groundA)
    this.groundB.set(t.groundB)
    this.ground = groundMode(t.ground)
    this.groundMap.dispose()
    this.groundMap = groundTexture(t.ground)
    this.mat.uniforms.uGroundMap!.value = this.groundMap
    this.mat.uniforms.uReach!.value = t.reach
  }

  dispose() {
    this.mesh.dispose()
    this.geo.dispose()
    this.mat.dispose()
    this.map.dispose()
    this.groundMap.dispose()
  }
}
