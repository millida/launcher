import { expect, test } from 'bun:test'
import { POLL_AFTER_WAIT_MS, POLL_BASE_MS, pollDelayMs } from './pollPace'
import {
  BEAT_FALLBACK_FLOOR_MS,
  BEAT_FALLBACK_SPREAD_MS,
  CALL_FALLBACK_SPREAD_MS,
  CATCH_UP_SPREAD_MS,
  FALLBACK_FLOOR_MS,
  FALLBACK_SPREAD_MS,
  RECONNECT_CEILING_MS,
  STABLE_LINK_MS,
  downSinceOnDrop,
  OUTAGE_RETRY_CAP_MS,
  RECONNECT_FLOOR_MAX_MS,
  RECONNECT_FLOOR_MIN_MS,
  SOCKET_PATIENCE_MS,
  LOGIN_SAFETY_POLL_MS,
  PURCHASE_LIVE_SAFETY_MS,
  REALTIME_SOCKET_URL,
  carriesData,
  beatFallbackDelayMs,
  callFallbackDelayMs,
  catchUpDelayMs,
  catchUpListeners,
  fallbackDelayMs,
  friendsPollDelayMs,
  friendsPollWait,
  loginPollDelayMs,
  loginPushed,
  needsCatchUp,
  outlastedPatience,
  ownSocketUrl,
  partyPollEveryMs,
  safetyDue,
  safetyPollMs,
  safetyRefresh,
  staleParty,
  pokeGate,
  pokeTopic,
  presenceModeAfter,
  presenceRollback,
  purchaseWaitMs,
  readLoginChannel,
  readRealtimeGrant,
  reconnectFloorMs,
  readRelayMessage,
  realtimePaceMs,
  realtimeTokenPath,
  refreshDue,
  roomInvitesLive,
  ROOM_INVITES_POLL_MS,
  socketPresence,
  type RealtimeTopic,
  type ServerSub,
} from './realtimePace'

const half = () => 0.5

// Вход → вердикт. Токен сокета уходит только на наш адрес: иначе подменённый
// ответ увёл бы его на чужой хост, а выключенный realtime не должен подключаться.
const grants: Array<[string, unknown, boolean]> = [
  ['сервер выключил realtime', { enabled: false }, false],
  ['пустой ответ', null, false],
  ['без токена', { enabled: true, url: 'wss://api.millida.net/v2/realtime/connection/websocket' }, false],
  ['пустой токен', { enabled: true, url: 'wss://api.millida.net/x', token: '' }, false],
  ['чужой хост', { enabled: true, url: 'wss://evil.example/ws', token: 'jwt' }, false],
  ['похожий хост', { enabled: true, url: 'wss://api.millida.net.evil.example/ws', token: 'jwt' }, false],
  ['без шифрования', { enabled: true, url: 'ws://api.millida.net/ws', token: 'jwt' }, false],
  ['свой порт', { enabled: true, url: 'wss://api.millida.net:8000/ws', token: 'jwt' }, false],
  ['логин в адресе', { enabled: true, url: 'wss://a:b@api.millida.net/ws', token: 'jwt' }, false],
  ['мусор вместо адреса', { enabled: true, url: 'не адрес', token: 'jwt' }, false],
  ['enabled строкой', { enabled: 'true', url: 'wss://api.millida.net/ws', token: 'jwt' }, false],
  ['настоящий ответ', { enabled: true, url: 'wss://api.millida.net/v2/realtime/connection/websocket', token: 'jwt' }, true],
]

for (const [name, input, enabled] of grants) {
  test(`токен: ${name}`, () => {
    expect(readRealtimeGrant(input).enabled).toBe(enabled)
  })
}

test('адрес анонимного сокета входа проходит ту же проверку хоста, что и выданный сервером', () => {
  expect(ownSocketUrl(REALTIME_SOCKET_URL)).toBe(REALTIME_SOCKET_URL)
})

