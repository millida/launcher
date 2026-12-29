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
// 27.11.2026: index 351 → 352 КБ на новогоднюю волну 1: main стоял на 350 985 из 351 000 байт, а в стартовом
// коде осталось +0,4 КБ — вход в тестовый режим в настройках, вещь в предложении месяца, сроки у ящика и
// наборов, названия сундучков и ярмарки. Блоки события, письмо эльфам и тестовое окно — ленивые чанки.
// 29.11.2026: gzip 322,8 → 322,9 КБ на арт-сцену Нового года: в стартовом коде +0,1 КБ — крючок сезонного
// звука в lib/sound (хруст снега вместо клика, колокольчик на награду) и признак радио <html data-radio>
// для музыки лобби. Сцена, гирлянда, снег и синтез музыки — ленивый чанк FestiveLayer; index стал меньше.
//
// 29.11.2026: start 847 → 850 KB, gzip 322.8 → 326 KB. The newcomer path: the grey mannequin skin for accounts
// without their own skin (state/bareSkin.ts, lobbySkin) and its «Change skin» button in the lobby (SkinCta). The quest
// card, its styles and state, the «Play with friends» block and the one-button server creation are lazy chunks.
//
// 29.11.2026: start 850 → 853 KB: strings of the money toasts (burned SBP link, renew from balance), the gift card
// in the event feed and the second-step offer. The toast code itself is loaded with import() after login.
//
// 29.11.2026: gzip 326 → 326.8 KB, raw 853 → 853.8 KB. «Новогодний набор» (feat/ny-bundle-1129): one set of ~50 winter
// items on a figure that wears one item per slot (shop/setFit.ts, the bundle branches in SetsV2/ShopKit) and the
// «Только PLUS / Только Diamond» label on a season cell. The bundle card in the event feed is the lazy EventFeed chunk.
//
// 30.11.2026: start 853.8 → 854.5 KB (+0.6 KB), gzip 326.8 → 327.4 KB (Bun 1.2 locally 325.9 KB + the 1.4 KB CI gap) for the New Year TZ gaps and the testers' local mode: the local-mode
// switch in lib/api (one regex and a localStorage flag), the lobby host of the elf letter tile and the idle host of the
// wishlist watcher. The tile, the watcher, the local event answers (lib/nyLocal) and the test section are lazy chunks.
//
// 29.11.2026: start 847 → 848.8 KB, gzip 322.8 → 323.5 KB (measured 847 931 / 322 613 with Bun 1.3.14). One retry
// policy for every background request: a table of routes with their own rhythm, a rare mode for a long outage, and
// identical background reads in flight share one request. It sits in the startup api.ts, which guards the first call.
// 30.11.2026: start 848.8 → 849.8 KB. Launch errors the player can mend (removed dependency, loader missing for the
// game version, disk full) are told apart in the launch catch; the dialogs and the disk check are lazy chunks.
//
// 30.11.2026: main merged into feat/new-year-wave1: start 854.5 → 857 KB, gzip 327.4 → 328.4 KB (Bun 1.2 locally
// 856 947 / 326 891 bytes + the 1.4 KB CI gap). Nothing new: the sum of main's retry policy (above) and the New Year wave.
//
// 18.12.2026: start 857 → 859 KB. The rarity glyph (8×8 pixel block in the rarity colour, RarityGlyph.tsx) is drawn by
// the shared rarity chip, which the lobby, daily rewards and welcome screens use at start. The 3D item card and the
// shop styles it pulled into the start were moved back to a lazy chunk in the same change.
//
// 30.11.2026: лимиты опущены (index 352,6 → 305,5 КБ, весь JS 848,8 → 790 КБ, gzip 323,5 → 292,5 КБ, CSS 415 → 411,5 КБ).
// В ленивые чанки вынесено только то, что открывается по действию или не рисуется на первом экране: апдейтер, карточка
// лагов (lateMount), окно покупки (в старте флаг paidOpen), compat-сигнал, прогрев Arcania, сцены фона героя.
// ВАЖНО: замер «время до 10/17 кнопок» (CPU x4, iframe-харнесс, 7 прогонов, vite preview) показал: ленивый PartyHost,
// ленивая премиум-тема, меню аккаунта и фоновые вотчеры (серия, промо-серверы) двигают главный экран на 0,3-0,5 с позже
// из-за догрузки цепочкой после первого рендера, их вернули в старт. Звонки — в своей группе codeSplitting (vite.config.ts).
//
// 08.12.2026: release/1207 (Ogonek instead of Milli). The startup Welcome splash imported RewardMilli statically and
// pulled Ogonek with its 157 KB frame set and ogonek.css into the startup set (JS 1003 KB, CSS 418 KB). RewardMilli is
// now a lazyHost chunk: JS 839 KB, CSS 411.8 KB. CSS 411.5 → 411.9 KB for the rest of the release in startup
// stylesheets: the step-frame list for the Ogonek bubbles in 12-pixel.css, logical (RTL) sides in rail/friends,
// 3D menu icon sizes and the gift wrap on the splash.
// 08.12.2026: CSS 411.9 → 412.1 KB for the white one-tone section icons in Settings (two short rules).
// 11.12.2026: CSS 412.1 → 413.6 KB: фиксы размеров окна (зона клика 24 px у тумблера, точек слайдера и реакции, кнопки-значки, две строки в названиях, колонка лобби на низком окне).
// 15.12.2026 (v8): CSS 414,4 → 419 КБ: верхняя полоса разделов на всех экранах (17-v8-nav.css, ~3,5 КБ) стоит в оболочке с первого кадра; кит v8 (17-v8-kit.css) уехал в чанки экранов.
// 15.12.2026: CSS 413,6 → 414,4 КБ: окно вылета про виновного мода — рамка фокуса «Подробностей» слоем .mk-px-ring и строка вывода (5 коротких правил в 05-media.css).
// Запуск: после `vite build` из корня репозитория: `bun scripts/check-startup-budget.mjs`.
// 26.12.2026: start 859 → 860 KB (859.3): feat/ps-2296 stood 65 bytes below the limit, the living hero and the pedestals add 366:
// file names of their lazy chunks in Vite's preload map and the season clock in state/music. Their code itself is lazy.

const LIMITS = {
  /** Входной index-*.js, байт. Цель 300 000 (react-dom ≈183 КБ из них). */
  entryJs: 352_700,
  /** Whole startup JS (index + modulepreload), bytes. */
  startJs: 860_000,
  /** Весь стартовый CSS, байт. */
  startCss: 419_000,
  /** Startup JS in gzip, bytes. Measured with the Bun that CI installs (setup-bun latest): its gzip
   *  comes out about 1.4 KB above Bun 1.2 for the same files. */
  startJsGzip: 328_400,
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
