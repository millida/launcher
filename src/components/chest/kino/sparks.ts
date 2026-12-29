import { AdditiveBlending, BufferAttribute, Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, ShaderMaterial, Vector3 } from 'three'
import { NOISE } from './glsl'

/**
 * Частицы на видеокарте: процессор задаёт взрыв один раз, дальше каждую считает вершинный шейдер от времени.
 * Искра вытянута по скорости, уголёк — точка, осколок — гранёный, дым — облако с шумом, рубчик — знак стола зачарований.
 */
export type Shape = 'spark' | 'ember' | 'shard' | 'smoke' | 'rune' | 'pixel'
const SHAPES: Shape[] = ['spark', 'ember', 'shard', 'smoke', 'rune', 'pixel']

export interface Spray {
  shape: Shape
  n: number
  /** Откуда: точка и разброс по осям. */
  at: Vector3
  box?: [number, number, number]
  /** Скорость: от и до; `cone` — направление и насколько от него отклоняемся (0 — луч, 1 — шар). */
  speed: [number, number]
  dir?: Vector3
  cone?: number
  /** Сплюснуть по высоте: 0 — кольцо по земле. */
  flat?: number
  gravity?: number
  drag?: number
  life: [number, number]
  /** Когда рождаются: всё сразу или за столько секунд. */
  over?: number
  size: [number, number]
  /** Цвет в начале и в конце жизни, с яркостью. */
  from: string
  to: string
  heat?: number
  cool?: number
  /** Завихрение и закрутка вокруг вертикали. */
  curl?: number
  swirl?: number
  /** Тянет к точке at вместо разлёта. */
  suck?: boolean
  /** Живёт по кругу, а не один раз. */
  loop?: boolean
  stretch?: number
  alpha?: number
}

const VERT = /* glsl */ `
attribute vec4 aA; attribute vec4 aB;
uniform float uT, uGravity, uDrag, uOver, uCurl, uSwirl, uSuck, uLoop, uStretch, uCone, uFlat, uShape, uHeat, uCool;
uniform vec2 uSpeed, uLife, uSize; uniform vec3 uAt, uBox, uDir, uFrom, uTo;
varying vec2 vP; varying vec4 vC; varying float vK; varying float vS;
${NOISE}
vec3 pos(float t, vec3 home, vec3 v) {
  float e = uDrag > 0. ? (1. - exp(-uDrag * t)) / uDrag : t;
  vec3 p = home + v * e; p.y -= uDrag > 0. ? uGravity * (t - e) / uDrag : .5 * uGravity * t * t;
  if (uCurl > 0.) p += (vec3(vnoise(home * 1.7 + t * .8 + aB.x * 9.), vnoise(home * 1.7 + 40. + t * .8 + aB.y * 9.), vnoise(home * 1.7 + 80. + t * .8 + aB.z * 9.)) - .5) * uCurl * min(1., t * 1.5);
  if (uSwirl != 0.) { float a = uSwirl * t; vec2 q = p.xz - uAt.xz; p.xz = uAt.xz + vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a)); }
  return p;
}
void main() {
  float life = mix(uLife.x, uLife.y, aB.w); float born = aA.w * uOver; float t = uT - born;
  if (uLoop > .5) t = mod(uT + aA.w * life * 7.3, life);
  float k = t / life; vK = k; vS = aB.z; vP = position.xy * 2.;
  if (t < 0. || k >= 1. || uT < 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float z = aA.x * 2. - 1., a = aA.y * 6.28318; vec3 ball = vec3(sqrt(1. - z * z) * cos(a), z, sqrt(1. - z * z) * sin(a));
  vec3 d = normalize(mix(uDir, ball, uCone)); d.y *= uFlat; d = normalize(d + 1e-4);
  float sp = mix(uSpeed.x, uSpeed.y, aA.z * aA.z);
  vec3 home = uAt + (h33(aA.xyz * 91.7) - .5) * uBox; vec3 v = d * sp;
  vec3 p, q;
  if (uSuck > .5) { vec3 far = uAt + ball * mix(uSpeed.x, uSpeed.y, aA.z); float e = k * k * k; p = mix(far, uAt, e); float w = uSwirl * e; vec2 r = p.xz - uAt.xz; p.xz = uAt.xz + vec2(r.x * cos(w) - r.y * sin(w), r.x * sin(w) + r.y * cos(w)); q = mix(far, uAt, pow(max(0., k - .03), 3.)); }
  else { p = pos(t, home, v); q = pos(max(0., t - .02), home, v); }
  float s = mix(uSize.x, uSize.y, aB.x * aB.x);
  float heat = mix(uHeat, uCool, k);
  vec3 col = mix(uFrom, uTo, smoothstep(0., .85, k)) * heat;
  float fade = min(1., t * 30.) * (1. - smoothstep(.55, 1., k));
  vec4 m = modelViewMatrix * vec4(p, 1.);
  if (uShape < .5) {
    vec4 mq = modelViewMatrix * vec4(q, 1.); vec2 dir = m.xy - mq.xy; float l = length(dir); dir = l > 1e-5 ? dir / l : vec2(0., 1.);
    float len = s * .5 + l * uStretch; m.xy += dir * position.y * len * 2. + vec2(dir.y, -dir.x) * position.x * s * (1. - k * .6);
  } else {
    float grow = uShape > 2.5 && uShape < 3.5 ? 1. + (1. - exp(-t * 2.6)) * 2.6 : 1. - k * .5;
    float r = aB.y * 6.28 + t * (aB.x - .5) * (uShape > 2.5 && uShape < 3.5 ? .8 : 9.);
    if (uShape > 3.5) r = floor(aB.y * 4.) * .0;
    vec2 e = position.xy * s * 2. * grow; m.xy += vec2(e.x * cos(r) - e.y * sin(r), e.x * sin(r) + e.y * cos(r));
    // Угольки мерцают.
    if (uShape > .5 && uShape < 1.5) col *= .55 + .9 * h11(floor(uT * 24.) + aB.z * 311.);
  }
  // Частица у самого стекла не закрывает кадр.
  fade *= smoothstep(.25, 1.4, -m.z);
  vC = vec4(col, fade); gl_Position = projectionMatrix * m;
}`
const FRAG = /* glsl */ `
varying vec2 vP; varying vec4 vC; varying float vK; varying float vS; uniform float uShape, uAlpha, uT; uniform vec3 uLit; ${NOISE}
void main() {
  float a = 0.; vec3 c = vC.rgb; float r = length(vP);
  if (uShape < .5) { a = max(0., 1. - abs(vP.x)) * smoothstep(1., .1, abs(vP.y)) * (vP.y * .35 + .65); a *= a; }
  else if (uShape < 1.5) { a = exp(-r * r * 5.) + smoothstep(.34, .22, r); }
  else if (uShape < 2.5) { vec2 p = vP; float f = max(abs(p.x) * .9 + p.y * .5, -p.y); a = step(f, .62); c *= .5 + .9 * step(p.x * .6 + vS * .5, p.y) + .7 * step(.93, fract(vS * 7. + uT * 1.7)); }
  else if (uShape < 3.5) {
    float n = fbm3(vec3(vP * 1.35 + vS * 40., uT * .35 + vS * 9.)); a = smoothstep(1., .1, r + (n - .45) * 1.15) * .85;
    // Дым освещён: к свету ярче, вглубь темнее.
    float s = fbm3(vec3((vP + vec2(.22, .3)) * 1.35 + vS * 40., uT * .35 + vS * 9.)); c *= clamp(1. + (n - s) * 4.2, .12, 2.6); c += uLit * smoothstep(.5, .9, n) * (1. - vK);
  }
  else if (uShape < 4.5) { vec2 g = floor((vP * .5 + .5) * 5.); float on = step(.5, h13(vec3(g.x > 2. ? 4. - g.x : g.x, g.y, floor(vS * 26.)))); a = on * step(max(abs(vP.x), abs(vP.y)), .98); }
  else { a = step(max(abs(vP.x), abs(vP.y)), .7); }
  a *= vC.a * uAlpha; if (a < .003) discard;
  gl_FragColor = vec4(c, a);
}`

