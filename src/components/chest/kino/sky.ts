import { BackSide, Color, IcosahedronGeometry, Mesh, ShaderMaterial, Vector3 } from 'three'
import { NOISE } from './glsl'

/**
 * Небо Края: три слоя звёзд, туманность, что течёт, и разлом — воронка света, к которой всё тянется.
 * Удары красят её: `tone` — цвет света, `open` — насколько разлом раскрыт, `rage` — как быстро крутится.
 */
export class EndSky {
  readonly mesh: Mesh
  readonly u = {
    uT: { value: 0 }, uTone: { value: new Color('#b04dff') }, uDeep: { value: new Color('#1b0a3a') }, uCold: { value: new Color('#2fb6ff') },
    uRift: { value: new Vector3(0, 0.34, -1).normalize() }, uOpen: { value: 0.5 }, uRage: { value: 0 }, uDim: { value: 1 }, uStars: { value: 1 }, uPhase: { value: 0 }, uFlash: { value: 0 }, uCore: { value: 0 },
  }
  constructor() {
    this.mesh = new Mesh(
      new IcosahedronGeometry(400, 4),
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        fog: false,
        uniforms: this.u,
        vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
        fragmentShader: /* glsl */ `
varying vec3 vD; uniform float uT, uOpen, uRage, uDim, uStars, uPhase, uFlash, uCore; uniform vec3 uTone, uDeep, uCold, uRift; ${NOISE}
float stars(vec3 d, float scale, float cut, float sharp) {
  vec3 p = d * scale, i = floor(p), f = fract(p) - .5; vec3 r = h33(i); float on = step(cut, r.x);
  float dist = length(f - (r - .5) * .6); float tw = .65 + .35 * sin(uT * (1. + r.y * 4.) + r.z * 40.);
  return on * tw * exp(-dist * dist * sharp) * (.3 + r.z * r.z * 2.4);
}
void main() {
  vec3 d = normalize(vD); vec3 c = uDeep * (.10 + .22 * smoothstep(-.7, .5, d.y));
  // Базис разлома: d в его плоскости.
  vec3 w = uRift, u = normalize(cross(vec3(0., 1., 0.), w)), v = cross(w, u);
  float front = dot(d, w); vec2 q = vec2(dot(d, u), dot(d, v) * 1.55) / max(.12, front + .25); float r = length(q);
  // Туманность течёт по изогнутому пространству: чем ближе к разлому, тем сильнее закручена.
  float a = atan(q.y, q.x) + uPhase * .35 + 2.6 / (r + .32);
  vec3 bent = vec3(cos(a) * r, sin(a) * r, uT * .018);
  float n1 = fbm(d * 2.1 + vec3(0., uT * .01, 0.)), n2 = fbm(d * 3.4 + n1 * 2.2 + vec3(uT * .014));
  float cloud = smoothstep(.42, .86, n2 + n1 * .32); float veil = smoothstep(.3, .75, fbm3(d * 5.5 + n2 * 3.));
  float close_ = exp(-r * .75) * step(-.2, front); c += mix(uDeep * 1.9, uTone * .62, veil * close_ * 1.5) * cloud * (.4 + close_ * .5); c += uCold * smoothstep(.62, .95, n2) * .12;
  c *= .55 + .75 * smoothstep(-.35, .35, d.y + n1 * .3 - .15);
  // Разлом: спиральные рукава, раскалённая кромка, чёрная середина.
  float arms = fbm(vec3(bent.xy * 3.1, uT * .05 + uRage * .1)); float fil = pow(clamp(1. - abs(fbm(vec3(bent.xy * 5.7, 4. + uT * .08)) * 2. - 1.), 0., 1.), 5.);
  float R = .16 + .30 * uOpen; float disk = exp(-abs(r - R) * (r > R ? 5.6 : 11.)) * step(0., front + .2);
  float heat = disk * (arms * arms * 1.6 + fil * 1.5); vec3 hot = mix(uTone * 1.25, mix(uTone, vec3(1.), .8) * 2.6, smoothstep(.42, 1.15, heat));
  c += hot * heat * (.75 + uOpen * 1.1 + uRage * .6);
  c += mix(uTone, vec3(1.), .55) * exp(-abs(r - R * .8 - (arms - .5) * .05) * 42.) * (1.2 + 3. * uOpen) * smoothstep(.25, .75, arms);
  c *= mix(1., smoothstep(R * .30, R * .92, r + (arms - .5) * .05), step(0., front)); 
  // Разлом раскрыт настежь: внутри горит свет, и всё, что летит из него, видно чёрным.
  float in_ = smoothstep(R * 1.02, R * .55, r + (arms - .5) * .07) * step(0., front); float swirl = fbm(vec3(bent.xy * 4.2, 9. + uT * .2));
  c += mix(uTone * 1.1, vec3(1., .96, .9) * 1.5, smoothstep(R * .75, 0., r) * .85) * in_ * uCore * (.55 + swirl * 1.1);
  c += uTone * exp(-r * 1.9) * .16 * (uOpen + .3 + uCore);
  float st = stars(d, 62., .93, 42.) * 1.7 + stars(d, 128., .95, 30.) + stars(d, 27., .965, 95.) * 5.;
  c += vec3(.86, .9, 1.) * st * uStars * (1. - cloud * .6) * smoothstep(R * .5, R * 1.6, r + step(front, 0.));
  c = c * uDim + uTone * uFlash;
  gl_FragColor = vec4(c, 1.);
}`,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10
  }
  update(t: number, dt: number) {
    this.u.uT.value = t
    this.u.uPhase.value += dt * (0.25 + this.u.uRage.value * 2.2)
  }
  dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as ShaderMaterial).dispose()
  }
}
