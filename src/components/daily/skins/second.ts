import { both, coat, corners, framed, pick, planks, ring, speck, type Paint, type Part, type Px, type Skin, type V3 } from './kit'

/** Остальные сундуки магазина: материал читается с картинки 100 px, поэтому у каждого один цвет и одна крупная деталь силуэта. */
const lo = (a: V3, b: V3): V3 => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])]
const hi = (a: V3, b: V3): V3 => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]
const box = (on: Part['on'], a: V3, b: V3, uv: [number, number], more: Partial<Part> = {}): Part => ({ on, a: lo(a, b), b: hi(a, b), uv, ...more })
const BASE = 'chest_base'
const UP = 'chest_up'
const LOCK = 'lock'

/** Лента через перёд, верх и зад: плитка 15×16 с угла uv. */
const strap = (x0: number, x1: number, uv: [number, number], t = 0.3): Part[] => [box(BASE, [x0, 0, -7 - t], [x1, 8, 7 + t], uv), box(UP, [x0, 8, -7 - t], [x1, 16 + t, 7 + t], uv)]
/** Лента через бока и верх. */
const belt = (z0: number, z1: number, uv: [number, number], t = 0.35): Part[] => [
  box(BASE, [-7 - t, 0, z0], [7 + t, 8, z1], uv, { band: true }),
  box(UP, [-7 - t, 8, z0], [7 + t, 16 + t, z1], uv, { band: true }),
]
/** Уголки: снизу корпуса и сверху крышки. */
const caps = (uv: [number, number], t = 0.5): Part[] =>
  corners((x, z) => [box(BASE, [x * 4, -0.3, z * 4], [x * (7 + t), 2.8, z * (7 + t)], uv), box(UP, [x * 4, 13.2, z * 4], [x * (7 + t), 16 + t, z * (7 + t)], uv)])
const fill = (p: Paint, x: number, y: number, w: number, h: number, list: readonly Px[], k = (u: number, v: number) => speck(u, v, x + y)) => p.fill(x, y, w, h, (u, v) => pick(list, k(u, v)))

const GOLD = ['#a86a16', '#e09b22', '#ffd45e', '#fff3c2'] as const
const goldTile = (p: Paint, x: number, y: number, w: number, h: number) => p.fill(x, y, w, h, (u, v) => (v === 0 ? GOLD[3] : v === h - 1 ? GOLD[0] : u === 0 ? GOLD[2] : GOLD[(u + v) % 5 ? 1 : 2]!))
const WARM: [string, number] = ['#ffe2a0', 1]

/* ── Будущее: белые панели, голубые швы. ── */
const PANEL = ['#a9b8cc', '#c8d3e2', '#e2e9f2', '#f6f9fd'] as const
const CYAN: Px[] = [['#0f7fc0', 0.8], ['#1fb6ff', 1], ['#9be8ff', 1]]
const future: Skin = {
  line: '#7fdcff',
  bald: true,
  paint(p) {
    const wall = (seam: number) => (x: number, y: number, s: number): Px =>
      y === seam ? CYAN[x > 4 && x < 9 ? 2 : 1]! : y === 0 ? PANEL[3] : y === 7 || x === 0 || x === 13 ? '#6d7f98' : (x === 4 || x === 9) && Math.abs(y - seam) > 1 ? '#8b9cb4' : pick(PANEL, 0.75 - y * 0.06 + speck(x, y, s) * 0.12)
    coat(p, {
      side: wall(2),
      lid: wall(5),
      top: (x, y) => (ring(x, y) > 6 ? '#6d7f98' : ring(x, y) === 4.5 ? CYAN[1]! : ring(x, y) < 2 ? CYAN[2]! : pick(PANEL, 0.7 + speck(x, y) * 0.3)),
      bowl: (d, x, y) => (d > 6 ? '#6d7f98' : x % 3 === 1 || y % 3 === 1 ? CYAN[2]! : ['#0b4a80', 1]),
      floor: '#4b5a70',
    })
    p.fill(48, 0, 4, 4, (x, y) => (x + y === 0 ? '#4d617e' : x === 1 && y === 1 ? CYAN[2]! : ['#33445e', '#24324a', '#1a2538'][(x + y) % 3]!))
    p.rows(52, 0, ['dccccd', 'cwbbwc', 'cbwwbc', 'cbwwbc', 'cwbbwc', 'dccccd'], { d: '#24324a', c: CYAN[1]!, b: CYAN[0]!, w: ['#e9fbff', 1] })
    p.fill(58, 0, 5, 9, (x, y) => (y < 2 ? CYAN[1]! : x === 0 ? '#4d617e' : '#24324a'))
  },
  parts: [
    ...caps([48, 0]),
    box(LOCK, [-3, 5.4, -8.2], [3, 11.4, -7], [52, 0], { line: 0.35 }),
    // Стабилизаторы по бокам крышки.
    ...both((s) => [box(UP, [s * 7, 10, 1], [s * 8.4, 18.6, 5], [58, 0], { turn: [-14, 0, -s * 10], pivot: [s * 7, 10, 3], line: 0.3 })]),
  ],
}

