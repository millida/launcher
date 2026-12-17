// Предпросмотр в обычном браузере (только dev, в релиз не попадает):
// http://127.0.0.1:5173/?preview — API через прокси Vite и офлайн-ник, чтобы
// увидеть экраны без Tauri-входа. Подробно — docs/LOCAL-DEV.md.
//
// http://127.0.0.1:5173/?preview=user — то же плюс демо-вход: лаунчер считает,
// что человек вошёл в аккаунт Millida, и все экраны показывают залогиненный
// вид. Ответы «моих» ручек лежат в src/lib/demo.ts, публичные данные при этом
// остаются живыми. Всё под import.meta.env.DEV: в релизе ветки нет.
if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window) && new URLSearchParams(location.search).has('preview')) {
  const demo = new URLSearchParams(location.search).get('preview') === 'user'
  localStorage.setItem('m-api', '/papi/v2')

  // Засеянную запись переписываем, чужую (заведённую руками) не трогаем:
  // так переключение ?preview ↔ ?preview=user работает в обе стороны.
  const seeded = demo
    ? [{ id: 'demo-user', nick: 'SlavaMine', kind: 'millida', uuid: '8f3c1a0e2b7d4e6a9c05d31f7a2b8e44', balance: 148900 }]
    : [{ id: 'preview', nick: 'Steve', kind: 'offline' }]
  let current: { id?: string }[] = []
  try {
    const raw = JSON.parse(localStorage.getItem('m-accounts') || 'null')
    if (Array.isArray(raw)) current = raw
  } catch {}
  const ours = !current.length || current.every((a) => a && (a.id === 'preview' || a.id === 'demo-user'))
  // `?preview=onboarding` starts a clean first run: no accounts and no chosen language.
  const firstRun = new URLSearchParams(location.search).get('preview') === 'onboarding'
  if (firstRun) {
    localStorage.removeItem('m-accounts')
    localStorage.removeItem('m-active')
    localStorage.removeItem('m-first-run')
    localStorage.removeItem('m-lang')
  } else if (ours) {
    localStorage.setItem('m-accounts', JSON.stringify(seeded))
    localStorage.setItem('m-active', seeded[0]!.id)
  }
  if (!demo) localStorage.removeItem('m-millida-uid')

  if (firstRun) localStorage.removeItem('m-mil-ever')
  else localStorage.setItem('m-mil-ever', '1')
  localStorage.setItem('m-onb-done', '1')

  // Видно, что это не настоящий вход: маленькая неяркая плашка в углу.
  if (demo) {
    const mark = () => {
      if (document.getElementById('demo-mark')) return
      const el = document.createElement('div')
      el.id = 'demo-mark'
      el.textContent = 'Демо-вход'
      el.style.cssText = [
        'position:fixed',
        'right:10px',
        'bottom:10px',
        'z-index:2147483647',
        'pointer-events:none',
        'padding:4px 9px',
        'font:500 11px/1 ui-sans-serif,system-ui,sans-serif',
        'letter-spacing:.02em',
        'color:rgba(255,255,255,.62)',
        'background:rgba(18,18,20,.72)',
        'clip-path:polygon(5px 0,100% 0,100% calc(100% - 5px),calc(100% - 5px) 100%,0 100%,0 5px)',
      ].join(';')
      document.body.appendChild(el)
    }
    if (document.body) mark()
    else document.addEventListener('DOMContentLoaded', mark, { once: true })
  }

  // `?preview=onboarding&step=game` shows the game account step that follows a Millida sign-in.
  if (firstRun && new URLSearchParams(location.search).get('step') === 'game')
    setTimeout(() => void import('./state/firstRun').then((m) => m.useFirstRun.setState({ open: true })), 600)

  // `&open=rubies` — сразу открыть экран (скриншоты магазина без кликов).
  const open = new URLSearchParams(location.search).get('open')
  if (open) setTimeout(() => void import('./state/ui').then((m) => m.useUi.getState().setScreen(open as never)), 600)

  // `&mods=ask|install|failed` — окно модов сервера при входе (src/lib/demoServerMods.ts).
  const modsDemo = new URLSearchParams(location.search).get('mods')
  if (modsDemo) setTimeout(() => void import('./lib/demoServerMods').then((m) => m.showServerModsDemo(modsDemo)), 900)

  // `&crash=dup|culprit|added|unknown` opens the crash dialog with a repair (demoCrashInfo in src/lib/demo.ts);
  // `&crash=lib|none|many` — окно с выводом о виновнике, `&crash=guard-plan|guard-off|guard-sweep|guard-leaf` — уведомления самопочинки сборки (demoCrashGuard там же).
  const crashDemo = new URLSearchParams(location.search).get('crash')
  if (crashDemo)
    setTimeout(
      () =>
        void Promise.all([import('./lib/demo'), import('./state/crash')]).then(([d, c]) => {
          const info = d.demoCrashInfo(crashDemo)
          if (info) c.useCrash.getState().show(info, d.demoCrashVerdict(crashDemo))
          else if (crashDemo.startsWith('guard-')) void d.demoCrashGuard(crashDemo.slice(6))
        }),
      900,
    )

  // `&launch=installing|running` и `&screen=…` — состояния запуска (src/lib/demoLaunch.ts).
  const launchDemo = new URLSearchParams(location.search).get('launch')
  if (launchDemo) {
    const screen = new URLSearchParams(location.search).get('screen')
    setTimeout(() => void import('./lib/demoLaunch').then((m) => m.installLaunchDemo(launchDemo, screen)), 800)
  }

  // `&toast=folder|undo` shows a toast with an action: «Открыть папку» after a save, «Откатить» after «Обновить всё».
  const toastDemo = new URLSearchParams(location.search).get('toast')
  if (toastDemo) setTimeout(() => void import('./lib/demoSnapshots').then((m) => m.showToastDemo(toastDemo)), 900)

  // Снимки компаньона: `&onb=1` — первый вход, `&reward=big` — большая награда, `&ai=1` — ИИ-сборщик,
  // `&empty=friends|builds` — пустые списки (стор держится пустым).
  const q = new URLSearchParams(location.search)
  if (q.get('onb') === '1') setTimeout(() => void import('./state/onboarding').then((m) => m.useOnboarding.setState({ open: true, step: Number(q.get('onbstep') || 0) })), 1200)
  if (q.get('reward') === 'big')
    setTimeout(
      () =>
        void import('./components/reward/rewardBus').then((m) =>
          m.showReward({ level: 'big', title: 'Плащ «Пламя»', items: [{ name: 'Плащ «Пламя»', icon: 'cape' }], onWear: () => {} }),
        ),
      1500,
    )
  // ИИ-сборщик живёт только в каталоге сборок (lib/milliScreens.ts): открываем экран «Сборки», потом панель.
  if (q.get('ai') === '1') {
    setTimeout(() => void import('./state/ui').then((m) => m.useUi.getState().setScreen('mods' as never)), 900)
    setTimeout(() => void import('./state/milli').then((m) => m.openMilli()), 3000)
  }
  const empty = q.get('empty')
  if (empty === 'friends') void import('./state/friends').then((m) => setInterval(() => m.useFriends.setState({ friends: [] }), 200))
  // `&login=1` — экран входа поверх засеянного аккаунта (снимок «Вход»).
  if (q.get('login') === '1') setTimeout(() => void import('./lib/session').then((m) => m.showLogin('button')), 1500)
  if (empty === 'chat') void import('./state/friends').then((m) => setInterval(() => m.useFriends.setState({ chatWith: '', chatRoom: '' } as never), 200))
  if (empty === 'builds') void import('./state/profiles').then((m) => setInterval(() => m.useProfiles.setState({ profiles: [] }), 200))
}

// Тишина при разработке: VITE_NO_MUSIC=1 в .env.local выключает автозапуск
// плеера. Игрокам ничего не меняет — ветка есть только в dev.
if (import.meta.env.DEV && import.meta.env.VITE_NO_MUSIC === '1') {
  localStorage.setItem('m-mus-auto', '0')
}

export {}
