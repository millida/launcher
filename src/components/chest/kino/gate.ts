import { Color, HalfFloatType, LinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Vector2, WebGLRenderTarget, type PerspectiveCamera, type Scene, type Texture, type WebGLRenderer } from 'three'
import { NOISE } from './glsl'
import type { Kind } from './isle'
import { hash } from './paint'

/** Рама: проём 5×7, стойки в два блока, кое-где плачущий обсидиан, верх обломан. */
export function frame(out = new Map<string, Kind>()) {
  const put = (x: number, y: number, z: number, seed: number) => out.set(x + ',' + y + ',' + z, hash(x + y * 3, z, seed) > 0.72 ? 'cry' : 'obsidian')
  for (let y = 0; y <= 9; y++) for (const s of [-1, 1]) {
    put(s * 3, y, 0, 3)
    if (y < 7 - hash(s, 2) * 2) put(s * 4, y, 0, 5), y < 5 && put(s * 3, y, -1, 7)
    if (y < 3) put(s * 4, y, 1, 9)
  }
  for (let x = -3; x <= 3; x++) put(x, 0, 0, 11), put(x, 8, 0, 12), hash(x, 9, 2) > 0.34 && put(x, 9, 0, 13)
  for (let x = -2; x <= 2; x++) put(x, 0, 1, 15)
  return out
}

/**
 * Плёнка портала и окно за ней. Второй мир снимает та же камера в своё полотно, а плёнка показывает его ровно там,
 * где дыра: поэтому в проёме настоящая глубина, и камера может пройти насквозь.
 */
export class Gate {
  readonly mesh: Mesh
  readonly u = { tIn: { value: null as Texture | null }, uRes: { value: new Vector2(1, 1) }, uT: { value: 0 }, uOpen: { value: 0 }, uRip: { value: -1 }, uRipK: { value: 1 }, uC: { value: new Color('#9a3dff') }, uHot: { value: new Color('#ff7a2a') }, uK: { value: 1 } }
  private readonly rt = new WebGLRenderTarget(4, 4, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, samples: 4 })
  constructor() {
    this.u.tIn.value = this.rt.texture
    this.mesh = new Mesh(new PlaneGeometry(5, 7), new ShaderMaterial({
      uniforms: this.u, side: 2,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vP; uniform sampler2D tIn; uniform vec2 uRes; uniform float uT, uOpen, uRip, uRipK, uK; uniform vec3 uC, uHot; ${NOISE}
void main() {
  vec2 g = (floor(vP * 16.) + .5) / 16.; float r = length(vP * vec2(1., .74)), a = atan(vP.y, vP.x);
  // Дыра рвётся по точкам: край неровный и ползёт.
  float rag = (fbm3(vec3(g * 1.5, uT * .7)) - .5) * 1.5 + (vnoise(vec3(a * 3., uT * 1.3, 2.)) - .5) * .5; float R = uOpen * 4.6; float d = length(g * vec2(1., .74)) - R - rag * min(1., uOpen * 3.);
  float wave = uRip >= 0. ? exp(-pow((r - uRip * 6.) * 1.6, 2.)) * uRipK * exp(-uRip * 2.4) : 0.;
  vec2 dir = normalize(vP + 1e-4); vec2 uv = gl_FragCoord.xy / uRes; uv += dir * (wave * .035 + exp(-abs(d) * 2.2) * .018 * step(d, 0.)) + (vec2(vnoise(vec3(vP * 2.4, uT * 1.6)), vnoise(vec3(vP * 2.4 + 9., uT * 1.6))) - .5) * .009;
  vec3 far = texture2D(tIn, uv).rgb;
  // Плёнка: закрученные волны, как у портала Незера, только в три слоя.
  float tw = r * 1.1 - uT * .9; vec2 q = vec2(g.x * cos(tw) - g.y * sin(tw), g.x * sin(tw) + g.y * cos(tw)); float n = fbm(vec3(q * .9, uT * .35)); float m = fbm3(vec3(q * 2.6 + n * 2.4, uT * .6)); float v = smoothstep(.3, .75, n * .5 + m * .55);
  vec3 film = uC * (.1 + v * v * 1.5) + mix(uC, vec3(1.), .55) * pow(v, 7.) * 2.6 + uC * wave * 3.; film = mix(film, film * .3 + far * .8, .22);
  float hole = step(d, 0.); float lip = exp(-abs(d) * 7.) * smoothstep(0., .06, uOpen); vec3 c = mix(film, far, hole); c += mix(uHot, uC, smoothstep(-.1, .35, d)) * lip * 3.4 + vec3(1., .9, .8) * exp(-abs(d) * 26.) * smoothstep(0., .06, uOpen) * 2.4;
  gl_FragColor = vec4(c * uK, 1.);
}`,
    }))
    this.mesh.position.set(0, 4, 0)
    this.mesh.frustumCulled = false
  }
  /** Снять мир за дырой. */
  look(gl: WebGLRenderer, beyond: Scene, cam: PerspectiveCamera) {
    const s = gl.getDrawingBufferSize(this.u.uRes.value)
    if (this.rt.width !== s.x || this.rt.height !== s.y) this.rt.setSize(s.x, s.y)
    gl.setRenderTarget(this.rt)
    gl.clear()
    gl.render(beyond, cam)
  }
}