/* ── Крылья: слоновая кость, перья, золотой нимб. ── */
const IVORY = ['#c9b893', '#e3d7bb', '#f4ecd9', '#fffdf5'] as const
const wings: Skin = {
  line: '#ffe9a8',
  bald: true,
  paint(p) {
    // Перья чешуёй: ряд через ряд сдвинут.
    const plume = framed(14, 8, GOLD[3], GOLD[2], GOLD[0], (x, y) => {
      const u = (x + ((y >> 1) % 2) * 2) % 4
      return y % 2 === 1 && u === 0 ? IVORY[0] : pick(IVORY, 0.85 - (u === 3 ? 0.3 : 0) - (y % 2) * 0.22)
    })
    coat(p, {
      side: plume,
      top: (x, y) => (ring(x, y) > 6 ? GOLD[2] : ring(x, y) === 3.5 ? ['#ffd45e', 0.9] : pick(IVORY, 0.6 + speck(x, y) * 0.4)),
      bowl: (d) => (d > 6 ? GOLD[1] : d > 5 ? GOLD[2] : d > 3 ? ['#ffe9a8', 1] : ['#ffffff', 1]),
      floor: IVORY[0],
    })
    goldTile(p, 48, 0, 4, 4)
    p.rows(52, 0, ['0112', '1ww1', '1ww1', '2110'], { 0: GOLD[1], 1: GOLD[2], 2: GOLD[0], w: ['#ffffff', 1] })
    p.fill(42, 44, 12, 4, (x, y) => (y === 3 ? IVORY[0] : x > 9 ? IVORY[1] : y === 0 ? '#ffffff' : IVORY[2]))
  },
  parts: [
    ...caps([48, 0], 0.4),
    box(UP, [-2, 7.4, -7.9], [2, 11.4, -7], [52, 0], { line: 0.35 }),
    // Сложенные крылья висят на кости замка: сцена прячет их и рисует живые.
    ...both((s) => [0, 1, 2, 3].map((j) => box(LOCK, [s * 6.4, 10.4 - j * 1.7, 1 + j * 0.5], [s * (15.4 - j * 1.9), 12.6 - j * 1.7, 2.2 + j * 0.5], [42, 44], { turn: [0, 0, s * (46 - j * 21)], pivot: [s * 6.4, 11 - j * 1.7, 1], line: 0.3 }))),
  ],
}

/* ── Питомцы: ящик-переноска с ушами и ошейником. ── */
const HONEY = ['#b46a1c', '#d98a2b', '#f0a63c', '#ffc765'] as const
const pets: Skin = {
  line: '#fff0c9',
  bald: true,
  paint(p) {
    const wood = planks(HONEY, '#8a4c12')
    const PAW = ['..aa.aa..', '.aaa.aaa.', '.aaa.aaa.', 'a.......a', 'aa.aaa.aa', 'aa.aaa.aa', '..aaaaa..', '..aa.aa..']
    coat(p, {
      side: wood,
      lid: (x, y, s) => (s === 4 && PAW[y]?.[x - 2] === 'a' ? '#6b3608' : wood(x, y, s)),
      top: (x, y) => (ring(x, y) > 6 ? '#8a4c12' : wood(x, y, 7)),
      bowl: (d) => (d > 6 ? '#8a4c12' : d > 4 ? HONEY[2] : WARM),
      floor: '#8a4c12',
    })
    p.fill(48, 0, 5, 3, (x, y) => (x > 0 && x < 4 && y > 0 ? '#ff9ab0' : HONEY[1]))
    p.fill(53, 0, 3, 3, (x) => (x === 1 ? '#ff9ab0' : HONEY[1]))
    p.fill(0, 44, 16, 16, (x, y) => (y === 0 ? '#ff7a6a' : y % 2 ? '#d5332f' : (x + 1) % 3 ? '#b8231f' : GOLD[2]))
    p.rows(56, 0, ['0110', '1331', '1kk1', '0k10'], { 0: GOLD[1], 1: GOLD[2], 3: GOLD[3], k: '#6b3608' })
  },
  parts: [
    // Ошейник по верху корпуса и бубенец.
    box(BASE, [-7.5, 5.6, -7.5], [7.5, 7.6, 7.5], [0, 44]),
    box(BASE, [-2, 3, -9], [2, 7, -7.2], [56, 0], { line: 0.35 }),
    ...both((s) => [
      box(UP, [s * 2.4, 16, -6.6], [s * 7, 18.6, -4.8], [48, 0], { line: 0.35 }),
      box(UP, [s * 4, 18.6, -6.6], [s * 6.8, 21, -4.8], [53, 0], { line: 0.35 }),
    ]),
  ],
}

