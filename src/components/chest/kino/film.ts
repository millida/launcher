import { Camera, Color, DepthTexture, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, type IUniform, type WebGLRenderer } from 'three'

/**
 * Плёнка: сцена рисуется в широком диапазоне света, а потом проходит через объектив. Засветка расходится от ярких мест
 * шестью размерами сразу, лучи режутся о препятствия, волна удара преломляет картинку, в конце — проявка и зерно.
 */
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'

class Pass {
  readonly mat: ShaderMaterial
  private readonly scene = new Scene()
  private static readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  constructor(frag: string, uniforms: Record<string, IUniform>) {
    this.mat = new ShaderMaterial({ vertexShader: VERT, fragmentShader: 'varying vec2 vUv;\n' + frag, uniforms, depthTest: false, depthWrite: false })
    const m = new Mesh(new PlaneGeometry(2, 2), this.mat)
    m.frustumCulled = false
    this.scene.add(m)
  }
  draw(gl: WebGLRenderer, to: WebGLRenderTarget | null) {
    gl.setRenderTarget(to)
    gl.render(this.scene, Pass.cam)
  }
}

const DOWN = /* glsl */ `
uniform sampler2D tMap; uniform vec2 uPx; uniform float uFirst; uniform float uKnee;
vec3 s(vec2 o) { return min(texture2D(tMap, vUv + o * uPx).rgb, vec3(60.)); }
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
void main() {
  vec3 a = s(vec2(-2,2)), b = s(vec2(0,2)), c = s(vec2(2,2)), d = s(vec2(-2,0)), e = s(vec2(0)), f = s(vec2(2,0)), g = s(vec2(-2,-2)), h = s(vec2(0,-2)), i = s(vec2(2,-2));
  vec3 j = s(vec2(-1,1)), k = s(vec2(1,1)), l = s(vec2(-1,-1)), m = s(vec2(1,-1));
  vec3 r = e * .125 + (a + c + g + i) * .03125 + (b + d + f + h) * .0625 + (j + k + l + m) * .125;
  if (uFirst > .5) {
    // Одна горячая точка не должна мигать на полэкрана; засветку дают только яркие места.
    float y = lum(r); r *= max(0., y - uKnee) / max(y, 1e-4) / (1. + y * .04);
  }
  gl_FragColor = vec4(r, 1.);
}`
const UP = /* glsl */ `
uniform sampler2D tMap; uniform sampler2D tAdd; uniform vec2 uPx; uniform float uK;
void main() {
  vec3 r = vec3(0.);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { float w = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.); r += texture2D(tMap, vUv + vec2(x, y) * uPx).rgb * w; }
  gl_FragColor = vec4(texture2D(tAdd, vUv).rgb + r / 16. * uK, 1.);
}`
const STREAK = /* glsl */ `
uniform sampler2D tMap; uniform vec2 uDir;
void main() { vec3 r = vec3(0.); float n = 0.; for (int i = -10; i <= 10; i++) { float w = exp(-float(i * i) * .022); r += texture2D(tMap, vUv + uDir * float(i)).rgb * w; n += w; } gl_FragColor = vec4(r / n, 1.); }`
/** Лучи: тянем яркое от источника к глазу; всё тёмное на пути их режет. */
const RAYS = /* glsl */ `
uniform sampler2D tMap; uniform vec2 uSun; uniform float uLong; uniform float uSeed;
float r1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
void main() {
  vec2 d = (uSun - vUv) * uLong / 40.; vec2 p = vUv + d * r1(gl_FragCoord.xy); vec3 r = vec3(0.); float w = 1.;
  for (int i = 0; i < 40; i++) { r += min(texture2D(tMap, p).rgb, vec3(6.)) * w; w *= .962; p += d; }
  gl_FragColor = vec4(r / 40., 1.);
}`
const SOFT = /* glsl */ `
uniform sampler2D tMap, tDepth; uniform vec2 uPx, uClip, uFar;
void main() {
  vec4 s = vec4(0.);
  for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) { vec2 q = vUv + (vec2(x, y) - 1.5) * uPx; float d = uClip.x * uClip.y / (uClip.y - texture2D(tDepth, q).r * (uClip.y - uClip.x)); s += vec4(min(texture2D(tMap, q).rgb, vec3(24.)), 1.) * smoothstep(uFar.x * .92, uFar.y, d); }
  gl_FragColor = s / 16.;
}`
const PRINT = /* glsl */ `
uniform sampler2D tHdr, tBloom, tStreak, tRays, tWarp, tDepth, tSoft; uniform float uTall; uniform vec4 uDof; uniform vec2 uClip;
uniform float uBloom, uStreak, uRays, uExposure, uCa, uVig, uGrain, uTime, uSat, uCon, uFlash, uInk, uSwirl, uBars, uAspect, uBlack;
uniform vec3 uLift, uGain, uRayTone, uStreakTone, uFlashTone;
float r1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float deep(vec2 p) { return uClip.x * uClip.y / (uClip.y - texture2D(tDepth, p).r * (uClip.y - uClip.x)); }
// Открытая диафрагма: всё дальше героя мягкое и темнее. Берём из tSoft, где ближнего уже нет: иначе вокруг героя и мечей светлая кайма.
vec3 lens(vec2 p) {
  float k = smoothstep(uDof.x, uDof.y, deep(p)); vec3 sharp = texture2D(tHdr, p).rgb; if (k < .01) return sharp;
  float a = r1(gl_FragCoord.xy + fract(uTime * 7.) * 37.) * 6.2832, b = r1(gl_FragCoord.yx + fract(uTime * 5.) * 53.); vec4 s = vec4(sharp, 1.) * .001;
  for (int i = 0; i < 40; i++) { float f = (float(i) + b) / 40.; float t = a + float(i) * 2.39996; s += texture2D(tSoft, p + vec2(cos(t) / uAspect, sin(t)) * sqrt(f) * uDof.z * k); }
  // Пока размытие мельче клетки tSoft, показываем резкое.
  return mix(sharp, s.rgb / s.a, smoothstep(1.5, 6., uDof.z * k * uTall)) * mix(1., uDof.w, k);
}
// ACES по Стивену Хиллу: горячее уходит в белый, а не в плоский цвет.
vec3 aces(vec3 v) {
  v = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * v;
  v = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081);
  return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * v, 0., 1.);
}
void main() {
  vec2 warp = texture2D(tWarp, vUv).rg; vec2 uv = vUv + warp;
  if (uSwirl != 0.) { vec2 z = (uv - .5) * vec2(uAspect, 1.); float zr = length(z), za = uSwirl * exp(-zr * 1.6); uv = vec2(z.x * cos(za) - z.y * sin(za), z.x * sin(za) + z.y * cos(za)) * (1. - abs(uSwirl) * .12 * exp(-zr * 2.)) / vec2(uAspect, 1.) + .5; uv = abs(uv); uv = 1. - abs(1. - uv); }
  vec2 c = uv - .5; float r2 = dot(c * vec2(uAspect, 1.), c * vec2(uAspect, 1.));
  vec2 ca = c * (uCa * (.35 + r2 * 1.6) + length(warp) * .35);
  vec3 col = vec3(texture2D(tHdr, uv + ca).r, texture2D(tHdr, uv).g, texture2D(tHdr, uv - ca).b);
  if (uDof.z > 0.) col = lens(uv);
  col += texture2D(tBloom, uv).rgb * uBloom;
  col += texture2D(tStreak, uv).rgb * uStreakTone * uStreak;
  col += texture2D(tRays, uv).rgb * uRayTone * uRays;
  col *= uExposure * mix(1., 1. - smoothstep(.12, .95, r2), uVig);
  col = mix(col, uFlashTone * 3., uFlash);
  col = col * uGain + uLift;
  col = aces(max(col, 0.));
  float l = dot(col, vec3(.2126, .7152, .0722)); col = max(mix(vec3(l), col, uSat), 0.);
  col = mix(col, col * col * (3. - 2. * col), uCon);
  col = mix(col * 12.92, 1.055 * pow(max(col, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, col));
  float ik = smoothstep(.3, .42, dot(col, vec3(.3, .5, .2)) + (r1(floor(gl_FragCoord.xy / 3.)) - .5) * .1); col = mix(col, mix(vec3(.02, .03, .06), vec3(.93, .98, 1.), uInk < 0. ? ik : 1. - ik), abs(uInk));
  col += (r1(gl_FragCoord.xy + fract(uTime) * 91.7) - .5) * uGrain * (1. - l * .6);
  col *= (1. - uBlack) * step(uBars, vUv.y) * step(uBars, 1. - vUv.y);
  gl_FragColor = vec4(col, 1.);
}`

