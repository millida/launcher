const GEAR_ROWS = [
  '....####....',
  '.##.####.##.',
  '.##########.',
  '..########..',
  '#####..#####',
  '####....####',
  '####....####',
  '#####..#####',
  '..########..',
  '.##########.',
  '.##.####.##.',
  '....####....',
]

const GEAR_PATH = GEAR_ROWS.flatMap((row, y) => {
  const runs: string[] = []
  let x = 0
  while (x < row.length) {
    if (row[x] !== '#') {
      x++
      continue
    }
    let end = x
    while (end < row.length && row[end] === '#') end++
    runs.push(`M${x} ${y}h${end - x}v1h${x - end}z`)
    x = end
  }
  return runs
}).join('')

export function GearPx({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden="true">
      <path fill="currentColor" d={GEAR_PATH} />
    </svg>
  )
}
