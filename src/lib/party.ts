import { t } from '../i18n'
export type AgeBracket = 'u13' | '13_15' | '16_17' | 'adult'
export type PartyTargetKind = 'build' | 'version' | 'premium' | 'server'

export interface PartyTarget {
  kind: PartyTargetKind
  ref: string
  version: string
  title: string
  game: string
}

export interface PartyHave {
  kind: PartyTargetKind
  ref: string
  version: string
}

export interface PartyMember {
  userId: string
  nickname: string
  avatarUrl: string | null
  role: 'leader' | 'member'
  ready: boolean
  joinedAt: number
  have: PartyHave | null
}

export interface PartyVoiceMember {
  userId: string
  since: number
  muted: boolean
  screen: boolean
}

export interface PartyLaunch {
  seq: number
  at: number
  addr: string | null
  target: PartyTarget
}

/** A line of the party chat; `system` lines are the server's own («зашёл», «Идём: …»). */
export interface PartyChatLine {
  id: string
  userId: string
  nickname: string
  text: string
  at: number
  system?: boolean
}

/** «Куда идём»: anyone offers a target, everybody answers; all «да» makes it the party target. */
export interface PartyProposal {
  id: string
  byId: string
  target: PartyTarget
  at: number
  expiresAt: number
  answers: Record<string, boolean>
}

export interface Party {
  id: string
  leaderId: string
  capacity: number
  maxCapacity: number
  target: PartyTarget | null
  targetRev: number
  members: PartyMember[]
  launch: PartyLaunch | null
  voice: PartyVoiceMember[]
  rev: number
  /** Absent on a server that has no party chat yet: the lobby then keeps the old leader-driven flow. */
  chat?: PartyChatLine[]
  proposal?: PartyProposal | null
  /** Пати-комната: открытая видна в общем списке, и в неё входят одной кнопкой. Нет поля — сервер комнат ещё не знает. */
  room?: { open: boolean; since: number | null } | null
}

/** Открытая комната в общем списке: кто собрал, куда идут и сколько мест занято. */
export interface PartyRoom {
  id: string
  host: { userId: string; nickname: string; avatarUrl: string | null }
  target: PartyTarget
  size: number
  capacity: number
  since: number
  members: { userId: string; nickname: string; avatarUrl: string | null }[]
}

export interface PartyInvite {
  id: string
  partyId: string
  from: { userId: string; nickname: string; avatarUrl: string | null }
  size: number
  capacity: number
  title: string | null
  expiresAt: number
}

export const DEFAULT_PARTY_CAPACITY = 3

export const AGE_BRACKETS: { id: AgeBracket; label: string }[] = [
  { id: 'u13', get label() { return t('До 13') } },
  { id: '13_15', label: '13–15' },
  { id: '16_17', label: '16–17' },
  { id: 'adult', label: '18+' },
]

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LEN = 8

export function normalizePartyCode(raw: string): string {
  const tail = (raw || '').trim().split('/').filter(Boolean).pop() || ''
  return tail
    .toUpperCase()
    .split('')
    .filter((c) => /[A-Z0-9]/.test(c))
    .join('')
}

export function partyCodeOk(raw: string): boolean {
  const code = normalizePartyCode(raw)
  return code.length === CODE_LEN && code.split('').every((c) => CODE_ALPHABET.includes(c))
}

export const prettyPartyCode = (code: string): string =>
  code.length === CODE_LEN ? code.slice(0, 4) + '-' + code.slice(4) : code

export const identityOf = (t: PartyTarget | PartyHave): PartyHave => ({ kind: t.kind, ref: t.ref, version: t.version })

export function sameIdentity(a: PartyHave | null | undefined, b: PartyHave | null | undefined): boolean {
  return !!a && !!b && a.kind === b.kind && a.ref === b.ref && a.version === b.version
}

export type SlotSide = 'left' | 'right'

export interface SlotCell {
  side: SlotSide
  member: PartyMember | null
}

export interface SlotPlan {
  cells: SlotCell[]
  size: 'lg' | 'md' | 'sm'
}

/**
 * Everyone but me stands beside my character, first to the right, then to the left,
 * alternating, in join order; free seats follow as empty slots. Bigger parties shrink
 * the figures so both flanks still fit between the side panels.
 */
