/**
 * Две кривые на весь лаунчер.
 * «Пружина» — для крупного: обложка, заголовок, окно. Перелёт 3 %, замкнутая формула, поэтому в любой момент известны
 * и место, и скорость — движение перехватывается с полпути без рывка.
 * «Мягкая» — для остального: рамка, строки, меню.
 */
export interface Curve {
  /** Доля пути (0…1+) в доле времени p; v — начальная скорость, путей за всё время движения. */
  at(p: number, v?: number): number
}

const ZETA = 0.74
const OMEGA = 8.4
const DAMPED = OMEGA * Math.sqrt(1 - ZETA * ZETA)

export const spring: Curve = {
  at(p, v = 0) {
    if (p <= 0) return 0
    if (p >= 1) return 1
    const decay = Math.exp(-ZETA * OMEGA * p)
    // Остаток пути: в начале 1, скорость остатка −v.
    return 1 - decay * (Math.cos(DAMPED * p) + ((ZETA * OMEGA - v) / DAMPED) * Math.sin(DAMPED * p))
  },
}

const X1 = 0.2
const Y1 = 0.8
const X2 = 0.2
const Y2 = 1
const bez = (a: number, b: number, t: number) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t

export const SOFT_CSS = `cubic-bezier(${X1},${Y1},${X2},${Y2})`

export const soft: Curve = {
  at(p) {
    if (p <= 0) return 0
    if (p >= 1) return 1
    let lo = 0
    let hi = 1
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2
      if (bez(X1, X2, mid) < p) lo = mid
      else hi = mid
    }
    return bez(Y1, Y2, (lo + hi) / 2)
  },
}

/** Скорость кривой в точке p — чтобы следующее движение подхватило её. */
export const speedAt = (c: Curve, p: number, v = 0): number => {
  if (p <= 0 || p >= 1) return 0
  const d = 0.004
  return (c.at(Math.min(1, p + d), v) - c.at(Math.max(0, p - d), v)) / (Math.min(1, p + d) - Math.max(0, p - d))
}