// Вход → вердикт для параметров токена: сервер молча выбрасывает неверный
// параметр, поэтому неверный не отправляется вовсе, а верные доходят все.
const tokenPaths: Array<[string, Parameters<typeof realtimeTokenPath>[0], string]> = [
  ['старый сервер ничего не ждёт: без данных путь прежний', {}, '/realtime/token'],
  [
    'все три поля уходят',
    { installId: 'abcd-1234_EFGH', version: '2.0.0', os: 'windows' },
    '/realtime/token?installId=abcd-1234_EFGH&v=2.0.0&os=windows',
  ],
  ['телеметрия выключена: без installId', { installId: null, version: '2.0.0', os: 'linux' }, '/realtime/token?v=2.0.0&os=linux'],
  ['короткий installId не уходит', { installId: 'abc', version: '2.0.0', os: 'macos' }, '/realtime/token?v=2.0.0&os=macos'],
  [
    'installId с чужими символами не уходит',
    { installId: 'abcd/../1234', os: 'macos' },
    '/realtime/token?os=macos',
  ],
  ['версия с пробелом не уходит', { version: '2.0 beta', os: 'linux' }, '/realtime/token?os=linux'],
  ['версия длиннее 32 не уходит', { version: '1'.repeat(33), os: 'linux' }, '/realtime/token?os=linux'],
  ['неизвестная ОС не уходит', { version: '2.0.0+build.7', os: 'android' }, '/realtime/token?v=2.0.0%2Bbuild.7'],
]

for (const [name, info, path] of tokenPaths) {
  test(`путь токена: ${name}`, () => {
    expect(realtimeTokenPath(info)).toBe(path)
  })
}

// Пинок принимается только из личного канала и только с известной темой.
const pokes: Array<[string, unknown, unknown, ReturnType<typeof pokeTopic>]> = [
  ['друзья', 'personal:#42', { t: 'friends' }, 'friends'],
  ['статус друга: сервер шлёт его отдельно от сообщений', 'personal:#42', { t: 'presence' }, 'presence'],
  ['звонки', 'personal:#42', { t: 'calls' }, 'calls'],
  ['статус сервера хостинга', 'personal:#42', { t: 'hosting' }, 'hosting'],
  ['счётчики сайта', 'personal:#42', { t: 'inbox' }, 'inbox'],
  ['рубины, PLUS или купленная косметика', 'personal:#42', { t: 'account' }, 'account'],
  ['«печатает» в группе — новая тема контракта', 'personal:#42', { t: 'rooms', typing: { roomId: 'g1', from: 'u1', until: 5 } }, 'rooms'],
  ['пати', 'personal:#42', { t: 'party', partyId: 'p1', rev: 3 }, 'party'],
  ['приглашение в комнату: без этой темы баннер ждёт страховочного опроса', 'personal:#42', { t: 'roomInvites' }, 'roomInvites'],
  ['неизвестная тема', 'personal:#42', { t: 'wallet' }, null],
  ['чужой канал', 'news', { t: 'friends' }, null],
  ['канал присутствия не пинает темы', 'lp:3', { t: 'presence' }, null],
  ['без данных', 'personal:#42', null, null],
]

for (const [name, channel, data, topic] of pokes) {
  test(`пинок: ${name}`, () => {
    expect(pokeTopic(channel, data)).toBe(topic)
  })
}

// Вход → вердикт: публикация с данными применяется сама, и слушатели, которые
// умеют только перезапрашивать, молчат. Толчок без данных (старый сервер) обязан
// дать один запрос, иначе изменение так и не дойдёт до экрана.
const carried: Array<[string, RealtimeTopic, unknown, boolean]> = [
  ['статус друга с данными', 'presence', { t: 'presence', u: { id: 'u1', status: 'online', server: null, at: 1 } }, true],
  ['статус друга толчком (старый сервер)', 'presence', { t: 'presence' }, false],
  ['статус друга с битым статусом — перезапрос', 'presence', { t: 'presence', u: { id: 'u1', status: 'away' } }, false],
  ['«печатает» с данными', 'friends', { t: 'friends', typing: { from: 'u1', until: 5 } }, true],
  ['сообщение толчком', 'friends', { t: 'friends' }, false],
  ['«печатает» без until — перезапрос', 'friends', { t: 'friends', typing: { from: 'u1' } }, false],
  ['аккаунт всегда толчок', 'account', { t: 'account' }, false],
  ['звонки разбирает свой слушатель, перезапрос не глушится', 'calls', { t: 'calls', e: {} }, false],
  ['«печатает» в группе применяется без запроса', 'rooms', { t: 'rooms', typing: { roomId: 'g1', from: 'u1', until: 5 } }, true],
  ['«печатает» в группе без комнаты — не данные', 'rooms', { t: 'rooms', typing: { from: 'u1', until: 5 } }, false],
  ['пати всегда перечитывается: rev не заменяет ответ /party', 'party', { t: 'party', partyId: 'p1', rev: 3 }, false],
]

