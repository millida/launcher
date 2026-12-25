import { Mesh, Vector3 } from 'three'
import type { CosmeticPiece } from './cosmeticModel'

/**
 * Витрина показывает крылья раскрытыми: в цикле взмаха есть кадры, где они сложены за спиной, — с лица от них остаётся
 * чёрная черта (владелец 23.12.2026). Из цикла берётся отрезок, где оба крыла видны широко, и движение ходит по нему
 * туда-обратно. В игре и в лобби цикл играет целиком.
 */
export interface OpenSpan {
  /** Середина отрезка и полуразмах, секунды клипа. */
  mid: number
  half: number
}

const SAMPLES = 32
/** Крыло раскрыто, пока его ширина не меньше этой доли от самой большой. */
const OPEN_SHARE = 0.72
/** Награда из сундука: крылья стоят раскрытыми и только дышат. */
export const BREATH_SHARE = 0.93
/** Быстрее этого крылья в витрине не качаются, рад/с. */
const CALM = 2.2

/** Отрезок цикла вокруг самого широкого кадра; null — крылья раскрыты весь цикл или не раскрываются вовсе. */
export function openSpan(width: readonly number[], length: number, share = OPEN_SHARE): OpenSpan | null {
  const n = width.length
  const top = Math.max(...width)
  if (!n || !(top > 0) || !(length > 0)) return null
  const open = (i: number) => width[((i % n) + n) % n]! >= top * share
  const best = width.indexOf(top)
  let a = best
  let b = best
  while (b - best < n && open(b + 1)) b++
  if (b - best >= n) return null
  while (open(a - 1)) a--
  const step = length / n
  return { mid: (((a + b) / 2 + n) % n) * step, half: ((b - a) / 2) * step }
}

/** Время клипа для витрины: качается внутри отрезка не быстрее, чем в игре. */
export const swing = (span: OpenSpan, seconds: number): number =>
  span.half > 0 ? span.mid + span.half * Math.sin(seconds * Math.min(CALM, 1 / span.half)) : span.mid

const corner = new Vector3()

/** Ширина более узкого из двух крыльев в позе, в которой вещь стоит сейчас. */
function narrower(pieces: readonly CosmeticPiece[]): number {
  const side = [
    [Infinity, -Infinity],
    [Infinity, -Infinity],
  ] as [number, number][]
  for (const { object } of pieces) {
    object.updateMatrixWorld(true)
    object.traverse((node) => {
      const mesh = node as Mesh
      if (!mesh.isMesh) return
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      const box = mesh.geometry.boundingBox!
      for (let k = 0; k < 8; k++) {
        corner.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).applyMatrix4(mesh.matrixWorld)
        const s = side[corner.x < 0 ? 0 : 1]!
        s[0] = Math.min(s[0], corner.x)
        s[1] = Math.max(s[1], corner.x)
      }
    })
  }
  const width = side.map(([lo, hi]) => (hi > lo ? hi - lo : 0)).filter((w) => w > 1)
  return width.length ? Math.min(...width) : 0
}

const known = new Map<string, OpenSpan | null>()

/** Звать до того, как вещь прикреплена к фигуре: ширина меряется в её собственных осях. */
export function keepWingsOpen(name: string, pieces: readonly CosmeticPiece[], share = OPEN_SHARE): void {
  const first = pieces[0]
  if (!first?.length) return
  const key = name + '|' + share
  let span = known.get(key)
  if (span === undefined) {
    const width: number[] = []
    for (let i = 0; i < SAMPLES; i++) {
      const at = (i / SAMPLES) * first.length
      first.bend(() => at)
      first.pose()
      width.push(narrower(pieces))
    }
    span = openSpan(width, first.length, share)
    known.set(key, span)
  }
  const kept = span
  first.bend(kept ? (seconds) => swing(kept, seconds) : null)
  first.pose()
}
