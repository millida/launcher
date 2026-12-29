// Сжимает набор объёмных значков сайта (millida-web scripts/px-icons, `{ имя: { rows, pal } }`) в icons.json лаунчера:
// ряды одной строкой, палитра — буквы и цвета подряд, без значков, которых нет в VOL_OF. Стартовый код легче на 11 КБ.
// Запуск: bun scripts/pack-px-icons.mjs <набор сайта.json>
import { readFileSync, writeFileSync } from 'node:fs'
import { VOL_OF } from '../src/components/px3d/px3d.ts'

const set = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const out = {}
for (const name of [...new Set(Object.values(VOL_OF))].sort()) {
  const { rows, pal } = set[name] ?? {}
  if (!rows) throw new Error('в наборе нет значка «' + name + '»')
  const w = rows[0].length
  if (rows.some((r) => r.length !== w)) throw new Error(name + ': ряды разной длины')
  const keys = Object.keys(pal)
  if (keys.some((k) => k.length !== 1) || Object.values(pal).some((c) => !/^#[0-9a-f]{6}$/i.test(c))) throw new Error(name + ': палитра не из букв и #rrggbb')
  out[name] = [w, rows.join(''), keys.join(''), Object.values(pal).map((c) => c.slice(1)).join('')]
}
writeFileSync(new URL('../src/components/px3d/icons.json', import.meta.url), JSON.stringify(out) + '\n')
console.log(Object.keys(out).length, 'значков')
