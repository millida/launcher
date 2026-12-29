import { beforeEach, describe, expect, mock, setSystemTime, test } from 'bun:test'

// Очередь телеметрии: гонка отправок, дубли после init, штамп времени и
// версии, один app_exit на страницу, trackFailure (bughunt 25.09.2026).
const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
  configurable: true,
})
const listeners: Record<string, Array<() => void>> = {}
Object.defineProperty(globalThis, 'window', {
  value: {
    addEventListener: (t: string, fn: () => void) => void (listeners[t] ||= []).push(fn),
    setInterval: () => 1,
    screen: { width: 1920, height: 1080 },
  },
  configurable: true,
})
Object.defineProperty(globalThis, 'document', {
  value: { addEventListener: (t: string, fn: () => void) => void (listeners['doc:' + t] ||= []).push(fn), hidden: false },
  configurable: true,
})
Object.defineProperty(globalThis, 'location', { value: { hash: '' }, configurable: true, writable: true })

type Batch = { events: Array<{ type: string; at?: number; appVersion?: string; data?: Record<string, unknown> }> }
const sent: Batch[] = []
let release: Array<(ok: boolean) => void> = []
let manual = false
/// What the core says about the disk; null means the core does not answer (the usual case in these tests).
let disk: string | null = null
/// Что ушло в файл настроек ядра (долговечные ключи).
const prefWrites: Array<[string, string]> = []
/// Содержимое файла настроек ядра, как его отдаёт uiPrefs.
let diskPrefs: Record<string, string> = {}
const remembered: Array<[string, unknown]> = []
const forgets: unknown[] = []
let forgetFails = false
let sendFails = false
/// What the core's socket answers to a launcher beat; 'http' is a server that does not take socket beats yet.
let socketAnswer: 'sent' | 'same' | 'http' | 'throw' = 'http'
const httpBeats: unknown[] = []

mock.module('../ipc/tauri', () => ({ hasTauri: () => true }))
mock.module('../ipc/commands', () => ({
  appVersion: async () => '2.0.1',
  setGameTelemetry: async () => {},
  uiPrefs: async () => diskPrefs,
  setUiPref: async (k: string, v: string) => void prefWrites.push([k, v]),
  rememberInstallId: async () => {},
  rememberBeat: async (path: string, body: unknown) => void remembered.push([path, body]),
  realtimeBeat: async () => {
    if (socketAnswer === 'throw') throw new Error('core without the command')
    return socketAnswer
  },
  deviceSpecs: async () => ({ os: 'windows', os_version: '11', arch: 'x86_64' }),
  diskKind: async () => {
    if (disk === null) throw new Error('no core')
    return disk
  },
  millidaApi: (path: string, _m: string, body: Batch) => {
    if (path === '/launcher/telemetry/forget') {
      forgets.push(JSON.parse(JSON.stringify(body)))
      return forgetFails ? Promise.reject(new Error('offline')) : Promise.resolve({})
    }
    if (path === '/launcher/heartbeat') httpBeats.push(body)
    if (path !== '/launcher/telemetry') return Promise.resolve({})
    sent.push(JSON.parse(JSON.stringify(body)))
    if (sendFails) return Promise.reject(new Error('http 503'))
    if (!manual) return Promise.resolve({})
    return new Promise((res, rej) => release.push((ok) => (ok ? res({}) : rej(new Error('offline')))))
  },
}))
mock.module('./api', () => ({ LAUNCHER_API: 'http://x', apiHeaders: () => ({}) }))
mock.module('./gpu', () => ({ detectGpu: () => 'gpu' }))

const T = await import('./telemetry')
const tick = () => new Promise((r) => setTimeout(r, 0))
const types = (b: Batch) => b.events.map((e) => e.type)

