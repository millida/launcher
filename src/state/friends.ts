// Friends and private chats: all requests to the Millida API (/friends, /friends/chat/*), the core adds the token. Messages are stored on the server.
import { quietRetry } from '../lib/quietRetry'
import { create } from 'zustand'
import { openPlayerProfile } from './profileView'
import { api, hasMillidaAccount } from '../lib/api'
import { coalesce } from '../lib/coalesce'
import { offPlatformReason } from '../lib/offPlatform'
import { warmHeads } from '../lib/heads'
import { trackFailure } from '../lib/telemetry'
import { getMillidaAccount } from './accounts'
import { clearRoomUnread, useRooms } from './rooms'
import { typingHoldMs, type TypingPush } from '../lib/friendsPush'
import { withLatestPage } from '../lib/chatGroup'
import { idbGet, idbSet } from '../lib/idbCache'

export interface Friend {
  userId: string
  nickname?: string
  avatarUrl?: string | null
  online?: boolean
  text?: string
  /// Где именно человек: в игре, в лаунчере или просто на сайте. Присутствие на
  /// сайте меряется отметкой любого запроса с токеном и лаунчера не означает.
  place?: 'game' | 'launcher' | 'web' | null
  lastMessageAt?: number | null
  playing?: boolean
  serverIp?: string
  serverName?: string
  build?: string
  /// Ник, под которым друга видно в самой игре. Приходит только когда он не
  /// совпадает с ником Millida — на лицензии Microsoft это другое имя.
  gameNick?: string | null
  lastSeen?: number | null
  unread?: number
  /// Комната, в которой друг играет сейчас (`GET /v2/friends`); null — не в комнате.
  room?: { id: string; name: string } | null
}

export interface FriendRequest {
  id: string
  userId?: string
  nickname?: string
  avatarUrl?: string | null
}

export interface FoundUser {
  userId?: string
  nickname?: string
  avatarUrl?: string | null
  isFriend?: boolean
  pending?: boolean
  text?: string
  online?: boolean
  playingOn?: string | null
  rank?: number
  lastSeen?: number | null
}

export interface ChatAttachment {
  url: string
  kind: 'image' | 'voice' | 'file' | 'sticker'
  name?: string
  durationMs?: number | null
  peaks?: number[]
  /// Стикер набора: адрес и подпись сервер берёт по нему из справочника сам.
  stickerId?: string
}

export interface ChatReaction {
  emoji: string
  count: number
  mine?: boolean
}

export interface ChatReplyPreview {
  id: string
  me?: boolean
  /// Автор цитаты: в группе подпись «Собеседник» ничего не сказала бы.
  from?: string
  text: string
  deleted?: boolean
  kind?: string | null
}

export interface ChatMessage {
  text: string
  me?: boolean
  ts?: number
  id?: string
  /// Автор. В личке он и так известен по `me`, в группе — нет: там в ленте
  /// стоят несколько человек, и каждому пузырю нужна подпись.
  from?: string
  fromNick?: string
  attachment?: ChatAttachment | null
  /// Only set on our own messages while they are in flight or after a failure —
  /// a sent message that never reached the server must not look delivered.
  state?: 'sending' | 'failed'
  localId?: string
  editedAt?: number | null
  deleted?: boolean
  replyTo?: ChatReplyPreview | null
  reactions?: ChatReaction[]
}

export interface PlayStatBuild {
  name: string
  seconds: number
  last?: number
}

export interface PlayStatServer {
  addr: string
  name?: string
  seconds: number
  last?: number
}

export interface FriendStats {
  totalSeconds: number
  sessions: number
  lastBuild?: string | null
  lastServer?: string | null
  lastServerName?: string | null
  lastPlayedAt?: number | null
  builds: PlayStatBuild[]
  servers: PlayStatServer[]
}

