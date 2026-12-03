/** Лампы темы: цвета и ритм общие для гирлянды шапки. */
type G = CanvasRenderingContext2D

export const LAMP_COLORS = ['#ff5a4a', '#ffb43c', '#fff0c8', '#ff8a3a'] as const

/** Закрашенный пиксельный круг. */
export function disc(g: G, cx: number, cy: number, r: number) {
  const ri = Math.round(r)
  for (let dy = -ri; dy <= ri; dy++) {
    const dx = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)))
    g.fillRect(Math.round(cx) - dx, Math.round(cy) + dy, dx * 2 + 1, 1)
  }
}

/** Ореол ступенями: несколько вложенных кругов одного цвета с убывающей силой, складываются светом. */
export function halo(g: G, x: number, y: number, r: number, color: string, power: number) {
  if (power <= 0.01) return
  const prev = g.globalAlpha
  const steps = [
    [1, 0.035],
    [0.74, 0.05],
    [0.5, 0.08],
    [0.3, 0.14],
    [0.14, 0.3],
  ] as const
  g.fillStyle = color
  for (const [k, a] of steps) {
    g.globalAlpha = a * power
    disc(g, x, y, Math.max(1, r * k))
  }
  g.globalAlpha = prev
}

/** Яркость лампы гирлянды/ёлки: медленное «дыхание» и бегущая волна. Общая для всей темы. */
export function lampPower(index: number, t: number): number {
  const breathe = 0.78 + 0.22 * Math.sin(t / 1400)
  const wave = 0.5 + 0.5 * Math.sin(t / 380 - index * 0.9)
  return breathe * (0.45 + 0.55 * wave * wave)
}

/** Тусклый вид лампы — тот же цвет, смешанный с ночью. */
export function dimColor(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const mix = (c: number, d: number) => Math.round(d + (c - d) * k)
  const r = mix((n >> 16) & 255, 0x1a)
  const gg = mix((n >> 8) & 255, 0x14)
  const b = mix(n & 255, 0x2e)
  return '#' + ((1 << 24) | (r << 16) | (gg << 8) | b).toString(16).slice(1)
}
