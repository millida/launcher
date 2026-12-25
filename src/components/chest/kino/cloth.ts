import { DoubleSide, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three'
import { Canvas16, type Skin } from './paint'
import { withRim } from './stage'

/** Ткань: знамя, гобелен, занавес. Верх пришит, низ живой; `uTug` — рывок вбок, `uDrop` — сорвали: полотно валится складками. */
export class Cloth {
  readonly mesh: Mesh
  readonly mat: MeshStandardMaterial
  readonly u = { uT: { value: 0 }, uWind: { value: 1 }, uTug: { value: new Vector3() }, uDrop: { value: 0 }, uFly: { value: new Vector3(0, -9, 1.6) }, uSeed: { value: 0 }, uFold: { value: 0 }, uSize: { value: new Vector3() } }
  constructor(w: number, h: number, dots: number, skin: Skin, glow?: Skin, seed = 0) {
    const W = Math.round(w * dots), H = Math.round(h * dots)
    const map = new Canvas16(W, H), lit = new Canvas16(W, H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) map.set(x, y, skin(x, y, W, H, 4)), lit.set(x, y, glow ? glow(x, y, W, H, 4) : [0, 0, 0, 255])
    const g = new PlaneGeometry(w, h, Math.max(6, Math.round(w * 5)), Math.max(10, Math.round(h * 5)))
    g.translate(0, -h / 2, 0)
    this.u.uSeed.value = seed
    this.u.uSize.value.set(w, h, 0)
    this.mat = new MeshStandardMaterial({ map: map.texture(), emissiveMap: lit.texture(), emissive: 0xffffff, emissiveIntensity: 1, alphaTest: 0.5, roughness: 0.82, metalness: 0, side: DoubleSide })
    this.mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
uniform float uT, uWind, uDrop, uSeed, uFold; uniform vec3 uTug, uSize, uFly;
vec3 hang(vec3 p) {
  float k = clamp(-p.y / uSize.y, 0., 1.), s = uSeed * 7.3;
  float w = sin(p.x * 2.1 + p.y * 1.3 + uT * 2.1 + s) * .5 + sin(p.x * 4.3 - p.y * 2.2 + uT * 3.3 + s * 2.) * .28 + sin(p.y * 3.1 + uT * 4.7 + s) * .16;
  p.z += w * k * uWind * .42 + sin(p.x * 5.2 / max(.4, uSize.x * .22) + s) * uFold * (.35 + k * .65);
  p += uTug * k * k; p.y += dot(uTug, uTug) * k * k * .04;
  if (uDrop > 0.) { float e = uDrop * uDrop; float lag = 1. + (sin(p.x * 1.7 + s) * .5 + .5) * .35 - k * .25; p += uFly * e * lag; p.z += (sin(p.x * 2.6 + uDrop * 6. + s) + sin(p.y * 1.9 + uDrop * 9.)) * uDrop * .9; p.x = mix(p.x, uFly.x * e, uDrop * .3); p.y = mix(p.y, -uSize.y * .5 + uFly.y * e, uDrop * .35); }
  return p;
}`)
        .replace('#include <beginnormal_vertex>', 'vec3 h0 = hang(position), hx = hang(position + vec3(.05, 0., 0.)), hy = hang(position + vec3(0., .05, 0.)); vec3 objectNormal = normalize(cross(hx - h0, hy - h0));')
        .replace('#include <begin_vertex>', 'vec3 transformed = h0;')
    }
    withRim(this.mat, 1)
    this.mesh = new Mesh(g, this.mat)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
  }
}
