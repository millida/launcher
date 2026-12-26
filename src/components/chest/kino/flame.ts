import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2, Vector3 } from 'three'
import { NOISE } from './glsl'

/** Огонь пикселями, но живой: языки рвутся вверх, сердцевина белая, край цветной. Один вызов на все костры. */
export class Flames {
  readonly mesh: Mesh
  readonly u = { uT: { value: 0 }, uC: { value: new Color('#29d6ff') }, uK: { value: 1 }, uWind: { value: 0 }, uSpan: { value: new Vector2(-1e3, 1e3) } }
  constructor(at: { p: Vector3; s: number }[]) {
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.setAttribute('aP', new InstancedBufferAttribute(new Float32Array(at.flatMap((a, i) => [a.p.x, a.p.y, a.p.z, a.s + (i % 7) * 0.001])), 4))
    g.instanceCount = at.length
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: this.u,
      vertexShader: 'attribute vec4 aP; varying vec2 vU; varying float vS; varying float vOn; uniform float uWind; uniform vec2 uSpan; void main() { vOn = smoothstep(uSpan.x - .8, uSpan.x + .8, aP.z) * smoothstep(uSpan.y + .8, uSpan.y - .8, aP.z); vU = vec2(position.x + .5, position.y); vS = fract(aP.x * 3.7 + aP.z * 1.3); vec4 m = viewMatrix * vec4(aP.xyz, 1.); m.xy += vec2(position.x * aP.w + uWind * position.y * position.y * aP.w, position.y * aP.w * 1.5); gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying vec2 vU; varying float vS; varying float vOn; uniform float uT, uK; uniform vec3 uC; ${NOISE}
void main() { vec2 p = (floor(vU * vec2(18., 27.)) + .5) / vec2(18., 27.); float t = floor(uT * 15.) / 15.; float x = abs(p.x - .5) * 2.;
 float n = vnoise(vec3(p.x * 5., p.y * 4. - t * 3.4, t * .7 + vS * 30.)) * .65 + vnoise(vec3(p.x * 11., p.y * 9. - t * 6., vS * 50.)) * .35;
 float shape = vOn - 1. + (1. - p.y) * 1.15 - x * (.55 + p.y * 1.1) + (n - .5) * 1.25 - smoothstep(.2, 0., p.y) * x * x * 1.5; float a = smoothstep(.02, .16, shape); float hot = smoothstep(.32, .85, shape);
 vec3 c = mix(uC * .55, mix(uC, vec3(1.), .42) * 1.75, hot); gl_FragColor = vec4(c * a * uK * vOn, 1.); }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 3
  }
}

/** Молния: ломаный ствол с ветками, живёт десятую долю секунды и бьёт дважды. */
export class Lightning {
  readonly mesh: Mesh
  readonly u = { uC: { value: new Color('#bfe9ff') }, uK: { value: 0 } }
  private t0 = Infinity
  private seed = 5
  constructor() {
    this.mesh = new Mesh(new BufferGeometry(), new ShaderMaterial({
      transparent: true, depthWrite: false, side: 2, blending: AdditiveBlending, uniforms: this.u,
      vertexShader: 'attribute float aW; varying float vX; varying float vW; void main() { vX = uv.x; vW = aW; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying float vX; varying float vW; uniform vec3 uC; uniform float uK; void main() { float d = abs(vX - .5) * 2.; float a = exp(-d * d * 14.) * 9. + exp(-d * 4.) * .7; gl_FragColor = vec4(mix(uC, vec3(1.), exp(-d * d * 20.)) * a * uK * vW, 1.); }',
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5
    this.mesh.visible = false
  }
  fire(t: number, from: Vector3, to: Vector3, width = 0.5) {
    this.t0 = t
    const rnd = () => ((this.seed = (this.seed * 16807) % 2147483647) - 1) / 2147483646
    const pos: number[] = [], uv: number[] = [], w: number[] = [], idx: number[] = []
    const seg = (a: Vector3, b: Vector3, wa: number, wb: number, k: number) => {
      // Две скрещённые ленты: видно с любой стороны.
      for (const s of [new Vector3(1, 0, 0), new Vector3(0, 0, 1)]) {
        const i = pos.length / 3
        for (const [p, q, u] of [[a, -wa, 0], [a, wa, 1], [b, wb, 1], [b, -wb, 0]] as const) pos.push(p.x + s.x * q, p.y, p.z + s.z * q), uv.push(u, 0), w.push(k)
        idx.push(i, i + 1, i + 2, i, i + 2, i + 3)
      }
    }
    const run = (a: Vector3, b: Vector3, n: number, wide: number, k: number, fork: number) => {
      let p = a.clone()
      const len = a.distanceTo(b)
      for (let i = 1; i <= n; i++) {
        const q = a.clone().lerp(b, i / n)
        if (i < n) q.x += (rnd() - 0.5) * len * 0.16, (q.y += (rnd() - 0.5) * len * 0.05), (q.z += (rnd() - 0.5) * len * 0.1)
        seg(p, q, wide, wide, k)
        if (fork && rnd() < 0.34) run(q, q.clone().add(new Vector3((rnd() - 0.5) * len * 0.5, -len * (0.12 + rnd() * 0.2), (rnd() - 0.5) * len * 0.3)), 5, wide * 0.45, k * 0.5, fork - 1)
        p = q
      }
    }
    run(from, to, 15, width, 1, 2)
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    g.setAttribute('aW', new BufferAttribute(new Float32Array(w), 1))
    g.setIndex(idx)
    this.mesh.geometry.dispose()
    this.mesh.geometry = g
  }
  /** Возвращает яркость вспышки: ею же светит сцена. */
  update(t: number): number {
    const k = t - this.t0
    const on = k >= 0 && k < 0.42
    this.mesh.visible = on
    const f = !on ? 0 : k < 0.05 ? 1 : k < 0.09 ? 0.15 : k < 0.15 ? 0.8 : Math.max(0, 1 - (k - 0.15) / 0.27) * 0.5
    this.u.uK.value = f
    return f
  }
}