for (const [name, topic, data, want] of carried) {
  test(`данные в публикации: ${name}`, () => {
    expect(carriesData(topic, data)).toBe(want)
  })
}

const sub = (channel: string, recovered = false): ServerSub => ({ channel, recovered })

const URL_OK = 'wss://api.millida.net/v2/realtime/connection/websocket'

// Вход → вердикт: таймер HTTP-сердцебиения можно остановить, только если последний
// токен прямо разрешил присутствие по сокету. Старый сервер поля не знает — таймер
// обязан остаться, иначе игрок пропадёт у друзей и перестанут идти часы.
const grantPresence: Array<[string, unknown, boolean]> = [
  ['раскатка включила присутствие', { enabled: true, url: URL_OK, token: 'jwt', presence: true }, true],
  ['раскатка не включила', { enabled: true, url: URL_OK, token: 'jwt', presence: false }, false],
  ['старый сервер без поля', { enabled: true, url: URL_OK, token: 'jwt' }, false],
  ['presence строкой не считается', { enabled: true, url: URL_OK, token: 'jwt', presence: 'true' }, false],
]

for (const [name, input, want] of grantPresence) {
  test(`присутствие в токене: ${name}`, () => {
    const g = readRealtimeGrant(input)
    expect(g.enabled && g.presence).toBe(want)
  })
}

// Вход → вердикт для режима присутствия: каждый токен решает заново (доля раскатки
// меняется на сервере в любой момент), публикация отката выключает режим сразу.
const modes: Array<[string, Parameters<typeof presenceModeAfter>[0], boolean]> = [
  ['токен с presence:true', { kind: 'grant', presence: true }, true],
  ['токен без присутствия (старый сервер или вне доли)', { kind: 'grant', presence: false }, false],
  ['откат из lp: — сразу на HTTP', { kind: 'rollback' }, false],
]

for (const [name, event, want] of modes) {
  test(`режим присутствия: ${name}`, () => {
    expect(presenceModeAfter(event)).toBe(want)
  })
}

test('после отката следующий токен с presence:true возвращает режим сокета', () => {
  const afterRollback = presenceModeAfter({ kind: 'rollback' })
  expect(socketPresence(true, afterRollback)).toBe(false)
  const afterGrant = presenceModeAfter({ kind: 'grant', presence: true })
  expect(socketPresence(true, afterGrant)).toBe(true)
})

// Вход → вердикт: таймер останавливается только при живом сокете И разрешении в токене.
const timerStops: Array<[string, boolean, boolean, boolean]> = [
  ['сокет жив, presence:true — таймер стоит', true, true, true],
  ['сокет жив, presence нет — таймер идёт', true, false, false],
  ['сокет упал, presence:true — таймер идёт', false, true, false],
  ['ни сокета, ни разрешения — таймер идёт', false, false, false],
]

for (const [name, live, mode, want] of timerStops) {
  test(`таймер сердцебиения: ${name}`, () => {
    expect(socketPresence(live, mode)).toBe(want)
  })
}

// Вход → вердикт для публикаций в lp: принимается только откат присутствия,
// всё остальное из этого канала игнорируется.
const rollbacks: Array<[string, unknown, unknown, boolean]> = [
  ['откат', 'lp:3', { t: 'realtime', presence: false }, true],
  ['presence:true в lp: не откат', 'lp:3', { t: 'realtime', presence: true }, false],
  ['без поля presence не откат', 'lp:3', { t: 'realtime' }, false],
  ['другой тип в lp: игнорируется', 'lp:3', { t: 'friends' }, false],
  ['тот же кадр из личного канала — не наш откат', 'personal:#42', { t: 'realtime', presence: false }, false],
  ['пусто', 'lp:3', null, false],
]

for (const [name, channel, data, want] of rollbacks) {
  test(`откат присутствия: ${name}`, () => {
    expect(presenceRollback(channel, data)).toBe(want)
  })
}

test('публикации lp: других типов не превращаются в темы', () => {
  for (const t of ['friends', 'presence', 'account', 'realtime']) expect(pokeTopic('lp:3', { t })).toBeNull()
})

// Вход → вердикт для догона после подключения: личный канал, который восстановил
// пропущенное из истории, догона не требует; всё остальное — один догон.
const catchUps: Array<[string, ServerSub[], boolean]> = [
  ['первое подключение', [sub('personal:#42')], true],
  ['переподключение с восстановлением', [sub('personal:#42', true), sub('lp:1')], false],
  ['история не покрыла разрыв', [sub('personal:#42', false), sub('lp:1')], true],
  ['личного канала нет вовсе', [sub('lp:1', true)], true],
]

