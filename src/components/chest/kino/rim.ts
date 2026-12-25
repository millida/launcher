import { Color, Vector3, type MeshStandardMaterial } from 'three'

/** Контровой свет: край, повёрнутый к разлому, горит его цветом. Без него тёмное на тёмном пропадает. */
export const rim = { uRimC: { value: new Color('#b04dff') }, uRimK: { value: 1 }, uRimD: { value: new Vector3(0, 0.5, -1) } }
export function withRim(m: MeshStandardMaterial, k = 1): MeshStandardMaterial {
  const was = m.onBeforeCompile
  const own = { value: k }
  m.onBeforeCompile = (s, gl) => {
    was.call(m, s, gl)
    Object.assign(s.uniforms, rim, { uRimO: own })
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimC, uRimD; uniform float uRimK, uRimO;')
      .replace('#include <opaque_fragment>', `{ vec3 V = normalize(vViewPosition); vec3 L = normalize((viewMatrix * vec4(uRimD, 0.)).xyz); float f = pow(1. - clamp(dot(normal, V), 0., 1.), 2.2); float b = clamp(dot(normal, L) * .7 + .45, 0., 1.); vec3 own_ = .16 + diffuseColor.rgb * 2.2; outgoingLight += uRimC * own_ * (f * 1.5 + .12) * b * b * uRimK * uRimO; }
#include <opaque_fragment>`)
  }
  const key = m.customProgramCacheKey?.bind(m)
  m.customProgramCacheKey = () => (key ? key() : '') + '|rim' + (was ? was.toString().length : 0)
  m.needsUpdate = true
  return m
}
