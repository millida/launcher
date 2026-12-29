// Предпросмотр в обычном браузере (только dev, в релиз не попадает):
// http://127.0.0.1:5173/?preview — API через прокси Vite и офлайн-ник, чтобы
// увидеть экраны без Tauri-входа. Подробно — docs/LOCAL-DEV.md.
//
// http://127.0.0.1:5173/?preview=user — то же плюс демо-вход: лаунчер считает,
// что человек вошёл в аккаунт Millida, и все экраны показывают залогиненный
// вид. Ответы «моих» ручек лежат в src/lib/demo.ts, публичные данные при этом
// остаются живыми. Всё под import.meta.env.DEV: в релизе ветки нет.
/** Всё, что модули читают при импорте: адреса и активный аккаунт. */
const seen = () => ['m-api', 'm-ui-base', 'm-active'].map((k) => localStorage.getItem(k)).join('|')

if (import.meta.env.DEV && !('__TAURI_INTERNALS__' in window) && new URLSearchParams(location.search).has('preview')) {
  const demo = new URLSearchParams(location.search).get('preview') === 'user'
  const before = seen()
  localStorage.setItem('m-api', '/papi/v2')
  // Собранный черновик без dev-сервера: сайта рядом нет, поправки переводов берём с millida.net (CORS открыт).
  if (!import.meta.hot && !localStorage.getItem('m-ui-base')) localStorage.setItem('m-ui-base', 'https://millida.net/launcher-ui')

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
    // В показе друзья встают на дорожку каждый раз, а не только впервые.
    localStorage.removeItem('m-invite-seen')
    localStorage.removeItem('m-active')
    localStorage.removeItem('m-first-run')
    localStorage.removeItem('m-lang')
  } else if (ours) {
    localStorage.setItem('m-accounts', JSON.stringify(seeded))
    localStorage.setItem('m-active', seeded[0]!.id)
  }
  if (!demo) localStorage.removeItem('m-millida-uid')

  // В собранном черновике общие куски исполняются раньше этого файла и успевают прочитать пустой список аккаунтов:
  // первый заход показывал вход вместо лобби (22.12.2026). Посев сменился — один раз перечитываем страницу.
  if (!firstRun && !import.meta.hot && before !== seen()) location.reload()

  // `?preview&newbie=1` — офлайн-ник, который ещё ни разу не входил в Millida: подарок новичка ведёт его на вход.
  if (firstRun || (!demo && new URLSearchParams(location.search).has('newbie'))) localStorage.removeItem('m-mil-ever')
  else localStorage.setItem('m-mil-ever', '1')
  // `&newbie=…` — первый вход: первые шаги с начала. Перезагрузка в той же вкладке — повторный запуск, «Заново» в углу — снова новичок.
  if (new URLSearchParams(location.search).has('newbie')) {
    const wipe = () => {
      for (const k of Object.keys(localStorage)) if (/^m-(first-steps|onb-done|newbie-|welcome-gift:|last-|lobby-mode|welcomed)/.test(k)) localStorage.removeItem(k)
      for (const k of Object.keys(sessionStorage)) if (k.startsWith('m-demo-')) sessionStorage.removeItem(k)
    }
    if (!sessionStorage.getItem('m-fs-tab')) {
      wipe()
      sessionStorage.setItem('m-fs-tab', '1')
    }
    const button = () => {
      const el = document.createElement('button')
      el.textContent = 'Заново'
      el.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:2147483647;padding:7px 11px;border:0;cursor:pointer;font:600 12px/1 ui-sans-serif,system-ui,sans-serif;color:rgba(255,255,255,.8);background:rgba(18,18,20,.72)'
      el.onclick = () => {
        wipe()
        location.reload()
      }
      document.body.appendChild(el)
    }
    if (document.body) button()
    else document.addEventListener('DOMContentLoaded', button, { once: true })
  } else localStorage.setItem('m-onb-done', '1')

  // Видно, что это не настоящий вход: маленькая неяркая плашка в углу.
  if (demo) {
    const mark = () => {
      if (document.getElementById('demo-mark')) return
      const el = document.createElement('div')
      el.id = 'demo-mark'
      el.textContent = new URLSearchParams(location.search).get('jan') === '1' ? 'Показ: с 1 января 2027' : 'Демо-вход'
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

  // `&open=skins&draft=<id>` — скин из редактора сайта, как по ссылке millida://skins?draft=….
  if (new URLSearchParams(location.search).get('draft'))
    void import('./state/skinDraft').then((m) => m.useSkinDraft.setState({ draft: m.parseSkinDraft(new URLSearchParams(location.search)) }))

  // `&open=rubies` — сразу открыть экран (скриншоты магазина без кликов).
  const open = new URLSearchParams(location.search).get('open')
  if (open && open !== 'plus' && open !== 'mine' && open !== 'shop') setTimeout(() => void import('./state/ui').then((m) => m.useUi.getState().setScreen(open as never)), 600)

  // `&mods=ask|install|failed` — окно модов сервера при входе (src/lib/demoServerMods.ts).
  const modsDemo = new URLSearchParams(location.search).get('mods')
  if (modsDemo) setTimeout(() => void import('./lib/demoServerMods').then((m) => m.showServerModsDemo(modsDemo)), 900)

  // `&gamechest=1|other` — сундук, купленный в игре (millida://chest).
  const gameChest = new URLSearchParams(location.search).get('gamechest')
  if (gameChest)
    setTimeout(() => {
      localStorage.setItem('m-millida-uid', 'demo0000000000000000me')
      const userId = gameChest === 'other' ? 'demo000000000000other' : 'demo0000000000000000me'
      void import('./state/gameChest').then((m) => m.useGameChest.setState({ link: { caseId: 'wings', requestId: 'demo-00000001', userId, nick: 'SlavaMine2', pid: 1 }, game: 'Выживание с друзьями' }))
    }, 2500)

  // `&crash=dup|culprit|added|unknown` opens the crash dialog with a repair (demoCrashInfo in src/lib/demo.ts);
  // `&crash=lib|none|many` — окно с выводом о виновнике, `&crash=guard-plan|guard-off|guard-sweep|guard-leaf` — уведомления самопочинки сборки (demoCrashGuard там же).
  const crashDemo = new URLSearchParams(location.search).get('crash')
  if (crashDemo)
    setTimeout(
      () =>
        void Promise.all([import('./lib/demo'), import('./state/crash')]).then(([d, c]) => {
          const info = d.demoCrashInfo(crashDemo)
          if (info) c.useCrash.getState().show(info)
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

  // Снимки компаньона: `&reward=big` — большая награда, `&ai=1` — ИИ-сборщик,
  // `&empty=friends|builds` — пустые списки (стор держится пустым).
  const q = new URLSearchParams(location.search)
  // `&ask=autostart|held` — вопросы, которые в приложении задаёт ядро: запуск с системой и приглашение друга.
  if (q.get('ask') === 'autostart')
    setTimeout(() => void import('./state/confirm').then((m) => m.uiChoice('Лаунчер будет ждать в трее и напомнит о сундуке и серии. Выключается в Настройках.', { title: 'Запускать вместе с системой?', confirmLabel: 'Включить', cancelLabel: 'Не нужно', danger: false })), 3000)
  if (q.get('ask') === 'held')
    setTimeout(() => void import('./state/confirm').then((m) => m.uiConfirm('«Наш выживач» · 3 играют', { title: 'Kirpich зовёт к себе', confirmLabel: 'Играть', cancelLabel: 'Позже', danger: false })), 3000)
  // `&first=move|play` — первый запуск: перенос (`&found=1…12` — сколько нашли) и выбор версии.
  const first = q.get('first')
  if (first) void import('./lib/demoFirst').then((m) => m.showFirstStart(first, Number(q.get('found') ?? 6)))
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
  // `&note=1` — карточки уведомлений: сообщение, друг начал играть, подарок.
  if (q.get('note') === '1')
    setTimeout(
      () =>
        void import('./state/chatNotify').then(({ pushChatNotify }) => {
          pushChatNotify({ uid: 'note-1', nick: 'Kirpich', text: 'Заходи, мы уже строим замок', kind: 'msg' })
          pushChatNotify({ uid: 'note-2', nick: 'Nastya_Lis', text: 'Играет на Cobblemon RU', kind: 'play', actionLabel: 'Зайти к нему', action: () => {} })
        }),
      3500,
    )
  if (empty === 'chat') void import('./state/friends').then((m) => setInterval(() => m.useFriends.setState({ chatWith: '', chatRoom: '' } as never), 200))
  if (empty === 'builds') void import('./state/profiles').then((m) => setInterval(() => m.useProfiles.setState({ profiles: [] }), 200))
  // `&builds=site` — полная полка сборок с названиями на языке показа: снимки для сайта (scripts/site-shots.mjs).
  if (q.get('builds') === 'site')
    void import('./state/profiles').then((m) => {
      const ru = (q.get('lang') ?? 'ru') === 'ru'
      const row = (name: [string, string], loader: string, version: string, icon: string) => ({ name: name[ru ? 0 : 1], version, loader, fabric: loader === 'fabric', icon })
      const block = (n: number, bg: string) => `/block-icons/Block${n}Millida.png#bg=${bg}`
      m.useProfiles.setState({
        profiles: [
          row(['Выживание', 'Survival'], 'fabric', '1.21.4', '/build-icons/grass.png#bg=1f3b22'),
          row(['Техно', 'Tech'], 'forge', '1.20.1', block(30, '16304a')),
          row(['Скайблок', 'Skyblock'], 'forge', '1.20.1', block(12, '2a1f45')),
          row(['Приключения', 'Adventures'], 'forge', '1.19.2', block(25, '3b321c')),
          row(['Магия', 'Magic'], 'forge', '1.20.1', block(22, '2b1540')),
          row(['Хардкор', 'Hardcore'], 'fabric', '1.21.1', block(19, '3f1616')),
          row(['С друзьями', 'With friends'], 'neoforge', '1.21.1', block(38, '40261a')),
          row(['PvP 1.8.9', 'PvP 1.8.9'], 'forge', '1.8.9', block(20, '123c42')),
          row(['Стройка', 'Building'], 'fabric', '1.21.11', block(51, '33241a')),
          row(['Подземелья', 'Dungeons'], 'forge', '1.20.1', block(45, '25282e')),
          row(['Ферма', 'Farming'], 'fabric', '1.21.4', block(36, '3d2f14')),
          row(['Космос', 'Space'], 'neoforge', '1.21.1', block(23, '1b1838')),
        ],
      })
    })
}

// Тишина при разработке: VITE_NO_MUSIC=1 в .env.local выключает автозапуск
// плеера. Игрокам ничего не меняет — ветка есть только в dev.
if (import.meta.env.DEV && import.meta.env.VITE_NO_MUSIC === '1') {
  localStorage.setItem('m-mus-auto', '0')
}

export {}

// `?preview=user&open=shop|profile` — сразу нужный экран (показ владельцу в браузере, 18.12.2026).
if (import.meta.env.DEV) {
  const open = new URLSearchParams(location.search).get('open')
  if (open === 'servers') setTimeout(() => void import('./state/ui').then((m) => m.setScreen('servers')), 2500)
  if (open === 'rooms') setTimeout(() => void import('./state/party').then((m) => m.usePartyStore.getState().set({ roomsOpen: true })), 2500)
  if (open === 'invite') setTimeout(() => void Promise.all([import('./state/ui'), import('./components/friends/friendsView')]).then(([ui, f]) => (ui.setScreen('friends'), f.pickFriendsTab('invite'))), 2500)
  if (open === 'friends') setTimeout(() => void import('./state/ui').then((m) => m.setScreen('friends')), 2500)
  // `open=shop-set` — магазин, раздел «Наборы», первый набор уже выбран.
  if (open === 'shop-set')
    setTimeout(() => {
      void import('./lib/openShopAt').then((m) => m.openShopAt('shop-sets'))
      let n = 0
      const t = window.setInterval(() => {
        const b = document.querySelector<HTMLElement>('#shop-sets .sic-pick')
        if (b) (b.click(), window.clearInterval(t))
        else if (++n > 40) window.clearInterval(t)
      }, 500)
    }, 2500)
  if (open === 'catalog') setTimeout(() => void import('./state/ui').then((m) => m.setScreen('mods')), 2500)
  // «Гардероб»: старые open= ведут в нужную кнопку (Предметы · Скины · Мои вещи) и якорь внутри.
  if (open === 'skins') setTimeout(() => void import('./lib/openShopAt').then((m) => m.openShopAt('shop-skins')), 2500)
  if (open === 'mine') setTimeout(() => void import('./lib/openShopAt').then((m) => m.openShopAt('shop-items-mine')), 2500)
  if (open === 'plus') setTimeout(() => void import('./state/ui').then((m) => m.setScreen('plus')), 2500)
  // Магазин — первым же экраном: раньше он открывался через 2,5 с после лобби, и показ казался медленнее лаунчера.
  if (open === 'shop') void Promise.all([import('./state/ui'), import('./screens/registry')]).then(([ui, r]) => (r.preloadScreen('rubies'), ui.setScreen('rubies')))
  if (open === 'profile') setTimeout(() => void import('./state/profileView').then((m) => m.openOwnProfile()), 2500)
}

// `&topup=1` — сразу окно пополнения рубинов (показ владельцу, 18.12.2026).
if (import.meta.env.DEV && new URLSearchParams(location.search).get('topup') === '1') {
  setTimeout(() => void import('./state/rubyTopup').then((m) => m.openRubyTopup()), 3200)
}

// `&inst=1` — в лобби карточки загрузок и сообщение разом: они выходят в одном углу и ложились друг на друга (25.12.2026).
if (import.meta.env.DEV && new URLSearchParams(location.search).get('inst') === '1') {
  setTimeout(() => {
    void import('./state/installs').then(({ useInstalls }) => {
      const base = { label: '', msg: '', pct: 100 }
      useInstalls.setState({ tasks: { a: { ...base, key: 'a', title: 'Косметика', state: 'done' }, b: { ...base, key: 'b', title: 'Sodium', state: 'run', pct: 42, msg: 'Скачиваем' } } })
    })
    setTimeout(() => void import('./state/ui').then((m) => m.showToast('Игра запущена')), 1500)
  }, 4000)
}

// Только DEV: замер карточек (`window.__perf`, с `&perf`: сам он ходит по странице 50 раз в секунду и портил замеры покоя) и `&tab=mine&cat=Питомцы` — «Мои вещи» с нужной категорией.
if (import.meta.env.DEV) {
  const q2 = new URLSearchParams(location.search)
  if (q2.has('perf')) void import('./lib/shopPerf').then((m) => m.startShopPerf())
  const pickCat = () => {
    const want = q2.get('cat')
    if (!want) return
    let n = 0
    const t = window.setInterval(() => {
      const b = [...document.querySelectorAll<HTMLElement>('.si-chips button')].find((x) => x.textContent?.includes(want))
      if (b) (b.click(), window.clearInterval(t))
      else if (++n > 60) window.clearInterval(t)
    }, 400)
  }
  if (q2.get('tab') === 'mine') {
    setTimeout(() => {
      void import('./state/shopTab').then((m) => m.useShopTab.getState().setTab('mine'))
      pickCat()
    }, 4000)
  } else if (q2.get('cat')) setTimeout(pickCat, 4500)
}

// Только DEV: `&bake` — съёмка вещей для пачки картинок (scripts/item-art-pack.mjs).
if (import.meta.env.DEV && new URLSearchParams(location.search).has('bake')) void import('./lib/packBake').then(({ packBake }) => Object.assign(window, { __bake: packBake }))

// Только DEV: `&sec=shop-items|shop-sets|shop-cases` — магазин, сразу нужный раздел.
if (import.meta.env.DEV) {
  const sec = new URLSearchParams(location.search).get('sec')
  if (sec) setTimeout(() => void import('./lib/openShopAt').then((m) => m.openShopAt(sec)), 3000)
}
