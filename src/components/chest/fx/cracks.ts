import { AdditiveBlending, BufferAttribute, Color, DataTexture, DynamicDrawUsage, InstancedMesh, Mesh, MeshBasicMaterial, NearestFilter, PlaneGeometry, RGBAFormat, Vector3, type Material, type Object3D } from 'three'
import { writeBox } from './cubes'
import { pixelTexture } from './voxels'

/**
 * Трещины на самом сундуке: стадии разлома блока, как в Minecraft, только сквозь них бьёт свет.
 * Рисунок один на все грани, точка — половина текселя сундука: трещина тоньше узора и не спорит с ним.
 */
const N = 40

/** R — на какой доле ударов точка трескается, G — тёмный край трещины. */
function crackMap(): DataTexture {
  const px = new Uint8Array(N * N * 4)
  let seed = 41
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const order = new Float32Array(N * N).fill(2)
  const walk = (x: number, y: number, a: number, from: number, to: number, steps: number, fork: number) => {
    for (let i = 0; i < steps; i++) {
      const k = from + ((to - from) * i) / steps
      const cx = Math.round(x)
      const cy = Math.round(y)
      if (cx < 0 || cy < 0 || cx >= N || cy >= N) return
      const at = cy * N + cx
      order[at] = Math.min(order[at]!, k)
      // Излом раз в несколько шагов: длинные прямые отрезки, как у битого камня, а не мох.
      if (i % 4 === 3) a += (rnd() > 0.5 ? 1 : -1) * (0.35 + rnd() * 0.75)
      if (fork && i > 3 && rnd() < 0.09) walk(x, y, a + (rnd() > 0.5 ? 1 : -1) * (0.8 + rnd() * 0.5), k + 0.18, Math.min(1, k + 0.45), 9, fork - 1)
      x += Math.cos(a)
      y += Math.sin(a)
    }
  }
  const mid = N / 2 - 0.5
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35 + rnd() * 0.5
    walk(mid + Math.cos(a) * 2, mid + Math.sin(a) * 2, a, i % 2 ? 0.34 : 0.04, i % 2 ? 0.98 : 0.8, 24, 1)
  }
  for (let i = 0; i < N * N; i++) {
    const v = order[i]!
    const near = [i - 1, i + 1, i - N, i + N].reduce((m, j) => Math.min(m, order[j] ?? 2), 2)
    px.set([v < 1.5 ? Math.max(1, Math.round(v * 250)) : 255, near < 1.5 && v > 1.5 ? Math.max(1, Math.round(near * 250)) : 255, 0, 255], i * 4)
  }
  const t = new DataTexture(px, N, N, RGBAFormat)
  t.magFilter = t.minFilter = NearestFilter
  t.needsUpdate = true
  return t
}

/** Лучи за сундуком: клетки гаснут к концу. */
const rayTexture = () =>
  pixelTexture(5, 14, (x, y) => {
    const k = y / 13
    const edge = x === 0 || x === 4
    return [255, 255, 255, Math.round((edge ? 0.3 : x === 2 ? 0.95 : 0.65) * k ** 1.3 * 5) / 5]
  })
const RAYS = 11

export class Cracks {
  /** Насколько расколот, 0…1, и как ярко светит изнутри. */
  k = 0
  glow = 1
  readonly tone = new Color('#ffffff')
  /** Лучи за спиной сундука: длина 0…1. */
  ray = 0
  /** Слабый ПК: лучей вдвое меньше — прозрачное во весь кадр стоит дороже всего. */
  thin = false
  readonly rays: InstancedMesh
  private readonly map = crackMap()
  private readonly rayMap = rayTexture()
  private readonly rayMat: MeshBasicMaterial
  private readonly at: Float32Array
  private readonly u = { uCrack: { value: 0 }, uCrackGlow: { value: 1 }, uCrackTone: { value: this.tone }, uCrackMap: { value: null as DataTexture | null } }

  constructor(rig: Object3D) {
    this.u.uCrackMap.value = this.map
    rig.updateMatrixWorld(true)
    const home = rig.matrixWorld.clone().invert()
    const v = new Vector3()
    const seen = new Set<Material>()
    rig.traverse((n) => {
      const m = n as Mesh
      if (!m.isMesh) return
      // Место точки на закрытом сундуке: трещина переходит с корпуса на крышку без разрыва.
      const pos = m.geometry.getAttribute('position')
      const rest = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(home)
        rest.set([v.x, v.y, v.z], i * 3)
      }
      m.geometry.setAttribute('aRest', new BufferAttribute(rest, 3))
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (!seen.has(x) && seen.add(x)) this.patch(x)
    })
    const geo = new PlaneGeometry(1, 1)
    geo.translate(0, 0.5, 0)
    this.rayMat = new MeshBasicMaterial({ map: this.rayMap, transparent: true, depthWrite: false, blending: AdditiveBlending })
    this.rays = new InstancedMesh(geo, this.rayMat, RAYS)
    this.rays.instanceMatrix.setUsage(DynamicDrawUsage)
    this.rays.frustumCulled = false
    this.rays.visible = false
    this.at = this.rays.instanceMatrix.array as Float32Array
  }

  private patch(mat: Material) {
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aRest;\nvarying vec3 vRest;\nvarying vec3 vRestN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest;\nvRestN = normal;')
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nvarying vec3 vRestN;\nuniform float uCrack; uniform float uCrackGlow; uniform vec3 uCrackTone; uniform sampler2D uCrackMap;')
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
if (uCrack > 0.0) {
  vec3 an = abs(vRestN);
  vec2 at = an.y > 0.6 ? vRest.xz : an.x > 0.6 ? vec2(vRest.z, vRest.y - 8.0) : vec2(vRest.x, vRest.y - 8.0);
  vec2 cr = texture2D(uCrackMap, (floor(at * 2.0) + ${N / 2}.5) / ${N}.0).rg;
  if (cr.g < uCrack && cr.g < 0.99) gl_FragColor.rgb = gl_FragColor.rgb * 0.3 + uCrackTone * 0.12 * uCrackGlow;
  // Свежая трещина белая, старая — в цвет ступени.
  if (cr.r < uCrack && cr.r < 0.99) gl_FragColor.rgb = mix(uCrackTone, vec3(1.0), cr.r > uCrack - 0.22 ? 0.62 : 0.14) * uCrackGlow;
}`,
        )
    }
    mat.customProgramCacheKey = () => 'chest-cracks'
    mat.needsUpdate = true
  }

  update(now: number, x: number, y: number) {
    this.u.uCrack.value = this.k
    this.u.uCrackGlow.value = this.glow
    const on = this.ray > 0.02
    this.rays.visible = on
    if (!on) return
    this.rayMat.color.copy(this.tone)
    this.rayMat.opacity = Math.ceil(Math.min(1, this.ray * 1.6) * 4) / 4
    // Поворот шагами 12 раз в секунду: лучи — из пиксельного мира, а не прожектор.
    const turn = Math.floor(now / 83) * 0.021
    const n = this.thin ? 5 : RAYS
    this.rays.count = n
    for (let i = 0; i < n; i++) {
      const long = (26 + ((i * 17) % 23)) * this.ray * (1 + 0.12 * (Math.floor(now / 83 + i * 3) % 3))
      writeBox(this.at, i, x, y + 8, -4, 4.5 + (i % 3) * 2.2, long, 1, 0, 0, turn + (i / n) * Math.PI * 2 + ((i * 7) % 5) * 0.09)
    }
    this.rays.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.map.dispose()
    this.rayMap.dispose()
    this.rayMat.dispose()
    this.rays.geometry.dispose()
    this.rays.dispose()
  }
}