/* ── Эмоции: колонка с танцполом на крышке. ── */
const NIGHT = ['#1a0c22', '#28132f', '#351a40', '#452353'] as const
const NEON: Px[] = [['#ff5fa8', 1], ['#5ee0ff', 1], ['#ffd84a', 1], ['#a56bff', 1]]
const emotes: Skin = {
  line: '#ff8cc3',
  bald: true,
  paint(p) {
    const BARS = [2, 4, 6, 3, 5, 7, 4, 6, 3, 5, 7, 4, 2, 3]
    coat(p, {
      side: framed(14, 8, '#6a3a7c', NIGHT[3], '#0d0612', (x, y, ) => pick(NIGHT, speck(x, y) * 0.7)),
      lid: framed(14, 8, '#6a3a7c', NIGHT[3], '#0d0612', (x, y) => (x % 2 && 7 - y < BARS[x]! ? (y < 2 ? NEON[2]! : y < 4 ? NEON[0]! : NEON[3]!) : NIGHT[0])),
      top: (x, y) => (x % 5 === 4 || y % 5 === 4 ? '#0d0612' : NEON[((Math.floor(x / 5) + Math.floor(y / 5) * 2) * 3) % 4]!),
      bowl: (d) => (d > 6 ? NIGHT[3] : d > 4.6 ? NEON[0]! : d > 3 ? NEON[3]! : ['#ffe3f1', 1]),
      floor: NIGHT[0],
    })
    p.rows(48, 0, ['.pppp.', 'pkkkkp', 'pkwwkp', 'pkwwkp', 'pkkkkp', '.pppp.'], { '.': NIGHT[2], p: NEON[0]!, k: '#0d0612', w: ['#ffc3de', 1] })
    p.fill(54, 0, 4, 4, (x, y) => (x + y === 0 ? '#ffd3e7' : (x + y) % 3 ? '#e2478c' : '#a82a62'))
    // Нота на крышке.
    p.fill(58, 0, 4, 8, (_, y) => (y < 2 ? ['#ffc3de', 1] : NEON[0]!))
  },
  parts: [
    ...caps([54, 0]),
    ...both((s) => [box(BASE, [s * 0.5, 1, -8], [s * 6.5, 7, -7], [48, 0])]),
    box(UP, [1.6, 16, -1], [2.8, 23, 0.4], [58, 0], { line: 0.35 }),
    box(UP, [-1.6, 16, -1], [1.6, 18.4, 0.4], [58, 0], { line: 0.35 }),
    box(UP, [2.8, 20.6, -1], [5.4, 23, 0.4], [58, 0], { line: 0.35 }),
  ],
}

