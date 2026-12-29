/**
 * The live light over the film while the chest is being opened: the glow and the rays of its seams, cracks, the ring of a blow,
 * splinters, the wash of colour when the light jumps a step, the beam behind the shadow of the thing. The film knows nothing of the
 * blows: it only trembles underneath.
 *
 * Two of them with the same levers. `Spark` draws with one small shader and one buffer of points: a blow costs a few bytes, not a new
 * picture. `Flash` is for a weak machine: ready pictures moved by the compositor, no WebGL and nothing to draw in a frame.
 */
export type Rgb = readonly [number, number, number]
/** Where the chest stands: the middle and the size, in shares of the film's frame. */
export interface Mark {
  x: number
  y: number
  w: number
  h: number
}
/** The film on the screen: its size and shift, and the size of the window, CSS pixels. */
export interface Place {
  w: number
  h: number
  x: number
  y: number
  fw: number
  fh: number
}
export interface Light {
  readonly canvas: HTMLElement
  fit(at: Place, mark: Mark): void
  /** A blow: `k` 0…1 — how far the chest has gone, `level` — the light now. */
  blow(k: number, level: number): void
  jump(level: number): void
  /** It knocks from inside before the first blow. */
  stir(): void
  /** Is the chest where it is drawn on: the cracks are seen only then. */
  steady(on: boolean): void
  /** The light rose and fell back. */
  miss(level: number): void
  /** The last blow: everything is drawn back into the chest. */
  suck(): void
  /** The chest goes its own way: the last flash, and the light stays behind. */
  leave(level: number): void
  /** `white` — how much of the screen the flash takes. */
  burst(level: number, white: number): void
  /** The thing has landed on the hero: a ring and sparks around him, shares of the window. */
  pop(x: number, y: number, level: number): void
  /** The beam behind the thing: where it stands in shares of the window, 0 — goes out. */
  beam(k: number, level: number, x?: number, y?: number): void
  /** The show is over: the light goes out by itself. */
  rest(): void
  draw(now: number): void
  dispose(): void
}
export const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb

/**
 * Cracks, as on a block being broken: thin broken lines with short branches. One after another they run from the middle to the edge, each
 * next one on the other side: after every blow the chest looks different. A cell holds the moment it opens, 0 — never.
 */
const GRID = 22
export function cracks(random: () => number = Math.random): Uint8Array {
  const out = new Uint8Array(GRID * GRID), arms = 9, long = GRID * 0.6, mid = GRID / 2
  const line = (x: number, y: number, turn: number, from: number, steps: number, order: (i: number) => number) => {
    for (let i = from; i < from + steps; i++) {
      const cx = Math.floor(x), cy = Math.floor(y), at = cy * GRID + cx
      if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) return
      const o = Math.max(1, Math.min(250, Math.round(order(i))))
      out[at] = out[at] ? Math.min(out[at]!, o) : o
      // One point at a time along the longer side, now and then a step aside: a straight line would look like a stick.
      const a = turn + (random() - 0.5) * 1.9, dx = Math.cos(a), dy = Math.sin(a), m = Math.max(Math.abs(dx), Math.abs(dy))
      ;(x += Math.round(dx / m)), (y += Math.round(dy / m))
      if (steps > 4 && i > 1 && random() < 0.22) line(x, y, turn + (random() < 0.5 ? 0.9 : -0.9), i + 1, 3, order)
    }
  }
  for (let a = 0; a < arms; a++) {
    const turn = (((a * 4) % arms) + random() * 0.5) * ((Math.PI * 2) / arms)
    line(mid + (random() - 0.5) * 3, mid + (random() - 0.5) * 3, turn, 0, Math.ceil(long) + 3, (i) => 12 + ((a + Math.min(1, i / long)) / arms) * 238)
  }
  return out
}

const EASE = (k: number) => k * k * (3 - 2 * k)