export function slotPlan(capacity: number, members: PartyMember[], me: string): SlotPlan {
  const seats = Math.max(1, capacity) - 1
  const others = members.filter((m) => m.userId !== me).sort((a, b) => a.joinedAt - b.joinedAt)
  const cells: SlotCell[] = []
  for (let i = 0; i < Math.max(seats, others.length); i += 1) {
    cells.push({ side: i % 2 === 0 ? 'right' : 'left', member: others[i] ?? null })
  }
  const perSide = Math.ceil(cells.length / 2)
  return { cells, size: perSide <= 2 ? 'lg' : perSide <= 3 ? 'md' : 'sm' }
}

export interface SlotSpot {
  x: number
  z: number
  yaw: number
}

const SLOT_GAP_X = 25
const SLOT_STEP_X = 20
const SLOT_BACK_Z = 14
const SLOT_STEP_Z = 12
const SLOT_TURN = 0.32

/**
 * Where a seat stands on the lobby stage, in model pixels around my character: each
 * flank steps outward and back, so the party forms a shallow arc facing the camera.
 */
export function slotSpot(index: number, side: SlotSide): SlotSpot {
  const rank = Math.floor(index / 2)
  const sign = side === 'right' ? 1 : -1
  return {
    x: sign * (SLOT_GAP_X + rank * SLOT_STEP_X),
    z: -(SLOT_BACK_Z + rank * SLOT_STEP_Z),
    yaw: -sign * SLOT_TURN,
  }
}

const HUDDLE_STEP_X = 10
const HUDDLE_STEP_Z = 14

/**
 * Пока справа открыта панель пати, вся пати стоит слева от меня тесной группой: каждый
 * следующий — чуть левее и глубже, наполовину за предыдущим. Широкий шаг полукруга
 * уводил вторую фигуру под плитки разделов у левого края.
 */
export function huddleSpot(rank: number): SlotSpot {
  return {
    x: -(SLOT_GAP_X + rank * HUDDLE_STEP_X),
    z: -(SLOT_BACK_Z + rank * HUDDLE_STEP_Z),
    yaw: SLOT_TURN,
  }
}

/** A launch only starts the game on this machine while it is fresh: a restart must not replay an old one. */
export const LAUNCH_FRESH_MS = 120_000

export function launchToRun(launch: PartyLaunch | null, lastSeq: number, now: number): PartyLaunch | null {
  if (!launch || launch.seq <= lastSeq) return null
  return now - launch.at <= LAUNCH_FRESH_MS ? launch : null
}

/** Последний запуск, который эта машина уже видела: номера запусков у каждой пати свои. */
export interface LaunchMark {
  party: string
  seq: number
}

/**
 * Что значит новый снимок пати для запуска на этой машине. Пати, увиденная впервые
 * (зашёл позже, перезапустил лаунчер), приносит свой прошлый запуск как историю:
 * служба отдаёт его каждому новому участнику, и он не должен ни стартовать игру, ни
 * ругаться «ты не отмечал Готов». Номера запусков другой пати старт не глушат.
 */
export function nextLaunch(party: Party | null, mark: LaunchMark, now: number): { run: PartyLaunch | null; mark: LaunchMark } {
  if (!party) return { run: null, mark }
  const seq = party.launch?.seq ?? 0
  if (party.id !== mark.party) return { run: null, mark: { party: party.id, seq } }
  return { run: launchToRun(party.launch, mark.seq, now), mark: { party: party.id, seq: Math.max(mark.seq, seq) } }
}

/**
 * A launch starts the game on this machine only on the player's own word: «Готов» on exactly
 * what is being launched. The leader started it themselves; for everyone else the launch is
 * a message from another player.
 */
export function launchAgreed(party: Party, launch: PartyLaunch, me: string): boolean {
  if (party.leaderId === me) return true
  const mine = party.members.find((m) => m.userId === me)
  return !!mine && mine.ready && sameIdentity(mine.have, launch.target)
}

export type LaunchBlock = { kind: 'no_target' } | { kind: 'not_ready'; nicks: string[] } | null