/* ── Стартовый: дубовый верстак с булыжными углами. ── */
const OAK = ['#9a7140', '#b2864c', '#c49a5c', '#d6b074'] as const
const starter: Skin = {
  line: '#fff0d0',
  bald: true,
  paint(p) {
    const wood = planks(OAK, '#6b4a24')
    coat(p, {
      side: (x, y, s) => (x < 2 || x > 11 ? (x === 0 || x === 13 ? '#4a3318' : pick(['#6b4a24', '#7d5a30'], speck(x, y, s))) : wood(x, y, s)),
      top: (x, y) => (ring(x, y) > 6 ? '#4a3318' : (x - 1) % 4 === 0 || (y - 1) % 4 === 0 ? '#6b4a24' : pick(OAK, 0.5 + speck(x, y) * 0.5)),
      bowl: (d) => (d > 6 ? '#4a3318' : d > 5 ? OAK[0] : WARM),
      floor: '#4a3318',
    })
    fill(p, 48, 0, 4, 4, ['#565b61', '#6f757c', '#8b9198', '#a9afb5'])
    p.rows(52, 0, ['0112', '1221', '1kk2', '1kk2', '2333'], { 0: '#f4f6f8', 1: '#d0d5da', 2: '#a5acb3', 3: '#6f757c', k: '#2a2e33' })
    fill(p, 56, 0, 3, 8, ['#3f8f2e', '#58b03f', '#7fd45c'])
    fill(p, 59, 0, 2, 8, ['#6b4a24', '#7d5a30'])
  },
  parts: [
    ...caps([48, 0]),
    box(LOCK, [-2, 5.6, -8.2], [2, 10.6, -7], [52, 0], { line: 0.35 }),
    // Саженец на крышке: первый день.
    box(UP, [2.6, 16, 0], [3.8, 19, 1.2], [59, 0]),
    box(UP, [1.6, 18.6, -1], [4.8, 21.4, 2.2], [56, 0], { line: 0.35 }),
  ],
}

/* ── Плащи: бархат складками, горностай, золотая застёжка. ── */
const VELVET = ['#5e0a1c', '#8c1530', '#b81f41', '#e23a58'] as const
const capes: Skin = {
  line: '#ffe08a',
  bald: true,
  paint(p) {
    const fold = (x: number, y: number, s: number): Px => (y === 7 ? GOLD[1] : pick(VELVET, [0.2, 0.55, 0.95, 0.7, 0.35][(x + s) % 5]! + (y === 0 ? 0.1 : 0)))
    coat(p, {
      side: fold,
      top: (x, y) => (ring(x, y) > 6 ? GOLD[2] : Math.abs(x - 6.5) + Math.abs(y - 6.5) === 5 ? GOLD[2] : pick(VELVET, 0.4 + speck(x, y) * 0.5)),
      bowl: (d) => (d > 6 ? GOLD[1] : d > 5 ? GOLD[2] : d > 3 ? ['#ff8a9c', 1] : ['#ffe3d6', 1]),
      floor: VELVET[0],
    })
    p.fill(0, 44, 16, 16, (x, y) => ((x * 2 + (y >> 1) * 3) % 7 === 0 && y % 2 === 0 ? '#1d1a20' : y % 4 === 3 ? '#d5cbbd' : '#fff9ee'))
    goldTile(p, 48, 0, 5, 5)
    p.fill(53, 0, 3, 3, (x, y) => (x + y < 2 ? ['#ff8a9c', 1] : ['#e23a58', 0.9]))
    p.fill(56, 0, 2, 4, (_, y) => (y === 0 ? GOLD[3] : y < 2 ? GOLD[2] : GOLD[1]))
  },
  parts: [
    // Горностаевая опушка по краю крышки.
    box(UP, [-7.7, 8, -7.7], [7.7, 10, 7.7], [0, 44], { line: 0.3 }),
    box(LOCK, [-2.4, 6.4, -9], [2.4, 11.2, -7.6], [48, 0], { turn: [0, 0, 45], pivot: [0, 8.8, -8], line: 0.35 }),
    box(LOCK, [-1.3, 7.5, -9.7], [1.3, 10.1, -8.6], [53, 0]),
    // Кисти по углам.
    ...corners((x, z) => [box(UP, [x * 7, 3.6, z * 7], [x * 8.4, 8, z * 8.4], [56, 0], { line: 0.25 })]),
    ...caps([48, 0], 0.4).filter((q) => q.on === UP),
  ],
}

