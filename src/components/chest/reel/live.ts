import { AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, HalfFloatType, HemisphereLight, LinearSRGBColorSpace, Mesh, NoBlending, NoToneMapping, OrthographicCamera, PCFShadowMap, PerspectiveCamera, PlaneGeometry, PointLight, Points, Quaternion, Vector3, Vector4, Scene, ShaderMaterial, WebGLRenderer, WebGLRenderTarget, type Group, type Light } from 'three'
import { compileScene } from '../../../vendor/mine3d/core/compile-scene'
import type { Pack } from './pack'
import type { Prize } from './prize'

/**
 * Живой слой: один герой с вещью поверх записи. Камера, поза и свет идут по дорожке, снятой вместе со сценой, и та же
 * проявка — поэтому он стоит в кадре, как снятый. Модель даёт тот, кто встраивает: лаунчер — свою, сайт — свою.
 */
type Turn = [x: number, y: number, z: number]
/** Повороты частей тела, радианы, порядок XYZ; `open` — крылья раскрыты, 0…1 и чуть больше на хлопке; `flap` — взмах. */
export interface Limbs {
  head: Turn
  rightArm: Turn
  leftArm: Turn
  rightLeg: Turn
  leftLeg: Turn
  open: number
  flap: number
}
/** Points of the hero's picture at most: he is of large cubes, and twice as many only took the frames away from the film (the owner, 26.12.2026). */
const POINTS = 1.25e6
const PARTS = ['head', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg'] as const
export interface Actor {
  root: Group
  /** Рычаги вещи: руки 0…1, свет 0…1, взмах, усиление, блик, просвет, цвет просвета. */
  pose(p: { arms: number; lit: number; flap: number; gain: number; sheen: number; thru: number; thruC: Color }): void
  /** Ролик с игрой (`track.body`): поза и крылья этого кадра. Место и поворот всего тела ставит плеер, в `root`. */
  limbs?(p: Limbs): void
  /** Контровой свет: цвет, сила, откуда. */
  rim(color: Color, k: number, x: number, y: number, z: number): void
  update(dt: number): void
  /** The thing on or off: the hero comes without it, and it flies to him. */
  wear?(on: boolean): void
  /** Во сколько раз герой с вещью шире кадра-образца; узкий экран отодвинет его. */
  wide?: number
  dispose(): void
}

/** Проявка та же, что у записи: иначе герой другого тона, чем мир вокруг. Прозрачное складывается в свете, до проявки. */
const PRINT = /* glsl */ `
varying vec2 vUv; uniform sampler2D tMap; uniform float uExposure, uFlash, uInk, uShine; uniform vec3 uLift, uFlashTone; uniform float uFilm; uniform vec4 uFilmP;
vec3 aces(vec3 v) { v = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * v; v = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081); return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * v, 0., 1.); }
// Проявка роликов с игрой — AgX, как у Blender: яркое не выгорает в чистый цвет, а светлеет.
vec3 agx(vec3 v) {
  v = mat3(.6274, .0691, .0164, .3293, .9195, .0880, .0433, .0113, .8956) * v;
  v = mat3(.856627153315983, .137318972929847, .11189821299995, .0951212405381588, .761241990602591, .0767994186031903, .0482516061458583, .101439036467562, .811302368396859) * v;
  v = clamp((log2(max(v, 1e-10)) + 12.47393) / 16.5, 0., 1.);
  vec3 x = v * v, y = x * x; v = 15.5 * y * x - 40.14 * y * v + 31.96 * y - 6.868 * x * v + .4298 * x + .1191 * v - .00232;
  v = pow(max(v, 0.), vec3(uFilmP.x)); v = mix(vec3(dot(v, vec3(.2126, .7152, .0722))), v, uFilmP.y);
  v = mat3(1.1271005818144368, -.1413297634984383, -.14132976349843826, -.11060664309660323, 1.157823702216272, -.11060664309660294, -.016493938717834573, -.016493938717834257, 1.2519364065950405) * v;
  v = pow(max(v, 0.), vec3(2.2)); return clamp(mat3(1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187) * v, 0., 1.);
}
void main() {
  vec4 t = texture2D(tMap, vUv); float a = clamp(t.a, 0., 1.); vec3 c = a > .02 ? t.rgb / a : t.rgb;
  if (uFilm > .5) { c = mix(agx(c * uExposure), vec3(1.), uFlash); c = pow(c, vec3(1. / 2.2)); c += uFilmP.z * (c * c * (3. - 2. * c) - c); c = max(mix(vec3(dot(c, vec3(.3, .59, .11))), c, uFilmP.w), 0.); gl_FragColor = vec4(a > .02 ? c * a : c, a); return; }
  c = aces(max(mix(c * uExposure, uFlashTone * 3., uFlash) + uLift * step(.02, a), 0.)); float l = dot(c, vec3(.2126, .7152, .0722)); c = max(mix(vec3(l), c, 1.08), 0.); c = mix(c, c * c * (3. - 2. * c), .37);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c)); gl_FragColor = vec4(a > .02 ? c * a : c, a);
  // The shadow of the thing: whatever it is made of and however it glows, only its outline is left.
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.010, .012, .018) * gl_FragColor.a, uInk);
  // It has just come into its colour: white for a moment, itself and nothing around it.
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(gl_FragColor.a), uShine);
}`

/** Перед героем: три десятка искр и одна молния. Без них он выглядит наклеенным на запись. */
class Front {
  readonly root: Points
  readonly bolt: Mesh
  private readonly u = { uT: { value: 0 }, uC: { value: new Color() }, uK: { value: 0 }, uPx: { value: 1 } }
  private readonly b = { uC: { value: new Color('#ffffff') }, uK: { value: 0 } }
  constructor(spark: string) {
    const n = 38, a = new Float32Array(n * 4)
    for (let i = 0; i < a.length; i++) a[i] = Math.random()
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3))
    g.setAttribute('aR', new BufferAttribute(a, 4))
    this.u.uC.value.set(spark)
    this.root = new Points(g, new ShaderMaterial({
      transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, blending: AdditiveBlending, uniforms: this.u,
      vertexShader: 'attribute vec4 aR; uniform float uT, uPx; varying float vA; void main() { float k = fract(uT * (.16 + aR.w * .2) + aR.x); vec3 p = vec3((aR.y - .5) * 5.4 + sin(uT * .9 + aR.x * 40.) * .3, (aR.z - .5) * 3.6 + k * 1.5 - .5, .9 + aR.x * 1.4); vec4 m = modelViewMatrix * vec4(p, 1.); vA = sin(k * 3.1416) * (.35 + .65 * step(.4, fract(uT * 3. * aR.w + aR.y * 9.))); gl_PointSize = (.03 + aR.w * aR.w * .07) * uPx / -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: 'uniform vec3 uC; uniform float uK; varying float vA; void main() { float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(mix(uC, vec3(1.), .55) * (exp(-r * r * 5.) + smoothstep(.34, .22, r)) * vA * uK, 0.); }',
    }))
    // Ломаная лента сверху справа к плечу.
    const p: number[] = [], x: number[] = [], idx: number[] = []
    let ax = 5.2, ay = 6.4
    const N = 11
    for (let i = 0; i <= N; i++) {
      const k = i / N, w = 0.1 + 0.05 * (1 - k)
      const bx = 5.2 + (0.35 - 5.2) * k + (i && i < N ? (Math.random() - 0.5) * 0.9 : 0), by = 6.4 + (0.35 - 6.4) * k + (i && i < N ? (Math.random() - 0.5) * 0.35 : 0)
      const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1
      p.push(bx - (dy / l) * w, by + (dx / l) * w, 0.7, bx + (dy / l) * w, by - (dx / l) * w, 0.7), x.push(0, 1)
      if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1)
      ;(ax = bx), (ay = by)
    }
    const bg = new BufferGeometry()
    bg.setAttribute('position', new BufferAttribute(new Float32Array(p), 3))
    bg.setAttribute('aX', new BufferAttribute(new Float32Array(x), 1))
    bg.setIndex(idx)
    this.bolt = new Mesh(bg, new ShaderMaterial({ transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false, side: 2, blending: AdditiveBlending, uniforms: this.b, vertexShader: 'attribute float aX; varying float vX; void main() { vX = aX; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float vX; uniform vec3 uC; uniform float uK; void main() { float d = abs(vX - .5) * 2.; gl_FragColor = vec4((uC * exp(-d * 3.) + exp(-d * d * 18.)) * uK, 0.); }' }))
    this.b.uC.value.set(spark)
    this.root.frustumCulled = this.bolt.frustumCulled = false
    this.root.renderOrder = this.bolt.renderOrder = 9
  }
  update(t: number, k: number, px: number, x: number, y: number, z: number, struck: number) {
    this.u.uT.value = t
    this.u.uK.value = k
    this.u.uPx.value = px
    this.root.position.set(x, y, z)
    this.bolt.position.set(x, y, z)
    // Бьёт дважды, живёт пятую долю секунды. Погасшую не прячем: шейдер, собранный в миг удара, стоил бы рывка.
    this.b.uK.value = struck < 0 || struck > 0.22 ? 0 : struck < 0.05 ? 1.6 : struck < 0.09 ? 0.2 : 1.2 * (1 - (struck - 0.09) / 0.13)
  }
  dispose() {
    for (const m of [this.root, this.bolt]) m.geometry.dispose(), (m.material as ShaderMaterial).dispose()
  }
}

