import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { useProfiles } from '../state/profiles'
import { openSettings, showToast } from '../state/ui'
import { uiConfirm } from '../state/confirm'
import { encodeInvite, isServerAddr, parseInvite } from '../lib/invite'
import { encodePartyCard, parsePartyCard, partyCardExpired, type PartyCardData } from '../lib/partyCard'
import { prettyPartyCode } from '../lib/party'
import { joinPartyByCode, partyInviteCode, usePartyStore } from '../state/party'
import { markCoords, markDimension, markPreview, parseMark, type SharedMark } from '../lib/waypointShare'
import { Head } from './Head'
import { EltText, eltUrl } from '../lib/eltaller'
import { fmtPlaytime, onAvatarError, whenText } from '../lib/format'
import { refreshPlayStats, rememberServerName, usePlayStats } from '../state/playStats'
import { quickJoin } from '../lib/joinServer'
import { deleteChatMessage, dropFailedChat, editChatMessage, loadOlderChat, pingTyping, replyPreviewOf, retryChat, sendChat, toggleChatReaction } from '../state/chatThread'
import { syncChat, useFriends } from '../state/friends'
import type { ChatAttachment, ChatMessage, FriendProfile } from '../state/friends'
import { offPlatformReason } from '../lib/offPlatform'
import { copyText } from '../lib/clipboard'
import { VoiceMessage } from './VoiceMessage'
import { copyPictureTo, savePictureTo } from './ImageLightbox'
import { openImage } from './lightboxStore'
import { MAX_CHAT_IMAGE_BYTES, uploadChatImage, uploadVoice } from '../lib/chatMedia'
import { isOwnMediaUrl } from '../lib/ownMedia'
import { VOICE_MAX_MS, canRecordVoice, fmtVoiceTime, recordVoice } from '../lib/voice'
import type { VoiceRecorder } from '../lib/voice'
import { dayKey, dayLabel, isGrouped, isRead } from '../lib/chatGroup'
import { micErrorText } from '../lib/audioDevices'
import { callLogTitle, parseCallLog, type CallLog } from '../lib/call/callLog'
import { callFriend, callSupported, fmtCallTime, useCall } from '../state/call'
import { nickInRooms, type Room } from '../state/rooms'
import { RoomCallButton } from './RoomCall'
import { apiErrorText } from '../lib/apiError'
import { trackFailure } from '../lib/telemetry'
import { inviteViaNewServer, loadMyServers, serverTitle, usePlayInvite } from '../state/playInvite'
import type { InviteTarget } from '../state/playInvite'
import { Ticks } from './Ticks'
import { CircleMessage, CircleRecording } from './messenger/Circle'
import { ForwardPicker, useForward } from './messenger/ForwardPicker'
import { ReportMenu, useReport } from './messenger/ReportMenu'
import { SmilePop } from './messenger/SmilePop'
import { CIRCLE_MIN_MS, cameraErrorText, canRecordCircle, recordCircle, uploadCircle, type CircleRecorder } from '../lib/circle'
import { useJump, useMessenger } from '../state/chatSync'
import type { Sticker } from '../state/stickers'
import { chatKey } from '../lib/overlayChats'
import { keepDraft, useChatLocal } from '../state/chatLocal'
import { lineFromOpen } from '../state/chatLines'
import { openPlayerProfile } from '../state/profileView'
import { StreakFire } from './friends/StreakFire'
import { useFriendStreaks } from '../state/friendStreaks'
import { timeHM } from '../lib/format'
import { getLocale, t, useT } from '../i18n'
import { banReason, ensureChatRules, useChatSafety } from '../state/chatSafety'
import { maskProfanity } from '../lib/chatProfanity'
import '../styles/pixel/v8-chat.css'

function InviteCard({ addr, name, version, me }: { addr: string; name: string; version?: string; me?: boolean }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  // Приглашение вело в игру напрямую текущей сборкой: версию сервера никто не
  // спрашивал, и гость попадал на «Outdated client». Вход идёт общим путём.
  const join = () => {
    setBusy(true)
    rememberServerName(addr, name)
    void quickJoin(addr, name, undefined, version ? [version] : undefined)
      .catch(() => {})
      .finally(() => setBusy(false))
  }
  return (
    <div className={'msg-invite' + (me ? ' me' : '')}>
      <span className="msg-invite-ic">
        <Icon id="i-server" />
      </span>
      <span className="msg-invite-body">
        <b>{t('Приглашение на сервер')}</b>
        <span className="msg-invite-name">{name}</span>
        <span className="msg-invite-addr">{addr}</span>
      </span>
      <button className="btn sm primary" disabled={busy} data-track="chat_invite_join" data-src="friend" onClick={join}>
        <Icon id="i-login" />
        {busy ? t('Заходим…') : t('Зайти')}
      </button>
    </div>
  )
}

function PartyCard({ card, me }: { card: PartyCardData; me?: boolean }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const expired = partyCardExpired(card)
  const join = () => {
    setBusy(true)
    void joinPartyByCode(card.code).finally(() => setBusy(false))
  }
  return (
    <div className={'msg-invite' + (me ? ' me' : '')}>
      <span className="msg-invite-ic">
        <Icon id="i-users" />
      </span>
      <span className="msg-invite-body">
        <b>{t('Приглашение в пати')}</b>
        <span className="msg-invite-name">{card.capacity ? t('{size} из {capacity}', { size: card.size, capacity: card.capacity }) : prettyPartyCode(card.code)}</span>
        <span className="msg-invite-addr">{expired ? t('Код истёк') : prettyPartyCode(card.code)}</span>
      </span>
      {me ? null : (
        <button className="btn sm primary" disabled={busy || expired} data-track="chat_party_join" data-src="friend" onClick={join}>
          <Icon id="i-login" />
          {busy ? t('Заходим…') : t('Вступить')}
        </button>
      )}
    </div>
  )
}