/* ── Шапки: цилиндр фокусника на крышке. ── */
const FELT = ['#14171d', '#1e232b', '#2a313b', '#3a4350'] as const
const GREEN = ['#17803f', '#26b45c', '#4ade80', '#a8f5c4'] as const
const hats: Skin = {
  line: '#8ff0b4',
  bald: true,
  paint(p) {
    const STARS = new Set(['3,2', '10,4', '7,1', '5,5', '12,1'])
    coat(p, {
      side: (x, y, s) => (y > 5 ? GREEN[y === 6 ? 2 : 1] : STARS.has(x + ',' + y) ? ['#fff3c2', 1] : pick(FELT, 0.75 - y * 0.08 + speck(x, y, s) * 0.2)),
      lid: (x, y, s) => (y === 0 ? FELT[3] : y === 7 ? GREEN[1] : STARS.has(13 - x + ',' + y) ? ['#fff3c2', 1] : pick(FELT, 0.75 - y * 0.08 + speck(x, y, s) * 0.2)),
      top: (x, y) => (ring(x, y) > 6 ? GREEN[1] : pick(FELT, 0.3 + speck(x, y) * 0.5)),
      bowl: (d) => (d > 6 ? GREEN[0] : d > 5 ? GREEN[1] : d > 3 ? ['#4ade80', 1] : ['#e6ffef', 1]),
      floor: FELT[0],
    })
    p.fill(0, 44, 13, 13, (x, y) => (x === 0 || y === 0 ? FELT[3] : pick(FELT, 0.2 + speck(x, y) * 0.5)))
    p.fill(48, 0, 8, 8, (x, y) => (y > 4 && y < 7 ? GREEN[x === 0 ? 3 : 2] : y === 0 || x === 0 ? FELT[3] : pick(FELT, 0.3 + speck(x, y) * 0.4)))
    p.rows(56, 0, ['wwww', 'wrrw', 'rrrr', 'wrrw', 'wwww', 'wwww'], { w: '#fff9ee', r: '#e23a58' })
    p.fill(60, 0, 2, 6, (_, y) => (y ? FELT[0] : '#ffffff'))
  },
  parts: [
    box(UP, [-6, 16, -6], [6, 17.2, 6], [0, 44], { line: 0.35 }),
    box(UP, [-3.8, 17.2, -3.8], [3.8, 24.6, 3.8], [48, 0], { line: 0.35 }),
    // Карта вместо замка.
    box(LOCK, [-2, 5, -7.9], [2, 11, -7], [56, 0], { turn: [0, 0, 10], pivot: [0, 8, -7.5], line: 0.35 }),
    box(LOCK, [-2, 5, -7.5], [2, 11, -7], [56, 0], { turn: [0, 0, -14], pivot: [0, 6, -7.5], line: 0.35 }),
  ],
}

/* ── Эффекты убийства: оружейная сталь, порез светится, скрещённые мечи. ── */
const STEEL = ['#1b1627', '#262036', '#342c49', '#463c60'] as const
const CUT: Px[] = [['#6a1fc0', 0.8], ['#b14dff', 1], ['#ecd0ff', 1]]
const effects: Skin = {
  line: '#c98bff',
  bald: true,
  paint(p) {
    const wall = framed(14, 8, '#5c5078', STEEL[3], '#0c0914', (x, y) => pick(STEEL, 0.7 - y * 0.07 + speck(x, y) * 0.25))
    const slash = (from: number) => (x: number, y: number): Px => {
      const d = x + y - from
      return d === 0 ? CUT[2]! : d === 1 || d === -1 ? CUT[1]! : wall(x, y)
    }
    coat(p, {
      side: slash(16),
      lid: slash(9),
      top: (x, y) => (ring(x, y) > 6 ? '#5c5078' : Math.abs(x - y) < 1 || x + y === 13 ? CUT[1]! : pick(STEEL, 0.3 + speck(x, y) * 0.5)),
      bowl: (d) => (d > 6 ? STEEL[3] : d > 5 ? CUT[0]! : d > 3 ? CUT[1]! : CUT[2]!),
      floor: STEEL[0],
    })
    p.rows(48, 0, ['0112', '1223', '1233', '2334'], { 0: '#d9dde6', 1: '#a9afbf', 2: '#7a8094', 3: '#50556a', 4: '#30344a' })
    // Клинок: светлая кромка; гарда — золото, рукоять — дерево.
    p.fill(52, 0, 2, 12, (x, y) => (x || y < 1 ? '#f4f8ff' : '#9fb2cf'))
    goldTile(p, 54, 0, 5, 2)
    p.fill(54, 2, 2, 4, (_, y) => (y % 2 ? '#6b4a24' : '#4a3318'))
    p.rows(48, 12, ['wwwww', 'wkwkw', 'wwwww', '.wkw.', '.www.'], { w: '#f1ecdf', k: '#1b1627', '.': '#8d8474' })
  },
  parts: [
    ...caps([48, 0]),
    ...both((s) => [
      box(LOCK, [-0.9, 5, -8.3 - (s + 1) * 0.25], [0.9, 16, -7.6 - (s + 1) * 0.25], [52, 0], { turn: [0, 0, s * 44], pivot: [0, 9, -8], line: 0.3 }),
      box(LOCK, [-2.4, 3.6, -8.5 - (s + 1) * 0.25], [2.4, 5, -7.5 - (s + 1) * 0.25], [54, 0], { turn: [0, 0, s * 44], pivot: [0, 9, -8], line: 0.3 }),
      box(LOCK, [-0.7, 0.6, -8.4 - (s + 1) * 0.25], [0.7, 3.6, -7.6 - (s + 1) * 0.25], [54, 2], { turn: [0, 0, s * 44], pivot: [0, 9, -8], line: 0.3 }),
    ]),
    box(LOCK, [-2.5, 6.6, -10], [2.5, 11.6, -8.6], [48, 12], { line: 0.35 }),
  ],
}