export class Live {
  readonly canvas = document.createElement('canvas')
  private readonly gl: WebGLRenderer
  private readonly rt = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 2 })
  private readonly print = new ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: PRINT, depthTest: false, depthWrite: false, blending: NoBlending, uniforms: { tMap: { value: this.rt.texture }, uExposure: { value: 1 }, uFlash: { value: 0 }, uInk: { value: 0 }, uShine: { value: 0 }, uLift: { value: new Color(0, 0, 0) }, uFlashTone: { value: new Color(1, 1, 1) }, uFilm: { value: 0 }, uFilmP: { value: new Vector4(0.98, 1.03, 0.42, 1.16) } } })
  private readonly sheet = new Scene()
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly scene = new Scene()
  private readonly cam = new PerspectiveCamera(42, 1.6, 0.1, 300)
  private readonly lights: Light[]
  private readonly c = new Color()
  private readonly thru = new Color()
  private actor: Actor | null = null
  /** A film with play: the hero is close to the camera, and his hair and hands shade him. The main light of the track casts it. */
  private readonly key: DirectionalLight | null = null
  private readonly front: Front | null = null
  private lit = -1
  private box = { w: 1, h: 1, x: 0, y: 0, fw: 1, fh: 1, small: true, light: false }
  /** `light` — слабая машина: меньше точек и без сглаживания, поза и свет те же. May turn on in the middle of the chest. */
  constructor(private readonly p: Pack, public light = false) {
    this.gl = new WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
    // The check waits for the card to finish building the shader: sixty milliseconds in the middle of the first frames.
    this.gl.debug.checkShaderErrors = false
    this.gl.outputColorSpace = LinearSRGBColorSpace
    // Two scenes go into one picture, the hero and the thing over him: we clear it ourselves.
    this.gl.autoClear = false
    this.gl.toneMapping = NoToneMapping
    const q = new Mesh(new PlaneGeometry(2, 2), this.print)
    q.frustumCulled = false
    this.sheet.add(q)
    this.gl.setClearColor(0, 0)
    if (p.front) (this.front = new Front(p.front.spark)), this.scene.add(this.front.root), p.front.bolt && this.scene.add(this.front.bolt)
    // Миг, когда вещь загорается: по нему бьёт молния.
    this.lit = p.track.rows.findIndex((r) => r[13]! > 0.5) / p.track.rate
    this.lights = p.track.lights.map((l) => {
      const x = l.kind === 'DirectionalLight' ? new DirectionalLight() : l.kind === 'HemisphereLight' ? new HemisphereLight() : l.kind === 'AmbientLight' ? new AmbientLight() : new PointLight(0xffffff, 1, l.dist, l.decay)
      this.scene.add(x)
      if (x instanceof DirectionalLight) this.scene.add(x.target)
      return x
    })
    if (p.track.body && !light && this.lights[1] instanceof DirectionalLight) {
      const k = (this.key = this.lights[1]), s = k.shadow, c = s.camera
      this.gl.shadowMap.enabled = k.castShadow = true
      this.gl.shadowMap.type = PCFShadowMap
      s.mapSize.set(1024, 1024)
      ;(c.left = c.bottom = -2.4), (c.right = c.top = 2.4), (c.near = 11), (c.far = 21)
      ;(s.bias = -0.002), (s.normalBias = 0.012), (s.radius = 4)
    }
  }
  private busy: Promise<unknown> | null = null
  /** Герой готов: ставим и собираем шейдеры в стороне от главного потока — ни вход, ни развязка не дёрнутся. */
  async wear(a: Actor) {
    if (this.actor) this.scene.remove(this.actor.root), this.actor.dispose()
    this.actor = a
    this.shaded(a)
    this.scene.add(a.root)
    // The shaders are built for all of it, the thing included: it is taken off after that.
    a.wear?.(true)
    // Кадр развязки целиком, но невидимый: картинки и шейдеры уезжают в видеокарту сейчас, а не в главный миг.
    a.update(0.016)
    // Собираем под то же полотно, в которое будем рисовать: от него зависит вид шейдера.
    this.gl.setRenderTarget(this.rt)
    const world = compileScene(this.gl, this.scene, this.cam)
    this.gl.setRenderTarget(null)
    this.busy = Promise.all([world, compileScene(this.gl, this.sheet, this.flat)]).catch(() => {})
    const job = this.busy
    await job
    // Закрыли, пока собирали.
    if (this.busy !== job) return
    this.busy = null
    if (this.actor !== a) return
    // Две позы: у погашенной и зажжённой вещи разные шейдеры.
    for (const s of [0, this.p.track.rows.length / this.p.track.rate]) this.at(s, 0.016)
    a.wear?.(!this.naked)
    this.canvas.style.visibility = 'hidden'
  }
  /** Тот же герой, но уже в вещи: новый собирается за кадром и встаёт на место прежнего одним кадром. */
  async change(a: Actor) {
    if (this.busy) await this.busy
    const old = this.actor
    if (!old) return this.wear(a)
    a.root.scale.setScalar(1e-6)
    this.shaded(a)
    // The shaders are built for all of it, the thing included.
    a.wear?.(true)
    a.update(0.016)
    this.scene.add(a.root)
    this.gl.setRenderTarget(this.rt)
    const job = (this.busy = compileScene(this.gl, this.scene, this.cam).catch(() => {}))
    this.gl.setRenderTarget(null)
    await job
    if (this.busy !== job) return a.dispose()
    this.busy = null
    this.actor = a
    a.wear?.(!this.naked)
    this.scene.remove(old.root)
    old.dispose()
  }
  /** Only the body casts and takes the shadow: the wings open in the shader, the map would see them shut. */
  private shaded(a: Actor) {
    if (this.key) a.root.traverse((n) => void ((n as Mesh).isMesh && ((n as Mesh).material as { userData?: { body?: boolean } }).userData?.body && (n.castShadow = n.receiveShadow = true)))
  }
  /** The first picture of the full size is drawn unseen, while everything holds its breath: made at the prize it held the page for a tenth of a second. */
  rehearse(prize: Prize | null) {
    if (this.busy || this.lost) return
    // A speck of it, in its place on the screen: the window makes room for this layer now, not when the prize comes (a tenth of a second).
    if (prize) prize.place(0.5, 0.5, 0.003, 0), (this.prize = prize)
    this.canvas.style.visibility = ''
    this.draw(!!this.actor)
    this.prize = null
    this.laid = true
  }
  /** До последнего удара холст крошечный: полный размер — это сотни мегабайт, а смотреть на нём не на что. */
  full = false
  /** Размер на экране и какой кусок полного кадра виден. */
  fit(w: number, h: number, x: number, y: number, fw: number, fh: number) {
    const b = this.box, small = !this.full
    if (b.w === w && b.h === h && b.fw === fw && b.fh === fh && Math.abs(b.x - x) < 0.5 && Math.abs(b.y - y) < 0.5 && b.small === small && b.light === this.light) return
    const size = b.w !== w || b.h !== h || b.small !== small || b.light !== this.light
    this.box = { w, h, x, y, fw, fh, small, light: this.light }
    if (this.light) this.rt.samples = 0
    if (size) this.gl.setPixelRatio(small ? 64 / w : Math.min(devicePixelRatio || 1, 2, Math.sqrt((this.light ? 0.6e6 : POINTS) / (w * h)))), this.gl.setSize(w, h, false), this.rt.setSize(this.canvas.width, this.canvas.height)
    this.cam.aspect = fw / fh
    this.cam.setViewOffset(fw, fh, x, y, w, h)
  }
  /** The thing by itself, over the film and over the hero; null — it is on him or is not there yet. */
  prize: Prize | null = null
  /** The hero comes in his own colours: the shadow and the lightning of the track belong to the thing he used to come with. */
  plain = false
  /** He has just put the thing on: seconds of the track. The lightning strikes then. */
  struck = Infinity
  private naked = false
  /** The hero without the thing: it is still in the light and will fly to him. */
  set bare(on: boolean) {
    this.naked = on
    this.actor?.wear?.(!on)
  }
  /** The film behind him stands: from here on he moves by his own clock. */
  free = false
  private own = 0
  /** He is in his place but not seen: the figure in the light is he. */
  ghost = false
  /** The thing has just come into its colour: a flash over it that goes out, 0…1. */
  shine = 0
  /** Hands up for joy, 0…1. */
  joy = 0
  /** Builds the shaders of the thing and sends its pictures to the card before it is seen. */
  async show(prize: Prize) {
    if (this.busy) await this.busy
    this.gl.setRenderTarget(this.rt)
    const job = (this.busy = compileScene(this.gl, prize.scene, prize.cam).catch(() => {}))
    this.gl.setRenderTarget(null)
    await job
    if (this.busy !== job) return prize.dispose()
    this.busy = null
    this.prize = prize
    for (const k of [1, 0]) prize.lit(k), this.alone()
    this.canvas.style.visibility = 'hidden'
    this.prize = null
  }
  private laid = false
  private blanked = false
  /** Nothing to show yet, but the layer stays where it is. */
  private blank() {
    if (this.blanked) return
    this.blanked = true
    this.gl.setRenderTarget(null)
    this.gl.clear()
  }
  /** Only the thing: the hero is not in the frame yet. */
  private alone() {
    const u = this.print.uniforms
    u.uExposure!.value = 1.1
    ;(u.uLift!.value as Color).setRGB(0, 0, 0)
    u.uFlash!.value = u.uFilm!.value = 0
    u.uInk!.value = this.prize?.ink ?? 0
    this.canvas.style.visibility = ''
    this.draw(false)
    u.uInk!.value = 0
  }
  private readonly foot = new Vector3()
  /** Where the hero stands, shares of the window: the middle of his body and his height. */
  spot(): { x: number; y: number; h: number } | null {
    const a = this.actor
    if (!a) return null
    this.cam.updateMatrixWorld()
    const k = a.root.scale.y * (this.p.tall || 3), at = (dy: number) => this.foot.copy(a.root.position).setY(a.root.position.y + dy * k).project(this.cam), top = at(0.5).y, x = at(0).x, low = at(-0.5).y
    return { x: x / 2 + 0.5, y: 0.5 - (top + low) / 4, h: Math.abs(top - low) / 2 }
  }
  /** `s` — секунды от первой строки дорожки. */
  at(s: number, dt: number) {
    const { rows, rate } = this.p.track
    const a = this.actor
    if (!a || s < 0) return this.prize ? this.alone() : this.laid ? this.blank() : void (this.canvas.style.visibility = 'hidden')
    this.canvas.style.visibility = ''
    // Герой играет и в петле: дорожка кончилась — её последний кусок идёт по кругу вместе с роликом.
    const end = (rows.length - 1) / rate, loop = (this.p.segs[this.p.segs.length - 1]?.count ?? 0) / this.p.fps
    if (this.p.track.body && s > end && loop) s = end - loop + ((s - end) % loop)
    const f = Math.min(rows.length - 1, s * rate), i = Math.floor(f), k = f - i
    const A = rows[i]!, B = rows[Math.min(rows.length - 1, i + 1)]!
    const v = (n: number) => A[n]! + (B[n]! - A[n]!) * k
    this.cam.position.set(v(0), v(1), v(2))
    this.cam.quaternion.set(v(3), v(4), v(5), v(6)).normalize()
    if (Math.abs(this.cam.fov - v(7)) > 0.001) (this.cam.fov = v(7)), this.cam.updateProjectionMatrix()
    if (this.p.track.body) return this.play(A, B, k, dt)
    // Дорожка кончилась — герой живёт сам: парит и покачивает вещью.
    // Мир за ним остановился — тоже живёт сам, по своим часам.
    if (this.free) this.own += dt
    const idle = Math.max(0, s - (rows.length - 1) / rate) + this.own
    // Узкий экран: герой отходит, чтобы вещь вошла целиком, и поднимается над подписью.
    const near = Math.min(1, this.box.w / this.box.fw / (0.47 * (a.wide ?? 1)))
    a.root.scale.setScalar(near)
    a.root.position.set(v(8), v(9) + Math.sin(idle * 1.8) * 0.07 + (1 - near) * 0.9, v(10))
    a.root.rotation.y = v(11) + Math.sin(idle * 0.9) * 0.2
    if (this.joy) a.root.position.y += Math.abs(Math.sin(this.joy * Math.PI * 2)) * 0.22
    a.pose({ arms: this.plain ? Math.min(1, Math.sin(Math.min(1, this.joy) * Math.PI) * 1.6) : v(12), lit: this.plain || v(13) > 0.5 ? 1 : 0, flap: v(14) + Math.sin(idle * 3.2) * 0.2, gain: v(15), sheen: idle ? -0.4 + ((idle + 1) % 3.2) * 2.6 : v(16), thru: v(17), thruC: this.thru.setRGB(v(18), v(19), v(20)) })
    a.rim(this.c.setRGB(v(21), v(22), v(23)), v(24), v(25), v(26), v(27))
    const u = this.print.uniforms
    u.uExposure!.value = v(28)
    ;(u.uLift!.value as Color).setRGB(v(29), v(30), v(31))
    u.uFlash!.value = v(32)
    ;(u.uFlashTone!.value as Color).setRGB(v(33), v(34), v(35))
    this.lamps(v, 36)
    a.update(dt)
    const lit = this.plain ? this.struck : this.lit
    this.front?.update(s, Math.min(1, Math.max(0, (s - lit) * 4)), this.box.fh / (2 * Math.tan((v(7) * Math.PI) / 360)) * this.gl.getPixelRatio(), v(8), v(9), v(10), s - lit)
    this.draw(!this.ghost)
  }
  private readonly limbs: Limbs = { head: [0, 0, 0], rightArm: [0, 0, 0], leftArm: [0, 0, 0], rightLeg: [0, 0, 0], leftLeg: [0, 0, 0], open: 0, flap: 0 }
  private readonly q0 = new Quaternion()
  private readonly q1 = new Quaternion()
  /**
   * Ролик с игрой (`track.body`): камера 0–7, середина тела 8–10, поворот 11–14, голова, руки и ноги 15–29, крылья раскрыты 30,
   * взмах 31, контровой 32, вспышка 33, дальше свет. На склейке строки рядом из разных сцен: между ними не тянем.
   */
  private play(A: number[], B: number[], k: number, dt: number) {
    const a = this.actor!, cut = (A[0]! - B[0]!) ** 2 + (A[1]! - B[1]!) ** 2 + (A[2]! - B[2]!) ** 2 > 9
    const m = cut ? (k < 0.5 ? 0 : 1) : k, v = (n: number) => A[n]! + (B[n]! - A[n]!) * m
    const turn = (n: number, to: Quaternion) => to.copy(this.q0.set(A[n]!, A[n + 1]!, A[n + 2]!, A[n + 3]!)).slerp(this.q1.set(B[n]!, B[n + 1]!, B[n + 2]!, B[n + 3]!), m)
    this.cam.position.set(v(0), v(1), v(2))
    turn(3, this.cam.quaternion)
    this.cam.fov = v(7)
    this.cam.updateProjectionMatrix()
    a.root.scale.setScalar(1)
    a.root.position.set(v(8), v(9), v(10))
    turn(11, a.root.quaternion)
    const p = this.limbs
    PARTS.forEach((n, i) => (p[n] = [v(15 + i * 3), v(16 + i * 3), v(17 + i * 3)]))
    p.open = v(30)
    p.flap = v(31)
    a.pose({ arms: 0, lit: 1, flap: p.flap, gain: 1, sheen: -9, thru: 0, thruC: this.thru })
    a.limbs?.(p)
    this.lamps(v, 34)
    if (this.key) {
      this.key.target.position.copy(a.root.position)
      this.key.position.add(a.root.position)
      // Turned off by strength, not by the flag: without it the shaders would be built anew in the middle of the film.
      if (this.light) (this.key.shadow.intensity = 0), (this.gl.shadowMap.autoUpdate = false)
    }
    a.rim(this.c.setRGB(1, 0.62, 0.34), v(32), 0.28, 0.25, -0.93)
    const u = this.print.uniforms
    u.uExposure!.value = 0.89
    u.uFlash!.value = v(33)
    u.uFilm!.value = 1
    a.update(dt)
    this.draw()
  }
  private lamps(v: (n: number) => number, n: number) {
    let g = n + this.lights.length * 6
    for (const l of this.lights) {
      l.color.setRGB(v(n), v(n + 1), v(n + 2))
      l.intensity = 1
      l.position.set(v(n + 3), v(n + 4), v(n + 5))
      if (l instanceof HemisphereLight) l.groundColor.setRGB(v(g), v(g + 1), v(g + 2)), l.position.set(0, 1, 0), (g += 3)
      n += 6
    }
  }
  /** Героя ещё не поставили. */
  get empty() { return !this.actor }
  /** Видеокарта забрала холст: на нём больше ничего не появится. */
  get lost() { return this.gl.getContext().isContextLost() }
  /** Виден ли герой: рисуем кадр и смотрим девять строк холста. Искры и молния прозрачны и за героя не сойдут. */
  seen(): boolean {
    if (!this.actor || this.lost || this.canvas.style.visibility === 'hidden') return false
    if (this.busy || this.asking) return this.saw
    // The answer comes a frame or two later, for the next question: asked at once, the card would have to stop and finish everything first.
    this.asking = true
    const { width: w, height: h } = this.rt, rows = [2, 4, 5, 6, 8].map((i) => Math.floor((h * i) / 10))
    void Promise.all(rows.map((y) => this.gl.readRenderTargetPixelsAsync(this.rt, 0, y, w, 1, new Uint16Array(w * 4))))
      .then((all) => {
        let n = 0
        // Half a float: 0x3a00 is three quarters.
        for (const row of all) for (let x = 3; x < row.length; x += 4) if (row[x]! >= 0x3a00 && row[x]! < 0x8000) n++
        this.saw = n > w * 0.01
      })
      .catch(() => {})
      .finally(() => (this.asking = false))
    return this.saw
  }
  private asking = false
  private saw = true
  private draw(hero = true) {
    this.print.uniforms.uShine!.value = this.shine * 0.35
    this.gl.setRenderTarget(this.rt)
    this.gl.clear()
    if (hero) this.gl.render(this.scene, this.cam)
    if (this.prize) {
      this.prize.aspect(this.box.w / this.box.h)
      this.gl.clearDepth()
      this.gl.render(this.prize.scene, this.prize.cam)
    }
    this.gl.setRenderTarget(null)
    this.gl.render(this.sheet, this.flat)
  }
  dispose() {
    // Закрыли посреди сборки шейдеров: холст отпускаем, когда она кончится, иначе three сыплет ошибками вслед.
    if (this.busy) return void (this.busy.then(() => this.end()), (this.busy = null))
    this.end()
  }
  private end() {
    this.actor?.dispose()
    this.actor = null
    this.prize?.dispose()
    this.prize = null
    this.front?.dispose()
    this.rt.dispose()
    this.print.dispose()
    this.gl.dispose()
    this.gl.forceContextLoss()
    this.canvas.width = this.canvas.height = 1
  }
}
