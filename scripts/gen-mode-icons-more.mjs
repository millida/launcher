// node scripts/gen-mode-icons-more.mjs scripts/mode-icons-more.mjs — рисует дополнительные значки режимов кодом.
import { writeFileSync } from 'node:fs'
const mk = () => Array.from({ length: 16 }, () => Array(16).fill('.'))
const put = (g, x, y, c) => { if (x >= 0 && x < 16 && y >= 0 && y < 16) g[y][x] = c }
const rect = (g, x0, y0, x1, y1, c) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(g, x, y, c) }
const line = (g, x0, y0, x1, y1, c) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let i = 0; i <= n; i++) put(g, Math.round(x0 + ((x1 - x0) * i) / (n || 1)), Math.round(y0 + ((y1 - y0) * i) / (n || 1)), c) }
const disc = (g, cx, cy, r, c) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.hypot(x - cx, y - cy) <= r) put(g, x, y, c) }
const mirror = (g) => g.map((r) => [...r].reverse())
const overlay = (a, b) => a.map((r, y) => r.map((c, x) => (b[y][x] !== '.' ? b[y][x] : c)))
const I = {}
const def = (code, title, color, fn) => { const g = mk(); fn(g); I[code] = { title, color, rows: g.map((r) => r.join('')) } }

def('DUELS', 'Дуэли', '#e0452b', (g) => {
  const sword = (b1, b2) => { const s = mk()
    for (let i = 2; i <= 9; i++) { put(s, i, i, b1); put(s, i + 1, i, b2); put(s, i, i + 1, b2) }
    put(s, 1, 1, b1); put(s, 2, 2, 'w')
    line(s, 8, 11, 11, 8, 'y'); line(s, 9, 12, 12, 9, 'Y')
    line(s, 10, 10, 12, 12, 'n'); put(s, 13, 13, 'y'); put(s, 12, 13, 'Y'); return s }
  const a = sword('w', 'W'), b = mirror(sword('c', 'b'))
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) g[y][x] = overlay(mk(), overlay(a, b))[y][x]
})
def('MAPS', 'Карты', '#d9902b', (g) => {
  rect(g, 2, 3, 13, 12, 'm'); rect(g, 2, 3, 13, 3, 'S'); rect(g, 2, 12, 13, 12, 'S'); rect(g, 2, 3, 2, 12, 'S'); rect(g, 13, 3, 13, 12, 'S')
  rect(g, 6, 4, 6, 11, 's'); rect(g, 10, 4, 10, 11, 's')
  rect(g, 3, 4, 5, 6, 'l'); rect(g, 3, 7, 5, 9, 'b'); rect(g, 7, 4, 9, 6, 'e'); rect(g, 7, 8, 9, 10, 'l'); rect(g, 11, 4, 12, 6, 'b'); rect(g, 11, 8, 12, 11, 'L')
  put(g, 4, 11, 'r'); put(g, 5, 10, 'r'); put(g, 6, 10, 'r'); put(g, 7, 7, 'r'); put(g, 8, 7, 'r')
  put(g, 10, 9, 'r'); put(g, 12, 9, 'r'); put(g, 11, 10, 'r'); put(g, 10, 11, 'r'); put(g, 12, 11, 'r'); put(g, 11, 9, 'R')
})
def('ADVENTURE', 'Приключения', '#2d9be0', (g) => {
  disc(g, 7.5, 7.5, 6.4, 'Y'); disc(g, 7.5, 7.5, 5.6, 'y'); disc(g, 7.5, 7.5, 4.4, 'w'); disc(g, 7.5, 7.5, 3.6, 'W')
  line(g, 10, 4, 7, 7, 'r'); line(g, 9, 4, 7, 6, 'r'); line(g, 5, 11, 8, 8, 'b'); line(g, 6, 11, 8, 9, 'B')
  put(g, 7, 7, 'x'); put(g, 8, 8, 'x'); put(g, 7, 1, 'R'); put(g, 8, 1, 'R'); put(g, 7, 14, 'Y'); put(g, 8, 14, 'Y')
})
def('HORROR', 'Хоррор', '#d9660f', (g) => {
  rect(g, 2, 3, 13, 13, 'o'); rect(g, 3, 2, 12, 2, 'o'); rect(g, 3, 14, 12, 14, 'O'); rect(g, 13, 4, 13, 13, 'O'); rect(g, 2, 3, 2, 3, '.')
  rect(g, 5, 3, 5, 13, 'O'); rect(g, 10, 3, 10, 13, 'O'); rect(g, 3, 3, 4, 4, 'y'); rect(g, 7, 3, 8, 3, 'y')
  rect(g, 7, 0, 8, 2, 'L'); put(g, 9, 1, 'L'); put(g, 7, 0, 'e')
  for (const [x0, dir] of [[4, 1], [11, -1]]) { put(g, x0 + dir, 5, 'y'); rect(g, Math.min(x0, x0 + 2 * dir), 6, Math.max(x0, x0 + 2 * dir), 7, 'y') }
  rect(g, 7, 8, 8, 8, 'y'); rect(g, 4, 10, 11, 12, 'y'); for (const x of [5, 8, 10]) put(g, x, 10, 'o'); for (const x of [6, 9]) put(g, x, 12, 'o'); put(g, 4, 10, 'o'); put(g, 11, 10, 'o')
  rect(g, 4, 12, 11, 12, 'y'); put(g, 4, 12, 'O'); put(g, 11, 12, 'O')
})
def('QUICK', 'Быстрая игра', '#f5b800', (g) => {
  const rows = ['................','........yyyyy...','.......yyyyyy...','......yyyyyY....','.....yyyyyY.....','....yyyyyyY.....','...yyyyyyyyyyy..','...YYYYYyyyyY...','........yyyY....','.......yyyY.....','......yyyY......','......yyY.......','.....yyY........','.....yY.........','................','................']
  rows.forEach((r, y) => [...r].forEach((c, x) => put(g, x, y, c)))
  for (let y = 1; y < 13; y++) for (let x = 0; x < 16; x++) if (g[y][x] === 'y' && x < 15 && g[y][x - 1] === '.') g[y][x] = 'w'
})
def('PACK', 'Своя сборка', '#c9732b', (g) => {
  rect(g, 2, 3, 13, 13, 'n'); rect(g, 2, 3, 13, 4, 'm'); rect(g, 2, 3, 13, 3, 's')
  rect(g, 2, 3, 2, 13, 'N'); rect(g, 13, 3, 13, 13, 'N'); rect(g, 2, 13, 13, 13, 'N'); rect(g, 2, 8, 13, 8, 'N')
  line(g, 3, 5, 3, 7, 'N'); line(g, 12, 9, 12, 12, 'N')
  rect(g, 6, 5, 9, 12, 'O'); rect(g, 7, 5, 8, 9, 'y'); rect(g, 7, 11, 8, 12, 'y'); put(g, 7, 5, 'w'); put(g, 7, 6, 'w'); rect(g, 8, 6, 8, 9, 'Y')
})
def('MODPACK', 'Моды', '#e0752b', (g) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const dx = x - 7.5, dy = y - 7.5, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx)
    const tooth = Math.abs(Math.sin(a * 4)) < 0.5 || Math.abs(Math.cos(a * 4)) < 0.001
    const t = Math.abs(((a / (Math.PI / 4)) % 1 + 1) % 1 - 0.5) < 0.22 // 8 teeth
    let c = '.'
    if (d <= 4.6) c = dx + dy < -1 ? 'y' : dx + dy > 2 ? 'O' : 'o'
    else if (d <= 6.6 && t) c = dx + dy < -1 ? 'y' : dx + dy > 2 ? 'O' : 'o'
    if (d <= 2.1) c = 'x'
    put(g, x, y, c)
  }
  put(g, 5, 4, 'w'); put(g, 4, 5, 'w')
})
def('PUZZLE', 'Головоломки', '#7a4ad8', (g) => {
  rect(g, 2, 5, 10, 13, 'v'); disc(g, 6, 4, 2.4, 'v'); disc(g, 11.6, 9, 2.4, 'v'); disc(g, 2, 9, 1.9, '.'); put(g, 14, 9, '.')
  rect(g, 3, 13, 10, 13, 'V'); rect(g, 10, 11, 10, 13, 'V'); rect(g, 11, 11, 12, 11, 'V'); put(g, 8, 3, 'V'); put(g, 8, 4, 'V'); put(g, 8, 5, 'V'); put(g, 13, 9, 'V'); put(g, 13, 8, 'V'); put(g, 12, 10, 'V')
  rect(g, 3, 6, 4, 7, 'c'); put(g, 5, 2, 'c'); put(g, 6, 2, 'c'); put(g, 10, 7, 'c'); put(g, 11, 7, 'c')
})
def('ESCAPE', 'Квесты', '#d9a21b', (g) => {
  disc(g, 4.5, 4.5, 3.6, 'y'); disc(g, 4.5, 4.5, 1.7, '.'); put(g, 3, 3, 'w'); put(g, 2, 4, 'w')
  line(g, 7, 7, 13, 13, 'y'); line(g, 7, 8, 12, 13, 'Y'); line(g, 11, 9, 13, 11, 'y'); line(g, 11, 10, 12, 11, 'Y'); put(g, 10, 12, 'Y'); put(g, 12, 9, 'y'); put(g, 13, 10, 'Y')
  put(g, 12, 13, 'Y'); put(g, 8, 6, 'Y'); put(g, 6, 8, 'Y')
})
def('ZOMBIES', 'Зомби', '#3f8f3a', (g) => {
  rect(g, 2, 2, 13, 11, 'l'); rect(g, 2, 2, 13, 3, 'L'); rect(g, 2, 4, 3, 5, 'L'); rect(g, 12, 4, 13, 4, 'L'); rect(g, 13, 5, 13, 11, 'L')
  rect(g, 4, 6, 6, 7, 'x'); rect(g, 9, 6, 11, 7, 'x'); put(g, 4, 6, 'w'); put(g, 9, 6, 'w'); put(g, 5, 7, 'r'); put(g, 10, 7, 'r')
  rect(g, 7, 8, 8, 9, 'L'); rect(g, 5, 10, 10, 10, 'x'); put(g, 6, 11, 'R'); put(g, 9, 11, 'r'); put(g, 7, 10, 'r')
  rect(g, 2, 12, 13, 13, 'B'); rect(g, 2, 12, 13, 12, 'b'); put(g, 4, 3, 'e'); put(g, 8, 2, 'e')
})
def('TOWER', 'Оборона', '#8a6bd0', (g) => {
  rect(g, 4, 5, 11, 14, 'g'); for (const x of [4, 5, 7, 8, 10, 11]) rect(g, x, 3, x, 4, 'g')
  rect(g, 4, 5, 11, 5, 'w'); rect(g, 4, 5, 4, 14, 'W'); rect(g, 11, 6, 11, 14, 'G'); rect(g, 5, 14, 11, 14, 'G')
  rect(g, 7, 7, 8, 9, 'x'); rect(g, 6, 11, 9, 14, 'N'); rect(g, 7, 12, 8, 14, 'x'); put(g, 6, 11, 'n'); put(g, 7, 11, 'n')
  rect(g, 8, 0, 8, 2, 'N'); rect(g, 9, 0, 11, 1, 'r'); put(g, 10, 2, 'R'); put(g, 9, 2, 'R'); put(g, 5, 8, 'G'); put(g, 10, 8, 'G'); put(g, 5, 10, 'G'); put(g, 10, 10, 'G')
})
def('RACING', 'Гонки', '#d93a3a', (g) => {
  rect(g, 3, 1, 3, 14, 'N'); rect(g, 2, 14, 4, 14, 'n')
  for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) { const wave = Math.round(Math.sin(x * 0.8) * 1); put(g, 4 + x, 2 + y + wave, (Math.floor(x / 2) + Math.floor(y / 2)) % 2 ? 'x' : 'w') }
  for (let x = 0; x < 9; x++) { put(g, 4 + x, 2 + Math.round(Math.sin(x * 0.8)) - 1, '.') }
  for (let x = 0; x < 9; x++) { const wy = 2 + Math.round(Math.sin(x * 0.8)); if (g[wy][4 + x] === '.') put(g, 4 + x, wy, 'w') }
  put(g, 3, 1, 'y')
})
def('STORY', 'Сюжет', '#b8452b', (g) => {
  rect(g, 1, 3, 14, 12, 'R'); rect(g, 2, 4, 7, 11, 'w'); rect(g, 8, 4, 13, 11, 'W'); rect(g, 7, 4, 8, 11, 'g')
  for (const y of [6, 8, 10]) { rect(g, 3, y, 6, y, 'G'); rect(g, 9, y, 12, y, 'G') }
  rect(g, 1, 12, 14, 13, 'r'); rect(g, 1, 13, 14, 13, 'R'); rect(g, 11, 12, 12, 14, 'y'); rect(g, 11, 14, 12, 14, 'Y'); put(g, 2, 4, 'p')
})
def('SHOOTER', 'Стрельба', '#e04a2b', (g) => {
  disc(g, 6.5, 8.5, 6.2, 'R'); disc(g, 6.5, 8.5, 5.4, 'r'); disc(g, 6.5, 8.5, 4.2, 'w'); disc(g, 6.5, 8.5, 3.2, 'r'); disc(g, 6.5, 8.5, 2, 'w'); disc(g, 6.5, 8.5, 1, 'y')
  line(g, 7, 8, 13, 2, 'N'); line(g, 8, 8, 13, 3, 'n'); put(g, 14, 1, 'W'); put(g, 14, 2, 'g'); put(g, 13, 1, 'g'); put(g, 12, 1, 'w'); put(g, 14, 3, 'w'); put(g, 11, 3, 'w'); put(g, 13, 5, 'w')
  put(g, 6, 8, 'Y'); put(g, 6, 9, 'Y')
})
def('EXPERIENCE', 'Опыт', '#7ad03a', (g) => {
  disc(g, 7.5, 8, 5.4, 'L'); disc(g, 7.5, 8, 4.5, 'l'); disc(g, 6.5, 7, 2.4, 'e'); disc(g, 6, 6.5, 1.1, 'y')
  put(g, 4, 5, 'w'); put(g, 5, 4, 'w'); for (const [x, y] of [[13, 2], [2, 12], [13, 11]]) { put(g, x, y, 'y'); put(g, x - 1, y, 'Y'); put(g, x + 1, y, 'Y'); put(g, x, y - 1, 'Y'); put(g, x, y + 1, 'Y') }
  put(g, 10, 11, 'L'); put(g, 11, 9, 'L')
})
def('EMERALD', 'Экономика', '#1fa85a', (g) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const dx = x - 7.5, dy = y - 7.5, m = Math.abs(dx) + Math.abs(dy)
    if (m > 7.2) continue
    let c = m > 5.2 ? (dx + dy < 0 ? 'e' : 'L') : m > 2.6 ? (dx + dy < -0.5 ? 'l' : 'D') : 'e'
    if (m <= 5.2 && m > 2.6 && Math.abs(dx - dy) < 1.1) c = 'e'
    if (m <= 5.2 && m > 2.6 && Math.abs(dx + dy) < 1.1) c = 'L'
    put(g, x, y, c)
  }
  put(g, 6, 5, 'w'); put(g, 5, 6, 'w'); put(g, 6, 6, 'w')
})
def('BOSS', 'Боссы', '#5a2ab8', (g) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const dx = (x - 7.5) / 5, dy = (y - 8) / 6.4; const d = dx * dx + dy * dy * (y < 8 ? 0.8 : 1); if (d <= 1) put(g, x, y, d > 0.7 && x > 8 ? 'x' : 'V') }
  rect(g, 8, 12, 11, 13, 'x'); for (const [x, y] of [[6, 4], [9, 5], [5, 8], [8, 9], [10, 11], [6, 12], [11, 8], [7, 6]]) put(g, x, y, 'v')
  put(g, 6, 3, 'c'); put(g, 5, 4, 'c'); put(g, 7, 7, 'd'); put(g, 9, 10, 'd')
})
const out = '/* Дополнение набора значков режимов (08.12.2026): режимы комнат, жанры карт и опыт.\n * Сгенерировано из кода (не править руками: scripts/gen-mode-icons-more.mjs).\n */\nexport const MORE_ICONS = ' + JSON.stringify(I, null, 2).replace(/"rows": \[([^\]]*)\]/gs, (m, a) => '"rows": [' + a.replace(/\s+/g, ' ') + ']') + '\n'
writeFileSync(process.argv[2], out)
console.log(Object.keys(I).length)
