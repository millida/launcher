// Только dev: запись сцены в кадры. Сцена идёт точными шагами, каждый кадр складывается из нескольких — отсюда размытие
// движения и гладкие края; герой не снимается, вместо него пишется дорожка: камера, поза, свет.
import { FloatType, HalfFloatType, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3, WebGLRenderTarget, type Light } from 'three'
import type { Show } from './end'
import { rim } from './stage'

export interface Seg {
  name: string
  from: number
  count: number
  loop: boolean
}
const FPS = 60
/** Удар успокаивается за столько секунд, потом начинается петля ожидания. */
const SETTLE = 1.05
const LOOP = 2.2
const REST = 3
/** Столько кадров петля перетекает в своё начало. */
const BLEND = 30
/** Затвор открыт полкадра, как в кино: движение смазано, а пиксели текстур ещё читаются. */
const SHUTTER = 0.5

export async function record(show: Show, canvas: HTMLCanvasElement, q: URLSearchParams) {
  const W = +(q.get('w') ?? 2560), H = +(q.get('h') ?? 1600), N = +(q.get('sub') ?? 12), only = +(q.get('frames') ?? 1e9)
  await show.ready
  const S = show.stage!, gl = S.gl, star = show.hero!
  show.resize(W, H, 1)
  canvas.style.cssText = 'width:640px'
  S.rig.still = true
  const quad = new PlaneGeometry(2, 2), cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const V = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'
  const pass = (frag: string, u: Record<string, { value: unknown }>, more = {}) => {
    const m = new ShaderMaterial({ vertexShader: V, fragmentShader: frag, uniforms: u, depthTest: false, depthWrite: false, ...more })
    const s = new Scene(), o = new Mesh(quad, m)
    o.frustumCulled = false
    s.add(o)
    return { m, draw: (to: WebGLRenderTarget | null) => {
      // Без стирания: слагаемые кадра копятся, а не сменяют друг друга.
      gl.autoClear = false
      gl.setRenderTarget(to)
      gl.render(s, cam)
      gl.autoClear = true
    } }
  }
  const shot = new WebGLRenderTarget(W, H, { type: HalfFloatType, depthBuffer: false }), sum = new WebGLRenderTarget(W, H, { type: FloatType, depthBuffer: false }), fin = new WebGLRenderTarget(W, H, { depthBuffer: false })
  // Складываем свет, а не числа на экране: иначе быстрая искра в смазе темнеет.
  const add = pass('varying vec2 vUv; uniform sampler2D t; uniform float k; void main() { gl_FragColor = vec4(pow(max(texture2D(t, vUv).rgb, 0.), vec3(2.2)) * k, 1.); }', { t: { value: shot.texture }, k: { value: 1 / N } }, { blending: 2, transparent: true })
  const zero = pass('void main() { gl_FragColor = vec4(0.); }', {})
  // Десять бит на цвет, упакованы в четыре байта (x2bgr10le): тёмный переход и вспышка не ложатся полосами. Поверх — полшага шума.
  const last = pass('varying vec2 vUv; uniform sampler2D t; uniform float s; float r(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + s) * 43758.5453); } void main() { vec3 c = pow(texture2D(t, vUv).rgb, vec3(1. / 2.2)); c += (r(gl_FragCoord.xy) + r(gl_FragCoord.yx + 7.) - 1.) / 1023.; uvec3 w = uvec3(clamp(c, 0., 1.) * 1023. + .5); uint x = w.r | (w.g << 10u) | (w.b << 20u) | (3u << 30u); gl_FragColor = vec4(float(x & 255u), float((x >> 8u) & 255u), float((x >> 16u) & 255u), float((x >> 24u) & 255u)) / 255.; }', { t: { value: sum.texture }, s: { value: 0 } })
  S.film.out = shot
  gl.autoClear = true

  // Приёмник на том же компьютере; следующий кадр считаем, пока уходит прошлый.
  let going: Promise<unknown> = Promise.resolve()
  const send = async (path: string, body: BodyInit) => (await going, (going = fetch(`http://127.0.0.1:${q.get('port')}/${path}`, { method: 'POST', mode: 'no-cors', body })))
  const px = new Uint8Array(W * H * 4)
  const segs: Seg[] = []
  const track: number[][] = []
  const lights: Light[] = []
  let top = star.root
  while (top.parent) top = top.parent as typeof top
  top.traverse((n) => void ((n as Light).isLight && lights.push(n as Light)))
  const v = new Vector3()
  const focus: number[] = []
  let k = 0, trackFrom = -1, named = -1
  const near = (x: number) => Math.round(x * 1e6) / 1e6
  const sample = () => {
    const c = S.cam, u = star.u, L = S.film.look, r = star.root
    if (trackFrom < 0) trackFrom = k
    track.push([
      ...c.position.toArray(), ...c.quaternion.toArray(), c.fov, ...r.position.toArray(), r.rotation.y, star.armsAt, star.litAt, u.uFlap.value, u.uGain.value, u.uSheen.value, u.uThru.value, ...u.uThruC.value.toArray(),
      ...rim.uRimC.value.toArray(), rim.uRimK.value, ...rim.uRimD.value.toArray(), L.exposure, ...S.film.lift.toArray(), L.flash, ...S.film.flashTone.toArray(),
      ...lights.flatMap((l) => { l.getWorldPosition(v); return [l.color.r * l.intensity, l.color.g * l.intensity, l.color.b * l.intensity, v.x, v.y, v.z] }),
      ...lights.flatMap((l) => ('groundColor' in l ? ((g, i) => [g.r * i, g.g * i, g.b * i])(l.groundColor as { r: number; g: number; b: number }, l.intensity) : [])),
    ].map(near))
  }
  // Герой виден только на пробу: в кадр он не попадает.
  const step = async (shoot: boolean, note = '') => {
    if (!shoot) {
      show.step(1 / FPS)
      sample()
      k++
      return
    }
    zero.draw(sum)
    for (let i = 0; i < N; i++) {
      S.cam.setViewOffset(W, H, ((i * 0.618) % 1) - 0.5, ((i + 0.5) / N) - 0.5, W, H)
      S.film.look.grain = 0
      star.root.scale.setScalar(1e-6)
      show.step(SHUTTER / FPS / N)
      add.draw(sum)
    }
    // Сцена не имеет права вернуть герою размер: он въелся бы в запись и двоился за живым.
    if (star.root.scale.x > 1e-3) throw new Error('герой попал в запись')
    // Вторая половина кадра — затвор закрыт, рисовать нечего.
    S.blind = true
    show.step((1 - SHUTTER) / FPS)
    S.blind = false
    star.root.scale.setScalar(1)
    last.m.uniforms.s!.value = (k * 1.37) % 31
    last.draw(fin)
    gl.readRenderTargetPixels(fin, 0, 0, W, H, px)
    await send('frame' + note, px.slice())
    v.copy(show.focus()).project(S.cam)
    focus.push(near(Math.min(1, Math.max(0, v.x / 2 + 0.5))))
    if (star.root.visible) sample()
    if (named < 0 && show.named() > 0) named = k
    k++
  }
  // Петля: приёмник сам перетекает её концом в то, что было перед началом. `m` — номер кадра перехода.
  const run = async (name: string, until: () => boolean, loop = 0) => {
    const from = k, n = Math.round(loop * FPS)
    while (!until() && k < only) await step(true, n ? `?${k === from ? 's=1&' : ''}m=${Math.max(0, k - from - (n - BLEND) + 1)}` : '')
    segs.push({ name, from, count: k - from, loop: n > 0 })
  }
  const secs = (s: number) => { const end = k + Math.round(s * FPS); return () => k >= end }

  show.restart()
  // Последние полсекунды перед каждой петлёй камера уже стоит: ими петля смыкается сама с собой.
  let quiet = -1
  await run('intro', () => show.asks() && (quiet < 0 ? ((quiet = k + FPS / 2), false) : k >= quiet))
  for (let i = 0; i < 3; i++) {
    await run('wait' + i, secs(LOOP), LOOP)
    show.hit()
    if (i < 2) await run('hit' + (i + 1), secs(SETTLE))
  }
  await run('charge', () => show.since() >= 0)
  await run('boom', () => show.since() >= +(q.get('calm') ?? show.calm ?? 3.7))
  await run('rest', secs(REST), REST)
  // Дорожка героя длиннее видео: оборот и взмахи идут поверх петли.
  const stop = show.since() + 2.4
  while (show.since() < stop && k < only) await step(false)
  const info = { w: W, h: H, fps: FPS, frames: segs[segs.length - 1]!.from + segs[segs.length - 1]!.count, segs, cues: show.cues, focus, named, track: { from: trackFrom, rows: track, lights: lights.map((l) => ({ kind: l.type, decay: (l as unknown as { decay?: number }).decay ?? 0, dist: (l as unknown as { distance?: number }).distance ?? 0 })) }, tall: star.tall }
  await send('info', JSON.stringify(info))
  await going
}
