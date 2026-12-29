import { Color, DirectionalLight, FogExp2, HemisphereLight, LinearSRGBColorSpace, Mesh, MeshBasicMaterial, NoToneMapping, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer, type WebGLRenderTarget, type Object3D } from 'three'
import { Film } from './film'
import { NOISE } from './glsl'

export { rim, withRim } from './rim'

/** Тряска — пружина с шумом, а не случайные скачки: удар толкает, камера догоняет и возвращается. */
export class Rig {
  readonly pos = new Vector3(0, 3, 9)
  readonly look = new Vector3(0, 2, 0)
  fov = 42
  roll = 0
  trauma = 0
  private readonly push = new Vector3()
  private readonly vel = new Vector3()
  private rollV = 0
  private rollK = 0
  /** Толчок камеры в сторону и крен. */
  kick(x: number, y: number, z: number, roll = 0) {
    this.vel.x += x
    this.vel.y += y
    this.vel.z += z
    this.rollV += roll
  }
  /** Запись: рука оператора не дышит, иначе петля ожидания не сойдётся. Дыхание добавляет плеер. */
  still = false
  apply(cam: PerspectiveCamera, t: number, dt: number) {
    const h = Math.min(dt, 0.033)
    for (let i = 0; i < 2; i++) {
      this.vel.addScaledVector(this.push, -170 * h * 0.5).multiplyScalar(Math.exp(-9 * h * 0.5))
      this.push.addScaledVector(this.vel, h * 0.5)
      this.rollV += -this.rollK * 150 * h * 0.5
      this.rollV *= Math.exp(-8 * h * 0.5)
      this.rollK += this.rollV * h * 0.5
    }
    this.trauma = Math.max(0, this.trauma - dt * 1.25)
    const k = this.trauma * this.trauma
    const n = (s: number, f: number) => Math.sin(t * f + s) * 0.5 + Math.sin(t * f * 2.3 + s * 3.1) * 0.3 + Math.sin(t * f * 4.7 + s * 7.7) * 0.2
    // Рука оператора: камера дышит даже в покое.
    const b = this.still ? 0 : 0.018
    cam.position.copy(this.pos).add(this.push)
    cam.position.x += n(1, 31) * k * 0.42 + n(4, 0.7) * b
    cam.position.y += n(2, 37) * k * 0.42 + n(5, 0.9) * b
    cam.lookAt(this.look.x + n(3, 29) * k * 0.3, this.look.y + n(6, 33) * k * 0.3, this.look.z)
    cam.rotateZ(this.roll + this.rollK + n(7, 27) * k * 0.045)
    if (Math.abs(cam.fov - this.fov) > 0.01) (cam.fov = this.fov), cam.updateProjectionMatrix()
  }
}