export function launchBlock(party: Party): LaunchBlock {
  if (!party.target) return { kind: 'no_target' }
  const target = party.target
  const waiting = party.members.filter(
    (m) => m.userId !== party.leaderId && (!m.ready || !sameIdentity(m.have, target)),
  )
  return waiting.length ? { kind: 'not_ready', nicks: waiting.map((m) => m.nickname || t('Игрок')) } : null
}

export const LFG_MODES = [
  { id: 'survival', get label() { return t('Выживание') } },
  { id: 'creative', get label() { return t('Креатив') } },
  { id: 'pvp', label: 'PvP' },
  { id: 'minigames', get label() { return t('Мини-игры') } },
  { id: 'modded', get label() { return t('С модами') } },
  { id: 'anarchy', get label() { return t('Анархия') } },
  { id: 'skyblock', get label() { return t('Скайблок') } },
  { id: 'rpg', label: 'RPG' },
  { id: 'other', get label() { return t('Другое') } },
] as const

export const LFG_LANGS = [
  { id: 'ru', label: 'Русский' },
  { id: 'en', label: 'English' },
  { id: 'uk', label: 'Українська' },
  { id: 'kk', label: 'Қазақша' },
  { id: 'by', label: 'Беларуская' },
  { id: 'other', get label() { return t('Другой') } },
] as const

export const LFG_REGIONS = [
  { id: 'eu', get label() { return t('Европа') } },
  { id: 'ru_west', get label() { return t('Запад РФ') } },
  { id: 'ru_east', get label() { return t('Восток РФ') } },
  { id: 'asia', get label() { return t('Азия') } },
  { id: 'na', get label() { return t('Америка') } },
  { id: 'other', get label() { return t('Другой') } },
] as const

export const LFG_TIMES = [
  { id: 'now', get label() { return t('Сейчас') } },
  { id: 'evening', get label() { return t('Вечером') } },
  { id: 'weekend', get label() { return t('В выходные') } },
] as const

export interface LfgTags {
  mode: (typeof LFG_MODES)[number]['id']
  version: string
  pack: string
  lang: (typeof LFG_LANGS)[number]['id']
  region: (typeof LFG_REGIONS)[number]['id']
  voice: boolean
  time: (typeof LFG_TIMES)[number]['id']
}

export interface LfgCard {
  id: string
  user: { userId: string; nickname: string; avatarUrl: string | null }
  tags: LfgTags
  size: number
  capacity: number
  createdAt: number
  expiresAt: number
  requested: boolean
}

export const partyFull = (p: Party): boolean => p.members.length >= p.capacity

/**
 * Место для ещё одного: свободное, или лидер раздвигает полную пати на одно место
 * (до предела службы), или мест больше нет. Без этого полная пати молча гасила
 * «Позвать» — размер пати в интерфейсе нигде не меняется.
 */
export function seatFor(p: Party | null, me: string): 'free' | 'grow' | 'full' {
  if (!p || !partyFull(p)) return 'free'
  return p.leaderId === me && p.capacity < (p.maxCapacity || 0) ? 'grow' : 'full'
}

export const MATE_TAGS: LfgTags = { mode: 'survival', version: '', pack: '', lang: 'ru', region: 'ru_west', voice: false, time: 'now' }

/**
 * Which open party a solo player is sent to by «Найти напарника»: one with a free seat,
 * not asked yet, not mine, closest by mode and language, and the fullest of those so
 * a match forms sooner.
 */
export function pickMate(cards: LfgCard[], me: string, mine: LfgTags): LfgCard | null {
  let best: LfgCard | null = null
  let bestScore = -1
  for (const card of cards) {
    if (card.user.userId === me || card.requested || card.size >= card.capacity) continue
    const score = (card.tags.mode === mine.mode ? 4 : 0) + (card.tags.lang === mine.lang ? 2 : 0) + card.size / card.capacity
    if (score > bestScore) {
      best = card
      bestScore = score
    }
  }
  return best
}

/**
 * Two players who start a search in the same second both see an empty list. On the
 * re-scan only the newer card asks the older one (the server's clock decides, the id
 * breaks a tie), so exactly one side sends the request and they meet in one party.
 */
