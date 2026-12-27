// MOTD сервера в цветах самого сервера: коды §0–§f, §x§R§R§G§G§B§B (hex) и §l (жирный), остальное отбрасывается.
// Нужен экрану «Серверы»: на карточке без баннера — девиз сервера его же цветами (владелец 17.12.2026).

export type MotdRun = { text: string; color?: string; bold?: boolean }

const LEGACY: Record<string, string> = {
  '0': '#000000', '1': '#0000aa', '2': '#00aa00', '3': '#00aaaa', '4': '#aa0000', '5': '#aa00aa', '6': '#ffaa00', '7': '#aaaaaa',
  '8': '#555555', '9': '#5555ff', a: '#55ff55', b: '#55ffff', c: '#ff5555', d: '#ff55ff', e: '#ffff55', f: '#ffffff',
}

/** Строки MOTD (не больше `maxLines`) как последовательности кусков с цветом; пустые строки и пробельные хвосты убраны. */
export function motdLines(raw: string | null | undefined, maxLines = 2): MotdRun[][] {
  const src = (raw || '').replace(/\r/g, '')
  const lines: MotdRun[][] = []
  for (const line of src.split('\n')) {
    const runs: MotdRun[] = []
    let color: string | undefined
    let bold = false
    let buf = ''
    const flush = () => {
      if (buf) runs.push({ text: buf, color, bold })
      buf = ''
    }
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch !== '§' || i + 1 >= line.length) {
        buf += ch
        continue
      }
      const code = line[i + 1]!.toLowerCase()
      if (code === 'x' && /^(§[0-9a-f]){6}$/i.test(line.slice(i + 2, i + 14))) {
        flush()
        color = '#' + line.slice(i + 2, i + 14).replace(/§/g, '').toLowerCase()
        bold = false
        i += 13
        continue
      }
      flush()
      if (LEGACY[code]) {
        color = LEGACY[code]
        bold = false
      } else if (code === 'l') bold = true
      else if (code === 'r') {
        color = undefined
        bold = false
      }
      i += 1
    }
    flush()
    const text = runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim()
    if (!text) continue
    while (runs.length && !runs[0]!.text.trim()) runs.shift()
    if (runs[0]) runs[0] = { ...runs[0], text: runs[0].text.replace(/^\s+/, '') }
    const last = runs.length - 1
    if (runs[last]) runs[last] = { ...runs[last]!, text: runs[last]!.text.replace(/\s+$/, '') }
    lines.push(runs.map((r) => ({ ...r, text: r.text.replace(/\s{2,}/g, ' ') })))
    if (lines.length >= maxLines) break
  }
  return lines
}

/** Текст MOTD без кодов — чтобы решить, есть ли что показать. */
export function motdText(raw: string | null | undefined): string {
  return motdLines(raw, 2)
    .map((l) => l.map((r) => r.text).join(''))
    .join(' ')
    .trim()
}
