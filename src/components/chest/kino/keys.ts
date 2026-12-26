/** Кривая по ключам: [время, значение, как подъезжаем]. */
export type Ease = (k: number) => number
export const E = {
  lin: (k: number) => k,
  in2: (k: number) => k * k,
  in3: (k: number) => k * k * k,
  in5: (k: number) => k ** 5,
  out2: (k: number) => 1 - (1 - k) ** 2,
  out3: (k: number) => 1 - (1 - k) ** 3,
  out5: (k: number) => 1 - (1 - k) ** 5,
  io: (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
  sine: (k: number) => 0.5 - Math.cos(k * Math.PI) / 2,
  back: (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
}
export type Key = [number, number, Ease?]
export function at(t: number, keys: readonly Key[]): number {
  if (t <= keys[0]![0]) return keys[0]![1]
  for (let i = 1; i < keys.length; i++) {
    const [b, v, e] = keys[i]!
    if (t < b) {
      const [a, w] = keys[i - 1]!
      return w + (v - w) * (e ?? E.sine)((t - a) / (b - a))
    }
  }
  return keys[keys.length - 1]![1]
}
export const sat = (k: number) => Math.min(1, Math.max(0, k))
/** 0 → 1 между a и b. */
export const ramp = (t: number, a: number, b: number, e: Ease = E.sine) => e(sat((t - a) / (b - a)))
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
