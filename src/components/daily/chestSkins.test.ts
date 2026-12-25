import { describe, expect, test } from 'bun:test'
import { parseBbModel, type BbBone, type BbCube } from './bbModel'
import { paintSkin, skinModel } from './chestSkins'
import { THEMES, themeOf } from './chestThemes'

const base = parseBbModel(await Bun.file(new URL('./chests/netherite.bbmodel', import.meta.url)).text())

describe('свой сундук каждого ящика', () => {
  for (const theme of THEMES)
    test(theme + ': каждая грань попадает в закрашенное место листа', () => {
      const { color } = paintSkin(theme)
      const m = skinModel(base, theme, () => 'x')
      const names: string[] = []
      const holes: string[] = []
      const walk = (ns: (BbBone | BbCube)[]) =>
        ns.forEach((n) => {
          if ('children' in n) return names.push(n.name), walk(n.children)
          for (const [face, f] of Object.entries(n.faces)) {
            if (f.texture !== 0) continue
            const [x0, y0, x1, y1] = f.uv
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (x > 63 || y > 63 || !color[(y * 64 + x) * 4 + 3]) return void holes.push(n.uuid + ' ' + face + ' ' + x + ',' + y)
          }
        })
      walk(m.roots)
      expect(holes, 'дыра в текстуре видна как прозрачная грань').toEqual([])
      expect(names, 'крышку открывают по кости').toContain('chest_up')
      expect(m.clips.length, 'анимации витрины остаются').toBe(base.clips.length)
    })

  test('короткие имена магазина ведут к своему сундуку, незнакомый ящик — к сундуку уровня', () => {
    expect(themeOf('fx')).toBe('effects')
    expect(themeOf('ny')).toBe('newyear')
    expect(themeOf('flame')).toBe('flame')
    expect(themeOf('dragons')).toBeUndefined()
  })
})