const LIGHT_V = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }'
const LIGHT_F = `precision highp float;
uniform vec2 uC, uS, uBeamC; uniform float uH, uPx, uT, uGlow, uPulse, uRing, uWash, uDark, uCrack, uSuck, uBeam; uniform vec3 uTone, uRingTone; uniform sampler2D uMap;
float open(vec2 g) { float o = texture2D(uMap, g).r; return step(.02, o) * step(o, uCrack); }
void main() {
  vec2 f = vec2(gl_FragCoord.x, uH - gl_FragCoord.y), q = (floor(f / uPx) + .5) * uPx, d = (q - uC) / uS.y; float r = length(d), a = atan(d.y, d.x);
  // The light comes out of the seams: the front of the chest stays itself, and the cracks are seen on it.
  vec2 b = abs(q - uC) / uS; float front = smoothstep(1.02, .7, max(b.x, b.y)) * (1. - uSuck * .7); float glow = (exp(-r * mix(.95, 4.5, uSuck)) * .66 + exp(-r * r * 3.) * .3) * (uGlow + uPulse * .4) * (1. + uSuck * 2.4) * (1. - .78 * front);
  float beams = pow(max(0., sin(a * 5. + uT * .7) * .55 + sin(a * 9. - uT * 1.1 + 2.) * .45), 3.) * exp(-r * mix(.5, 3.5, uSuck)) * smoothstep(.55, 1.25, r) * (uGlow * 1.9 + uPulse * 1.3);
  float m = mix(r, max(abs(d.x), abs(d.y)), .55), ring = uRing < 0. ? 0. : smoothstep(.3, 0., abs(m - 1.15 - uRing * 5.)) * (1. - uRing) * (1. - uRing);
  vec2 e = (q - uBeamC) / uH; float shaft = exp(-abs(e.x) * mix(9., 6., clamp(-e.y * 2. + .5, 0., 1.))) * (.42 + .25 * sin(e.y * 38. - uT * 5.) * .4), halo = exp(-length(e) * 5.2);
  vec3 c = uTone * (glow * .75 + beams + uWash * (.12 + .88 * exp(-r * 1.1))) + uRingTone * ring * .28 + mix(uTone, vec3(1.), .55) * max(0., glow - .55) * .3 + uTone * uBeam * (shaft * .75 + halo * 1.05);
  float dark = uDark * mix(smoothstep(.9, 5.5, r), smoothstep(.16, .95, length(e)), min(1., uBeam));
  // The cracks run over the whole front, as on a block being broken. At first they are only dark; the further it goes, the more light
  // comes out of them, and it falls on the wood beside them.
  vec2 g = (f - uC) / (uS * .92) * .5 + .5;
  if (uCrack > 0. && g.x > 0. && g.x < 1. && g.y > 0. && g.y < 1.) {
    float s = 1. / 22., on = open(g), near = max(max(open(g + vec2(s, 0.)), open(g - vec2(s, 0.))), max(open(g + vec2(0., s)), open(g - vec2(0., s)))) * (1. - on), hot = smoothstep(.3, 1., uCrack) * (1. - uSuck * .5);
    c += (mix(uTone, vec3(1.), .25 + .45 * hot) * on * 1.35 + uTone * near * .14) * hot * (.8 + uPulse * .7);
    dark = max(dark, max(on * .8, near * .3 * (1. - hot)));
  }
  // A point with no weight at all is thrown away by WebKit together with its light: a dark disc stood behind the prize.
  gl_FragColor = vec4(c, max(dark, step(.004, max(c.r, max(c.g, c.b))) * .008));
}`
/** A splinter lives by itself: the card counts its way from the moment and the push, nothing is sent again. */
const BIT_V = `attribute vec4 aAt; attribute vec4 aGo; attribute vec4 aC; uniform vec2 uR; uniform float uT; varying vec4 vC;
void main() {
  float t = uT - aGo.x, k = t / aGo.y; vec2 p = aAt.xy + aAt.zw * t * (1. - .35 * min(1., t)) + vec2(0., aGo.w * t * t * .5);
  vC = aC * (t < 0. || k > 1. ? 0. : 1. - smoothstep(.6, 1., k)); gl_PointSize = t < 0. || k > 1. ? 0. : aGo.z * (1. - .45 * k); gl_Position = vec4(p.x / uR.x * 2. - 1., 1. - p.y / uR.y * 2., 0., 1.);
}`
const BIT_F = 'precision mediump float; varying vec4 vC; void main() { gl_FragColor = vC; }'
const BITS = 420
const ONE = 12