const quad = () => {
  const g = new InstancedBufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

export class Sparks {
  readonly mesh: Mesh
  private readonly u: Record<string, { value: unknown }>
  private t0 = Infinity

  constructor(readonly s: Spray, seed = 1) {
    let x = (seed * 7919 + s.n) % 2147483647
    const rnd = () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646
    const a = new Float32Array(s.n * 4), b = new Float32Array(s.n * 4)
    for (let i = 0; i < a.length; i++) (a[i] = rnd()), (b[i] = rnd())
    const g = quad()
    g.setAttribute('aA', new InstancedBufferAttribute(a, 4))
    g.setAttribute('aB', new InstancedBufferAttribute(b, 4))
    g.instanceCount = s.n
    this.u = {
      uT: { value: -1 }, uShape: { value: SHAPES.indexOf(s.shape) }, uGravity: { value: s.gravity ?? 0 }, uDrag: { value: s.drag ?? 0 }, uOver: { value: s.over ?? 0 },
      uCurl: { value: s.curl ?? 0 }, uSwirl: { value: s.swirl ?? 0 }, uSuck: { value: s.suck ? 1 : 0 }, uLoop: { value: s.loop ? 1 : 0 }, uStretch: { value: s.stretch ?? 1.4 },
      uCone: { value: s.cone ?? 1 }, uFlat: { value: s.flat ?? 1 }, uSpeed: { value: s.speed }, uLife: { value: s.life }, uSize: { value: s.size },
      uAt: { value: s.at }, uBox: { value: new Vector3(...(s.box ?? [0, 0, 0])) }, uDir: { value: (s.dir ?? new Vector3(0, 1, 0)).clone().normalize() },
      uFrom: { value: new Color(s.from) }, uTo: { value: new Color(s.to) }, uHeat: { value: s.heat ?? 1 }, uCool: { value: s.cool ?? s.heat ?? 1 }, uAlpha: { value: s.alpha ?? 1 }, uLit: { value: new Color(0, 0, 0) },
    }
    const smoke = s.shape === 'smoke' || s.shape === 'shard'
    this.mesh = new Mesh(g, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.u, transparent: true, depthWrite: false, blending: smoke ? NormalBlending : AdditiveBlending }))
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = s.shape === 'smoke' ? 2 : 3
  }
  /** Дать залп; место можно подвинуть. */
  fire(t: number, at?: Vector3, dir?: Vector3) {
    this.t0 = t
    if (at) (this.u.uAt!.value as Vector3).copy(at)
    if (dir) (this.u.uDir!.value as Vector3).copy(dir).normalize()
  }
  tint(from: Color, to?: Color) {
    ;(this.u.uFrom!.value as Color).copy(from)
    if (to) (this.u.uTo!.value as Color).copy(to)
  }
  /** Свет изнутри дыма. */
  lit(c: Color, k: number) {
    ;(this.u.uLit!.value as Color).copy(c).multiplyScalar(k)
  }
  set alpha(k: number) {
    this.u.uAlpha!.value = k
  }
  stop() {
    this.t0 = Infinity
  }
  update(t: number) {
    const k = t - this.t0
    this.u.uT!.value = k
    this.mesh.visible = k >= 0 && (!!this.s.loop || k < (this.s.over ?? 0) + this.s.life[1])
  }
  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as ShaderMaterial).dispose()
  }
}