for (const [name, subs, want] of catchUps) {
  test(`догон: ${name}`, () => {
    expect(needsCatchUp(subs)).toBe(want)
  })
}

test('догон зовёт каждого слушателя один раз, даже если он подписан на две темы', () => {
  const a = () => {}
  const b = () => {}
  expect(catchUpListeners([new Set([a, b]), new Set([a])])).toEqual([a, b])
})

// Вход → вердикт для ретрансляции в оверлей: туда уходят только друзья и
// состояние сокета; конверты звонков и всё прочее остаются в главном окне.
const relays: Array<[string, unknown, ReturnType<typeof readRelayMessage>]> = [
  ['состояние сокета', { kind: 'live', live: true }, { kind: 'live', live: true }],
  ['состояние строкой отвергается', { kind: 'live', live: 'true' }, null],
  ['догон', { kind: 'catchup' }, { kind: 'catchup' }],
  [
    'публикация друзей',
    { kind: 'pub', topic: 'friends', data: { t: 'friends' } },
    { kind: 'pub', topic: 'friends', data: { t: 'friends' } },
  ],
  ['звонки не ретранслируются', { kind: 'pub', topic: 'calls', data: { t: 'calls' } }, null],
  ['публикация без данных', { kind: 'pub', topic: 'presence' }, null],
  ['неизвестный вид', { kind: 'eval', code: 'x' }, null],
  ['не объект', 'live', null],
]

for (const [name, input, want] of relays) {
  test(`ретрансляция: ${name}`, () => {
    expect(readRelayMessage(input)).toEqual(want)
  })
}

test('при живом realtime долгий опрос не держится на сервере', () => {
  expect(friendsPollWait(true)).toBe(0)
  expect(friendsPollWait(false)).toBe(1)
})

test('без realtime темп опроса прежний, до единицы', () => {
  for (const failures of [0, 1, 3]) {
    for (const hidden of [false, true]) {
      for (const waited of [false, true]) {
        expect(friendsPollDelayMs(false, 20_000, failures, hidden, half, waited)).toBe(
          pollDelayMs(20_000, failures, hidden, half, waited),
        )
      }
    }
  }
  expect(friendsPollDelayMs(false, 20_000, 0, false, half, true)).toBe(POLL_AFTER_WAIT_MS)
  expect(friendsPollDelayMs(false, POLL_BASE_MS, 0, false, half, false)).toBe(POLL_BASE_MS)
})

test('при живом realtime опрос друзей держит только страховку контракта: 120 с, в скрытом окне ×4', () => {
  expect(friendsPollDelayMs(true, POLL_BASE_MS, 0, false, half, true)).toBe(120_000)
  expect(friendsPollDelayMs(true, POLL_BASE_MS, 0, true, half, false)).toBe(480_000)
})

test('страховка опроса друзей разбросана: после рестарта сервера лаунчеры не приходят одной волной', () => {
  expect(friendsPollDelayMs(true, POLL_BASE_MS, 0, false, () => 0, false)).toBe(96_000)
  expect(friendsPollDelayMs(true, POLL_BASE_MS, 0, false, () => 1, false)).toBe(144_000)
})

test('ошибка при живом realtime повторяется с нарастающей паузой, но не чаще самой страховки', () => {
  expect(friendsPollDelayMs(true, POLL_BASE_MS, 1, false, () => 0, false), 'a failed safety poll waits a whole safety interval').toBe(120_000)
  expect(friendsPollDelayMs(true, POLL_BASE_MS, 1, true, () => 0, false), 'in a hidden window the hidden one').toBe(480_000)
  expect(friendsPollDelayMs(true, POLL_BASE_MS, 2, false, () => 1, false), 'the window grows to twice the safety interval').toBe(240_000)
})