/** Волна, что преломляет воздух: кольцо смещения и тонкая светлая кромка. */
export class Shock {
  readonly warp: Mesh
  readonly rim: Mesh
  private readonly u = { uK: { value: 0 }, uP: { value: 0 }, uC: { value: new Color('#ffffff') } }
  private t0 = Infinity
  private size = 20
  private life = 0.8
  private force = 1
  constructor() {
    const bill = 'varying vec2 vP; uniform float uP; void main() { vP = uv * 2. - 1.; vec4 m = viewMatrix * modelMatrix * vec4(0., 0., 0., 1.); m.xy += position.xy * modelMatrix[0][0]; gl_Position = projectionMatrix * m; }'
    this.warp = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: this.u, vertexShader: bill, blending: 2, fragmentShader: 'varying vec2 vP; uniform float uK, uP; void main() { float r = length(vP); float d = (r - uP) * 9.; float w = exp(-d * d) * uK * (1. - smoothstep(.9, 1., r)); gl_FragColor = vec4(normalize(vP + 1e-4) * w * (d > 0. ? -.05 : .03), 0., 1.); }' }))
    this.rim = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: this.u, vertexShader: bill, blending: 2, fragmentShader: 'varying vec2 vP; uniform float uK, uP; uniform vec3 uC; void main() { float r = length(vP); float an = atan(vP.y, vP.x); float d = (r - uP * 1.03) + sin(an * 9. + uP * 7.) * .004 + sin(an * 23.) * .003; float w = exp(-abs(d) * 110.) * 1.5 * (.6 + .4 * sin(an * 5. + 1.7)) + exp(-abs(d) * 11.) * .16 * step(d, 0.); gl_FragColor = vec4(uC * w * uK * uK * (1. - smoothstep(.9, 1., r)), 1.); }' }))
    this.warp.frustumCulled = this.rim.frustumCulled = false
    this.warp.visible = this.rim.visible = false
    this.rim.renderOrder = 6
  }
  fire(t: number, at: Vector3, size: number, life: number, color: Color, force = 1) {
    this.t0 = t
    this.size = size
    this.life = life
    this.force = force
    this.u.uC.value.copy(color)
    for (const m of [this.warp, this.rim]) m.position.copy(at), m.scale.setScalar(size)
  }
  update(t: number) {
    const k = (t - this.t0) / this.life
    const on = k >= 0 && k < 1
    this.warp.visible = this.rim.visible = on
    if (!on) return
    this.u.uP.value = 1 - (1 - k) ** 3
    this.u.uK.value = (1 - k) ** 1.4 * this.force
    void this.size
  }
}

