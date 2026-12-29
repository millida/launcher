import type { Color, Vector3 } from 'three'
import type { SkinViewEngine } from '../../vendor/mine3d'

/**
 * Свет живого героя: тёплый ключевой спереди сбоку — лицо читается и у тёмного скина, холодный контур сзади отделяет
 * его от ночного фона, слабый сбоку держит теневую сторону. Углы — от взгляда камеры: куда бы её ни поставил кадр,
 * свет остаётся на лице.
 */
const RAD = Math.PI / 180

export function lightHero(engine: SkinViewEngine): void {
  const { key, fill, rim } = engine.lighting
  const view = engine.viewYaw
  const from = (deg: number, up: number, far: number): [number, number, number] => {
    const a = view + deg * RAD
    const e = up * RAD
    return [Math.sin(a) * Math.cos(e) * far, Math.sin(e) * far, Math.cos(a) * Math.cos(e) * far]
  }
  engine.lighting.setKeyLightPosition(...from(38, 34, key.position.length()))
  key.intensity = 2.15
  engine.lighting.setAmbientIntensity(0.44)
  fill.position.set(...from(-62, 8, 20))
  fill.color.setHex(0xb9ccff)
  fill.intensity = 0.75
  rim.position.set(...from(180 - 38, 30, 32))
  rim.color.setHex(0x8fc0ff)
  rim.intensity = 2.4
  calm.delete(engine)
}

type Lamp = SkinViewEngine['lighting']['rim']
/** Лампа и её вид в покое: сцены красят лампы на время и возвращают отсюда. */
export interface Calm {
  light: Lamp
  color: Color
  power: number
  at: Vector3
}
const calm = new WeakMap<SkinViewEngine, { rim: Calm; fill: Calm }>()

/** Контур и боковая в покое. Первый спросивший запоминает их для всех. */
export function calmLight(engine: SkinViewEngine): { rim: Calm; fill: Calm } {
  let got = calm.get(engine)
  if (!got) {
    const of = (light: Lamp): Calm => ({ light, color: light.color.clone(), power: light.intensity, at: light.position.clone() })
    calm.set(engine, (got = { rim: of(engine.lighting.rim), fill: of(engine.lighting.fill) }))
  }
  return got
}
