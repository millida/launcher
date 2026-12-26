import { describe, expect, test } from 'bun:test'
import { gapOf, stanceOf, stanceYaw, stand } from './facing'

const figure = (yaw: number, viewYaw = 0.75) => ({ playerYaw: yaw, viewYaw, setPlayerYaw(y: number) { this.playerYaw = y } })

describe('поза фигуры', () => {
  test('плащ и вещь за спиной — вполоборота, крылья — почти прямо, остальное — лицом', () => {
    for (const slot of ['CAPE', 'BACK']) expect(stanceOf(slot)).toBe('aside')
    expect(stanceOf('WINGS')).toBe('open')
    for (const slot of ['HAT', 'PET', 'TOP', 'EMOTE', undefined]) expect(stanceOf(slot)).toBe('face')
  })
  test('под шапкой надеты крылья — фигура стоит как с крыльями', () => {
    expect(stanceOf('HAT', ['HAT', 'WINGS'])).toBe('open')
    expect(stanceOf(undefined, ['CAPE'])).toBe('aside')
    expect(stanceOf('CAPE', ['CAPE', 'WINGS'])).toBe('aside')
  })
  test('лицом — не дальше 8° от прямого взгляда', () => {
    expect(Math.abs(gapOf(0.75, stanceYaw('face', 0.75)))).toBeLessThan((8 * Math.PI) / 180)
  })
  test('в любой позе покоя поворот не больше 30°', () => {
    for (const stance of ['face', 'open', 'aside'] as const) expect(Math.abs(gapOf(0.75, stanceYaw(stance, 0.75)))).toBeLessThan((30 * Math.PI) / 180)
  })
  test('поворот идёт кратчайшей дорогой, накрученные рукой обороты не раскручиваются', () => {
    const f = figure(0.75 + Math.PI * 6 + 0.3)
    stand(f, 'face', 0)
    expect(Math.abs(f.playerYaw - (0.75 + Math.PI * 6))).toBeLessThan(0.3)
  })
})