/** Сердце взрыва: раскалённый шар с рваными лучами; живёт секунду, светит сквозь обломки. */
export class Blaze {
  readonly mesh: Mesh
  readonly u = { uK: { value: 0 }, uT: { value: 0 }, uC: { value: new Color('#ff5a7a') } }
  constructor(size: number) {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: 2, uniforms: this.u,
      vertexShader: `varying vec2 vP; void main() { vP = uv * 2. - 1.; vec4 m = viewMatrix * modelMatrix * vec4(0., 0., 0., 1.); m.xy += position.xy * ${size.toFixed(2)}; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 vP; uniform float uK, uT; uniform vec3 uC; ${NOISE}
void main() { float r = length(vP), a = atan(vP.y, vP.x); float ray = pow(fbm3(vec3(cos(a) * 3.4, sin(a) * 3.4, uT * .5)), 2.4) * 3.2; float fine = pow(vnoise(vec3(cos(a) * 21., sin(a) * 21., uT * .8)), 5.) * 1.6;
  float body = exp(-r * r * 26.) * 3.4 + exp(-r * 5.2) * .75; float w = body + (ray + fine) * exp(-r * 3.1) * .8; w *= 1. - smoothstep(.7, 1., r);
  gl_FragColor = vec4(mix(uC, vec3(1., .95, .88), clamp(body * .55, 0., 1.)) * w * uK, 1.); }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
  }
}

/** Купол взрыва: шар огня с прожилками, раздувается и рвётся на просвет. */
export class Dome {
  readonly mesh: Mesh
  readonly u = { uK: { value: 0 }, uT: { value: 0 }, uC: { value: new Color('#3aa0ff') }, uHole: { value: 0 } }
  constructor() {
    this.mesh = new Mesh(new SphereGeometry(1, 56, 40), new ShaderMaterial({
      transparent: true, depthWrite: false, blending: 2, side: 2, uniforms: this.u,
      vertexShader: `varying vec3 vO, vN, vE; uniform float uT; ${NOISE} void main() { vO = normalize(position); vec3 p = position * (1. + (vnoise(vO * 3.2 + uT * .7) - .5) * .22); vec4 m = modelViewMatrix * vec4(p, 1.); vN = normalize(normalMatrix * normal); vE = -m.xyz; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec3 vO, vN, vE; uniform float uK, uT, uHole; uniform vec3 uC; ${NOISE}
void main() { float f = 1. - abs(dot(normalize(vN), normalize(vE))); vec3 q = floor(vO * 26.) / 26.; float n = fbm3(q * 3.4 + vec3(0., -uT * 1.1, uT * .4)); float v = 1. - smoothstep(0., .1, abs(n - .47)); float tear = smoothstep(uHole - .08, uHole + .06, n);
  vec3 c = uC * (pow(f, 2.6) * 1.5 + v * .9 * (.25 + f)) + vec3(.8, .95, 1.) * pow(f, 9.) * 2.4 + uC * v * smoothstep(uHole + .12, uHole, n) * step(.01, uHole) * 2.; gl_FragColor = vec4(c * tear * uK, 1.); }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
  }
}

export class Stage {
  readonly gl: WebGLRenderer
  readonly scene = new Scene()
  readonly cam = new PerspectiveCamera(42, 1.6, 0.08, 900)
  readonly rig = new Rig()
  readonly film: Film
  readonly key = new DirectionalLight('#ffffff', 2)
  readonly fill = new HemisphereLight('#8a7cff', '#20102a', 0.5)
  readonly lamps: PointLight[] = []
  private readonly envs: WebGLRenderTarget[] = []
  constructor(canvas: HTMLCanvasElement) {
    this.gl = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.gl.toneMapping = NoToneMapping
    this.gl.outputColorSpace = LinearSRGBColorSpace
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.type = PCFSoftShadowMap
    this.film = new Film(this.gl)
    this.scene.fog = new FogExp2('#1a0b33', 0.012)
    this.key.castShadow = true
    this.key.shadow.mapSize.set(2048, 2048)
    const c = this.key.shadow.camera
    c.left = c.bottom = -17
    c.right = c.top = 17
    c.near = 1
    c.far = 80
    this.key.shadow.bias = -0.0012
    this.key.shadow.normalBias = 0.06
    this.scene.add(this.key, this.key.target, this.fill)
    for (let i = 0; i < 4; i++) {
      const l = new PointLight('#ffffff', 0, 30, 1.8)
      this.lamps.push(l)
      this.scene.add(l)
    }
  }
  /** Отражения: небо сцены и несколько ярких карт, чтобы у металла было что ловить. */
  reflect(sky: Mesh, cards: { at: Vector3; color: string; k: number; size: number }[], into = this.scene) {
    const s = new Scene()
    const parent = sky.parent
    s.add(sky)
    for (const c of cards) {
      const m = new Mesh(new SphereGeometry(c.size, 12, 8), new MeshBasicMaterial({ color: new Color(c.color).multiplyScalar(c.k) }))
      m.position.copy(c.at)
      s.add(m)
    }
    const g = new PMREMGenerator(this.gl)
    const env = g.fromScene(s, 0.02, 0.1, 900)
    this.envs.push(env)
    into.environment = env.texture
    g.dispose()
    parent?.add(sky)
  }
  resize(w: number, h: number, ratio: number) {
    this.gl.setPixelRatio(1)
    const a = Math.round(w * ratio), b = Math.round(h * ratio)
    this.gl.setSize(a, b, false)
    this.film.resize(a, b)
    this.cam.aspect = w / h
    this.cam.updateProjectionMatrix()
  }
  /** Прогрев: показать видеокарте всё, что появится потом, — иначе первый показ героя замирает на полсекунды. */
  warm(...more: Scene[]) {
    const off: Object3D[] = []
    for (const s of [this.scene, this.film.warpScene, ...more]) s.traverse((o) => void (o.visible || (off.push(o), (o.visible = true))))
    this.film.look.black = 1
    for (const s of [...more, this.scene]) this.film.render(s, this.cam, 0)
    for (const o of off) o.visible = false
  }
  /** Проверка одиночными кадрами: сцена идёт вслепую, видеокарта рисует только нужные мгновения. */
  blind = false
  draw(t: number, dt: number) {
    this.rig.apply(this.cam, t, dt)
    if (!this.blind) this.film.render(this.scene, this.cam, t)
  }
}
