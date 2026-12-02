import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

// Бюджет стартового набора (26.10.2026). Стартовый набор — всё, что index.html подтягивает до
// первого кадра: входной index-*.js и его modulepreload-зависимости плюс CSS. Было: index 765 КБ
// (в июле 291), весь набор 1895 КБ JS / 910 КБ CSS; всё, кроме лобби и оболочки, живёт в ленивых
// чанках. Растёт набор — проверка падает: вынеси новое в import() или подними лимит осознанно
// (в одном коммите с причиной). Цель владельца — index ≤300 КБ; пока он выше, это «долг»,
// лимит ниже его не опускается без работы над кодом. 27.10.2026: окно живого лога ушло в ленивый чанк
// (liveLogStore.ts остался в старте), набор 829 → 825 КБ, лимит опущен вслед за ним.
// 04.11.2026: +1 КБ на хост LobbyKeeper (3D лобби живёт между заходами), сам он — свой чанк.
// 04.11.2026: +2 КБ на защиту входа: старт, проверка сессии и выход должны работать с первого кадра.
// Gzip вслед за ним: 314 → 316 КБ (локально Bun 1.2 даёт 312,5 КБ, в CI свежий Bun — на ~1,4 КБ больше).
// 07.11.2026: +1 КБ на живую обложку и премиум-рамку карточек из каталога (coverVideo, premiumCard):
// карточки ленты и «Для тебя» рисуются с первого кадра.
// 11.11.2026: +1 КБ на новогоднюю тему (lib/festive). В старте только её import() (~0,5 КБ в index);
// модуль, холст снега и стили — ленивые чанки. Остальное — накладные расходы сборщика: общие с ленивым
// чанком модули (liteMode) он выносит из api в свой стартовый чанк. Было 833,0 КБ, стало 834,1 КБ.
// 17.11.2026: gzip 316 → 317 КБ на подсказку магазина о привязанном Telegram (63d6184f, 319a5989):
// экран подписки открывается из стартового магазина, сырой набор в лимите (834 из 835 КБ).
// 18.11.2026: +1 КБ на sharedFetch в lib/api: запросы каталога Modrinth/CurseForge идут через ядро без
// токена, иначе щит DDoS-Guard их не кэширует; api.ts стартовый, вынести функцию отдельно дороже.
// 19.11.2026: +1 КБ на библиотеку фонов: флаг окна в hosts.tsx и две обёртки IPC в commands.ts стартовые,
// само окно и логика — отдельный чанк (lazyHost).
// 21.11.2026: gzip 318 → 319 КБ без нового кода: main после f8758a0e стоит ровно на 318 (Bun 1.2 локально
// 316,6 КБ), и тот же набор то проходит, то нет — решают байты хешей в именах чанков и Bun на раннере.
// 27.11.2026: index 351 000 → 351 300. main стоял на 350 985, а ответ `frontend_ready` (аварийный режим окна без
// видеокарты, webview_health.rs) обязан жить во входном файле: сигнал готовности шлётся до любого чанка. Сам тост и
// переход на лёгкую графику — отдельный чанк (lib/emergencyMode.ts), во входе осталось ~190 байт.
// 27.11.2026: gzip 319 → 320 КБ. CI на самом main (прогон 45905990153) уже падал «319 КБ > 319 КБ» без нового
// кода: Bun latest на раннере жмёт на ~1,4 КБ хуже, локально тот же набор 317,3 КБ.
//
// 28.11.2026: startJs 841 → 843 КБ. Затвор повторов (src/lib/net/backoff.ts) обязан быть в стартовом api.ts:
// он гасит шторм повторов на 503/429 с первого запроса, вынести в import() нельзя (+~1 КБ).
//
// 29.11.2026: entry 351.3 → 351.5 KB. The shared load-failure state (components/loadfail) is a lazy chunk; the entry
// only gains its file names in Vite's preload map (+166 bytes), none of its code.
// 29.11.2026: entry 351.5 → 352.6 KB, start 843 → 847 KB, gzip 320 → 322.8 KB. Launcher keeps working without the
// internet or with the API down: the backoff gate parses every status, telemetry and the streak ping back off,
// friends keep a saved copy, the offline-entry state lives in startup code. The entry logic and the banner are lazy.
// 29.11.2026: start 847 → 848.8 KB, gzip 322.8 → 323.5 KB (measured 847 931 / 322 613 with Bun 1.3.14). One retry
// policy for every background request: a table of routes with their own rhythm, a rare mode for a long outage, and
// identical background reads in flight share one request. It sits in the startup api.ts, which guards the first call.
//
// Запуск: после `vite build` из корня репозитория: `bun scripts/check-startup-budget.mjs`.