const LEVELS = 7
const rt = (depth = false) => new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: depth, samples: depth ? 4 : 0 })

/** Что крутит режиссёр: каждое поле — ручка на камере. */
export interface Look {
  bloom: number
  streak: number
  rays: number
  raysLong: number
  exposure: number
  ca: number
  vig: number
  grain: number
  sat: number
  con: number
  flash: number
  /** Кадр-удар: сцена превращается в чёрный силуэт на белом; отрицательное — наоборот. */
  ink: number
  /** Закрутка кадра к середине: проход сквозь портал. */
  swirl: number
  /** Размытие дали: с какого расстояния, где в полную силу, радиус в долях высоты кадра и во сколько темнее. */
  dof: [number, number, number, number]
  bars: number
  black: number
  knee: number
}

export class Film {
  readonly look: Look = { bloom: 0.16, streak: 0.1, rays: 0.6, raysLong: 0.9, exposure: 1, ca: 0.004, vig: 0.55, grain: 0.035, sat: 1.06, con: 0.3, flash: 0, ink: 0, swirl: 0, dof: [8, 12, 0, 1], bars: 0, black: 0, knee: 0.9 }
  readonly lift = new Color(0, 0, 0)
  readonly gain = new Color(1, 1, 1)
  readonly rayTone = new Color(1, 1, 1)
  readonly streakTone = new Color(0.55, 0.75, 1)
  readonly flashTone = new Color(1, 1, 1)
  /** Откуда бьют лучи, в мире. */
  readonly sun = new Vector3()
  /** Преломление: сюда рисуются только волны и жар. */
  readonly warpScene = new Scene()
  private readonly hdr = rt(true)
  private readonly warp = rt()
  private readonly down = Array.from({ length: LEVELS }, () => rt())
  private readonly up = Array.from({ length: LEVELS }, () => rt())
  private readonly str = [rt(), rt()]
  private readonly ray = [rt(), rt()]
  /** Даль вчетверо мельче и без ближнего: из неё берёт размытие. */
  private readonly soft = rt()
  private readonly pDown = new Pass(DOWN, { tMap: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 }, uKnee: { value: 1 } })
  private readonly pUp = new Pass(UP, { tMap: { value: null }, tAdd: { value: null }, uPx: { value: new Vector2() }, uK: { value: 1 } })
  private readonly pStreak = new Pass(STREAK, { tMap: { value: null }, uDir: { value: new Vector2() } })
  private readonly pRays = new Pass(RAYS, { tMap: { value: null }, uSun: { value: new Vector2() }, uLong: { value: 1 }, uSeed: { value: 0 } })
  private readonly pSoft = new Pass(SOFT, { tMap: { value: null }, tDepth: { value: null }, uPx: { value: new Vector2() }, uClip: { value: new Vector2(0.08, 900) }, uFar: { value: new Vector2() } })
  private readonly pPrint: Pass
  private aspect = 1
  /** Куда печатать кадр: экран или полотно записи. */
  out: WebGLRenderTarget | null = null
  private readonly v = new Vector3()

  constructor(private readonly gl: WebGLRenderer) {
    this.hdr.depthTexture = new DepthTexture(4, 4, UnsignedIntType)
    const u: Record<string, IUniform> = {}
    for (const k of ['tHdr', 'tBloom', 'tStreak', 'tRays', 'tWarp', 'uBloom', 'uStreak', 'uRays', 'uExposure', 'uCa', 'uVig', 'uGrain', 'uTime', 'uSat', 'uCon', 'uFlash', 'uInk', 'uSwirl', 'uBars', 'uAspect', 'uBlack']) u[k] = { value: 0 }
    u.uLift = { value: this.lift }
    u.uGain = { value: this.gain }
    u.uRayTone = { value: this.rayTone }
    u.uStreakTone = { value: this.streakTone }
    u.uFlashTone = { value: this.flashTone }
    u.tDepth = { value: this.hdr.depthTexture }
    u.uDof = { value: new Vector4(8, 12, 0, 1) }
    u.uClip = { value: new Vector2(0.08, 900) }
    u.tSoft = { value: this.soft.texture }
    u.uTall = { value: 1 }
    this.pPrint = new Pass(PRINT, u)
  }

  resize(w: number, h: number) {
    this.aspect = w / h
    this.hdr.setSize(w, h)
    this.warp.setSize(w >> 1, h >> 1)
    for (let i = 0; i < LEVELS; i++) {
      const a = Math.max(2, w >> (i + 1)), b = Math.max(2, h >> (i + 1))
      this.down[i]!.setSize(a, b)
      this.up[i]!.setSize(a, b)
    }
    for (const r of this.str) r.setSize(w >> 2, h >> 2)
    this.soft.setSize(w >> 2, h >> 2)
    this.pPrint.mat.uniforms.uTall!.value = h
    for (const r of this.ray) r.setSize(w >> 1, h >> 1)
  }

  render(scene: Scene, camera: Camera, time: number) {
    const { gl, look } = this
    gl.setRenderTarget(this.hdr)
    gl.clear()
    gl.render(scene, camera)
    gl.setRenderTarget(this.warp)
    gl.clear()
    if (this.warpScene.children.some((c) => c.visible)) gl.render(this.warpScene, camera)

    const d = this.pDown.mat.uniforms
    for (let i = 0; i < LEVELS; i++) {
      const from = i ? this.down[i - 1]! : this.hdr
      d.tMap!.value = from.texture
      ;(d.uPx!.value as Vector2).set(1 / from.width, 1 / from.height)
      d.uFirst!.value = i ? 0 : 1
      d.uKnee!.value = look.knee
      this.pDown.draw(gl, this.down[i]!)
    }
    const p = this.pUp.mat.uniforms
    let last = this.down[LEVELS - 1]!
    for (let i = LEVELS - 2; i >= 0; i--) {
      p.tMap!.value = last.texture
      p.tAdd!.value = this.down[i]!.texture
      ;(p.uPx!.value as Vector2).set(1.2 / last.width, 1.2 / last.height)
      p.uK!.value = 1.05
      this.pUp.draw(gl, this.up[i]!)
      last = this.up[i]!
    }
    const s = this.pStreak.mat.uniforms
    s.tMap!.value = this.down[1]!.texture
    ;(s.uDir!.value as Vector2).set(0.006, 0)
    this.pStreak.draw(gl, this.str[0]!)
    s.tMap!.value = this.str[0]!.texture
    ;(s.uDir!.value as Vector2).set(0.021, 0)
    this.pStreak.draw(gl, this.str[1]!)

    this.v.copy(this.sun).project(camera)
    const ahead = this.v.z < 1 ? 1 : 0
    const r = this.pRays.mat.uniforms
    ;(r.uSun!.value as Vector2).set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5)
    r.uLong!.value = look.raysLong
    r.uSeed!.value = time % 7
    r.tMap!.value = this.down[0]!.texture
    this.pRays.draw(gl, this.ray[0]!)
    r.tMap!.value = this.ray[0]!.texture
    r.uLong!.value = look.raysLong * 0.35
    this.pRays.draw(gl, this.ray[1]!)

    if (look.dof[2] > 0) {
      const f = this.pSoft.mat.uniforms
      f.tMap!.value = this.hdr.texture
      f.tDepth!.value = this.hdr.depthTexture
      ;(f.uPx!.value as Vector2).set(1 / this.hdr.width, 1 / this.hdr.height)
      ;(f.uFar!.value as Vector2).set(look.dof[0], look.dof[1])
      this.pSoft.draw(gl, this.soft)
    }

    const u = this.pPrint.mat.uniforms
    u.tHdr!.value = this.hdr.texture
    u.tBloom!.value = last.texture
    u.tStreak!.value = this.str[1]!.texture
    u.tRays!.value = this.ray[1]!.texture
    u.tWarp!.value = this.warp.texture
    u.uBloom!.value = look.bloom
    u.uStreak!.value = look.streak
    u.uRays!.value = look.rays * ahead
    u.uExposure!.value = look.exposure
    u.uCa!.value = look.ca
    u.uVig!.value = look.vig
    u.uGrain!.value = look.grain
    u.uTime!.value = time
    u.uSat!.value = look.sat
    u.uCon!.value = look.con
    u.uFlash!.value = look.flash
    u.uInk!.value = look.ink
    u.uSwirl!.value = look.swirl
    u.uBars!.value = look.bars
    ;(u.uDof!.value as Vector4).set(...look.dof)
    u.uAspect!.value = this.aspect
    u.uBlack!.value = look.black
    this.pPrint.draw(gl, this.out)
  }

  dispose() {
    for (const r of [this.hdr, this.warp, this.soft, ...this.down, ...this.up, ...this.str, ...this.ray]) r.dispose()
    for (const p of [this.pDown, this.pUp, this.pStreak, this.pRays, this.pSoft, this.pPrint]) p.mat.dispose()
  }
}