export interface FriendProfile {
  nick: string
  text: string
  online?: boolean
  playing?: boolean
  serverIp?: string | null
  serverName?: string | null
  build?: string | null
  stats?: FriendStats | null
  /** Where the friend is: the game, the launcher or the site. */
  place?: 'game' | 'launcher' | 'web' | null
  /** When the friendship became mutual, ms. Absent on servers that do not send it yet. */
  friendsSince?: number | null
}

interface FriendsState {
  friends: Friend[]
  reqIn: FriendRequest[]
  reqOut: FriendRequest[]
  /** The last refresh failed: the list is the saved copy or empty, not the account's real answer. */
  failed: boolean
  found: FoundUser[] | null
  chatOpen: boolean
  chatWith: string
  /// Открытая группа. Пусто — открыта личка: панель, лента и поле ввода одни на
  /// оба случая, различается только адресат.
  chatRoom: string
  chatNick: string
  chatHeader: FriendProfile | null
  chatMsgs: ChatMessage[]
  chatEmpty: boolean
  chatSeq: number
  /** Сколько сообщений ждало, когда чат открыли: над первым из них стоит черта «Новые». */
  chatFresh: number
  chatHasMore: boolean
  chatOlderBusy: boolean
  chatPeerReadAt: number
  chatTyping: boolean
  /// Кто печатает в открытой группе: в личке собеседник один и хватает флага.
  chatTypers: string[]
  /// Сообщение, на которое отвечаем, и сообщение, которое правим — оба живут в
  /// сторе: их выставляет меню сообщения, а читает поле ввода.
  chatReplyTo: ChatMessage | null
  chatEditing: ChatMessage | null
  set: (patch: Partial<FriendsState>) => void
  load: () => Promise<void>
}

export const useFriends = create<FriendsState>((set) => ({
  friends: [],
  reqIn: [],
  reqOut: [],
  failed: false,
  found: null,
  chatOpen: false,
  chatWith: '',
  chatRoom: '',
  chatNick: '',
  chatHeader: null,
  chatMsgs: [],
  chatEmpty: false,
  chatSeq: 0,
  chatFresh: 0,
  chatHasMore: false,
  chatOlderBusy: false,
  chatPeerReadAt: 0,
  chatTyping: false,
  chatTypers: [],
  chatReplyTo: null,
  chatEditing: null,
  set: (patch) => set(patch as FriendsState),
  load: () => loadFriends(),
}))

/// A failed refresh keeps the last list: refocusing the window reloads friends, and a
/// transient network error must not flash the "add your first friend" screen.
let listOwner = ''

type FriendsCopy = Pick<FriendsState, 'friends' | 'reqIn' | 'reqOut'>

const copyKey = (owner: string) => 'friends:' + owner

const listOf = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

/** A launcher started while the API is down shows the account's last list instead of «add your first friend». */
async function restoreCopy(owner: string): Promise<void> {
  if (useFriends.getState().friends.length) return
  const row = await idbGet<FriendsCopy>(copyKey(owner))
  if (!row || listOwner !== owner || useFriends.getState().friends.length) return
  // Presence in the copy is from another day: nobody is shown as online or playing.
  useFriends.setState({
    friends: listOf<Friend>(row.value?.friends).map((f) => ({ ...f, online: false, playing: false, place: null })),
    reqIn: listOf<FriendRequest>(row.value?.reqIn),
    reqOut: listOf<FriendRequest>(row.value?.reqOut),
  })
}

/** Заявки, которые человек уже убрал с экрана: пока служба не ответила, опрос не возвращает их назад. */
const hidden = new Set<string>()
const seen = (l: FriendRequest[]) => l.filter((r) => !hidden.has(r.id))

/** Убрать заявку с экрана сразу. Возвращает «поставить обратно» на то же место. */
export function hideRequest(r: FriendRequest): () => void {
  const { reqIn, reqOut } = useFriends.getState()
  hidden.add(r.id)
  useFriends.setState({ reqIn: seen(reqIn), reqOut: seen(reqOut) })
  return () => {
    hidden.delete(r.id)
    useFriends.setState({ reqIn: seen(reqIn), reqOut: seen(reqOut) })
    void loadFriends()
  }
}