/* ── Осколочный: сундук из бирюзового кристалла. ── */
const ICE: Px[] = ['#0b3c4a', '#12606b', ['#1f9a9a', 0.25], ['#4fd6c4', 0.45], ['#b8fff0', 0.8]]
const shards: Skin = {
  line: '#d2fff6',
  bald: true,
  paint(p) {
    // Грани кристалла: широкие косые плоскости, у каждой свой свет.
    const facet = (x: number, y: number, s: number): Px => {
      const a = Math.floor((x + y * 1.5 + s * 4) / 5)
      const b = Math.floor((x * 0.7 - y + s * 3 + 20) / 6)
      const edge = Math.floor((x + 1 + y * 1.5 + s * 4) / 5) !== a
      return edge ? ICE[4]! : ICE[Math.min(3, Math.floor(speck(a, b, s) * 4))]!
    }
    coat(p, {
      side: facet,
      top: (x, y) => facet(x, y >> 1, 9),
      bowl: (d) => (d > 6 ? ICE[2]! : d > 4 ? ICE[3]! : ['#f0fffb', 1]),
      floor: ICE[0]!,
    })
    p.fill(42, 44, 4, 14, (x, y) => ICE[y < 2 ? 4 : x === 0 ? 4 : x === 1 ? 3 : y > 10 ? 1 : 2]!)
    p.fill(48, 0, 4, 4, (x, y) => (x + y < 2 ? ['#ffffff', 1] : x + y < 5 ? ICE[4]! : ICE[3]!))
  },
  parts: [
    ...([[-4.6, 2.6, 2.6, 6, 0, 22], [0.4, 4.4, 3.2, 9, 0, -4], [4.8, 1.4, 2.6, 6.4, 0, -26], [-1.8, -4.4, 2.4, 4.6, 24, 12], [3.6, -4.2, 2.2, 4, 20, -20]] as const).map(([x, z, w, h, rx, rz]) => box(UP, [x - w / 2, 14.8, z - w / 2], [x + w / 2, 15 + h, z + w / 2], [42, 44], { turn: [rx, 0, rz], pivot: [x, 15, z], line: 0.3 })),
    ...([[-6.6, -6.4, 2.6, 7, -16, 20], [6.8, -6, 2.4, 5.4, -12, -24], [-7, 5, 2.4, 5, 10, 26]] as const).map(([x, z, w, h, rx, rz]) => box(BASE, [x - w / 2, -0.4, z - w / 2], [x + w / 2, h, z + w / 2], [42, 44], { turn: [rx, 0, rz], pivot: [x, 0, z], line: 0.3 })),
    box(LOCK, [-1.9, 6.4, -8.6], [1.9, 10.2, -6.8], [48, 0], { turn: [0, 0, 45], pivot: [0, 8.3, -7.6], line: 0.35 }),
  ],
}