// roll -> wait. Every launcher loses the socket at the same moment when the realtime server restarts.
const spreads: Array<[(r: () => number) => number, number, number, string]> = [
  [fallbackDelayMs, 0, FALLBACK_FLOOR_MS, 'the first minute is left to the socket coming back'],
  [fallbackDelayMs, 1, FALLBACK_FLOOR_MS + FALLBACK_SPREAD_MS, 'the last launcher falls back a whole spread later'],
  [callFallbackDelayMs, 0, 0, 'a ringing call falls back at once for the luckiest launcher'],
  [callFallbackDelayMs, 1, CALL_FALLBACK_SPREAD_MS, 'and within ten seconds for the last one'],
  [beatFallbackDelayMs, 0, BEAT_FALLBACK_FLOOR_MS, 'the HTTP beat takes over no sooner than ten seconds'],
  [beatFallbackDelayMs, 1, BEAT_FALLBACK_FLOOR_MS + BEAT_FALLBACK_SPREAD_MS, 'and before the minute-old presence mark drops the player'],
  [reconnectFloorMs, 0, RECONNECT_FLOOR_MIN_MS, 'the quickest launcher reconnects after a second or two'],
  [reconnectFloorMs, 1, RECONNECT_FLOOR_MAX_MS, 'the slowest one after 15–30 s'],
  [catchUpDelayMs, 0.5, CATCH_UP_SPREAD_MS / 2, 'the catch-up after a reconnect is spread the same way'],
]

test('reconnect ceiling: five minutes as in 2.21, the first window never clipped', () => {
  expect(RECONNECT_CEILING_MS, 'a 30 s ceiling turned flapping sockets into heartbeat ×7 (17.12.2026)').toBeGreaterThanOrEqual(300_000)
  expect(RECONNECT_CEILING_MS, 'the first reconnect window [floor, 2 floor] must fit under the ceiling').toBeGreaterThanOrEqual(2 * RECONNECT_FLOOR_MAX_MS)
  expect(OUTAGE_RETRY_CAP_MS, 'an outage is never retried faster than the ceiling').toBeGreaterThanOrEqual(RECONNECT_CEILING_MS)
})

const drops: Array<[string, number | null, number | null, number, number]> = [
  ['first drop starts the clock', null, null, 5_000, 5_000],
  ['a link that lived a minute starts a fresh clock', 1_000, 10_000, 10_000 + STABLE_LINK_MS, 10_000 + STABLE_LINK_MS],
  ['a short-lived link keeps the first drop', 1_000, 10_000, 10_000 + STABLE_LINK_MS - 1, 1_000],
  ['a failed attempt keeps the first drop', 1_000, null, 200_000, 1_000],
]

for (const [name, since, connected, now, expected] of drops) {
  test(`часы обрыва: ${name}`, () => {
    expect(downSinceOnDrop(since, connected, now), name).toBe(expected)
  })
}

test('a connect → drop loop reaches the patience check', () => {
  let since: number | null = null
  for (let t = 0; t <= SOCKET_PATIENCE_MS; t += 30_000) since = downSinceOnDrop(since, t - 5_000 < 0 ? null : t - 5_000, t)
  expect(outlastedPatience(since, SOCKET_PATIENCE_MS)).toBe(true)
})

const patience: Array<[string, number | null, number, boolean]> = [
  ['the socket is up: nothing to step back from', null, 10_000_000, false],
  ['a fresh drop keeps the quick reconnects', 1_000_000, 1_000_000 + 30_000, false],
  ['just before the patience runs out', 1_000_000, 1_000_000 + SOCKET_PATIENCE_MS - 1, false],
  ['a drop this long is an outage', 1_000_000, 1_000_000 + SOCKET_PATIENCE_MS, true],
]

for (const [name, since, now, expected] of patience) {
  test(`терпение сокета: ${name}`, () => {
    expect(outlastedPatience(since, now), name).toBe(expected)
  })
}

test('HTTP beat lands before the server forgets the player', () => {
  expect(BEAT_FALLBACK_FLOOR_MS + BEAT_FALLBACK_SPREAD_MS).toBeLessThan(60_000)
})

for (const [fn, roll, want, why] of spreads) {
  test(`разброс: ${why}`, () => {
    expect(fn(() => roll), why).toBe(want)
  })
}

// Вход → вердикт для таймера опроса по теме: при живом сокете таймера нет вовсе,
// без сокета темп прежний.
const paces: Array<[string, boolean, number, number | null]> = [
  ['без realtime частый опрос как был', false, 5_000, 5_000],
  ['без realtime редкий опрос как был', false, 600_000, 600_000],
  ['живой realtime убирает частый опрос', true, 5_000, null],
  ['живой realtime убирает и редкий', true, 600_000, null],
]

for (const [name, live, ms, expected] of paces) {
  test(`темп опроса: ${name}`, () => {
    expect(realtimePaceMs(live, ms)).toBe(expected)
  })
}