const retry = quietRetry(() => void loadFriends())

const fetchFriends = coalesce(async () => {
  const set = useFriends.setState
  const owner = hasMillidaAccount() ? getMillidaAccount()?.id || '' : ''
  if (owner !== listOwner) {
    retry.stop()
    listOwner = owner
    set({ friends: [], reqIn: [], reqOut: [], failed: false })
  }
  if (!owner) return
  try {
    const [f, req] = await Promise.all([api('/friends'), api('/friends/requests')])
    if (listOwner !== owner) return
    const fresh: FriendsCopy = { friends: f.friends || [], reqIn: seen(req.incoming || []), reqOut: seen(req.outgoing || []) }
    set({ ...fresh, failed: false })
    retry.stop()
    void idbSet(copyKey(owner), fresh)
    warmHeads((f.friends || []).filter((x: Friend) => !x.avatarUrl).map((x: Friend) => x.nickname))
  } catch (e) {
    if (listOwner !== owner) return
    if (!retry.fail(e)) trackFailure('friends', e, { step: 'load' })
    set({ failed: true })
    await restoreCopy(owner)
  }
})

export const loadFriends = () => fetchFriends()

export const unreadTotal = (friends: Friend[]): number =>
  friends.reduce((n, f) => n + (f.unread || 0), 0)

/**
 * Чистое поле новой переписки. Лента и её спутники обнуляются в тот же приём,
 * что и адресат: пока они переживали переключение, до ответа сервера в открытом
 * чате висели чужие сообщения — тем дольше, чем хуже связь.
 */
const emptyThread = () => ({
  chatMsgs: [] as ChatMessage[],
  chatEmpty: false,
  chatHasMore: false,
  chatPeerReadAt: 0,
  chatTypers: [] as string[],
  chatSeq: useFriends.getState().chatSeq + 1,
})

function clearUnread(uid: string) {
  const s = useFriends.getState()
  if (!s.friends.some((f) => f.userId === uid && f.unread)) return
  s.set({ friends: s.friends.map((f) => (f.userId === uid ? { ...f, unread: 0 } : f)) })
}

/// Reading is not only the moment a conversation opens: the overlay keeps one
/// open over the game, and a message that lands in it is read on arrival.
export function markChatRead(id: string, room: boolean) {
  const path = room
    ? '/friends/rooms/' + encodeURIComponent(id) + '/read'
    : '/friends/chat/' + encodeURIComponent(id) + '/read'
  void api(path, { method: 'POST' }).catch(() => {})
}

export async function openChat(uid: string, nick: string, profileMode?: boolean) {
  const s = useFriends.getState()
  // Ник из списка друзей пришёл с сервера — ему верим больше, чем переданному
  // извне (аудит 24.09.2026, CORE-12).
  const resolved = s.friends.find((f) => f.userId === uid)?.nickname || nick || ''
  s.set({
    chatWith: uid,
    chatRoom: '',
    chatNick: resolved,
    chatOpen: true,
    chatHeader: profileMode ? s.chatHeader : null,
    chatReplyTo: null,
    chatEditing: null,
    chatTyping: false,
    chatFresh: s.friends.find((f) => f.userId === uid)?.unread || 0,
    ...emptyThread(),
  })
  clearUnread(uid)
  markChatRead(uid, false)
  if (!profileMode) await renderChat()
}

/**
 * Переписка по ссылке millida://chat/<uid>. Ник в ссылке мог подставить кто
 * угодно, поэтому шапку подписываем только ником с сервера: из списка друзей, а
 * для не-друга — из его профиля (аудит 24.09.2026, CORE-12).
 */
