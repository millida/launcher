import { expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** Фон — одна волна на весь лаунчер (владелец 26.12.2026: «не должен фон меняться под сборку»). Тест не пускает обратно код, который красил его под вещь. */
const SRC = join(import.meta.dir, '..')
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : /\.(tsx?|css)$/.test(n) && !/\.test\./.test(n) ? [join(dir, n)] : []))
const all = files(SRC).map((f) => ({ f: f.slice(SRC.length + 1), s: readFileSync(f, 'utf8') }))
const using = (re: RegExp) => all.filter((x) => re.test(x.s)).map((x) => x.f).sort()

test('цвет волны задан один раз, снаружи его не сменить', () => {
  const wave = readFileSync(join(import.meta.dir, 'wave.ts'), 'utf8')
  expect(wave.match(/toneOf\(/g)).toHaveLength(2)
  expect(wave).not.toMatch(/export (function|const) (setWave|waveOwner)/)
  expect(using(/setWave|waveOwner|pageWave|showScene/)).toEqual([])
})

test('в слой фона пишет только backdrop.ts, и берёт он лишь картинку, выбранную в настройках', () => {
  expect(using(/['"#]mo-bg\b/)).toEqual(['motion/backdrop.ts', 'motion/motion.css'])
  const from = [...readFileSync(join(import.meta.dir, 'backdrop.ts'), 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1])
  expect(from).toEqual(['../state/ui', '../state/wallpaper', './play', './wave'])
})

test('тон подложек один: никто не ставит его элементам', () => {
  expect(using(/setProperty\('--scene-h'/)).toEqual([])
})