function MarkCard({ mark, me }: { mark: SharedMark; me?: boolean }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const copy = () =>
    void copyText(markCoords(mark)).then((ok) =>
      ok ? showToast(t('Скопировано')) : showToast(t('Не удалось скопировать'), 'error'),
    )
  const join = () => {
    setBusy(true)
    void quickJoin(mark.address, mark.address)
      .catch(() => {})
      .finally(() => setBusy(false))
  }
  return (
    <div className={'msg-invite' + (me ? ' me' : '')}>
      <span className="msg-invite-ic">
        <Icon id="i-map" />
      </span>
      <span className="msg-invite-body">
        <b>{t('Метка')}</b>
        <span className="msg-invite-name">{mark.name}</span>
        <span className="msg-invite-addr">
          {markCoords(mark)} · {markDimension(mark.dimension)} · {mark.address}
        </span>
      </span>
      <button className="btn sm" data-track="chat_mark_copy" onClick={copy}>
        <Icon id="i-copy" />
        {t('Скопировать координаты')}
      </button>
      {isServerAddr(mark.address) ? (
        <button className="btn sm primary" disabled={busy} data-track="chat_mark_join" data-src="friend" onClick={join}>
          <Icon id="i-login" />
          {busy ? t('Заходим…') : t('Зайти на сервер')}
        </button>
      ) : null}
    </div>
  )
}

/// Итог звонка в ленте: нажатие перезванивает — это самое частое следующее
/// действие после пропущенного.
function CallLogCard({ log, me, uid, nick }: { log: CallLog; me?: boolean; uid: string; nick: string }) {
  const t = useT()
  const busy = useCall((s) => s.status) !== 'idle'
  const missed = log.outcome !== 'done'
  return (
    <button
      className={'msg-call' + (me ? ' me' : '') + (missed ? ' missed' : '')}
      disabled={busy || !callSupported()}
      data-track="call_back"
      title={busy ? t('Идёт другой звонок') : t('Позвонить')}
      onClick={() => void callFriend(uid, nick)}
    >
      <Icon id={missed ? 'i-phone-off' : 'i-phone'} />
      <span className="msg-call-body">
        <b>{callLogTitle(log, !!me)}</b>
        <span>{log.outcome === 'done' ? fmtCallTime(log.seconds * 1000) : t('Перезвонить')}</span>
      </span>
    </button>
  )
}

/// The place comes from the friend's own heartbeat: the game, a launcher, or the site, which
/// is any browser and so names no device.
function placeText(p: FriendProfile): string {
  if (p.place === 'game') return p.serverName || p.build ? t('В игре: {where}', { where: p.serverName || p.build || '' }) : t('В игре')
  if (p.place === 'launcher') return t('В лаунчере')
  return t('На сайте')
}