export async function openChatFromLink(uid: string) {
  const known = () => useFriends.getState().friends.find((f) => f.userId === uid)?.nickname || ''
  if (!known()) await loadFriends().catch(() => {})
  const nick = known()
  await openChat(uid, nick)
  if (nick) return
  const p = await api<{ nickname?: string }>('/friends/profile/' + encodeURIComponent(uid)).catch(() => null)
  const s = useFriends.getState()
  if (p?.nickname && s.chatWith === uid && !s.chatRoom) s.set({ chatNick: p.nickname })
}

/**
 * Открытая переписка одной строкой. Личка адресована человеку, группа —
 * комнате; всё остальное (лента, вложения, правка, реакции) у них общее,
 * поэтому и точки API отличаются только этим корнем.
 */
function chatBase(state: { chatWith: string; chatRoom: string }): string {
  return state.chatRoom
    ? '/friends/rooms/' + encodeURIComponent(state.chatRoom) + '/chat'
    : '/friends/chat/' + encodeURIComponent(state.chatWith)
}

/** Ключ открытой переписки: по нему видно, что ответ пришёл уже не туда. */
const scopeKey = (s: { chatWith: string; chatRoom: string }) => s.chatRoom + '>' + s.chatWith

export async function openRoomChat(roomId: string, title: string) {
  const s = useFriends.getState()
  s.set({
    chatWith: '',
    chatRoom: roomId,
    chatNick: title,
    chatOpen: true,
    chatHeader: null,
    chatReplyTo: null,
    chatEditing: null,
    chatTyping: false,
    chatFresh: useRooms.getState().rooms.find((r) => r.id === roomId)?.unread || 0,
    ...emptyThread(),
  })
  clearRoomUnread(roomId)
  markChatRead(roomId, true)
  await renderChat()
}

interface ChatPage {
  messages?: ChatMessage[]
  hasMore?: boolean
  peerReadAt?: number | null
}

export async function renderChat(append?: boolean) {
  const scope = scopeKey(useFriends.getState())
  let page: ChatPage = {}
  try {
    page = await api(chatBase(useFriends.getState()))
  } catch {
    page = {}
  }
  const cur = useFriends.getState()
  // A reply that outlived its request would otherwise drop someone else's
  // conversation into the open one.
  if (scopeKey(cur) !== scope) return
  const msgs = page.messages || []
  cur.set({
    chatMsgs: append ? cur.chatMsgs.concat(msgs) : msgs,
    chatEmpty: append ? cur.chatEmpty : msgs.length === 0,
    chatHasMore: !!page.hasMore,
    chatPeerReadAt: page.peerReadAt || 0,
    chatSeq: cur.chatSeq + 1,
  })
}

export async function syncChat() {
  const s = useFriends.getState()
  if (!s.chatOpen || (!s.chatWith && !s.chatRoom)) return
  const scope = scopeKey(s)
  const page: ChatPage = await api<ChatPage>(chatBase(s)).catch(() => ({}))
  const cur = useFriends.getState()
  if (scopeKey(cur) !== scope) return
  const merged = withLatestPage(cur.chatMsgs, page.messages || [])
  if (!merged) return
  cur.set({
    chatMsgs: merged,
    chatEmpty: false,
    chatPeerReadAt: Math.max(cur.chatPeerReadAt, page.peerReadAt || 0),
    chatSeq: cur.chatSeq + 1,
  })
}

/// Returns how many messages were prepended so the view can keep the reading
/// position instead of jumping to the top of the freshly loaded page.
export async function loadOlderChat(): Promise<number> {
  const s = useFriends.getState()
  const oldest = s.chatMsgs.find((m) => m.ts)
  if (!s.chatHasMore || s.chatOlderBusy || !oldest?.ts) return 0
  const scope = scopeKey(s)
  s.set({ chatOlderBusy: true })
  try {
    const page: ChatPage = await api(chatBase(s) + '?before=' + oldest.ts)
    const cur = useFriends.getState()
    if (scopeKey(cur) !== scope) return 0
    const older = page.messages || []
    cur.set({ chatMsgs: older.concat(cur.chatMsgs), chatHasMore: !!page.hasMore })
    return older.length
  } catch {
    return 0
  } finally {
    useFriends.getState().set({ chatOlderBusy: false })
  }
}

