import { BOTTOM, caps, framed, INSIDE, LID, LID_IN, pick, SIDES, speck, TOP, type Part, type Px, type Skin } from './kit'

/* ── Пламя: остывшая корка, под ней лава. ── */
const CRUST = ['#24100f', '#331713', '#42201a', '#532a1f']
const LAVA: Px[] = [['#c2330c', 0.8], ['#ff6a1a', 1], ['#ffae2b', 1], ['#ffe487', 1]]
const LAVA_LID = ['..o......o....', '..oo....oy....', '...oy..oy.oo..', '....yoyo...oo.', '...oo.yy....o.', '..oo...oo.....', '.oo.....oo....', 'oo.......o....']
const LAVA_BASE = ['o......o...oo.', 'oo....oy..oo..', '.oy..oyyooy...', '..yyoo..yo....', '...yo....oo...', '..oo......yo..', '.oo........oo.', 'oo..........o.']
const magma = (rows: string[], shift: number) => (x: number, y: number): Px => {
  const c = rows[y]![(x + shift) % 14]!
  if (c === 'o') return LAVA[1]!
  if (c === 'y') return LAVA[2]!
  const by = rows[y]![(x + shift + 1) % 14] !== '.' || rows[Math.min(7, y + 1)]![(x + shift) % 14] !== '.'
  return by ? ['#6d2412', 0.35] : pick(CRUST, speck(x, y, shift))
}

/* ── Тьма: чёрный камень с жилами и глаз вместо замка. ── */
const VOID = ['#0b0813', '#120d1e', '#1a132b', '#241a3b']
const VEIN: Px[] = [['#4a1f9c', 0.7], ['#8b46ff', 1], ['#c99bff', 1]]
const VEINS = ['...a......a...', '..ab......ba..', '..a...aa...a..', '.ab..abba..ba.', '.a..ab..ba..a.', '....a....a....', '..a..a..a..a..', '..............']

/* ── Мифический: алый лак в белом золоте. ── */
const LACQUER = ['#480917', '#650e22', '#86152f', '#a81f3f']
const WGOLD = ['#fff8df', '#ffe08a', '#e8a93a', '#a86414', '#5e330b']

