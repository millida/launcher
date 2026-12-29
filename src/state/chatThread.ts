import { api } from '../lib/api'
import { offPlatformReason } from '../lib/offPlatform'
import { appendChatMessage, applyChatMessage, chatBase, scopeKey, useFriends, type ChatAttachment, type ChatMessage, type ChatPage, type ChatReplyPreview } from './friends'

/**
 * Что человек делает в открытой переписке: отправка, правка, реакции, история выше. Нужно только самому экрану чата, поэтому
 * лежит отдельно от state/friends.ts — тот стоит в стартовом наборе.
 */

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

export async function retryChat(localId: string) {
  const s = useFriends.getState()
  const msg = s.chatMsgs.find((m) => m.localId === localId)
  if (!msg || msg.state !== 'failed') return
  s.set({ chatMsgs: s.chatMsgs.filter((m) => m.localId !== localId) })
  await sendChat(msg.text, msg.attachment, msg.replyTo)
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

