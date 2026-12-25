/** Предметы хотбара 16×16: бирка (позвать друга), огниво (зажечь портал) и голова без скина. Нарисованы здесь, точка — одна буква. */
const TAG = [
  '............ss..',
  '...........s..s.',
  '..........s...s.',
  '.......oooo..s..',
  '......obhhbos...',
  '.....obhkkhbo...',
  '....obbhkkhbo...',
  '...obbbbhhbbo...',
  '..obbdbbbbbo....',
  '.obbdbdbbbo.....',
  'obbdbdbbbo......',
  'olbbdbbbo.......',
  '.olbbbbo........',
  '..olbbo.........',
  '...olo..........',
  '....o...........',
]
const FLINT = [
  '............y...',
  '..mmmmm...y.w.y.',
  '.mwwllgm...yow..',
  'mwl..ggm..y.o.y.',
  'mwl...gm........',
  'mll...gm...kk...',
  'mlg.......kkfk..',
  'mlg......kfffk..',
  'mlg.....kfeffk..',
  'mlg....kfeefk...',
  'mllg...kfeffk...',
  '.mllgggkffffk...',
  '..mmmm..kfffk...',
  '.........kfk....',
  '..........k.....',
  '................',
]
/** Ещё никто: голова с прорезями глаз и рта — в пустой ячейке остаётся её силуэт. */
const HEAD = [
  '................',
  '.oooooooooooooo.',
  '.oooooooooooooo.',
  '.oooooooooooooo.',
  '.oooooooooooooo.',
  '.oooooooooooooo.',
  '.oooooooooooooo.',
  '.oo....oo....oo.',
  '.oo....oo....oo.',
  '.oooooooooooooo.',
  '.oooooo..oooooo.',
  '.oooooooooooooo.',
  '.oooo......oooo.',
  '.oooooooooooooo.',
  '.oooooooooooooo.',
  '................',
]
const INK: Record<string, string> = {
  s: '#d9dfe4', o: '#5a3c1b', b: '#e3c48a', l: '#c79f5d', d: '#9a7237', h: '#f4dfb2', k: '#1c1d22',
  m: '#4d545c', w: '#f3f6f8', g: '#8e989f', f: '#4a4d57', e: '#6d7280', y: '#ffb02e',
}
const LIGHT: Record<string, string> = { l: '#c9d0d5' }

function Art({ rows, ink }: { rows: string[]; ink: Record<string, string> }) {
  const cells: { x: number; y: number; w: number; c: string }[] = []
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const ch = row[x]!
      let w = 1
      while (row[x + w] === ch) w++
      if (ch !== '.') cells.push({ x, y, w, c: ink[ch]! })
      x += w
    }
  })
  return (
    <svg viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      {cells.map((c, i) => (
        <rect key={i} x={c.x} y={c.y} width={c.w} height={1} fill={c.c} />
      ))}
    </svg>
  )
}

export const TagArt = () => <Art rows={TAG} ink={INK} />
export const FlintArt = () => <Art rows={FLINT} ink={{ ...INK, ...LIGHT }} />
export const HeadArt = () => <Art rows={HEAD} ink={INK} />
