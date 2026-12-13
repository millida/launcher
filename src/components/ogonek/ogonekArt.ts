import art from './ogonek.json'

/**
 * Огонёк — живой огонёк в плаще цвета Millida (владелец 06.12.2026, заменил Милли).
 * Кадры рисует окно 06: `штаб/…/06-визуалы/компаньон/огонёк/`, сюда их кладёт `to-launcher.py`
 * из той же папки. Свободный Огонёк — везде; в кубе-коробке — только «выглядывает»,
 * «загрузка» и «работает». Общая палитра буквами, кадры строками, все кадры одного размера,
 * масштаб только целый.
 */
type Art = { base: number; pal: Record<string, string>; states: Record<string, { w: number; h: number; f: string[][] }> }
const ART = art as Art

/** Высота свободного Огонька в клетках: по ней считается клетка для всех поз. */
export const OGONEK_H = ART.base

export type OgonekState =
  | 'stand'
  | 'walk'
  | 'wave'
  | 'jump'
  | 'sit'
  | 'sleep'
  | 'joy'
  | 'sad'
  | 'surprise'
  | 'love'
  | 'peek'
  | 'load'
  | 'work'
  | 'cool'
  | 'skate'
  | 'ollie'
  | 'kickflip'
  | 'whirl'
  | 'grind'
  | 'run'
  | 'dance'
  | 'edgePeek'
  | 'edgePull'
  | 'edgeHang'
  | 'edgeJoy'
  | 'edgeHide'

/** Сколько держится кадр. */
export const FRAME_MS: Record<OgonekState, number> = {
  stand: 180,
  walk: 160,
  wave: 300,
  jump: 200,
  sit: 420,
  sleep: 900,
  joy: 260,
  sad: 600,
  surprise: 600,
  love: 600,
  peek: 420,
  load: 200,
  work: 260,
  cool: 500,
  skate: 150,
  ollie: 115,
  kickflip: 115,
  whirl: 115,
  grind: 115,
  run: 110,
  dance: 220,
  // «Висит на краю» (награда): низ кадра — кромка карточки.
  // Тайминги — по показу, одобренному владельцем 06.12 (показ-край.html).
  edgePeek: 260,
  edgePull: 220,
  edgeHang: 300,
  edgeJoy: 200,
  edgeHide: 200,
}

export interface Frame {
  w: number
  h: number
  paths: { fill: string; d: string }[]
}

const cache = new Map<OgonekState, Frame[]>()

function compile(rows: string[], w: number, h: number): Frame {
  const by = new Map<string, string[]>()
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const fill = ART.pal[row[x]!]
      if (!fill) {
        x++
        continue
      }
      let e = x
      while (e < row.length && row[e] === row[x]) e++
      const list = by.get(fill) ?? []
      list.push(`M${x} ${y}h${e - x}v1h${x - e}z`)
      by.set(fill, list)
      x = e
    }
  })
  return { w, h, paths: [...by].map(([fill, d]) => ({ fill, d: d.join('') })) }
}

export function ogonekFrames(state: OgonekState): Frame[] {
  let f = cache.get(state)
  if (!f) {
    // «Прячется» — те же кадры, что «выглядывает», задом наперёд.
    const st = ART.states[state === 'edgeHide' ? 'edgePeek' : state] ?? ART.states.stand!
    f = st.f.map((rows) => compile(rows, st.w, st.h))
    if (state === 'edgeHide') f.reverse()
    cache.set(state, f)
  }
  return f
}

/** Целая клетка под коробку `size` (по высоте свободного Огонька); 0 — коробка меньше, рисовать нечем. */
export function ogonekCell(size: number): number {
  return Math.floor(size / OGONEK_H)
}

/** Позы и эмоции Милли → позы Огонька: старые вызовы `<Milli mode>` и `milliEmote()` работают как были. */
const FROM_MILLI: Record<string, OgonekState> = {
  idle: 'stand',
  talk: 'stand',
  think: 'stand',
  happy: 'joy',
  wave: 'wave',
  dance: 'dance',
  hop: 'jump',
  spin: 'jump',
  sleep: 'sleep',
  joy: 'joy',
  starry: 'jump',
  laugh: 'joy',
  proud: 'jump',
  surprise: 'surprise',
  shock: 'surprise',
  ponder: 'stand',
  idea: 'surprise',
  shy: 'love',
  sad: 'sad',
  worry: 'surprise',
  grumpy: 'sad',
  yawn: 'sleep',
  love: 'love',
  fix: 'work',
  search: 'peek',
  save: 'work',
  rewind: 'load',
  paint: 'work',
  disco: 'joy',
  five: 'wave',
  purr: 'love',
  dizzy: 'surprise',
  drag: 'surprise',
  wobble: 'joy',
  flip: 'jump',
  hi: 'wave',
  look: 'peek',
  stretch: 'jump',
  tap: 'joy',
  poke1: 'joy',
  poke2: 'love',
  poke3: 'surprise',
  wake: 'stand',
  wow: 'surprise',
}

export function ogonekFromMilli(mode: string | null | undefined): OgonekState {
  return (mode && FROM_MILLI[mode]) || 'stand'
}