test('без realtime обновление экрана идёт каждым тиком таймера, как раньше', () => {
  expect(refreshDue(false)).toBe(true)
})

test('при живом realtime таймер экрана не стреляет: обновляет публикация', () => {
  expect(refreshDue(true)).toBe(false)
})

// Вход → вердикт для ожидания оплаты: без сокета прежние 5 с / 3 с; с сокетом
// ждём толчка account, а редкая проверка страхует сервер, который ещё не
// объявляет выдачу доступа.
const purchase: Array<[string, boolean, number, number]> = [
  ['без сокета PLUS как был', false, 5_000, 5_000],
  ['без сокета подписка как была', false, 3_000, 3_000],
  ['с сокетом только редкая страховка', true, 5_000, PURCHASE_LIVE_SAFETY_MS],
  ['с сокетом страховка не учащает редкий таймер', true, 600_000, 600_000],
]

for (const [name, live, every, want] of purchase) {
  test(`ожидание оплаты: ${name}`, () => {
    expect(purchaseWaitMs(live, every)).toBe(want)
  })
}

// Вход → вердикт для канала входа по коду: анонимно подписаться можно только на
// канал входа правильной формы, иначе ответ сервера уводил бы в чужие каналы.
const loginChannels: Array<[string, unknown, string | null]> = [
  ['правильный канал', 'login:0123456789abcdef0123456789abcdef', 'login:0123456789abcdef0123456789abcdef'],
  ['старый сервер без канала', undefined, null],
  ['личный канал', 'personal:#42', null],
  ['заглавные буквы', 'login:0123456789ABCDEF0123456789ABCDEF', null],
  ['короткий хеш', 'login:abc', null],
  ['хвост после хеша', 'login:0123456789abcdef0123456789abcdef:x', null],
]

for (const [name, input, want] of loginChannels) {
  test(`канал входа: ${name}`, () => {
    expect(readLoginChannel(input)).toBe(want)
  })
}

const CH = 'login:0123456789abcdef0123456789abcdef'
const loginPushes: Array<[string, unknown, unknown, boolean]> = [
  ['подтверждение', CH, { t: 'login', status: 'ok' }, true],
  ['отказ тоже повод спросить сервер', CH, { t: 'login', status: 'denied' }, true],
  ['чужой канал', 'login:ffffffffffffffffffffffffffffffff', { t: 'login', status: 'ok' }, false],
  ['другая тема', CH, { t: 'account' }, false],
  ['пусто', CH, null, false],
]

for (const [name, channel, data, want] of loginPushes) {
  test(`толчок входа: ${name}`, () => {
    expect(loginPushed(CH, channel, data)).toBe(want)
  })
}

// Вход → вердикт для опроса входа: без сокета темп сервера, с подпиской —
// страховка раз в 15 с, но не чаще, чем просит сервер.
const loginPaces: Array<[string, boolean, number, number]> = [
  ['без подписки темп сервера', false, 3_000, 3_000],
  ['с подпиской страховка', true, 3_000, LOGIN_SAFETY_POLL_MS],
  ['с подпиской не чаще, чем просит сервер', true, 30_000, 30_000],
]

for (const [name, subscribed, interval, want] of loginPaces) {
  test(`опрос входа: ${name}`, () => {
    expect(loginPollDelayMs(subscribed, interval)).toBe(want)
  })
}

test('пинок в простое запускает запрос сразу', () => {
  let fired = 0
  const gate = pokeGate(
    () => false,
    () => void (fired += 1),
  )
  gate.poke()
  expect(fired).toBe(1)
  expect(gate.take()).toBe(false)
})

test('пачка пинков во время запроса даёт ровно один повтор после него', () => {
  let busy = true
  let fired = 0
  const gate = pokeGate(
    () => busy,
    () => void (fired += 1),
  )
  gate.poke()
  gate.poke()
  gate.poke()
  expect(fired).toBe(0)
  busy = false
  expect(gate.take()).toBe(true)
  expect(gate.take()).toBe(false)
})

test('пинок после повтора снова стреляет сразу, а не теряется в очереди', () => {
  let busy = true
  let fired = 0
  const gate = pokeGate(
    () => busy,
    () => void (fired += 1),
  )
  gate.poke()
  busy = false
  gate.take()
  gate.poke()
  expect(fired).toBe(1)
})