export class Spark implements Light {
  readonly canvas = document.createElement('canvas')
  private readonly gl: WebGLRenderingContext
  private readonly light: WebGLProgram
  private readonly bit: WebGLProgram
  private readonly at = new Map<string, WebGLUniformLocation | null>()
  private readonly quad: WebGLBuffer
  private readonly bits: WebGLBuffer
  private readonly data = new Float32Array(BITS * ONE)
  private next = 0
  private until = 0
  private readonly tones: Rgb[]
  private readonly t0 = performance.now()
  private box = { w: 1, h: 1, cx: 0, cy: 0, sx: 1, sy: 1, k: 1 }
  /** Light: what it goes to and where it is. */
  private glow = 0
  private glowTo = 0
  private tone: [number, number, number]
  private toneTo: Rgb
  private ringTone: Rgb
  private dark = 0
  private darkTo = 0
  private crack = 0
  stir() {
    this.hit = this.now()
    this.hitK = 0.3
    this.spray(3, 4, 0.4, [1, 0.86, 0.55])
  }
  private still = 1
  steady(on: boolean) {
    this.still = on ? 1 : 0
  }
  private hit = -9
  private hitK = 0
  private washAt = -9
  private washK = 0
  private suckAt = -9
  private beamK = 0
  private beamTo = 0
  private beamC: [number, number] = [0.5, 0.46]
  private last = 0
  private clean = true
  /**
   * The light of the next chest, put together while its card is read: the first picture of a new shader holds the page for a tenth of a
   * second and more, and that used to be the first blow.
   */
  private static spare: Spark | null = null
  static warm(tones: readonly string[]) {
    try {
      this.spare ??= new Spark(tones, [])
    } catch {}
  }
  static cool() {
    this.spare?.dispose()
    this.spare = null
  }
  static take(tones: readonly string[], chips: readonly Rgb[]): Spark {
    const s = this.spare && !this.spare.gl.isContextLost() ? this.spare : new Spark(tones, chips)
    this.spare = null
    s.chips = chips
    return s
  }
  constructor(tones: readonly string[], private chips: readonly Rgb[]) {
    const gl = this.canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
    if (!gl) throw new Error('нет WebGL')
    this.gl = gl
    this.tones = tones.map(rgb)
    this.toneTo = this.ringTone = this.tones[0]!
    this.tone = [...this.toneTo]
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
    this.light = this.program(LIGHT_V, LIGHT_F)
    this.bit = this.program(BIT_V, BIT_F)
    this.quad = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    this.bits = gl.createBuffer()!
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bits)
    gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, GRID, GRID, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, cracks())
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    // Both shaders draw once, on one point and with no light: the card builds the rest of them only now.
    this.until = 1
    this.dark = 0.01
    this.paint(0.001, 0, 0, -1, 0)
    this.until = this.dark = 0
    gl.clear(gl.COLOR_BUFFER_BIT)
    // Said now, not at the first blow: the page may wait for the card while nobody touches anything yet.
    gl.finish()
  }
  private program(v: string, f: string): WebGLProgram {
    const gl = this.gl, p = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    return p
  }
  private u(p: WebGLProgram, name: string) {
    const key = (p === this.light ? 'l' : 'b') + name
    if (!this.at.has(key)) this.at.set(key, this.gl.getUniformLocation(p, name))
    return this.at.get(key)!
  }
  private now() {
    return (performance.now() - this.t0) / 1000
  }
  fit(p: Place, m: Mark) {
    // The light is soft and square: three quarters of a point of the screen are enough for it.
    const k = Math.min(1, 1100 / Math.max(p.w, 1)) * Math.min(1.25, devicePixelRatio || 1), w = Math.round(p.w * k), h = Math.round(p.h * k)
    if (this.canvas.width !== w || this.canvas.height !== h) (this.canvas.width = w), (this.canvas.height = h), this.gl.viewport(0, 0, w, h)
    if (this.held > 0) return
    this.box = { w, h, k, cx: (m.x * p.fw - p.x) * k, cy: (m.y * p.fh - p.y) * k, sx: (m.w / 2) * p.fw * k, sy: (m.h / 2) * p.fh * k }
  }
  private throw_(n: number, make: (i: number) => readonly number[]) {
    const from = this.next
    for (let i = 0; i < n; i++) this.data.set(make(i), ((this.next = (this.next + 1) % BITS), this.next) * ONE)
    const gl = this.gl
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bits)
    if (this.next > from) gl.bufferSubData(gl.ARRAY_BUFFER, (from + 1) * ONE * 4, this.data.subarray((from + 1) * ONE, (this.next + 1) * ONE))
    else gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data)
  }
  /** Splinters of the chest fall, sparks of the light fly further and add to the picture. */
  private spray(chips: number, sparks: number, force: number, tone: Rgb) {
    const { cx, cy, sx, sy, h } = this.box, t = this.now(), R = Math.random
    this.throw_(chips + sparks, (i) => {
      const spark = i >= chips, a = R() * Math.PI * 2, v = h * (0.35 + R() * 0.9) * force * (spark ? 1.35 : 1), c = spark ? tone : this.chips[Math.floor(R() * this.chips.length)]!, s = 0.75 + R() * 0.35, life = spark ? 0.35 + R() * 0.4 : 0.55 + R() * 0.5
      return [cx + Math.cos(a) * sx * 0.75, cy + Math.sin(a) * sy * 0.75, Math.cos(a) * v, Math.sin(a) * v - h * (spark ? 0.1 : 0.4) * force, t, life, h * (spark ? 0.006 + R() * 0.007 : 0.011 + R() * 0.017), h * (spark ? 0.5 : 2.6), c[0]! * s, c[1]! * s, c[2]! * s, spark ? 0 : 1]
    })
    this.until = Math.max(this.until, t + 1.1)
  }
  blow(k: number, level: number) {
    this.hit = this.now()
    this.hitK = 0.45 + k * 0.55
    this.toneTo = this.tones[level]!
    this.ringTone = this.toneTo.map((v) => 0.35 + v * 0.5) as unknown as Rgb
    this.glowTo = 0.04 + k * k * 0.42 + level * 0.03
    this.darkTo = 0.1 + k * 0.5
    this.crack = 0.1 + k * 0.9
    this.spray(Math.round(8 + k * 26), Math.round(2 + k * 22), 0.55 + k * 0.7, this.toneTo)
  }
  jump(level: number) {
    this.tone = [...this.tones[level]!]
    this.toneTo = this.ringTone = this.tones[level]!
    this.washAt = this.now()
    this.washK = 0.08 + level * 0.012
    this.hitK = 0.9
    this.spray(4, 46, 1.25, this.toneTo)
  }
  miss(level: number) {
    this.washAt = this.now()
    this.washK = 0.1
    this.tone = [...this.tones[Math.min(this.tones.length - 1, level + 1)]!]
  }
  suck() {
    this.suckAt = this.now()
    this.darkTo = 0.8
  }
  leave(level: number) {
    this.suckAt = -9
    this.toneTo = this.ringTone = this.tones[level]!
    this.crack = this.glowTo = this.darkTo = 0
    this.hit = this.washAt = this.now()
    this.hitK = 1.4
    this.washK = 0.35
    this.spray(60, 70, 1.4, this.toneTo)
  }
  burst(level: number, white: number) {
    this.suckAt = -9
    this.tone = [1, 1, 1]
    this.toneTo = this.tones[level]!
    this.washAt = this.now()
    this.washK = white
    this.crack = this.glowTo = 0
    this.darkTo = 0
    this.hit = this.now()
    this.hitK = 1.6
    this.spray(70, 120, 1.7, this.toneTo)
  }
  pop(x: number, y: number, level: number) {
    const b = this.box, was = { ...b }
    Object.assign(b, { cx: x * b.w, cy: y * b.h, sx: b.h * 0.14, sy: b.h * 0.14 })
    this.held = 0.5
    this.hit = this.washAt = this.now()
    this.hitK = 0.5
    this.washK = 0.14
    this.glowTo = 0
    this.tone = [...this.tones[level]!]
    this.toneTo = this.ringTone = this.tones[level]!
    this.spray(0, 60, 0.95, this.toneTo)
    this.back = was
  }
  /** The light stands around the hero this long, then goes back to where the chest was. */
  private held = 0
  private back: Spark['box'] | null = null
  beam(k: number, level: number, x = 0.5, y = 0.46) {
    this.beamTo = k
    this.darkTo = k ? 0.4 : 0
    this.beamC = [x, y]
    if (k) this.toneTo = this.tones[level]!
  }
  rest() {
    this.beamTo = this.glowTo = this.darkTo = this.crack = 0
    this.suckAt = -9
  }
  draw() {
    const gl = this.gl, t = this.now(), dt = Math.min(0.1, t - this.last), go = (v: number, to: number, s: number) => v + (to - v) * (1 - Math.exp(-dt * s))
    this.last = t
    if (this.held > 0 && (this.held -= dt) <= 0 && this.back) (this.box = this.back), (this.back = null)
    this.glow = go(this.glow, this.glowTo, 9)
    this.dark = go(this.dark, this.darkTo, this.suckAt > 0 ? 18 : 6)
    this.beamK = go(this.beamK, this.beamTo, 5)
    for (let i = 0; i < 3; i++) this.tone[i] = go(this.tone[i]!, this.toneTo[i]!, 7)
    const since = t - this.hit, pulse = this.hitK * Math.exp(-since * 9), ring = since < 0.34 && this.hitK > 0 ? since / 0.34 : -1, wash = this.washK * Math.exp(-(t - this.washAt) * 5.5), suck = this.suckAt > 0 ? EASE(Math.min(1, (t - this.suckAt) / 0.18)) : 0
    const idle = this.glow < 0.004 && pulse < 0.004 && wash < 0.004 && this.beamK < 0.004 && this.dark < 0.004 && ring < 0 && t > this.until
    if (idle && this.clean) return
    this.clean = idle
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (!idle) this.paint(t, pulse, wash, ring, suck)
  }
  private paint(t: number, pulse: number, wash: number, ring: number, suck: number) {
    const gl = this.gl, b = this.box, p = this.light, f1 = (n: string, v: number) => gl.uniform1f(this.u(p, n), v)
    gl.useProgram(p)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    const at = gl.getAttribLocation(p, 'p')
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
    gl.uniform2f(this.u(p, 'uC'), b.cx, b.cy)
    gl.uniform2f(this.u(p, 'uS'), b.sx, b.sy)
    gl.uniform2f(this.u(p, 'uBeamC'), this.beamC[0] * b.w, this.beamC[1] * b.h)
    gl.uniform3f(this.u(p, 'uTone'), this.tone[0], this.tone[1], this.tone[2])
    gl.uniform3f(this.u(p, 'uRingTone'), this.ringTone[0]!, this.ringTone[1]!, this.ringTone[2]!)
    f1('uH', b.h), f1('uPx', Math.max(2, Math.round(b.h / 170))), f1('uT', t), f1('uGlow', this.glow), f1('uPulse', pulse), f1('uRing', ring), f1('uWash', wash), f1('uDark', this.dark), f1('uCrack', this.crack * this.still), f1('uSuck', suck), f1('uBeam', this.beamK)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disableVertexAttribArray(at)
    if (t > this.until) return
    const q = this.bit
    gl.useProgram(q)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bits)
    const names = ['aAt', 'aGo', 'aC'].map((n) => gl.getAttribLocation(q, n))
    names.forEach((n, i) => (gl.enableVertexAttribArray(n), gl.vertexAttribPointer(n, 4, gl.FLOAT, false, ONE * 4, i * 16)))
    gl.uniform2f(this.u(q, 'uR'), b.w, b.h)
    gl.uniform1f(this.u(q, 'uT'), t)
    gl.drawArrays(gl.POINTS, 0, BITS)
    names.forEach((n) => gl.disableVertexAttribArray(n))
  }
  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
    this.canvas.width = this.canvas.height = 1
  }
}