/* ── Новогодний: вязаный красный, шапка снега, сосульки и гирлянда. ── */
const KNIT = ['#8e141f', '#ab1c28', '#c92e36', '#e2494c'] as const
const SNOW = ['#c9ddf2', '#e3eefa', '#f6fbff', '#ffffff'] as const
const BULB: Px[] = [['#ffd84a', 1], ['#5ee0ff', 1], ['#7df06a', 1], ['#ff8cc3', 1]]
const newyear: Skin = {
  line: '#ffffff',
  bald: true,
  paint(p) {
    const FLAKE = ['...w...', '.w.w.w.', '..www..', 'wwwwwww', '..www..', '.w.w.w.', '...w...']
    const knit = (x: number, y: number, s: number): Px => pick(KNIT, ((x + (y % 2)) % 2 ? 0.45 : 0.7) + speck(x, y, s) * 0.2)
    coat(p, {
      side: (x, y, s) => (y < 7 && FLAKE[y]?.[x - 3] === 'w' && x > 2 && x < 10 ? SNOW[3] : x === 0 || x === 13 ? KNIT[0] : knit(x, y, s)),
      lid: (x, y, s) => (y === 5 ? SNOW[2] : (y === 3 && x % 4 === 1) || (y === 4 && x % 4 !== 3) ? SNOW[2] : knit(x, y, s)),
      top: () => SNOW[2],
      bowl: (d) => (d > 6 ? KNIT[0] : d > 5 ? GOLD[2] : WARM),
      floor: KNIT[0],
    })
    fill(p, 0, 44, 16, 16, SNOW, (x, y) => 0.45 + speck(x >> 1, y >> 1, 3) * 0.5)
    p.fill(48, 0, 2, 4, (x, y) => (y > 2 ? '#8cc8ff' : x ? '#d6ecff' : '#ffffff'))
    BULB.forEach((c, i) => p.fill(50 + i * 2, 0, 2, 2, () => c))
    goldTile(p, 48, 4, 5, 4)
  },
  parts: [
    box(UP, [-7.6, 15.4, -7.6], [7.6, 17.2, 7.6], [0, 44], { line: 0.25 }),
    box(UP, [-6, 17, -4.6], [1.4, 18.8, 3.4], [0, 44]),
    box(UP, [0, 17, -1], [5.6, 18.2, 5], [0, 44]),
    ...[-6.2, -4, -1.2, 2.2, 4.4, 6.4].map((x, i) => box(UP, [x - 0.6, 15.4 - [2.6, 1.6, 3.4, 2, 3, 1.8][i]!, -8], [x + 0.6, 15.6, -7], [48, 0])),
    // Гирлянда кругом: по пять лампочек на стороне и одна на углу. Была только спереди и обрывалась, стоило сундуку повернуться.
    ...[0, 1, 2, 3].flatMap((side) => {
      const at = (u: number, y: number, c: number, w = 0.8): Part => {
        const [a, b] = [[u - w, y, -8.2], [u + w, y + 1.6, -7]] as const
        const turn = ([x, yy, z]: readonly [number, number, number]): [number, number, number] => (side === 0 ? [x, yy, z] : side === 1 ? [-z, yy, x] : side === 2 ? [-x, yy, -z] : [z, yy, -x])
        return box(BASE, turn(a), turn(b), [50 + (c % 4) * 2, 0])
      }
      return [...[-5.6, -2.8, 0, 2.8, 5.6].map((u, i) => at(u, 6.4 - (i % 2) * 0.9, i + side)), at(7.6, 5.5, side + 1, 0.6)]
    }),
    // Бубенец.
    box(LOCK, [-1.7, 9, -8.8], [1.7, 12, -7.2], [48, 4], { line: 0.3 }),
    box(LOCK, [-2.4, 8, -9.2], [2.4, 9.2, -7], [48, 4], { line: 0.3 }),
  ],
}

