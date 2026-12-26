import type { BbBone, BbCube, BbFace, BbModel, FaceName } from './bbModel'
import { FIRST } from './skins/first'
import { Paint, W, type Part, type Skin } from './skins/kit'
import { SECOND } from './skins/second'
import type { Theme } from './chestThemes'

/**
 * Свой сундук каждого ящика (23.12.2026): тело, крышка и замок общие (петля, анимации — от незеритового),
 * а материал и накладки свои. Рисуется здесь точками 64×64 — ни картинок, ни файлов моделей.
 * Один и тот же сундук видят карточка магазина (chestScene) и сцена открытия (chest/fx).
 */
type V3 = [number, number, number]
const SKINS: Record<Theme, Skin> = { ...FIRST, ...SECOND }

const find = (nodes: (BbBone | BbCube)[], name: string): BbBone | null => {
  for (const n of nodes) {
    if (!('children' in n)) continue
    if (n.name === name) return n
    const inner = find(n.children, name)
    if (inner) return inner
  }
  return null
}

/** Грань берёт плитку в свою величину, точка к точке. */
function tile(face: FaceName, a: V3, b: V3, [x, y]: [number, number]): BbFace {
  const s = [0, 1, 2].map((i) => Math.max(1, Math.round(Math.abs(b[i]! - a[i]!))))
  const w = face === 'east' || face === 'west' ? s[2]! : s[0]!
  const h = face === 'up' || face === 'down' ? s[2]! : s[1]!
  return { uv: [x, y, x + w, y + h], texture: 0, rotation: 0 }
}

function cubeOf(p: Part, id: string): BbCube[] {
  const names: FaceName[] = p.band ? ['east', 'west'] : ['north', 'east', 'south', 'west', 'up', 'down']
  const at = { origin: p.pivot ?? ([0, 0, 0] as V3), rotation: p.turn ?? ([0, 0, 0] as V3), inflate: 0 }
  const out: BbCube[] = [{ uuid: id, from: p.a, to: p.b, ...at, faces: Object.fromEntries(names.map((f) => [f, tile(f, p.a, p.b, p.uv)])) }]
  if (p.band && p.on === 'chest_up') {
    const w = Math.max(1, Math.round(p.b[2] - p.a[2]))
    out[0]!.faces.up = { uv: [p.uv[0], p.uv[1], p.uv[0] + w, p.uv[1] + 8], texture: 0, rotation: 90 }
  }
  if (p.line) {
    const d = p.line
    const face: BbFace = { uv: [0, 0, 1, 1], texture: 1, rotation: 0 }
    out.push({ uuid: id + ':line', from: [p.b[0] + d, p.b[1] + d, p.b[2] + d], to: [p.a[0] - d, p.a[1] - d, p.a[2] - d], ...at, faces: Object.fromEntries(names.map((f) => [f, face])) })
  }
  return out
}

export const paintSkin = (theme: Theme): Paint => {
  const p = new Paint()
  SKINS[theme].paint(p)
  return p
}

const png = (w: number, data: Uint8ClampedArray): string => {
  const c = document.createElement('canvas')
  c.width = c.height = w
  // The canvas is read back at once: kept on the graphics card, the read waits for its whole queue and the window freezes.
  c.getContext('2d', { willReadFrequently: true })!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, w), 0, 0)
  return c.toDataURL('image/png')
}

/** Скелет и анимации — от базовой модели, грани и накладки — от темы. */
export function skinModel(base: BbModel, theme: Theme, toPng = png): BbModel {
  const s = SKINS[theme]
  const paint = paintSkin(theme)
  const line = new Uint8ClampedArray(4 * 4 * 4)
  const n = parseInt(s.line.slice(1), 16)
  for (let i = 0; i < 16; i++) line.set([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255], i * 4)
  const roots = structuredClone(base.roots)
  for (const name of ['chest_base', 'chest_up', 'lock'] as const) {
    const bone = find(roots, name)
    if (!bone) continue
    // От незеритового остаются корпус, крышка, замок и их обводка: у всего остального стороны меньше.
    bone.children = bone.children.filter((c) => 'children' in c || (name === 'lock' ? !s.bald && Math.abs(c.to[0] - c.from[0]) === 4 : Math.abs(c.to[0] - c.from[0]) >= 14 && Math.abs(c.to[2] - c.from[2]) >= 14))
    s.parts.forEach((p, i) => p.on === name && bone.children.push(...cubeOf(p, theme + i)))
  }
  return {
    roots,
    clips: base.clips,
    textures: [
      { source: toPng(W, paint.color), glow: toPng(W, paint.glow), uvWidth: W, uvHeight: W },
      { source: toPng(4, line), uvWidth: 1, uvHeight: 1 },
    ],
  }
}