/** Ready pictures: one soft spot of light per level, drawn once before the start. The compositor moves and fades them. */
export class Flash implements Light {
  readonly canvas = document.createElement('div')
  private readonly spots: string[]
  private readonly spot = document.createElement('div')
  private readonly wash = document.createElement('div')
  private readonly dark = document.createElement('div')
  private readonly shaft = document.createElement('div')
  private readonly crack = document.createElement('canvas')
  private readonly map = cracks()
  private readonly tones: Rgb[]
  constructor(private readonly hex: readonly string[]) {
    this.tones = hex.map(rgb)
    this.spots = this.tones.map((c) => {
      const s = document.createElement('canvas'), n = 96, g = ((s.width = s.height = n), s.getContext('2d')!), f = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2), on = (k: number, a: number) => `rgba(${c.map((v) => Math.round(255 * (v + (1 - v) * k))).join()},${a})`
      f.addColorStop(0, on(0.7, 0.95)), f.addColorStop(0.28, on(0.15, 0.6)), f.addColorStop(1, on(0, 0))
      g.fillStyle = f
      g.fillRect(0, 0, n, n)
      return `url(${s.toDataURL()})`
    })
    const all = 'position:absolute;pointer-events:none;will-change:transform,opacity;opacity:0;'
    this.canvas.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none'
    this.dark.style.cssText = all + 'inset:0;background:radial-gradient(circle at 50% 55%,transparent 18%,#000 88%)'
    this.wash.style.cssText = all + 'inset:0'
    this.spot.style.cssText = all + `background:${this.spots[0]} center/100% 100%`
    this.shaft.style.cssText = all + 'top:-10%;height:120%;width:34%'
    this.crack.width = this.crack.height = GRID
    this.crack.style.cssText = all + 'image-rendering:pixelated;opacity:1'
    this.canvas.append(this.dark, this.shaft, this.spot, this.crack, this.wash)
  }
  private fade(e: HTMLElement, from: number, to: number, ms: number, grow = 1) {
    e.getAnimations().forEach((a) => a.cancel())
    e.style.opacity = String(to)
    e.animate([{ opacity: from, transform: `scale(${grow})` }, { opacity: to, transform: 'scale(1)' }], { duration: ms, easing: 'ease-out' })
  }
  fit(p: Place, m: Mark) {
    const cx = m.x * p.fw - p.x, cy = m.y * p.fh - p.y, s = m.h * p.fh * 2.6, w = m.w * p.fw * 0.74, h = m.h * p.fh * 0.74
    Object.assign(this.spot.style, { left: cx - s / 2 + 'px', top: cy - s / 2 + 'px', width: s + 'px', height: s + 'px' })
    Object.assign(this.crack.style, { left: cx - w / 2 + 'px', top: cy - h / 2 + 'px', width: w + 'px', height: h + 'px' })
  }
  stir() {
    this.fade(this.spot, 0.45, 0.1, 260, 1.15)
  }
  steady(on: boolean) {
    this.crack.style.visibility = on ? '' : 'hidden'
  }
  private stay = 0
  blow(k: number, level: number) {
    this.stay = 0.12 + k * 0.6
    this.spot.style.backgroundImage = this.spots[level]!
    this.fade(this.spot, 1, this.stay, 220, 1.25 + k * 0.35)
    this.dark.style.opacity = String(0.15 + k * 0.4)
    const g = this.crack.getContext('2d')!, d = g.createImageData(GRID, GRID), c = this.tones[level]!
    this.map.forEach((o, i) => void (o && o / 255 <= 0.12 + k * 0.88 && d.data.set([...c.map((v) => 255 * (v + (1 - v) * 0.45)), 235], i * 4)))
    g.putImageData(d, 0, 0)
  }
  jump(level: number) {
    // The whole window in one flat colour is a fault of the screen, not a light: a tint is enough.
    this.wash.style.background = this.hex[level]!
    this.fade(this.wash, 0.14, 0, 300)
  }
  miss() {}
  suck() {
    this.fade(this.spot, 1, 0.9, 180, 2)
    this.dark.style.opacity = '.85'
  }
  leave(level: number) {
    this.crack.style.opacity = this.dark.style.opacity = '0'
    this.wash.style.background = this.hex[level]!
    this.fade(this.wash, 0.12, 0, 260)
    this.fade(this.spot, 1, 0, 300, 2)
  }
  burst(level: number, white: number) {
    this.crack.style.opacity = this.dark.style.opacity = '0'
    this.wash.style.background = `linear-gradient(#fff,#fff)`
    this.fade(this.wash, Math.min(1, white), 0, 420)
    this.fade(this.spot, 1, 0, 500, 3)
    this.shaft.style.background = `linear-gradient(90deg,transparent,${this.hex[level]!} 50%,transparent)`
  }
  pop(_x: number, _y: number, level: number) {
    this.wash.style.background = this.hex[level]!
    this.fade(this.wash, 0.22, 0, 320)
  }
  beam(k: number, level: number, x = 0.5) {
    this.dark.style.opacity = k ? '.6' : '0'
    this.shaft.style.left = `calc(${x * 100}% - 17%)`
    this.shaft.style.background = `linear-gradient(90deg,transparent,${this.hex[level]!} 50%,transparent)`
    this.shaft.style.transition = 'opacity .3s'
    this.shaft.style.opacity = String(k * 0.6)
  }
  rest() {
    for (const e of [this.spot, this.dark, this.shaft, this.crack]) (e.style.transition = 'opacity .25s'), (e.style.opacity = '0')
  }
  draw() {}
  dispose() {
    this.canvas.remove()
  }
}