/* ── Уют: подарок в горошек с бантом. ── */
const WRAP = ['#3f8a2c', '#57ab3c', '#6fc64c', '#93e06d'] as const
const RIBBON = ['#a81f2e', '#d5333f', '#f2595a', '#ff9a8c'] as const
const cozy: Skin = {
  line: '#f2ffe0',
  bald: true,
  paint(p) {
    const dots = (x: number, y: number, s: number): Px => ((x % 6 === 1 && y % 4 === 1) || (x % 6 === 4 && y % 4 === 3) ? '#fff9e0' : pick(WRAP, 0.45 + speck(x, y, s) * 0.25))
    coat(p, {
      side: (x, y, s) => (y === 7 ? WRAP[0] : dots(x, y, s)),
      lid: (x, y, s) => (y === 0 ? WRAP[3] : y > 5 ? WRAP[0] : dots(x, y, s + 1)),
      top: (x, y) => (ring(x, y) > 6 ? WRAP[3] : dots(x, y, 2)),
      bowl: (d) => (d > 6 ? WRAP[0] : d > 5 ? WRAP[2] : WARM),
      floor: WRAP[0],
    })
    p.fill(0, 44, 16, 16, (x) => (x === 0 ? RIBBON[3] : x === 2 ? RIBBON[0] : RIBBON[1]))
    p.fill(48, 0, 6, 5, (x, y) => (y === 0 ? RIBBON[3] : y === 4 ? RIBBON[0] : x > 1 && x < 4 && y === 2 ? RIBBON[0] : RIBBON[2]))
    p.fill(54, 0, 4, 5, (x, y) => RIBBON[y === 0 ? 3 : x > 1 ? 0 : 1]!)
  },
  parts: [
    ...strap(-1.5, 1.5, [0, 44]),
    ...belt(-1.5, 1.5, [0, 44]),
    ...both((s) => [
      box(UP, [s * 1, 16.6, -1.8], [s * 6.6, 21, 1.8], [48, 0], { turn: [0, 0, s * 18], pivot: [s * 1, 17, 0], line: 0.35 }),
      box(UP, [s * 0.8, 15.8, -4.6], [s * 3.4, 16.8, -1], [54, 0], { turn: [0, -s * 30, 0], pivot: [0, 16, -1] }),
    ]),
    box(UP, [-1.5, 16.2, -1.5], [1.5, 19.4, 1.5], [54, 0], { line: 0.35 }),
  ],
}

/* ── Баннеры: дерево, гербовые поля и два стяга. ── */
const AZURE = ['#173a86', '#2456bd', '#3b78ea', '#86b2ff'] as const
const banners: Skin = {
  line: '#ffe08a',
  bald: true,
  paint(p) {
    const wood = planks(['#5a3b1e', '#6d4a27', '#825b32'], '#3a2511')
    coat(p, {
      side: (x, y, s) => (x === 0 || x === 13 ? '#3a2511' : x > 1 && x < 12 && y > 0 && y < 7 ? ((x - 2) % 10 < 5 === y < 4 ? pick(AZURE, 0.45 + speck(x, y, s) * 0.2) : '#f4f0e4') : wood(x, y, s)),
      // Флажки гирляндой по крышке.
      lid: (x, y, s) => (y === 1 ? GOLD[2] : y > 1 && y < 6 && Math.abs((x % 4) - 1.5) < (6 - y) / 2 ? ((x >> 2) % 2 ? '#f4f0e4' : AZURE[2]) : wood(x, y, s)),
      top: (x, y) => (ring(x, y) > 6 ? '#3a2511' : x === 6 || x === 7 || y === 6 || y === 7 ? GOLD[2] : wood(x, y, 5)),
      bowl: (d) => (d > 6 ? '#3a2511' : d > 5 ? AZURE[1] : d > 3 ? ['#86b2ff', 1] : ['#ffffff', 1]),
      floor: '#3a2511',
    })
    goldTile(p, 48, 0, 4, 4)
    p.fill(52, 0, 2, 12, (x) => (x ? '#6d4a27' : '#a37845'))
    p.fill(54, 0, 6, 8, (x, y) => (y === 0 ? GOLD[2] : y === 7 && x % 2 ? AZURE[0] : x === 2 || x === 3 || y === 3 ? '#f4f0e4' : AZURE[2]))
    p.rows(48, 12, ['gggggg', 'gabbag', 'gaggag', 'gabbag', 'ggaagg', 'kggggk'], { g: GOLD[2], a: AZURE[2], b: '#ffffff', k: GOLD[0] })
  },
  parts: [
    ...caps([48, 0]),
    box(LOCK, [-3, 5.2, -8.4], [3, 11.2, -7], [48, 12], { line: 0.35 }),
    ...both((s) => [
      box(UP, [s * 5.4, 16, 4.8], [s * 6.6, 25, 6], [52, 0], { line: 0.25 }),
      box(UP, [s * 5.4, 18, 5.2], [s * 0.4, 24.6, 5.8], [54, 0], { line: 0.25 }),
    ]),
  ],
}

export const SECOND = { future, wings, pets, emotes, starter, capes, hats, effects, shards, newyear, cozy, banners }