export const FIRST: Record<'flame' | 'dark' | 'mythic', Skin> = {
  flame: {
    line: '#ff7a1f',
    paint(p) {
      Object.values(SIDES).forEach(([x, y], i) => p.fill(x, y, 14, 8, magma(LAVA_BASE, i * 5)))
      Object.values(LID).forEach(([x, y], i) => p.fill(x, y, 14, 8, magma(LAVA_LID, i * 5)))
      p.fill(...TOP, 14, 14, (x, y) => (x === 0 || y === 0 || x === 13 || y === 13 ? CRUST[3]! : magma(LAVA_LID, y > 6 ? 3 : 0)(x, y % 8)))
      p.fill(...BOTTOM, 14, 14, (x, y) => pick(CRUST, speck(x, y)))
      p.fill(...INSIDE, 14, 14, (x, y) => (Math.min(x, y, 13 - x, 13 - y) < 1 ? CRUST[1]! : pick(LAVA, 0.3 + speck(x >> 1, y >> 1, 4) * 0.7)))
      p.fill(...LID_IN, 14, 14, (x, y) => (Math.min(x, y, 13 - x, 13 - y) < 1 ? CRUST[2]! : (x * 3 + y * 5) % 11 < 2 ? LAVA[1]! : ['#5c1a0c', 0.6]))
      const iron = ['#6a6470', '#4a4450', '#332e39', '#1f1b24']
      p.rows(14, 36, ['0111', '1ll2', '1ll2', '12l3', '2333'], { 0: '#8d8694', 1: iron[0]!, 2: iron[1]!, 3: iron[2]!, l: LAVA[2]! })
      p.fill(18, 36, 4, 5, () => iron[1]!)
      p.fill(42, 0, 4, 14, (x, y) => iron[(x + (y >> 2)) % 3]!)
      // Уголок — чёрный камень; цепь — те же точки реже.
      p.rows(48, 0, ['0112', '1233', '1323', '2334'], { 0: '#6b5a66', 1: '#43353f', 2: '#31262f', 3: '#221a21', 4: '#140e13' })
      p.fill(52, 0, 6, 16, (x, y) => ((x + y) % 4 < 2 ? iron[y % 4 === 0 ? 0 : 1]! : iron[3]!))
      p.fill(58, 0, 4, 10, (_, y) => LAVA[y < 2 ? 3 : y < 4 ? 2 : y < 7 ? 1 : 0]!)
    },
    parts: [
      ...caps([48, 0]),
      // Цепь поперёк и рога-горны на крышке.
      { on: 'chest_base', a: [-7.3, 0, -5.6], b: [7.3, 8, -4.4], uv: [52, 0], band: true },
      { on: 'chest_up', a: [-7.3, 8, -5.6], b: [7.3, 16.3, -4.4], uv: [52, 0], band: true },
      ...([-1, 1] as const).flatMap((s): Part[] => [
        { on: 'chest_up', a: [s * 5.8 - 1.2, 16, -6.6], b: [s * 5.8 + 1.2, 19, -4.2], uv: [48, 0], turn: [0, 0, -s * 12], pivot: [s * 5.8, 16, -5.4], line: 0.4 },
        { on: 'chest_up', a: [s * 6.4 - 0.7, 18.6, -6.1], b: [s * 6.4 + 0.7, 21, -4.7], uv: [58, 0], turn: [0, 0, -s * 24], pivot: [s * 6.4, 18.6, -5.4], line: 0.4 },
      ]),
    ],
  },
  dark: {
    line: '#8b46ff',
    bald: true,
    paint(p) {
      const wall = (rows: string[] | null, s: number) =>
        framed(14, 8, '#3a2a63', '#2a1e49', '#07050d', (x, y) => {
          const c = rows?.[y]?.[x]
          return c === 'a' ? VEIN[0]! : c === 'b' ? VEIN[1]! : pick(VOID, speck(x, y, s))
        })
      Object.values(SIDES).forEach(([x, y], i) => p.fill(x, y, 14, 8, wall([...VEINS].reverse(), i)))
      Object.values(LID).forEach(([x, y], i) => p.fill(x, y, 14, 8, wall(VEINS, i + 4)))
      p.fill(...TOP, 14, 14, (x, y) => {
        const d = Math.max(Math.abs(x - 6.5), Math.abs(y - 6.5))
        return d > 6 ? '#3a2a63' : d === 3.5 || d === 5.5 ? VEIN[(x + y) % 3 ? 0 : 1]! : pick(VOID, speck(x, y, 9))
      })
      p.fill(...BOTTOM, 14, 14, () => VOID[0]!)
      // Внутри нет дна: кольца в черноту.
      p.fill(...INSIDE, 14, 14, (x, y) => {
        const d = Math.max(Math.abs(x - 6.5), Math.abs(y - 6.5))
        return d > 6 ? '#2a1e49' : d > 5 ? VEIN[1]! : d > 4 ? VEIN[0]! : d > 3 ? ['#1c0a44', 1] : '#030207'
      })
      p.fill(...LID_IN, 14, 14, (x, y) => ((x + y * 2) % 7 === 0 ? VEIN[0]! : VOID[(x * y) % 2]!))
      // Глаз 6×6: веко, белок-фиолет, зрачок щелью.
      p.rows(48, 0, ['kddddk', 'dvwpvd', 'dwbbpd', 'dpbbpd', 'dvpwvd', 'kddddk'], { k: '#07050d', d: '#3a2a63', v: VEIN[1]!, p: VEIN[2]!, w: ['#f3e6ff', 1], b: '#05030a' })
      p.fill(54, 0, 4, 12, (x, y) => (y < 2 ? VEIN[1]! : y < 4 ? VEIN[0]! : VOID[(x + y) % 3]!))
      p.fill(58, 0, 4, 8, (x, y) => VOID[1 + ((x + y) % 3)]!)
    },
    parts: [
      ...caps([58, 0], 0.4),
      { on: 'lock', a: [-3, 5.4, -8.4], b: [3, 11.4, -7], uv: [48, 0], line: 0.4 },
      // Шипы короной наружу.
      ...([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([x, z]): Part => ({ on: 'chest_up', a: [x * 5.6 - 0.9, 16, z * 5.6 - 0.9], b: [x * 5.6 + 0.9, 21.5, z * 5.6 + 0.9], uv: [54, 0], turn: [z * 16, 0, -x * 16], pivot: [x * 5.6, 16, z * 5.6], line: 0.35 })),
      { on: 'chest_up', a: [-1, 16, -6.6], b: [1, 20, -4.6], uv: [54, 0], turn: [-14, 0, 0], pivot: [0, 16, -5.6], line: 0.35 },
    ],
  },
  mythic: {
    line: '#ffe9a8',
    bald: true,
    paint(p) {
      const side = (s: number, lid: boolean) =>
        framed(14, 8, WGOLD[1]!, WGOLD[2]!, WGOLD[3]!, (x, y) => {
          const d = Math.min(x, 13 - x)
          // Золотой шеврон по лаку: на крышке остриём вниз, на корпусе вверх.
          const v = lid ? y - 2 : 6 - y
          if (v === Math.floor(d / 2) - 1) return WGOLD[1 + (x % 5 === 0 ? 0 : 1)]!
          return pick(LACQUER, (lid ? 1 - y / 9 : 0.8 - y / 10) * 0.8 + speck(x, y, s) * 0.2)
        })
      Object.values(SIDES).forEach(([x, y], i) => p.fill(x, y, 14, 8, side(i, false)))
      Object.values(LID).forEach(([x, y], i) => p.fill(x, y, 14, 8, side(i + 4, true)))
      p.fill(...TOP, 14, 14, framed(14, 14, WGOLD[1]!, WGOLD[2]!, WGOLD[3]!, (x, y) => pick(LACQUER, 0.5 + speck(x, y, 2) * 0.5)))
      p.fill(...BOTTOM, 14, 14, () => LACQUER[0]!)
      p.fill(...INSIDE, 14, 14, (x, y) => {
        const d = Math.max(Math.abs(x - 6.5), Math.abs(y - 6.5))
        return d > 6 ? WGOLD[2]! : d > 5 ? WGOLD[3]! : d > 3 ? ['#ff4d6a', 0.9] : ['#ffd3c8', 1]
      })
      p.fill(...LID_IN, 14, 14, framed(14, 14, WGOLD[1]!, WGOLD[2]!, WGOLD[3]!, (x, y) => ((x + y) % 4 ? LACQUER[2]! : LACQUER[3]!)))
      p.rows(48, 0, ['0112', '1223', '1233', '2334', '3344'], { 0: WGOLD[0]!, 1: WGOLD[1]!, 2: WGOLD[2]!, 3: WGOLD[3]!, 4: WGOLD[4]! })
      p.fill(52, 0, 3, 8, (x, y) => WGOLD[x === 0 ? 1 : x === 1 ? (y % 3 ? 2 : 1) : 3]!)
      p.fill(48, 8, 7, 7, framed(7, 7, WGOLD[0]!, WGOLD[1]!, WGOLD[3]!, (x, y) => ((x + y) % 5 ? WGOLD[2]! : WGOLD[1]!)))
      // Камень вместо замка.
      p.rows(56, 0, ['wwaabb', 'waabbc', 'aabbcc', 'abbccd', 'bbccdd', 'bccddd'], { w: ['#ffe6ea', 1], a: ['#ff8296', 1], b: ['#ff2d55', 1], c: ['#c2123a', 0.9], d: ['#7a0a24', 0.8] })
    },
    parts: [
      ...caps([48, 0], 0.6),
      { on: 'lock', a: [-3.4, 4.6, -7.7], b: [3.4, 11.4, -7], uv: [48, 8] },
      { on: 'lock', a: [-2, 6, -8.8], b: [2, 10, -7], uv: [56, 0], turn: [0, 0, 45], pivot: [0, 8, -7.8], line: 0.35 },
      { on: 'chest_base', a: [-7.35, 0, -1.4], b: [7.35, 8, 1.4], uv: [52, 0], band: true },
      { on: 'chest_up', a: [-7.35, 8, -1.4], b: [7.35, 16.35, 1.4], uv: [52, 0], band: true },
      // Корона.
      ...([[-5.4, 3.2], [0, 5], [5.4, 3.2]] as const).map(([x, h]): Part => ({ on: 'chest_up', a: [x - 1.1, 16, -6.8], b: [x + 1.1, 16 + h, -5], uv: [48, 0], line: 0.4 })),
      ...([-5.4, 5.4] as const).map((x): Part => ({ on: 'chest_up', a: [x - 1.1, 16, 4.8], b: [x + 1.1, 19, 6.6], uv: [48, 0], line: 0.4 })),
      { on: 'chest_up', a: [-0.8, 21, -6.7], b: [0.8, 22.6, -5.1], uv: [58, 1], line: 0.4 },
    ],
  },
}
