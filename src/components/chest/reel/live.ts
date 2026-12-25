import { AdditiveBlending, AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, HalfFloatType, HemisphereLight, LinearSRGBColorSpace, Mesh, NoBlending, NoToneMapping, OrthographicCamera, PerspectiveCamera, PlaneGeometry, PointLight, Points, Scene, ShaderMaterial, WebGLRenderer, WebGLRenderTarget, type Group, type Light } from 'three'
import { compileScene } from '../../../vendor/mine3d/core/compile-scene'
import type { Pack } from './pack'

/**
 * Живой слой: один герой с вещью поверх записи. Камера, поза и свет идут по дорожке, снятой вместе со сценой, и та же
 * проявка — поэтому он стоит в кадре, как снятый. Модель даёт тот, кто встраивает: лаунчер — свою, сайт — свою.
 */
export interface Actor {
  root: Group
  /** Рычаги вещи: руки 0…1, свет 0…1, взмах, усиление, блик, просвет, цвет просвета. */
  pose(p: { arms: number; lit: number; flap: number; gain: number; sheen: number; thru: number; thruC: Color }): void
  /** Контровой свет: цвет, сила, откуда. */
  rim(color: Color, k: number, x: number, y: number, z: number): void
  update(dt: number): void
  /** Во сколько раз герой с вещью шире кадра-образца; узкий экран отодвинет его. */
  wide?: number
  dispose(): void
}