type Resource = 'party' | 'friends/poll' | 'friends+requests+rooms' | 'overlay list'

// Вход → вердикт: сокет × окно × ресурс → интервал опроса. Сокет жив — только страховка
// от потерянной публикации (10 мин, скрытое окно ×4): 120 с от 23 тысяч лаунчеров давали
// ~75 запросов в секунду к /v2/party; сокета нет — прежний темп до миллисекунды, иначе
// без сокета данные перестанут обновляться или польётся лишний опрос.
const schedule: Array<[string, Resource, boolean, boolean, boolean, number | null]> = [
  ['пати с сокетом: страховка 10 мин', 'party', true, false, true, 600_000],
  ['пати с сокетом без пати: та же страховка', 'party', true, false, false, 600_000],
  ['пати с сокетом в скрытом окне ×4', 'party', true, true, true, 2_400_000],
  ['скрытое окно без пати не опрашивает, как раньше', 'party', true, true, false, null],
  ['пати без сокета: 15 с в пати, как раньше', 'party', false, false, true, 15_000],
  ['пати без сокета: 60 с без пати, как раньше', 'party', false, false, false, 60_000],
  ['пати без сокета в скрытом окне с пати — 15 с, как раньше', 'party', false, true, true, 15_000],
  ['пати без сокета в скрытом окне без пати — пропуск, как раньше', 'party', false, true, false, null],
]

for (const [name, , live, hidden, busy, want] of schedule) {
  test(`темп: ${name}`, () => {
    expect(partyPollEveryMs(live, busy, hidden)).toBe(want)
  })
}

// Вход → вердикт для тика таймера экрана друзей и оверлея: без сокета каждый тик, как
// раньше; с сокетом — только когда с прошлого запроса прошла страховка.
const due: Array<[string, Resource, boolean, boolean, number, boolean]> = [
  ['без сокета тик сразу после запроса', 'friends+requests+rooms', false, false, 0, true],
  ['без сокета в скрытом окне тоже', 'overlay list', false, true, 0, true],
  ['с сокетом 30 с после запроса — рано', 'friends+requests+rooms', true, false, 30_000, false],
  ['с сокетом 119 с — ещё рано', 'friends+requests+rooms', true, false, 119_999, false],
  ['с сокетом 120 с — страховка', 'overlay list', true, false, 120_000, true],
  ['с сокетом в скрытом окне 120 с — рано (×4)', 'friends+requests+rooms', true, true, 120_000, false],
  ['с сокетом в скрытом окне 480 с — страховка', 'friends+requests+rooms', true, true, 480_000, true],
]

for (const [name, , live, hidden, since, want] of due) {
  test(`тик экрана: ${name}`, () => {
    expect(safetyDue(live, hidden, since)).toBe(want)
  })
}

test('страховка из контракта: 60–120 с в видимом окне, ×4 в скрытом', () => {
  expect(safetyPollMs(false)).toBeGreaterThanOrEqual(60_000)
  expect(safetyPollMs(false)).toBeLessThanOrEqual(120_000)
  expect(safetyPollMs(true)).toBe(safetyPollMs(false) * 4)
})

// Вход → вердикт для ответа /party: старый rev той же пати отбрасывается, иначе ответ,
// собранный до изменения, откатит уже применённое состояние.
const revs: Array<[string, { id: string; rev: number } | null, { id: string; rev: number } | null, boolean]> = [
  ['ответ с меньшим rev той же пати — старый', { id: 'p1', rev: 5 }, { id: 'p1', rev: 4 }, true],
  ['тот же rev (изменилось только приглашение) — применяем', { id: 'p1', rev: 5 }, { id: 'p1', rev: 5 }, false],
  ['больший rev — применяем', { id: 'p1', rev: 5 }, { id: 'p1', rev: 6 }, false],
  ['другая пати: rev несравним', { id: 'p1', rev: 9 }, { id: 'p2', rev: 1 }, false],
  ['пати ещё не было', null, { id: 'p1', rev: 1 }, false],
  ['из пати вышли: ответ без пати применяется', { id: 'p1', rev: 5 }, null, false],
]

for (const [name, applied, incoming, want] of revs) {
  test(`rev пати: ${name}`, () => {
    expect(staleParty(applied, incoming)).toBe(want)
  })
}