let localSeq = 0

function patchMessage(localId: string, patch: Partial<ChatMessage>) {
  const s = useFriends.getState()
  s.set({
    chatMsgs: s.chatMsgs.map((m) => (m.localId === localId ? { ...m, ...patch } : m)),
    chatSeq: s.chatSeq + 1,
  })
}

/**
 * The old send swallowed its error, so a message that never left the launcher
 * sat in the thread looking delivered. Now it carries its state and can be sent
 * again.
 */
export function replyPreviewOf(m: ChatMessage): ChatReplyPreview | null {
  if (!m.id) return null
  return { id: m.id, me: m.me, text: m.text.slice(0, 120), kind: m.attachment?.kind || null }
}

export async function sendChat(
  text: string,
  attachment?: ChatAttachment | null,
  replyTo?: ChatReplyPreview | null,
) {
  const body = text.trim()
  if (!body && !attachment) return
  const base = chatBase(useFriends.getState())
  const localId = 'l' + ++localSeq
  appendChatMessage({
    text: body,
    me: true,
    ts: Date.now(),
    attachment: attachment || null,
    replyTo: replyTo || null,
    state: 'sending',
    localId,
  })
  try {
    const r = await api(base, {
      method: 'POST',
      body: JSON.stringify({
        text: body || undefined,
        attachment: attachment || undefined,
        replyToId: replyTo?.id,
      }),
    })
    patchMessage(localId, { state: undefined, id: r?.id, ts: r?.ts || Date.now() })
  } catch (e) {
    if (offPlatformReason(e)) {
      const cur = useFriends.getState()
      cur.set({ chatMsgs: cur.chatMsgs.filter((m) => m.localId !== localId), chatSeq: cur.chatSeq + 1 })
      throw e
    }
    patchMessage(localId, { state: 'failed' })
    throw e
  }
}

/** «Переслать»: то же сообщение в другой чат. Открытый чат дочитает его сам, отдельной ленты у цели нет. */
export async function forwardChatMessage(m: ChatMessage, id: string, room: boolean) {
  const cur = useFriends.getState()
  const quiet = m.attachment ? { url: m.attachment.url, kind: m.attachment.kind, durationMs: m.attachment.durationMs, peaks: m.attachment.peaks } : null
  if ((room ? cur.chatRoom : cur.chatWith) === id) return sendChat(m.text, quiet)
  await api(chatBase({ chatWith: room ? '' : id, chatRoom: room ? id : '' }), { method: 'POST', body: JSON.stringify({ text: m.text || undefined, attachment: quiet || undefined }) })
  void loadFriends()
}

export async function retryChat(localId: string) {
  const s = useFriends.getState()
  const msg = s.chatMsgs.find((m) => m.localId === localId)
  if (!msg || msg.state !== 'failed') return
  s.set({ chatMsgs: s.chatMsgs.filter((m) => m.localId !== localId) })
  await sendChat(msg.text, msg.attachment, msg.replyTo)
}

/// Ответ сервера — целое сообщение: правка, удаление и реакция возвращают его
/// же, поэтому применяется одинаково, откуда бы ни пришло (действие или опрос).
export function applyChatMessage(view: ChatMessage, fromEdit = false) {
  const s = useFriends.getState()
  if (!view.id || !s.chatMsgs.some((m) => m.id === view.id)) return
  s.set({
    // Ответ правки/реакции служба собирает без цитаты (replyTo: null), а у правки
    // «без изменений» — ещё и без реакций ([]): не затираем ими то, что уже есть.
    // Пустые реакции ответа на реакцию — настоящие (снял последнюю), их берём.
    chatMsgs: s.chatMsgs.map((m) =>
      m.id === view.id
        ? {
            ...m,
            ...view,
            replyTo: view.deleted ? view.replyTo : (view.replyTo ?? m.replyTo),
            reactions: fromEdit && !view.deleted && !view.reactions?.length ? m.reactions : view.reactions,
          }
        : m,
    ),
    chatSeq: s.chatSeq + 1,
  })
}