function FriendStats({ p }: { p: FriendProfile }) {
  const t = useT()
  const s = p.stats
  const joinable = p.playing && p.serverIp
  const lastServer = s?.lastServerName || s?.lastServer || ''
  const rows: Array<[string, string]> = []
  if (p.place && p.online) rows.push([t('Сейчас'), placeText(p)])
  if (p.friendsSince) rows.push([t('Друзья с'), new Date(p.friendsSince).toLocaleDateString(getLocale(), { day: 'numeric', month: 'long', year: 'numeric' })])
  if (s?.totalSeconds) rows.push([t('Всего в игре'), fmtPlaytime(s.totalSeconds)])
  if (s?.sessions) rows.push([t('Запусков'), String(s.sessions)])
  if (s?.lastBuild) rows.push([t('Последняя сборка'), s.lastBuild])
  if (lastServer)
    rows.push([
      t('Последний сервер'),
      lastServer + (s?.lastPlayedAt ? ' · ' + whenText(Math.round(s.lastPlayedAt / 1000)) : ''),
    ])
  if (!rows.length && !joinable) {
    return <p className="faint-note fr-stat-empty">{t('Пока без игр')}</p>
  }
  return (
    <div className="fr-stat">
      {joinable ? (
        <button
          className="btn sm primary fr-stat-join"
          data-track="friend_join"
          data-src="friend"
          onClick={() => {
            const name = p.serverName || t('Сервер {nick}', { nick: p.nick })
            rememberServerName(p.serverIp!, name)
            void quickJoin(p.serverIp!, name).catch(() => {})
          }}
        >
          <Icon id="i-login" />
          {t('Зайти')}
        </button>
      ) : null}
      {rows.map(([k, v]) => (
        <div className="fr-stat-row" key={k}>
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  )
}

const REC_BARS = 28

/** Стикер в ленте. Картинка не загрузилась — подпись вместо пустого места. */
function StickerMessage({ url, name }: { url: string; name?: string }) {
  const t = useT()
  const [broken, setBroken] = useState(!isOwnMediaUrl(url))
  if (broken) return <span className="msg-gone">{name || t('Стикер')}</span>
  return <img className="msg-sticker" src={url} alt={name || t('Стикер')} loading="lazy" onError={() => setBroken(true)} />
}

function MessageBody({ m, onJump }: { m: ChatMessage; onJump: (id: string) => void }) {
  const t = useT()
  const filter = useChatSafety((s) => s.filter)
  const att = m.attachment
  if (m.deleted) return <span className="msg-gone">{t('Сообщение удалено')}</span>
  const quotedFrom = m.replyTo?.me
    ? t('Ты')
    : nickInRooms(m.replyTo?.from || '') || t('Собеседник')
  return (
    <>
      {m.forwardedFrom ? (
        <button className="msg-fwd" data-track="msg_forward_author" onClick={() => openPlayerProfile(m.forwardedFrom!.id, m.forwardedFrom!.nickname)}>
          {t('Переслано от {nick}', { nick: m.forwardedFrom.nickname })}
        </button>
      ) : null}
      {m.replyTo ? (
        <button
          className="msg-reply"
          data-track="msg_reply_jump"
          onClick={(e) => {
            e.stopPropagation()
            onJump(m.replyTo!.id)
          }}
        >
          <b>{quotedFrom}</b>
          <span><EltText text={replyLabel(m.replyTo)} /></span>
        </button>
      ) : null}
      {att && att.kind === 'voice' ? <VoiceMessage att={att} me={m.me} /> : null}
      {att && att.kind === 'image' ? (
        isOwnMediaUrl(att.url) ? (
          <img className="msg-img" src={att.url} alt="" loading="lazy" onClick={() => openImage(att.url)} />
        ) : (
          <span className="msg-gone">{t('Вложение')}</span>
        )
      ) : null}
      {att && att.kind === 'sticker' ? <StickerMessage url={att.url} name={att.name} /> : null}
      {att && att.kind === 'video' ? <CircleMessage att={att} /> : null}
      {m.text && att?.kind !== 'video' ? <span className="msg-text"><EltText text={filter && !m.me ? maskProfanity(m.text) : m.text} /></span> : null}
    </>
  )
}

interface MenuAt {
  m: ChatMessage
  x: number
  y: number
}

const MENU_W = 210
const MENU_H = 340

function MessageMenu({ at, close }: { at: MenuAt; close: () => void }) {
  const t = useT()
  const messenger = useMessenger((s) => s.on)
  const m = at.m
  // У кружка в тексте стоит подпись для старых версий: копировать и править в ней нечего.
  const text = m.attachment?.kind === 'video' ? '' : m.text
  const run = (fn: () => void) => () => {
    close()
    fn()
  }
  const react = (emoji: string) => {
    close()
    toggleChatReaction(m.id || '', emoji).catch(() => showToast(t('Реакция не поставилась'), 'error'))
  }
  // В корень документа: экран сообщений обрезан срезом угла, и меню у края
  // переписки срезалось бы вместе с ним.
  return createPortal(
    <div
      className="msg-menu"
      data-private
      data-section="msg_menu"
      style={{
        left: Math.max(8, Math.min(at.x, window.innerWidth - MENU_W - 8)) + 'px',
        top: Math.max(8, Math.min(at.y, window.innerHeight - MENU_H)) + 'px',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="msg-menu-react">
        {REACTIONS.map((em) => (
          <button
            key={em}
            className={'msg-menu-emoji' + (m.reactions?.some((r) => r.emoji === em && r.mine) ? ' on' : '')}
            data-track="msg_react"
            onClick={() => react(em)}
          >
            <ReactionArt emoji={em} />
          </button>
        ))}
      </div>
      <button className="msg-menu-item" data-track="msg_reply" onClick={run(() => useFriends.getState().set({ chatReplyTo: m, chatEditing: null }))}>
        <Icon id="i-reply" /> {t('Ответить')}
      </button>
      <button className="msg-menu-item" data-track="msg_forward" onClick={run(() => useForward.setState({ m }))}>
        <Icon id="i-ext" /> {t('Переслать')}
      </button>
      {text ? (
        <button
          className="msg-menu-item"
          data-track="msg_copy_text"
          onClick={run(() => {
            void copyText(text).then((ok) =>
              ok ? showToast(t('Скопировано')) : showToast(t('Не удалось скопировать'), 'error'),
            )
          })}
        >
          <Icon id="i-copy" /> {t('Копировать текст')}
        </button>
      ) : null}
      {m.attachment?.kind === 'image' && m.attachment.url ? (
        <>
          <button className="msg-menu-item" data-track="msg_copy_image" onClick={run(() => void copyPictureTo({ url: m.attachment!.url }))}>
            <Icon id="i-copy" /> {t('Копировать картинку')}
          </button>
          <button className="msg-menu-item" data-track="msg_save_image" onClick={run(() => void savePictureTo({ url: m.attachment!.url }))}>
            <Icon id="i-download" /> {t('Сохранить картинку')}
          </button>
        </>
      ) : null}
      {m.me && text ? (
        <button
          className="msg-menu-item"
          data-track="msg_edit"
          onClick={run(() => useFriends.getState().set({ chatEditing: m, chatReplyTo: null }))}
        >
          <Icon id="i-edit" /> {t('Изменить')}
        </button>
      ) : null}
      {!m.me && messenger ? (
        <button className="msg-menu-item" data-track="msg_report" onClick={run(() => useReport.setState({ at: { id: m.id || '', x: at.x, y: at.y } }))}>
          <Icon id="i-alert" /> {t('Пожаловаться')}
        </button>
      ) : null}
      {m.me ? (
        <button
          className="msg-menu-item danger"
          data-track="msg_delete"
          onClick={run(() => {
            void uiConfirm(t('Сообщение исчезнет и у собеседника.'), {
              title: t('Удалить сообщение?'),
              confirmLabel: t('Удалить'),
              danger: true,
            }).then((ok) => {
              if (ok) deleteChatMessage(m.id || '').catch(() => showToast(t('Не удалось удалить'), 'error'))
            })
          })}
        >
          <Icon id="i-trash" /> {t('Удалить')}
        </button>
      ) : null}
    </div>,
    document.body,
  )
}

const INVITE_SERVERS = 6

/// Набор реакций закреплён и на сервере: там он же проверяет пришедший эмодзи,
/// поэтому в сеть уходит прежний символ. Рисуется он пиксельным двойником из
/// eltaller — обычных смайлов в интерфейсе нет (владелец 24.09.2026).
const REACTIONS = ['👍', '👎', '❤️', '🔥', '😂', '😮', '😢', '🎉']
const REACTION_ART: Record<string, string> = {
  '👍': '23',
  '👎': '25',
  '❤️': '22',
  '🔥': '50',
  '😂': '27',
  '😮': '55',
  '😢': '38',
  '🎉': '17',
}

/** Реакция картинкой; неизвестная серверу-новинке — её символом, без падения. */
function ReactionArt({ emoji }: { emoji: string }) {
  const id = REACTION_ART[emoji]
  if (!id) return <span className="msg-react-raw">{emoji}</span>
  return <img className="elt-emoji msg-react-art" src={eltUrl(id)} alt={emoji} draggable={false} />
}

function replyLabel(m: { text: string; deleted?: boolean; kind?: string | null }): string {
  if (m.deleted) return t('Сообщение удалено')
  if (m.kind === 'video') return t('Видеосообщение')
  if (m.text) {
    const mark = parseMark(m.text)
    return mark ? markPreview(mark) : m.text
  }
  if (m.kind === 'voice') return t('Голосовое сообщение')
  if (m.kind === 'image') return t('Картинка')
  if (m.kind === 'sticker') return t('Стикер')
  return t('Вложение')
}

const FIELD_MAX = 148

function Composer({ scope }: { scope: string }) {
  const t = useT()
  const [text, setText] = useState(() => useChatLocal.getState().drafts[scope] || '')
  const replyTo = useFriends((s) => s.chatReplyTo)
  const editing = useFriends((s) => s.chatEditing)
  const setChat = useFriends((s) => s.set)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  // Поле растёт вместе с текстом до шести строк; недописанное остаётся черновиком этого чата.
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = '0'
    el.style.height = Math.min(FIELD_MAX, el.scrollHeight) + 'px'
  }, [text])
  useEffect(() => {
    if (!editing) keepDraft(scope, text)
  }, [scope, text, editing])
  useEffect(() => inputRef.current?.focus({ preventScroll: true }), [])

  // Правка начинается из меню сообщения, а не из поля: текст переносится сюда,
  // чтобы человек видел его там же, где обычно печатает.
  useEffect(() => {
    if (!editing) return
    setText(editing.text)
    inputRef.current?.focus()
  }, [editing])

  useEffect(() => {
    if (replyTo) inputRef.current?.focus()
  }, [replyTo])
  const [emojiOpen, setEmojiOpen] = useState(false)
  // Выбор закрывается нажатием мимо него, как меню.
  useEffect(() => {
    if (!emojiOpen) return
    const close = () => setEmojiOpen(false)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [emojiOpen])
  const [busy, setBusy] = useState(false)
  const [rec, setRec] = useState<VoiceRecorder | null>(null)
  const [recMs, setRecMs] = useState(0)
  const [bars, setBars] = useState<number[]>([])
  const fileRef = useRef<HTMLInputElement>(null)
  const recRef = useRef<VoiceRecorder | null>(null)
  recRef.current = rec
  const recAttempt = useRef(0)
  const recPending = useRef(false)
  const messenger = useMessenger((s) => s.on)
  const [circle, setCircle] = useState<CircleRecorder | null>(null)
  const circleRef = useRef<CircleRecorder | null>(null)

  useEffect(
    () => () => {
      recAttempt.current++
      if (recRef.current) recRef.current.cancel()
      circleRef.current?.cancel()
    },
    [],
  )

  const imageRef = useRef<(file: File) => void>(() => {})

  // Ctrl+V works anywhere over the open panel, not only inside the field: the
  // usual move is to screenshot, click the chat and paste.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!useFriends.getState().chatOpen || !e.clipboardData) return
      const item = Array.from(e.clipboardData.items).find((x) => x.type.startsWith('image/'))
      const file = item && item.getAsFile()
      if (!file) return
      e.preventDefault()
      imageRef.current(file)
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])

  /** `withText` — уходит ли набранное вместе с вложением: стикер и кружок едут сами, черновик остаётся в поле. */
  const send = async (attachment?: ChatAttachment, withText = true) => {
    const body = withText ? text.trim() : ''
    if (!body && !attachment) return
    if (!(await ensureChatRules())) return
    // Вложение всегда уходит новым сообщением: правка меняет только текст.
    if (editing && !attachment) {
      const id = editing.id || ''
      setText('')
      setChat({ chatEditing: null })
      try {
        await editChatMessage(id, body)
      } catch (e) {
        showToast(offPlatformReason(e) || t('Не удалось изменить сообщение'), 'error')
      }
      return
    }
    if (withText) setText('')
    const quoted = replyTo
    setChat({ chatReplyTo: null })
    try {
      await sendChat(body, attachment, quoted ? replyPreviewOf(quoted) : null)
    } catch (e) {
      const held = offPlatformReason(e) || banReason(e)
      if (!held) trackFailure('chat', e, { step: 'send' })
      showToast(held || t('Сообщение не ушло — нажми «Повторить» под ним'), 'error')
    }
  }

  const attachImage = async (file: File) => {
    if (file.size > MAX_CHAT_IMAGE_BYTES) {
      showToast(t('Картинка больше 8 МБ'), 'error')
      return
    }
    setBusy(true)
    try {
      await send(await uploadChatImage(file))
    } catch (e) {
      trackFailure('chat', e, { step: 'image' })
      showToast(apiErrorText(e, t('Картинка не загрузилась')), 'error')
    } finally {
      setBusy(false)
    }
  }

  imageRef.current = (file: File) => void attachImage(file)

  const stopRecording = async (keep: boolean) => {
    const r = recRef.current
    if (!r) return
    setRec(null)
    if (!keep) {
      r.cancel()
      return
    }
    setBusy(true)
    try {
      const take = await r.stop()
      if (take.durationMs < 700) {
        showToast(t('Слишком коротко — держи запись дольше'))
        return
      }
      await send(await uploadVoice(take))
    } catch (e) {
      trackFailure('chat', e, { step: 'voice' })
      showToast(apiErrorText(e, t('Голосовое не отправилось')), 'error')
    } finally {
      setBusy(false)
    }
  }

  const startRecording = async () => {
    if (!canRecordVoice()) {
      showToast(t('Микрофон недоступен — открой настройки звука и проверь его'), 'error', undefined, {
        label: t('Настроить'),
        run: () => openSettings('sound', 'mic'),
      })
      return
    }
    // A recorder that resolves after a second click or after the chat closed has
    // no owner left to stop it, and a mic left open degrades Bluetooth headsets.
    if (recPending.current || recRef.current) return
    recPending.current = true
    const mine = ++recAttempt.current
    setRecMs(0)
    setBars([])
    try {
      const recorder = await recordVoice(
        (lvl, ms) => {
          // Speech peaks sit low on a linear scale; the root spreads a quiet
          // voice across the strip instead of leaving it a flat line.
          setBars((prev) => prev.concat([Math.min(1, Math.sqrt(lvl) * 1.35)]).slice(-REC_BARS))
          setRecMs(ms)
        },
        () => void stopRecording(true),
      )
      if (recAttempt.current !== mine) {
        recorder.cancel()
        return
      }
      recRef.current = recorder
      setRec(recorder)
    } catch (error) {
      if (recAttempt.current !== mine) return
      showToast(micErrorText(error), 'error', undefined, {
        label: t('Настроить'),
        run: () => openSettings('sound', 'mic'),
      })
    } finally {
      recPending.current = false
    }
  }

  const startCircle = async () => {
    if (recPending.current || circleRef.current || !(await ensureChatRules())) return
    recPending.current = true
    const mine = ++recAttempt.current
    try {
      const recorder = await recordCircle()
      // Чат закрыли, пока система спрашивала про камеру: снимать уже некому.
      if (recAttempt.current !== mine) return recorder.cancel()
      circleRef.current = recorder
      setCircle(recorder)
    } catch (error) {
      if (recAttempt.current === mine) showToast(cameraErrorText(error), 'error')
    } finally {
      recPending.current = false
    }
  }

  const stopCircle = async (keep: boolean) => {
    const r = circleRef.current
    if (!r) return
    circleRef.current = null
    setCircle(null)
    if (!keep) return r.cancel()
    setBusy(true)
    try {
      const take = await r.stop()
      if (take.durationMs < CIRCLE_MIN_MS) return showToast(t('Слишком коротко — держи запись дольше'))
      await send(await uploadCircle(take), false)
    } catch (e) {
      trackFailure('chat', e, { step: 'circle' })
      showToast(apiErrorText(e, t('Кружок не отправился')), 'error')
    } finally {
      setBusy(false)
    }
  }

  const sendSticker = (s: Sticker) => {
    setEmojiOpen(false)
    void send({ url: s.url, kind: 'sticker', name: s.alt, stickerId: s.id }, false)
  }

  if (rec) {
    const left = Math.max(0, VOICE_MAX_MS - recMs)
    return (
      <div className="chat-input chat-rec">
        <button className="tg-ic" aria-label={t('Отменить')} data-track="voice_cancel" onClick={() => void stopRecording(false)}>
          <Icon id="i-trash" />
        </button>
        <span className="chat-rec-dot" />
        <span className="chat-rec-time">{fmtVoiceTime(recMs)}</span>
        <div className="chat-rec-wave" title={left < 10_000 ? t('Осталось {time}', { time: fmtVoiceTime(left) }) : t('Идёт запись')}>
          {Array.from({ length: REC_BARS }, (_, i) => {
            // Right-aligned: the newest sample is next to the send button, so
            // the strip runs towards it like a tape.
            const lvl = bars[i - (REC_BARS - bars.length)] ?? 0
            return <i key={i} style={{ height: Math.round(3 + lvl * 19) + 'px' }} />
          })}
        </div>
        {left < 10_000 ? <span className="chat-rec-left">{fmtVoiceTime(left)}</span> : null}
        <button className="tg-ic send" aria-label={t('Отправить')} data-track="voice_send" onClick={() => void stopRecording(true)}>
          <Icon id="i-send" />
        </button>
      </div>
    )
  }

  const quoted = editing || replyTo
  const bar = quoted ? (
    <div className="chat-quote">
      <Icon id={editing ? 'i-edit' : 'i-reply'} />
      <span className="chat-quote-body">
        <b>{editing ? t('Изменение сообщения') : replyTo?.me ? t('Ответ на своё сообщение') : t('Ответ')}</b>
        <span><EltText text={replyLabel({ text: quoted.text, deleted: quoted.deleted, kind: quoted.attachment?.kind })} /></span>
      </span>
      <button
        className="btn sm ghost sq xs chat-quote-x"
        title={t('Отменить')}
        data-track="quote_cancel"
        onClick={() => {
          setChat({ chatReplyTo: null, chatEditing: null })
          if (editing) setText('')
        }}
      >
        <Icon id="i-x" />
      </button>
    </div>
  ) : null

  return (
    <>
    {circle ? <CircleRecording rec={circle} onCancel={() => void stopCircle(false)} onSend={() => void stopCircle(true)} /> : null}
    {bar}
    <div className="chat-input">
      {emojiOpen ? (
        <SmilePop
          onSmile={(code) => {
            setText((t) => t + code)
            setEmojiOpen(false)
            inputRef.current?.focus()
          }}
          onSticker={sendSticker}
        />
      ) : null}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files && e.target.files[0]
          e.target.value = ''
          if (f) void attachImage(f)
        }}
      />
      <button className="tg-ic" aria-label={t('Картинка')} disabled={busy} data-track="attach_image" onClick={() => fileRef.current?.click()}>
        <Icon id="i-mo-image" flat />
      </button>
      <textarea
        id="chatMsg"
        ref={inputRef}
        rows={1}
        placeholder={busy ? t('Загружаем…') : editing ? t('Новый текст…') : t('Сообщение')}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (e.target.value && !editing) pingTyping()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void send()
          }
          // Стрелка вверх в пустом поле — поправить своё последнее, как в Telegram.
          if (e.key === 'ArrowUp' && !text && !quoted) {
            const mine = useFriends.getState().chatMsgs.filter((m) => m.me && m.id && m.text && m.attachment?.kind !== 'video' && !m.deleted && !m.state).pop()
            if (mine) (e.preventDefault(), setChat({ chatEditing: mine }))
          }
          if (e.key === 'Escape' && quoted) {
            e.stopPropagation()
            setChat({ chatReplyTo: null, chatEditing: null })
            if (editing) setText('')
          }
        }}
      />
      <button
        className={'tg-ic' + (emojiOpen ? ' on' : '')}
        aria-label={t('Смайлы')}
        data-track="emoji_open"
        onClick={(e) => {
          e.stopPropagation()
          setEmojiOpen((v) => !v)
        }}
      >
        <img className="elt-emoji" src={eltUrl('41')} alt="" draggable={false} />
      </button>
      {text.trim() || editing ? (
        <button className="tg-ic send" aria-label={editing ? t('Сохранить') : t('Отправить')} data-track={editing ? 'msg_save_edit' : 'send'} disabled={busy || (!!editing && !text.trim())} onClick={() => void send()}>
          <Icon id={editing ? 'i-check' : 'i-send'} flat />
        </button>
      ) : (
        <>
          {messenger && canRecordCircle() ? (
            <button className="tg-ic" aria-label={t('Записать видеосообщение')} disabled={busy} data-track="circle_record" onClick={() => void startCircle()}>
              <Icon id="i-camera" flat />
            </button>
          ) : null}
          <button className="tg-ic" aria-label={t('Записать голосовое')} disabled={busy} data-track="voice_record" onClick={() => void startRecording()}>
            <Icon id="i-mic" flat />
          </button>
        </>
      )}
    </div>
    </>
  )
}