function deferred() {
  let resolve = () => {}
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

function harness(live: boolean, allowed = true) {
  let clock = 1_000_000
  const runs: Array<ReturnType<typeof deferred>> = []
  const state = { live, allowed, hidden: false }
  const refresh = safetyRefresh({
    load: () => {
      const d = deferred()
      runs.push(d)
      return d.promise
    },
    allowed: () => state.allowed,
    live: () => state.live,
    hidden: () => state.hidden,
    now: () => clock,
  })
  return { refresh, runs, state, advance: (ms: number) => void (clock += ms) }
}

type Harness = ReturnType<typeof harness>

// Вход → вердикт: сокет × событие → сколько запросов уходит.
const refreshCases: Array<[string, boolean, (h: Harness) => Promise<void>, number]> = [
  [
    'без сокета каждый тик — запрос, как раньше',
    false,
    async (h) => {
      h.refresh.tick()
      h.runs[0]?.resolve()
      await flush()
      h.refresh.tick()
    },
    2,
  ],
  [
    'с сокетом тик до страховки молчит',
    true,
    async (h) => {
      h.advance(30_000)
      h.refresh.tick()
    },
    0,
  ],
  [
    'с сокетом тик после страховки — один запрос',
    true,
    async (h) => {
      h.advance(120_000)
      h.refresh.tick()
    },
    1,
  ],
  ['с сокетом толчок — запрос сразу', true, async (h) => h.refresh.poke(), 1],
  [
    'толчки во время запроса — ровно один повтор после него',
    true,
    async (h) => {
      h.refresh.poke()
      h.refresh.poke()
      h.refresh.poke()
      h.runs[0]?.resolve()
      await flush()
    },
    2,
  ],
  [
    'толчок сдвигает страховку: тик через 100 с после него молчит',
    true,
    async (h) => {
      h.advance(110_000)
      h.refresh.poke()
      h.runs[0]?.resolve()
      await flush()
      h.advance(100_000)
      h.refresh.tick()
    },
    1,
  ],
  [
    'сокет упал — следующий тик опрашивает сразу',
    true,
    async (h) => {
      h.advance(30_000)
      h.state.live = false
      h.refresh.tick()
    },
    1,
  ],
]

for (const [name, live, act, want] of refreshCases) {
  test(`обновление списков: ${name}`, async () => {
    const h = harness(live)
    await act(h)
    expect(h.runs.length).toBe(want)
  })
}

test('экран закрыт — ни тик, ни толчок не ходят в сеть', () => {
  const h = harness(false, false)
  h.refresh.tick()
  h.refresh.poke()
  expect(h.runs.length).toBe(0)
})

test('упавший запрос не запирает обновление: следующий толчок снова идёт в сеть', async () => {
  let calls = 0
  const refresh = safetyRefresh({
    load: () => {
      calls += 1
      return Promise.reject(new Error('net'))
    },
    allowed: () => true,
    live: () => true,
    hidden: () => false,
  })
  refresh.poke()
  await flush()
  refresh.poke()
  expect(calls).toBe(2)
})

// Вход → вердикт: приглашения в комнату опрашиваются раз в 6 с только без сокета. Сокет, упавший только что,
// ещё считается живым: иначе общий разрыв разом переводит все лаунчеры на частый опрос.
const invitesLive: Array<[string, boolean, number | null, number, boolean]> = [
  ['сокет жив: опрос только страховочный', true, null, 0, true],
  ['сокета не было вовсе: прежний частый опрос', false, null, 0, false],
  ['разрыв 10 с назад, окно 60 с: ещё ждём сокет', false, 990_000, 60_000, true],
  ['разрыв дольше окна: частый опрос подменяет сокет', false, 900_000, 60_000, false],
]

for (const [name, live, droppedAt, fallbackMs, verdict] of invitesLive) {
  test(`приглашения в комнату: ${name}`, () => {
    expect(roomInvitesLive(live, droppedAt, fallbackMs, 1_000_000)).toBe(verdict)
  })
}

test('приглашения в комнату: при живом сокете таймер в 6 с не опрашивает до страховочного срока', () => {
  let now = 0
  let calls = 0
  const refresh = safetyRefresh({
    load: async () => void calls++,
    allowed: () => true,
    live: () => true,
    hidden: () => false,
    now: () => now,
  })
  for (now = ROOM_INVITES_POLL_MS; now < safetyPollMs(false); now += ROOM_INVITES_POLL_MS) refresh.tick()
  expect(calls).toBe(0)
  now = safetyPollMs(false)
  refresh.tick()
  expect(calls).toBe(1)
})