const LIMITS = {
  /** Входной index-*.js, байт. Цель 300 000 (react-dom ≈183 КБ из них). */
  entryJs: 352_600,
  /** Whole startup JS (index + modulepreload), bytes. */
  startJs: 848_800,
  /** Весь стартовый CSS, байт. */
  startCss: 415_000,
  /** Startup JS in gzip, bytes. Measured with the Bun that CI installs (setup-bun latest): its gzip
   *  comes out about 1.4 KB above Bun 1.2 for the same files. */
  startJsGzip: 323_500,
}
const TARGET_ENTRY_JS = 300_000

// Тяжёлое, чему в стартовом наборе не место: три-D, кодек, сцена сундука, все экраны, окна и подвалы.
const FORBIDDEN = [
  /^three[.-]/,
  /^mine3d-/,
  /^lamejs-/,
  /^chestScene-/,
  /^LobbyCharacter-/,
  /^outfitSnapshot-/,
  /^(Play|PlayHub|Rubies|Skins|Friends|Settings|Messages|Hosting|Top|Servers|Mods|Builds|Pvp|Plus|Premium|ShopKit|SiteCatalog|InstancePage|MilliDock|Milli|CallPanel|Overlay|centrifuge)-/,
]

const root = join(process.cwd(), 'dist')
const html = readFileSync(join(root, 'index.html'), 'utf8')
const files = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1])
if (!files.length) throw new Error('в dist/index.html нет ссылок на assets: сначала vite build')

const entry = files.find((f) => /\/index-[^/]+\.js$/.test(f))
if (!entry) throw new Error('в dist/index.html нет входного index-*.js')

let startJs = 0
let startJsGzip = 0
let startCss = 0
let entryJs = 0
const bad = []
for (const f of files) {
  const buf = readFileSync(join(root, f))
  const name = f.replace('assets/', '')
  if (f.endsWith('.css')) {
    startCss += buf.length
    continue
  }
  startJs += buf.length
  startJsGzip += gzipSync(buf).length
  if (f === entry) entryJs = buf.length
  if (FORBIDDEN.some((re) => re.test(name))) bad.push(name)
}

const kb = (n) => (n / 1000).toFixed(0) + ' КБ'
const rows = [
  ['index-*.js', entryJs, LIMITS.entryJs],
  ['стартовый JS', startJs, LIMITS.startJs],
  ['стартовый JS (gzip)', startJsGzip, LIMITS.startJsGzip],
  ['стартовый CSS', startCss, LIMITS.startCss],
]
const over = []
for (const [label, value, limit] of rows) {
  console.log(`${label.padEnd(22)} ${kb(value).padStart(8)} из ${kb(limit)}`)
  if (value > limit) over.push(`${label}: ${kb(value)} > ${kb(limit)}`)
}
if (entryJs > TARGET_ENTRY_JS) console.log(`цель владельца: index ≤ ${kb(TARGET_ENTRY_JS)} (сейчас ${kb(entryJs)})`)

if (bad.length) over.push('в стартовом наборе тяжёлые чанки: ' + bad.join(', '))
if (over.length) {
  throw new Error(
    'бюджет стартового набора превышен — ' +
      over.join('; ') +
      '. Вынеси новое из стартового кода в import() / lazyHost (src/lib/lateMount.tsx) или подними лимит в scripts/check-startup-budget.mjs с причиной в коммите',
  )
}
console.log('Бюджет стартового набора соблюдён')