export async function editChatMessage(id: string, text: string) {
  const body = text.trim()
  if (!body) return
  applyChatMessage(await api('/friends/chat/message/' + encodeURIComponent(id) + '/edit', {
    method: 'POST',
    body: JSON.stringify({ text: body }),
  }), true)
}

export async function deleteChatMessage(id: string) {
  applyChatMessage(
    await api('/friends/chat/message/' + encodeURIComponent(id) + '/delete', { method: 'POST' }),
  )
  const s = useFriends.getState()
  if (s.chatReplyTo?.id === id) s.set({ chatReplyTo: null })
  if (s.chatEditing?.id === id) s.set({ chatEditing: null })
}

/// Реакция рисуется сразу: ответ сервера приходит следом и правит счётчик, если
/// собеседник нажал ту же в тот же момент.
export async function toggleChatReaction(id: string, emoji: string) {
  const s = useFriends.getState()
  const msg = s.chatMsgs.find((m) => m.id === id)
  if (!msg) return
  const cur = msg.reactions || []
  const mine = cur.find((r) => r.emoji === emoji)?.mine
  const optimistic = cur
    .map((r) =>
      r.emoji === emoji ? { ...r, count: r.count + (mine ? -1 : 1), mine: !mine } : r,
    )
    .filter((r) => r.count > 0)
  if (!mine && !cur.some((r) => r.emoji === emoji)) optimistic.push({ emoji, count: 1, mine: true })
  applyChatMessage({ ...msg, reactions: optimistic })
  try {
    applyChatMessage(
      await api('/friends/chat/message/' + encodeURIComponent(id) + '/react', {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      }),
    )
  } catch (e) {
    applyChatMessage({ ...msg, reactions: cur })
    throw e
  }
}

export function dropFailedChat(localId: string) {
  const s = useFriends.getState()
  s.set({ chatMsgs: s.chatMsgs.filter((m) => m.localId !== localId), chatSeq: s.chatSeq + 1 })
}

let typingSentAt = 0

/// One ping per few seconds is enough: the server keeps the flag alive for six.
export function pingTyping() {
  const now = Date.now()
  if (now - typingSentAt < 3000) return
  typingSentAt = now
  const s = useFriends.getState()
  const url = s.chatRoom
    ? '/friends/rooms/' + encodeURIComponent(s.chatRoom) + '/typing'
    : '/friends/chat/' + encodeURIComponent(s.chatWith) + '/typing'
  void api(url, { method: 'POST' }).catch(() => {})
}

let typingShownTimer: ReturnType<typeof setTimeout> | undefined

/** "Typing" pushed by the server for the open direct chat; it clears itself when the server's flag would. */
export function applyTypingPush(t: TypingPush) {
  const s = useFriends.getState()
  if (s.chatRoom || s.chatWith !== t.from) return
  clearTimeout(typingShownTimer)
  s.set({ chatTyping: true })
  typingShownTimer = setTimeout(() => {
    const cur = useFriends.getState()
    if (!cur.chatRoom && cur.chatWith === t.from) cur.set({ chatTyping: false })
  }, typingHoldMs(t.until, Date.now()))
}

/** Профиль друга — отдельный экран поверх (components/profile), а не шапка переписки. */
export async function openFriendProfile(uid: string, nick: string) {
  openPlayerProfile(uid, nick)
}

export function appendChatMessage(m: ChatMessage) {
  const s = useFriends.getState()
  s.set({ chatMsgs: s.chatMsgs.concat([m]), chatEmpty: false, chatSeq: s.chatSeq + 1 })
}