/** Проявка та же, что у записи: иначе герой другого тона, чем мир вокруг. Прозрачное складывается в свете, до проявки. */
const PRINT = /* glsl */ `
varying vec2 vUv; uniform sampler2D tMap; uniform float uExposure, uFlash; uniform vec3 uLift, uFlashTone;
vec3 aces(vec3 v) { v = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * v; v = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081); return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * v, 0., 1.); }
void main() {
  vec4 t = texture2D(tMap, vUv); float a = clamp(t.a, 0., 1.); vec3 c = a > .02 ? t.rgb / a : t.rgb;
  c = aces(max(mix(c * uExposure, uFlashTone * 3., uFlash) + uLift * step(.02, a), 0.)); float l = dot(c, vec3(.2126, .7152, .0722)); c = max(mix(vec3(l), c, 1.08), 0.); c = mix(c, c * c * (3. - 2. * c), .37);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c)); gl_FragColor = vec4(a > .02 ? c * a : c, a);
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
  private readonly rt = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 })
  private readonly print = new ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: PRINT, depthTest: false, depthWrite: false, blending: NoBlending, uniforms: { tMap: { value: this.rt.texture }, uExposure: { value: 1 }, uFlash: { value: 0 }, uLift: { value: new Color(0, 0, 0) }, uFlashTone: { value: new Color(1, 1, 1) } } })
  private readonly sheet = new Scene()
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly scene = new Scene()
  private readonly cam = new PerspectiveCamera(42, 1.6, 0.1, 300)
  private readonly lights: Light[]
  private readonly c = new Color()
  private readonly thru = new Color()
  private actor: Actor | null = null
  private readonly front: Front | null = null
  private lit = -1
  private box = { w: 1, h: 1, x: 0, y: 0, fw: 1, fh: 1, small: true }
  /** `light` — слабая машина: меньше точек и без сглаживания, поза и свет те же. */
  constructor(private readonly p: Pack, private readonly light = false) {
    if (light) this.rt.samples = 0
    this.gl = new WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
    this.gl.outputColorSpace = LinearSRGBColorSpace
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
  }
  private busy: Promise<unknown> | null = null
  /** Герой готов: ставим и собираем шейдеры в стороне от главного потока — ни вход, ни развязка не дёрнутся. */
  async wear(a: Actor) {
    if (this.actor) this.scene.remove(this.actor.root), this.actor.dispose()
    this.actor = a
    this.scene.add(a.root)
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
    this.canvas.style.visibility = 'hidden'
  }
  /** До последнего удара холст крошечный: полный размер — это сотни мегабайт, а смотреть на нём не на что. */
  full = false
  /** Размер на экране и какой кусок полного кадра виден. */
  fit(w: number, h: number, x: number, y: number, fw: number, fh: number) {
    const b = this.box, small = !this.full
    if (b.w === w && b.h === h && b.fw === fw && b.fh === fh && Math.abs(b.x - x) < 0.5 && Math.abs(b.y - y) < 0.5 && b.small === small) return
    const size = b.w !== w || b.h !== h || b.small !== small
    this.box = { w, h, x, y, fw, fh, small }
    if (size) this.gl.setPixelRatio(small ? 64 / w : Math.min(devicePixelRatio || 1, 2, Math.sqrt((this.light ? 0.6e6 : 2.2e6) / (w * h)))), this.gl.setSize(w, h, false), this.rt.setSize(this.canvas.width, this.canvas.height)
    this.cam.aspect = fw / fh
    this.cam.setViewOffset(fw, fh, x, y, w, h)
  }
  /** `s` — секунды от первой строки дорожки. */
  at(s: number, dt: number) {
    const { rows, rate, lights } = this.p.track
    const a = this.actor
    if (!a || s < 0) return void (this.canvas.style.visibility = 'hidden')
    this.canvas.style.visibility = ''
    const f = Math.min(rows.length - 1, s * rate), i = Math.floor(f), k = f - i
    const A = rows[i]!, B = rows[Math.min(rows.length - 1, i + 1)]!
    const v = (n: number) => A[n]! + (B[n]! - A[n]!) * k
    this.cam.position.set(v(0), v(1), v(2))
    this.cam.quaternion.set(v(3), v(4), v(5), v(6)).normalize()
    if (Math.abs(this.cam.fov - v(7)) > 0.001) (this.cam.fov = v(7)), this.cam.updateProjectionMatrix()
    // Дорожка кончилась — герой живёт сам: парит и покачивает вещью.
    const idle = Math.max(0, s - (rows.length - 1) / rate)
    // Узкий экран: герой отходит, чтобы вещь вошла целиком, и поднимается над подписью.
    const near = Math.min(1, this.box.w / this.box.fw / (0.47 * (a.wide ?? 1)))
    a.root.scale.setScalar(near)
    a.root.position.set(v(8), v(9) + Math.sin(idle * 1.8) * 0.07 + (1 - near) * 0.9, v(10))
    a.root.rotation.y = v(11) + Math.sin(idle * 0.9) * 0.2
    a.pose({ arms: v(12), lit: v(13) > 0.5 ? 1 : 0, flap: v(14) + Math.sin(idle * 3.2) * 0.2, gain: v(15), sheen: idle ? -0.4 + ((idle + 1) % 3.2) * 2.6 : v(16), thru: v(17), thruC: this.thru.setRGB(v(18), v(19), v(20)) })
    a.rim(this.c.setRGB(v(21), v(22), v(23)), v(24), v(25), v(26), v(27))
    const u = this.print.uniforms
    u.uExposure!.value = v(28)
    ;(u.uLift!.value as Color).setRGB(v(29), v(30), v(31))
    u.uFlash!.value = v(32)
    ;(u.uFlashTone!.value as Color).setRGB(v(33), v(34), v(35))
    let n = 36
    let g = 36 + lights.length * 6
    for (const l of this.lights) {
      l.color.setRGB(v(n), v(n + 1), v(n + 2))
      l.intensity = 1
      l.position.set(v(n + 3), v(n + 4), v(n + 5))
      if (l instanceof HemisphereLight) l.groundColor.setRGB(v(g), v(g + 1), v(g + 2)), l.position.set(0, 1, 0), (g += 3)
      n += 6
    }
    a.update(dt)
    this.front?.update(s, Math.min(1, Math.max(0, (s - this.lit) * 4)), this.box.fh / (2 * Math.tan((v(7) * Math.PI) / 360)) * this.gl.getPixelRatio(), v(8), v(9), v(10), s - this.lit)
    this.gl.setRenderTarget(this.rt)
    this.gl.clear()
    this.gl.render(this.scene, this.cam)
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
    this.front?.dispose()
    this.rt.dispose()
    this.print.dispose()
    this.gl.dispose()
    this.gl.forceContextLoss()
    this.canvas.width = this.canvas.height = 1
  }
}
