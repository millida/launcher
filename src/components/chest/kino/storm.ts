import { BackSide, Color, IcosahedronGeometry, Mesh, ShaderMaterial, Vector3 } from 'three'
import { NOISE } from './glsl'

/** Небо над долиной душ: рваные тучи, затмение с короной в конце костяного тоннеля. Взрыв сдувает тучи кольцом — за ними звёзды. */
export class StormSky {
  readonly mesh: Mesh
  readonly u = {
    uT: { value: 0 }, uTone: { value: new Color('#2fd0c8') }, uDeep: { value: new Color('#061018') }, uSun: { value: new Vector3(0, 0.24, -1).normalize() },
    uCorona: { value: 1 }, uFlash: { value: 0 }, uFlashAt: { value: new Vector3(0.3, 0.5, -1) }, uClear: { value: 0 }, uSwirl: { value: 0 }, uDim: { value: 1 }, uR: { value: 0.15 },
  }
  constructor() {
    this.mesh = new Mesh(new IcosahedronGeometry(400, 4), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
varying vec3 vD; uniform float uT, uCorona, uFlash, uClear, uSwirl, uDim, uR; uniform vec3 uTone, uDeep, uSun, uFlashAt; ${NOISE}
float stars(vec3 d, float s, float cut) { vec3 p = d * s, i = floor(p), f = fract(p) - .5; vec3 r = h33(i); float l = length(f - (r - .5) * .6); return step(cut, r.x) * exp(-l * l * 40.) * (.4 + r.z * r.z * 3.) * (.7 + .3 * sin(uT * (1. + r.y * 3.) + r.z * 30.)); }
void main() {
  vec3 d = normalize(vD); float up = max(0., d.y); vec3 c = uDeep * (.5 + .9 * exp(-up * 4.));
  // Тучи лежат на куполе: чем ближе к горизонту, тем плотнее; над тотемом они закручены.
  vec2 q = d.xz / (d.y + .22) * 1.5; float r = length(q); float a = uSwirl * 1.6 / (.4 + r); q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
  float n = fbm(vec3(q * 1.15, uT * .05)), m = fbm(vec3(q * 2.7 + n * 1.8, uT * .08 + 4.)); float cl = smoothstep(.34, .74, n * .62 + m * .5);
  float hole = smoothstep(uClear * 5.5 - 1.2, uClear * 5.5, r); cl *= mix(1., hole, step(.001, uClear));
  float edge = smoothstep(.05, .5, cl) * smoothstep(1., .45, cl);
  float sun = dot(d, uSun); float ang = acos(clamp(sun, -1., 1.));
  // Затмение: чёрный диск, белая кромка, рваная корона.
  float R = uR; vec3 w = uSun, u = normalize(cross(vec3(0., 1., 0.), w)), v = cross(w, u); float az = atan(dot(d, v), dot(d, u));
  float ray = pow(fbm3(vec3(cos(az) * 2.6, sin(az) * 2.6, uT * .12)), 1.6) * 1.7; float cor = exp(-max(0., ang - R) * (7. - ray * 4.5)) * step(R, ang);
  vec3 hot = mix(uTone, vec3(1.), .6); float veil = 1. - cl * .62 * (1. - uClear);
  c += (uTone * cor * (.5 + ray) * 1.5 + hot * exp(-abs(ang - R) * 90.) * 4.5) * uCorona * veil; c *= mix(1., .04, smoothstep(R + .004, R - .004, ang));
  vec3 cloud = mix(uDeep * 1.5, uTone * .34, edge) + uTone * edge * exp(-ang * 1.5) * 1.5 * uCorona;
  float fl = exp(-pow(length(d - normalize(uFlashAt)) * 1.8, 2.)) * uFlash; cloud += mix(uTone, vec3(1.), .7) * fl * (.25 + m * 2.6);
  c = mix(c, cloud, cl * smoothstep(-.02, .12, d.y));
  c += vec3(.85, .92, 1.) * (stars(d, 60., .94) * 1.8 + stars(d, 130., .95) + stars(d, 26., .965) * 4.) * uClear * (1. - cl) * smoothstep(R, R + .05, ang) * smoothstep(0., .2, d.y);
  c += uTone * fl * .25;
  gl_FragColor = vec4(c * uDim, 1.);
}`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10
  }
}