describe('очередь телеметрии', () => {
  beforeEach(() => {
    T.__resetTelemetryForTests()
    store.clear()
    sent.length = 0
    release = []
    manual = false
    disk = null
    forgets.length = 0
    forgetFails = false
    sendFails = false
    setSystemTime()
    for (const k of Object.keys(listeners)) delete listeners[k]
    ;(globalThis as { location: { hash: string } }).location.hash = ''
  })

  test('параллельные flush не шлют пачку дважды и не теряют события', async () => {
    manual = true
    T.track('ui_click', { a: 1 })
    T.track('ui_click', { a: 2 })
    const first = T.flushTelemetry()
    T.track('ui_click', { a: 3 })
    const second = T.flushTelemetry()
    await tick()
    expect(sent.length).toBe(1)
    expect(sent[0].events.length).toBe(2)
    release.shift()!(true)
    await tick()
    await tick()
    // Второй вызов попросил ещё круг — уходит только третье событие.
    expect(sent.length).toBe(2)
    expect(sent[1].events.map((e) => e.data?.a)).toEqual([3])
    release.shift()!(true)
    await Promise.all([first, second])
    expect(store.get('m-telemetry-queue')).toBeUndefined()
  })

  test('события до init не дублируются и сохранённая очередь не затирается', async () => {
    store.set('m-telemetry-queue', JSON.stringify([{ type: 'app_exit', at: 1 }]))
    T.track('screen_view', { screen: 'home' })
    await T.initTelemetry(100)
    await tick()
    const all = sent.flatMap(types)
    expect(all.filter((t) => t === 'screen_view').length).toBe(1)
    expect(all.filter((t) => t === 'app_exit').length).toBe(1)
    expect(all.filter((t) => t === 'app_start').length).toBe(1)
  })

  // Окно пересобирается из трея и после игры: это не запуск лаунчера, а его дашборды
  // и время холодного старта не должны смешиваться с открытием прогретого окна.
  test('пересобранное окно не считается запуском лаунчера', async () => {
    await T.initTelemetry(250, true)
    await tick()
    const ev = sent.flatMap((b) => b.events)
    expect(ev.some((e) => e.type === 'app_start')).toBe(false)
    expect(ev.find((e) => e.type === 'perf' && e.data?.what === 'window_reopen')).toBeDefined()
  })

  test.each([
    ['classic', 'classic'],
    ['lobby', 'lobby'],
    [null, 'lobby'],
    ['neon', 'lobby'],
  ])('раскладка окна %p уходит в устройстве как %p', async (stored, expected) => {
    if (stored !== null) store.set('m-layout', stored)
    T.track('ui_click', {})
    await T.flushTelemetry()
    expect((sent[0] as unknown as { device: { layout: string } }).device.layout).toBe(expected)
  })

  test.each([
    ['[{"id":"m","nick":"Notch","kind":"microsoft"},{"id":"o","nick":"Alex","kind":"offline"}]', true],
    ['[{"id":"o","nick":"Alex","kind":"offline"}]', false],
    [null, false],
    ['not json', false],
  ])('аккаунты %p: лицензия в устройстве %p', async (accounts, expected) => {
    if (accounts !== null) store.set('m-accounts', accounts)
    T.track('ui_click', {})
    await T.flushTelemetry()
    expect((sent[0] as unknown as { device: { license: boolean } }).device.license).toBe(expected)
  })

  test('каждое событие со временем и версией, которая его записала', async () => {
    const before = Date.now()
    T.track('ui_click', {})
    await T.initTelemetry(1)
    await tick()
    const ev = sent.flatMap((b) => b.events)
    expect(ev.every((e) => typeof e.at === 'number' && e.at! >= before)).toBe(true)
    expect(ev.every((e) => e.appVersion === '2.0.1')).toBe(true)
    // Событие прошлой версии из сохранённой очереди свою версию не теряет.
    T.__resetTelemetryForTests()
    sent.length = 0
    store.set('m-telemetry-queue', JSON.stringify([{ type: 'game_exit', at: 5, appVersion: '1.0.115' }]))
    await T.initTelemetry(1)
    await tick()
    expect(sent.flatMap((b) => b.events).find((e) => e.type === 'game_exit')?.appVersion).toBe('1.0.115')
  })

  test('app_exit — один на страницу, повторный init слушателей не добавляет', async () => {
    await T.initTelemetry(1)
    await T.initTelemetry(1)
    expect(listeners.pagehide.length).toBe(1)
    listeners.beforeunload[0]()
    listeners.pagehide[0]()
    listeners.pagehide[0]()
    T.trackAppExit()
    await tick()
    expect(sent.flatMap(types).filter((t) => t === 'app_exit').length).toBe(1)
  })

  test('отменённый выход забирает свой app_exit назад', async () => {
    manual = true
    await T.initTelemetry(1)
    listeners.beforeunload[0]()
    T.cancelAppExit()
    release.forEach((r) => r(true))
    await tick()
    manual = false
    await T.flushTelemetry()
    expect(sent.flatMap(types)).not.toContain('app_exit')
    // И может случиться позже по-настоящему.
    T.trackAppExit()
    await tick()
    expect(sent.flatMap(types)).toContain('app_exit')
  })

  test('окно оверлея ничего не пишет в общую очередь', () => {
    ;(globalThis as { location: { hash: string } }).location.hash = '#overlay'
    T.track('ui_click', {})
    expect(store.get('m-telemetry-queue')).toBeUndefined()
  })

  test('trackFailure: класс, чистый текст, без повторов и без отмен', async () => {
    expect(T.trackFailure('launch', 'Запуск отменён')).toBe(null)
    expect(T.trackFailure('login', 'unauthorized')).toBe(null)
    const kind = T.trackFailure('updater', new Error('нет связи (operation timed out) C:/Users/Вася/x Bearer abc.def'), { step: 'boot' })
    expect(kind).toBe('network_timeout')
    T.trackFailure('updater', new Error('нет связи (operation timed out) C:/Users/Вася/x Bearer abc.def'), { step: 'boot' })
    await T.flushTelemetry()
    const errs = sent.flatMap((b) => b.events).filter((e) => e.type === 'error')
    expect(errs.length).toBe(1)
    expect(errs[0].data).toMatchObject({ where: 'updater', kind: 'network_timeout', step: 'boot' })
    const code = String(errs[0].data?.code)
    expect(code).not.toContain('Вася')
    expect(code).not.toContain('abc.def')
  })

  // Вошедший лаунчер шлёт стук телеметрии внутри стука присутствия: тело то же,
  // частоту и отказ от телеметрии соблюдает тот же liveBeatPayload.
  test('тело стука лаунчера собирается с устройством, повтор раньше срока — пусто', async () => {
    const first = await T.liveBeatPayload('playing', { build: 'b', mc: '1.21.1', server: 'mc.example' }, true)
    expect(first?.installId).toBeTruthy()
    expect(first).toMatchObject({ status: 'playing', os: 'windows', mc: '1.21.1', server: 'mc.example' })
    expect(await T.liveBeatPayload('playing', {})).toBeNull()
  })

  test('выключенная телеметрия не уезжает и внутри стука присутствия', async () => {
    T.setTelemetryEnabled(false)
    expect(await T.liveBeatPayload('idle', {}, true)).toBeNull()
    T.setTelemetryEnabled(true)
  })

  test('ядро получает стук онлайна и после недавнего стука, иначе вошедший лаунчер без окна пропадёт из счётчика', async () => {
    remembered.length = 0
    await T.liveBeatPayload('playing', {}, true)
    await T.rememberLiveBeat('playing', { build: 'b', mc: '1.21.1', server: 'mc.example' })
    expect(remembered).toHaveLength(1)
    expect(remembered[0]![0]).toBe('/launcher/heartbeat')
    expect(remembered[0]![1]).toMatchObject({ status: 'playing', build: 'b', mc: '1.21.1', server: 'mc.example' })
    expect((remembered[0]![1] as { installId?: string }).installId).toBeTruthy()
  })

  test('выключенная телеметрия не передаёт ядру стук онлайна', async () => {
    remembered.length = 0
    T.setTelemetryEnabled(false)
    await T.rememberLiveBeat('idle', {})
    expect(remembered).toHaveLength(0)
    T.setTelemetryEnabled(true)
  })

  test('a server or core without socket beats gets the HTTP beat exactly as before', async () => {
    for (const answer of ['http', 'throw'] as const) {
      socketAnswer = answer
      httpBeats.length = 0
      await T.liveBeat('idle', {}, true)
      expect(httpBeats, answer).toHaveLength(1)
    }
    socketAnswer = 'http'
  })

  test('a socket that carries the state leaves no HTTP beat, and the core still remembers the body', async () => {
    for (const answer of ['sent', 'same'] as const) {
      socketAnswer = answer
      httpBeats.length = 0
      remembered.length = 0
      await T.liveBeat('playing', { build: 'b' }, true)
      expect(httpBeats, answer).toHaveLength(0)
      expect(remembered[0]?.[1], answer).toMatchObject({ status: 'playing', build: 'b' })
    }
    socketAnswer = 'http'
  })

  // Отказ от статистики просит сервер забыть уже отправленное: иначе «удалить свои данные» нельзя.
  test('отказ от телеметрии просит сервер забыть эту установку', async () => {
    const id = T.installId()
    T.setTelemetryEnabled(false)
    await tick()
    await tick()
    expect(forgets).toEqual([{ installId: id }])
    expect(store.get('m-telemetry-forget')).toBeUndefined()
    T.setTelemetryEnabled(true)
  })

  // Без сети в момент отказа просьба не теряется, а уходит при следующем запуске.
  test('неудавшаяся просьба забыть повторяется при следующем запуске', async () => {
    forgetFails = true
    T.setTelemetryEnabled(false)
    await tick()
    await tick()
    expect(store.get('m-telemetry-forget')).toBe('1')
    forgetFails = false
    forgets.length = 0
    await T.initTelemetry(100)
    await tick()
    await tick()
    expect(forgets.length).toBe(1)
    expect(store.get('m-telemetry-forget')).toBeUndefined()
    T.setTelemetryEnabled(true)
  })

  // Включил обратно до повтора — забывать уже нечего просить: данные снова собираются с согласия.
  test('включённая обратно статистика снимает отложенную просьбу забыть', async () => {
    forgetFails = true
    T.setTelemetryEnabled(false)
    await tick()
    T.setTelemetryEnabled(true)
    forgetFails = false
    forgets.length = 0
    await T.initTelemetry(100)
    await tick()
    expect(forgets.length).toBe(0)
    expect(store.get('m-telemetry-forget')).toBeUndefined()
  })

  test('отказ от телеметрии чистит сохранённую очередь', () => {
    T.track('ui_click', {})
    expect(store.get('m-telemetry-queue')).toBeDefined()
    T.setTelemetryEnabled(false)
    expect(store.get('m-telemetry-queue')).toBeUndefined()
    T.track('ui_click', {})
    expect(store.get('m-telemetry-queue')).toBeUndefined()
    T.setTelemetryEnabled(true)
  })

  // Переустановка и выход из трея обнуляют localStorage, а отказ от статистики
  // обязан пережить это: его зеркало лежит в файле ядра, и с диска оно главнее.
  test('отказ от телеметрии записывается и в файл настроек ядра', async () => {
    const { flushPrefs } = await import('./prefs')
    prefWrites.length = 0
    T.setTelemetryEnabled(false)
    await flushPrefs()
    expect(prefWrites).toContainEqual(['m-telemetry-off', '1'])
    T.setTelemetryEnabled(true)
    await flushPrefs()
    expect(prefWrites).toContainEqual(['m-telemetry-off', '0'])
  })

  test('после переустановки отказ от телеметрии возвращается из файла ядра', async () => {
    const { hydratePrefs } = await import('./prefs')
    store.delete('m-telemetry-off')
    diskPrefs = { 'm-telemetry-off': '1' }
    await hydratePrefs()
    diskPrefs = {}
    expect(T.telemetryEnabled()).toBe(false)
    T.setTelemetryEnabled(true)
  })

  // Самолечение открывает окно с чистым профилем: localStorage пуст, и окно заводило второй номер (25.12.2026).
  test('окно с чистым профилем берёт номер установки у ядра, а не заводит новый', async () => {
    const { hydratePrefs } = await import('./prefs')
    const own = store.get('m-install-id')
    store.delete('m-install-id')
    diskPrefs = { 'm-install-id': 'kept-by-the-core' }
    await hydratePrefs()
    diskPrefs = {}
    expect(T.installId()).toBe('kept-by-the-core')
    if (own) store.set('m-install-id', own)
    else store.delete('m-install-id')
  })

  test('тип диска уходит одним словом и один раз на версию', async () => {
    disk = 'hdd'
    await T.initTelemetry(1)
    await tick()
    await tick()
    await T.flushTelemetry()
    const perf = () => sent.flatMap((b) => b.events).filter((e) => e.type === 'perf' && e.data?.what === 'disk')
    expect(perf().map((e) => e.data?.kind), 'один замер диска с ответом ядра').toEqual(['hdd'])
    expect(store.get('m-disk-kind')).toBe('2.0.1:hdd')
    // Второй запуск той же версии диск уже не спрашивает и не шлёт.
    T.__resetTelemetryForTests()
    sent.length = 0
    disk = 'ssd'
    await T.initTelemetry(1)
    await tick()
    await tick()
    await T.flushTelemetry()
    expect(perf().length, 'на той же версии повтора нет').toBe(0)
    // Новая версия лаунчера — новый замер (диск могли сменить).
    store.set('m-disk-kind', '2.0.0:hdd')
    T.__resetTelemetryForTests()
    await T.initTelemetry(1)
    await tick()
    await tick()
    await T.flushTelemetry()
    expect(perf().map((e) => e.data?.kind)).toEqual(['ssd'])
  })

  test('без ответа ядра и при выключенной статистике замера диска нет', async () => {
    await T.initTelemetry(1)
    await tick()
    await tick()
    await T.flushTelemetry()
    expect(sent.flatMap((b) => b.events).some((e) => e.data?.what === 'disk')).toBe(false)
    expect(store.get('m-disk-kind')).toBeUndefined()
    T.__resetTelemetryForTests()
    store.set('m-telemetry-off', '1')
    disk = 'ssd'
    await T.reportDiskKind()
    expect(store.get('m-disk-kind'), 'статистика выключена — ядро даже не спрашивают').toBeUndefined()
  })

  const T0 = Date.parse('2026-11-28T12:00:00Z')

  // failed batches in a row -> when the next one may leave. Math.random is pinned: 1 gives the ceiling of each pause, 0 its floor.
  const withRandom = async (value: number, run: () => Promise<void>) => {
    const real = Math.random
    Math.random = () => value
    try {
      await run()
    } finally {
      Math.random = real
    }
  }

  test('пауза после неудачной пачки растёт вдвое: верх окна — два, четыре периода, затем потолок в полчаса; доставленная пачка снимает её сразу', () =>
    withRandom(1, async () => {
      sendFails = true
      setSystemTime(T0)
      T.track('ui_click', { a: 1 })
      await T.flushTelemetry()
      expect(sent.length).toBe(1)
      await T.flushTelemetry()
      expect(sent.length, 'a flush during the pause must stay home: the 28.11 storm was repeats without a pause').toBe(1)
      const steps: Array<[number, number]> = [
        [600_000, 2],
        [1_200_000, 3],
        [1_800_000, 4],
      ]
      let at = T0
      for (const [pause, after] of steps) {
        setSystemTime(at + pause - 1_000)
        await T.flushTelemetry()
        expect(sent.length, `still paused a second before ${pause / 1000} s: the pause must keep growing`).toBe(after - 1)
        if (after === 4) sendFails = false
        at += pause + 1
        setSystemTime(at)
        await T.flushTelemetry()
        expect(sent.length, `the batch leaves once ${pause / 1000} s are over`).toBe(after)
      }
      T.track('ui_click', { a: 2 })
      await T.flushTelemetry()
      expect(sent.length, 'a delivered batch lifts the pause at once').toBe(5)
    }))

  test('пауза не короче периода и не длиннее получаса', () =>
    withRandom(0, async () => {
      sendFails = true
      setSystemTime(T0)
      T.track('ui_click', { a: 1 })
      await T.flushTelemetry()
      setSystemTime(T0 + 299_000)
      await T.flushTelemetry()
      expect(sent.length, 'no retry before the 5-minute period: a failed batch waits for its regular slot').toBe(1)
      setSystemTime(T0 + 300_001)
      await T.flushTelemetry()
      expect(sent.length, 'the floor is one period').toBe(2)
      expect(T.TELEMETRY_PAUSE_CAP_MS).toBe(30 * 60_000)
    }))

  test('переполненная очередь во время паузы режет старое, а не шлёт залпом', async () => {
    sendFails = true
    setSystemTime(T0)
    T.track('ui_click', { i: -1 })
    await T.flushTelemetry()
    expect(sent.length).toBe(1)
    for (let i = 0; i < 250; i++) T.track('ui_click', { i })
    await tick()
    await tick()
    expect(sent.length, 'every event over the limit used to fire one more batch at the ailing API').toBe(1)
    const saved = JSON.parse(store.get('m-telemetry-queue')!) as Array<{ data: { i: number } }>
    expect(saved.length).toBe(200)
    expect(saved[saved.length - 1]!.data.i, 'the newest event is kept').toBe(249)
    expect(saved[0]!.data.i, 'the oldest events give way').toBe(50)
  })
})