export function mateToAsk(cards: LfgCard[], mine: LfgCard | null, me: string, tags: LfgTags): LfgCard | null {
  if (!mine) return null
  const older = cards.filter(
    (c) => c.createdAt < mine.createdAt || (c.createdAt === mine.createdAt && c.user.userId < me),
  )
  return pickMate(older, me, tags)
}

const labelOf = (list: readonly { id: string; label: string }[], id: string): string =>
  list.find((x) => x.id === id)?.label || ''

/** A card is read as a row of tags only: nothing a stranger typed is ever shown. */
export function lfgTagLabels(tags: LfgTags): string[] {
  return [
    labelOf(LFG_MODES, tags.mode),
    tags.version,
    tags.pack,
    labelOf(LFG_LANGS, tags.lang),
    labelOf(LFG_REGIONS, tags.region),
    tags.voice ? t('С голосом') : t('Без голоса'),
    labelOf(LFG_TIMES, tags.time),
  ].filter(Boolean)
}

const PACK_TAG_RE = /^[a-z0-9._-]{0,64}$/
const VERSION_TAG_RE = /^(\d{1,4}(\.\d{1,3}){1,2})?$/

export function lfgTagsOk(t: LfgTags): boolean {
  return (
    LFG_MODES.some((x) => x.id === t.mode) &&
    LFG_LANGS.some((x) => x.id === t.lang) &&
    LFG_REGIONS.some((x) => x.id === t.region) &&
    LFG_TIMES.some((x) => x.id === t.time) &&
    VERSION_TAG_RE.test(t.version) &&
    PACK_TAG_RE.test(t.pack) &&
    typeof t.voice === 'boolean'
  )
}

/**
 * Отказ службы пати, который касается только голоса («голосовой чат работает
 * только в публичной игре»): примечание, а не запрет на запуск (17.11.2026).
 */
export function voiceOnlyRefusal(e: unknown): boolean {
  const raw = String((e as { message?: string } | null)?.message ?? e ?? '').trim()
  return /голосов|voice/i.test(raw) && !/^http \d{3}$/i.test(raw)
}

/** Фильтр списка комнат: «Режимы · Серверы · Сборки · Minecraft» (premium = сборки). */
export type RoomFilter = 'all' | 'modes' | 'servers' | 'builds' | 'vanilla'

/** Раздел комнаты по цели; `ours` — адреса режимов Millida (они тоже серверы, но идут отдельным разделом). */
export function roomFilterOf(r: { target: { kind: PartyTargetKind; ref: string } }, ours: ReadonlySet<string>): Exclude<RoomFilter, 'all'> {
  const { kind, ref } = r.target
  if (kind === 'server') return ours.has(ref) ? 'modes' : 'servers'
  return kind === 'version' ? 'vanilla' : 'builds'
}

export const filterRooms = <T extends { target: { kind: PartyTargetKind; ref: string } }>(rooms: T[], f: RoomFilter, ours: ReadonlySet<string>): T[] =>
  f === 'all' ? rooms : rooms.filter((r) => roomFilterOf(r, ours) === f)

/**
 * Ключ цели для `GET /party/seeking?target=`: `вид|ссылка|версия`. Сервер — по адресу, чистая версия — по номеру,
 * сборка каталога — по slug. Своя сборка — по коду, который появляется только при публикации: ключа нет.
 */
export function lobbyTargetKey(
  mode: { kind: 'build' } | { kind: 'version'; version: string } | { kind: 'premium'; id: string; slug: string | null } | { kind: 'server'; ip: string } | null,
): string | null {
  if (!mode) return null
  if (mode.kind === 'version') return 'version|' + mode.version.toLowerCase() + '|'
  if (mode.kind === 'server') return mode.ip ? 'server|' + mode.ip + '|' : null
  if (mode.kind === 'premium') return 'premium|' + (mode.slug || mode.id) + '|'
  return null
}

/** Кто появился в пати с прошлого раза (себя не считаем): им шлём «зашёл». */
export const newcomers = (prev: readonly string[] | null, next: readonly string[], me: string): string[] =>
  prev ? next.filter((id) => id !== me && !prev.includes(id)) : []