/**
 * «Позвать играть» в шапке переписки — крупной кнопкой с подписью вместо
 * значка сервера у поля ввода (владелец 24.09.2026: «слишком маленькая
 * кнопка, непонятно»). Свой сервер Millida — первым; своего нет — строка
 * «Создать свой сервер», приглашение уйдёт само, когда он будет готов.
 */
export function InvitePlay({ target }: { target: InviteTarget }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [addr, setAddr] = useState('')
  const servers = usePlayInvite((s) => s.servers)
  const playServers = usePlayStats((s) => s.stats.servers)
  useEffect(() => {
    if (!open) return
    void loadMyServers()
    void refreshPlayStats()
    const close = () => setOpen(false)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [open])
  const mine = (servers || []).filter((s) => s.address)
  const recent = [...playServers]
    .sort((a, b) => b.last - a.last)
    .filter((s) => !mine.some((m) => m.address === s.key))
    .slice(0, INVITE_SERVERS)
  const send = (address: string, name: string, version?: string | null) => {
    if (!isServerAddr(address)) {
      showToast(t('Не похоже на адрес сервера'), 'error')
      return
    }
    setOpen(false)
    setAddr('')
    let ver = version
    if (ver === undefined) {
      const { selected, profiles } = useProfiles.getState()
      const cur = profiles.find((p) => p.name === selected) || profiles[0]
      ver = cur && cur.version
    }
    sendChat(encodeInvite(address.trim(), (name || address).trim().slice(0, 48), ver)).catch((e) =>
      showToast(offPlatformReason(e) || t('Приглашение не ушло — нажми «Повторить» под ним'), 'error'),
    )
  }
  const sendParty = async () => {
    setOpen(false)
    const issued = await partyInviteCode()
    if (!issued) return
    const party = usePartyStore.getState().party
    const text = encodePartyCard({ code: issued.code, size: party?.members.length ?? 1, capacity: party?.capacity ?? 0, expiresAt: issued.expiresAt })
    await sendChat(text).catch((e) => showToast(offPlatformReason(e) || t('Приглашение не ушло — нажми «Повторить» под ним'), 'error'))
  }
  return (
    <div className="chat-invite-wrap">
      <button
        className={'tg-ic' + (open ? ' on' : '')}
        aria-label={t('Позвать играть')}
        data-track="invite"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
      >
        <Icon id="i-server" flat />
      </button>
      {open ? (
        <div className="chat-srv-pop" onClick={(e) => e.stopPropagation()}>
          <button className="chat-srv-row mine" data-track="invite_party" onClick={() => void sendParty()}>
            <Icon id="i-users" />
            <span className="chat-srv-name">{t('Позвать в пати')}</span>
          </button>
          {mine.map((s) => (
            <button key={s.id} className="chat-srv-row mine" data-track="invite_my_server" data-kind="own_server" onClick={() => send(s.address || '', serverTitle(s), s.version || null)}>
              <Icon id="i-server" />
              <span className="chat-srv-name">{serverTitle(s)}</span>
              <span className="chat-srv-addr">{t('Мой сервер')}</span>
            </button>
          ))}
          {servers && !mine.length ? (
            <button
              className="chat-srv-row make"
              data-track="invite_new_server"
              onClick={() => {
                setOpen(false)
                inviteViaNewServer(target)
              }}
            >
              <Icon id="i-plus" />
              <span className="chat-srv-name">{t('Создать свой сервер')}</span>
            </button>
          ) : null}
          {recent.map((s) => (
            <button key={s.key} className="chat-srv-row" data-track="invite_recent_server" onClick={() => send(s.key, s.label || s.key)}>
              <Icon id="i-server" />
              <span className="chat-srv-name">{s.label || s.key}</span>
              <span className="chat-srv-addr">{s.key}</span>
            </button>
          ))}
          <div className="chat-srv-manual">
            <div className="input sm">
              <input
                placeholder={t('Адрес сервера')}
                value={addr}
                spellCheck={false}
                onChange={(e) => setAddr(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') send(addr.trim(), addr.trim())
                }}
              />
            </div>
            <button className="btn sm secondary" disabled={!isServerAddr(addr)} data-track="invite_address" onClick={() => send(addr.trim(), addr.trim())}>
              {t('Позвать')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function CallTool({ uid, nick }: { uid: string; nick: string }) {
  const t = useT()
  const status = useCall((s) => s.status)
  if (!uid || !callSupported()) return null
  return (
    <button
      className="tg-ic"
      data-track="call"
      aria-label={status === 'idle' ? t('Позвонить') : t('Уже идёт звонок')}
      disabled={status !== 'idle'}
      onClick={() => void callFriend(uid, nick)}
    >
      <Icon id="i-phone" flat />
    </button>
  )
}

/** Звонок группе: разговор идёт сам по себе, кнопка заводит внутрь. */
export function RoomCallTool({ room }: { room: Room }) {
  const mode = useCall((s) => s.mode)
  const roomId = useCall((s) => s.roomId)
  const status = useCall((s) => s.status)
  return callSupported() ? <RoomCallButton room={room} here={mode === 'room' && roomId === room.id && status !== 'idle'} busy={status !== 'idle'} /> : null
}

const FLASH_MS = 1400
const JUMP_PAGES = 20
const JUMP_FRAMES = 12

/** Цвет ника в группе: у одного человека всегда тот же. */
const nickTone = (nick = '') => [...nick].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 6

/** Открытая переписка: лента и поле ввода. Шапку с человеком рисует экран «Друзья». */
export function ChatThread() {
  const t = useT()
  const {
    chatOpen,
    chatNick,
    chatWith,
    chatRoom,
    chatHeader,
    chatMsgs,
    chatEmpty,
    chatSeq,
    chatHasMore,
    chatOlderBusy,
    chatPeerReadAt,
    chatTyping,
    chatTypers,
    chatFresh,
  } = useFriends()
  const peerStreak = useFriendStreaks((s) => (chatWith ? s.byId[chatWith] : undefined))
  useEffect(() => {
    if (chatOpen) void useFriendStreaks.getState().load()
  }, [chatOpen])
  const bodyRef = useRef<HTMLDivElement>(null)
  const [atBottom, setAtBottom] = useState(true)
  const atBottomRef = useRef(true)
  atBottomRef.current = atBottom
  const [menu, setMenu] = useState<MenuAt | null>(null)
  const [flashId, setFlashId] = useState('')
  const flashTimer = useRef(0)

  useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  /// Цитата ведёт к оригиналу, но тот может лежать выше загруженной страницы —
  /// подтягиваем историю, пока он не появится, иначе переход молча не сработал бы
  /// именно на старой переписке, где он и нужен.
  const jumpToMessage = useCallback((id: string) => {
    const focus = () => {
      const body = bodyRef.current
      const el = body && body.querySelector('[data-mid="' + CSS.escape(id) + '"]')
      if (!el) return false
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      window.clearTimeout(flashTimer.current)
      // Повторный переход к тому же сообщению обязан мигнуть снова: класс уже
      // висит, и без кадра без него анимация не перезапускается — выглядело так,
      // будто вторым нажатием ничего не происходит.
      setFlashId('')
      requestAnimationFrame(() => {
        setFlashId(id)
        flashTimer.current = window.setTimeout(() => setFlashId(''), FLASH_MS)
      })
      return true
    }
    if (focus()) return
    // Пока идёт догрузка, лента не должна прыгать вниз за новыми сообщениями —
    // человек уже уходит вверх, к оригиналу.
    setAtBottom(false)
    void (async () => {
      for (let i = 0; i < JUMP_PAGES; i++) {
        const s = useFriends.getState()
        if (s.chatMsgs.some((m) => m.id === id) || !s.chatHasMore) break
        if (!(await loadOlderChat())) break
      }
      // Рендер прилетевшей страницы идёт своим кадром: ищем узел, пока он не
      // появится, а не один раз сразу после ответа сервера.
      for (let i = 0; i < JUMP_FRAMES; i++) {
        await new Promise((r) => requestAnimationFrame(r))
        if (focus()) return
      }
      showToast(t('Не нашли это сообщение — возможно, оно удалено'), 'error')
    })()
  }, [])

  // Меню приколочено к точке экрана: прокрутка переписки увела бы его от своего
  // сообщения, поэтому закрывается вместе с любым движением ленты.
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    const onDown = (e: MouseEvent) => {
      // Пункт меню исчезает вместе с меню, поэтому проверяем попадание на
      // нажатии — иначе закрытие съедало бы собственный клик.
      if (e.target instanceof Element && e.target.closest('.msg-menu')) return
      close()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', close)
    }
  }, [menu])

  useEffect(() => {
    if (!chatOpen) setMenu(null)
  }, [chatOpen, chatWith, chatRoom])

  /** Первое из непрочитанных: считаем чужие с конца. */
  const freshAt = useMemo(() => {
    let left = chatFresh
    if (!left) return -1
    for (let i = chatMsgs.length - 1; i >= 0; i--) if (!chatMsgs[i]!.me && --left === 0) return i
    return -1
  }, [chatFresh, chatMsgs])

  const scrollDown = useCallback(() => {
    const b = bodyRef.current
    if (b) b.scrollTop = b.scrollHeight
  }, [])

  useEffect(() => {
    // A new message must not yank the view away from the history being read.
    if (atBottomRef.current) scrollDown()
  }, [chatSeq, chatMsgs.length, scrollDown])

  useEffect(() => {
    if (!chatOpen) return
    setAtBottom(true)
    scrollDown()
  }, [chatOpen, chatWith, chatRoom, scrollDown])

  const jump = useJump((s) => s.id)
  useEffect(() => {
    if (!jump || !chatMsgs.length) return
    useJump.setState({ id: '' })
    jumpToMessage(jump)
  }, [jump, chatMsgs.length, jumpToMessage])

  const openKey = chatRoom ? chatKey(chatRoom, true) : chatKey(chatWith, false)
  useEffect(() => lineFromOpen(openKey, chatMsgs, chatPeerReadAt), [openKey, chatMsgs, chatPeerReadAt])

  useEffect(() => {
    if (!chatOpen) return
    const sync = () => void syncChat()
    window.addEventListener('focus', sync)
    return () => window.removeEventListener('focus', sync)
  }, [chatOpen])

  const seenLen = useRef(0)
  if (atBottom) seenLen.current = chatMsgs.length
  const missed = atBottom ? 0 : chatMsgs.slice(seenLen.current).filter((m) => !m.me).length

  const onScroll = () => {
    const b = bodyRef.current
    if (!b) return
    if (menu) setMenu(null)
    setAtBottom(b.scrollHeight - b.scrollTop - b.clientHeight < 40)
    if (b.scrollTop >= 60 || !chatHasMore || chatOlderBusy) return
    const before = b.scrollHeight
    void loadOlderChat().then((n) => {
      if (!n) return
      // Prepending shifts everything down; add exactly the grown height back so
      // the message under the cursor stays under it.
      requestAnimationFrame(() => {
        if (bodyRef.current) bodyRef.current.scrollTop += bodyRef.current.scrollHeight - before
      })
    })
  }

  return (
    <div className="chat-thread" id="chat" data-private data-section="chat">
      <div className="chat-body" id="chatBody" ref={bodyRef} onScroll={onScroll}>
        {chatOlderBusy ? <div className="chat-older skel" aria-hidden="true" /> : null}
        {chatHeader ? (
          <>
            <div className="chat-prof">
              <img
                className="chat-prof-body"
                alt=""
                src={'https://api.millida.net/v2/heads/body/' + encodeURIComponent(chatHeader.nick || 'Steve') + '?size=128'}
                onError={(e) => onAvatarError(e, 128, chatHeader.nick)}
              />
              <span className="chat-prof-txt">
                <b>
                  {chatHeader.nick}
                  <StreakFire n={peerStreak} />
                </b>
                {chatHeader.text ? <span>{chatHeader.text}</span> : null}
              </span>
              <FriendStats p={chatHeader} />
            </div>
          </>
        ) : null}
        {chatMsgs.map((m, i) => {
          const inv = m.text ? parseInvite(m.text) : null
          const callLog = m.text ? parseCallLog(m.text) : null
          const mark = m.text && !m.deleted ? parseMark(m.text) : null
          const partyCard = m.text && !m.deleted ? parsePartyCard(m.text) : null
          const key = m.id || m.localId || 'i' + i
          const newDay = dayKey(m.ts) !== dayKey(chatMsgs[i - 1]?.ts)
          const day =
            (newDay && m.ts) || i === freshAt ? (
              <>
                {newDay && m.ts ? <div className="chat-day">{dayLabel(m.ts)}</div> : null}
                {i === freshAt ? <div className="chat-fresh">{t('Новые сообщения')}</div> : null}
              </>
            ) : null
          if (inv)
            return (
              <Fragment key={key}>
                {day}
                <InviteCard addr={inv.addr} name={inv.name} version={inv.version} me={m.me} />
              </Fragment>
            )
          if (mark)
            return (
              <Fragment key={key}>
                {day}
                <MarkCard mark={mark} me={m.me} />
              </Fragment>
            )
          if (partyCard)
            return (
              <Fragment key={key}>
                {day}
                <PartyCard card={partyCard} me={m.me} />
              </Fragment>
            )
          if (callLog && !chatRoom)
            return (
              <Fragment key={key}>
                {day}
                <CallLogCard log={callLog} me={m.me} uid={chatWith} nick={chatNick} />
              </Fragment>
            )
          const read = isRead(m, chatPeerReadAt)
          const actionable = !!m.id && !m.state && !m.deleted
          const openMenu = (e: { clientX: number; clientY: number; preventDefault: () => void }) => {
            if (!actionable) return
            e.preventDefault()
            setMenu({ m, x: e.clientX, y: e.clientY })
          }
          // Двойное нажатие по пузырю отвечает на него. Свои элементы внутри
          // (цитата, картинка, кнопки) имеют собственное действие и остаются за
          // пределами жеста.
          const replyOnDouble = (e: { target: EventTarget | null }) => {
            if (!actionable) return
            if (e.target instanceof Element && e.target.closest('button, a, .msg-img, .voice-wave')) return
            window.getSelection()?.removeAllRanges()
            useFriends.getState().set({ chatReplyTo: m, chatEditing: null })
          }
          // Группа, как в Telegram: ник — в первом пузыре подряд, голова — у последнего.
          const other = !!chatRoom && !m.me
          const first = !isGrouped(chatMsgs, i) || newDay
          const lastOne = !isGrouped(chatMsgs, i + 1)
          const profile = () => openPlayerProfile(m.from || '', m.fromNick || '')
          return (
            <Fragment key={key}>
              {day}
              <div
                className={'msg-row' + (m.me ? ' me' : '') + (other ? ' other' : '') + (lastOne ? ' last' : '')}
                data-mid={m.id || undefined}
                onContextMenu={openMenu}
                onDoubleClick={replyOnDouble}
              >
              <div className="msg-line">
              {other ? (
                <button className="msg-ava" aria-label={m.fromNick || t('Игрок')} data-track="msg_author" tabIndex={lastOne ? 0 : -1} onClick={profile}>
                  {lastOne ? <Head nick={m.fromNick} size={34} /> : null}
                </button>
              ) : null}
              <div
                className={
                  'msg' +
                  (m.me ? ' me' : '') +
                  (!newDay && isGrouped(chatMsgs, i) ? ' grouped' : '') +
                  (m.state === 'sending' ? ' sending' : '') +
                  (m.state === 'failed' ? ' failed' : '') +
                  (m.deleted ? ' gone' : '') +
                  (m.attachment && m.attachment.kind === 'sticker' && !m.text && !m.replyTo
                    ? ' sticker'
                    : m.attachment?.kind === 'video'
                      ? ' circle'
                      : m.attachment?.kind === 'voice' && !m.text
                        ? ' sound'
                    : m.attachment && !m.text
                      ? ' bare'
                      : '') +
                  (m.id && m.id === flashId ? ' flash' : '')
                }
              >
                {other && first ? (
                  <button className={'msg-who c' + nickTone(m.fromNick)} data-track="msg_author" onClick={profile}>
                    {m.fromNick || t('Игрок')}
                  </button>
                ) : null}
                <MessageBody m={m} onJump={jumpToMessage} />
                <span className="msg-meta">
                  {m.editedAt ? <span title={t('Отредактировано')}>{t('изм.')}</span> : null}
                  <span>{timeHM(m.ts)}</span>
                  {/* Одна серая — ещё летит, две серые — сервер принял, две
                      синие — собеседник прочитал. */}
                  {m.me && m.state !== 'failed' ? <Ticks state={m.state} read={read} /> : null}
                </span>
              </div>
              {actionable ? (
                <button
                  className="msg-act"
                  aria-label={t('Действия с сообщением')}
                  data-track="msg_menu"
                  onClick={(e) => {
                    e.stopPropagation()
                    const r = e.currentTarget.getBoundingClientRect()
                    setMenu({ m, x: r.left - MENU_W, y: r.top })
                  }}
                >
                  <Icon id="i-dots" />
                </button>
              ) : null}
              </div>
              {m.reactions?.length ? (
                <div className="msg-reactions">
                  {m.reactions.map((r) => (
                    <button
                      key={r.emoji}
                      className={'msg-reaction' + (r.mine ? ' on' : '')}
                      data-track="msg_react"
                      onClick={() =>
                        toggleChatReaction(m.id || '', r.emoji).catch(() =>
                          showToast(t('Реакция не поставилась'), 'error'),
                        )
                      }
                    >
                      <ReactionArt emoji={r.emoji} /> {r.count}
                    </button>
                  ))}
                </div>
              ) : null}
              {m.state === 'failed' ? (
                <div className="msg-fail">
                  <span>{t('Не отправлено')}</span>
                  <button data-track="msg_retry" onClick={() => void retryChat(m.localId || '')}>{t('Повторить')}</button>
                  <button data-track="msg_drop" onClick={() => dropFailedChat(m.localId || '')}>{t('Удалить')}</button>
                </div>
              ) : null}
              </div>
            </Fragment>
          )
        })}
        {chatRoom ? (
          chatTypers.length ? (
            <div className="chat-typing">
              {chatTypers.length > 2
                ? t('{names} и ещё {n} печатают…', { names: chatTypers.slice(0, 2).join(', '), n: chatTypers.length - 2 })
                : chatTypers.length > 1
                  ? t('{names} печатают…', { names: chatTypers.join(', ') })
                  : t('{name} печатает…', { name: chatTypers[0] ?? '' })}
            </div>
          ) : null
        ) : chatTyping ? (
          <div className="chat-typing">{t('{name} печатает…', { name: chatNick })}</div>
        ) : null}
        {!chatHeader && chatEmpty && !chatMsgs.length ? (
          <p className="faint-note">{chatRoom ? t('Пока тихо — начни разговор') : t('Напиши первым')}</p>
        ) : null}
      </div>
      {!atBottom ? (
        <button className="tg-down" aria-label={t('К последним')} data-track="chat_scroll_down" onClick={scrollDown}>
          <Icon id="i-chev-d" flat />
          {missed ? <em>{missed > 99 ? '99+' : missed}</em> : null}
        </button>
      ) : null}
      {menu ? <MessageMenu at={menu} close={() => setMenu(null)} /> : null}
      <Composer key={openKey} scope={openKey} />
      <ForwardPicker />
      <ReportMenu />
    </div>
  )
}
