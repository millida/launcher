import { useEffect, useMemo, useRef, useState } from 'react'
import { ChatThread } from '../components/Chat'
import { Head } from '../components/Head'
import { Icon } from '../components/Icon'
import { InviteBoard, useInviteData } from '../components/friends/InviteBoard'
import { AddRows, exactOf, isTechnicalNick, requestFor, sendRequest, useNickLookup } from '../components/friends/FriendSearch'
import { ReqRow, SentRow } from '../components/friends/FriendsPage'
import { BLOCKED_EVENT } from '../components/friends/friendOps'
import { addCandidate, norm, useFriendsTab } from '../components/friends/friendsView'
import { tierArts } from '../components/friends/InviteTrack'
import { MenuButton, type MenuItem } from '../components/messenger/QuietMenu'
import { FriendsTrack } from '../components/friends/FriendsTrack'
import { FoundMessages, useFoundMessages } from '../components/messenger/FoundMessages'
import { GroupHead, PeerHead } from '../components/messenger/TalkHead'
import { PersonRow, TalkRow } from '../components/messenger/TalkRow'
import { allTalks, people, talkMatches, type Talk } from '../components/messenger/talks'
import { PageHeader } from '../components/v8/PageHeader'
import { Skeleton } from '../components/v8/Skeleton'
import { api } from '../lib/api'
import { apiErrorText } from '../lib/apiError'
import { copyText } from '../lib/clipboard'
import { befriendPending } from '../lib/friendLink'
import { chatKey } from '../lib/overlayChats'
import { loadPrivacy, usePrivacy } from '../lib/privacy'
import { showLogin } from '../lib/session'
import { trackFailure } from '../lib/telemetry'
import { HubStage } from '../stage/HubStage'
import { useHasMillida } from '../state/auth'
import { loadLines } from '../state/chatLines'
import { useChatLocal } from '../state/chatLocal'
import { closeTalk, useChatFrom } from '../state/chatScreen'
import { loadFriends, openChat, openRoomChat, useFriends } from '../state/friends'
import { useFriendStreaks } from '../state/friendStreaks'
import { refreshGameNick, useGameNick } from '../state/gameNick'
import { loadRooms, openRoomCreate, useRooms } from '../state/rooms'
import { useTopBar } from '../state/topbar'
import { setScreen, showToast } from '../state/ui'
import { useT } from '../i18n'
import '../styles/18-v8-servers.css'
import '../styles/pixel/friends.css'
import '../styles/pixel/v8-chat.css'
import '../styles/pixel/go-button.css'
import './servers-stage.css'
import './friends-stage.css'
import '../components/messenger/messenger.css'

interface Blocked {
  blockedId: string
  user?: { id: string; nickname?: string; displayName?: string; avatarUrl?: string | null } | null
}

function Gate({ on }: { on: boolean }) {
  const t = useT()
  return (
    <>
      <HubStage
        screen="friends"
        on={on}
        home={null}
        empty={{
          title: t('Играй вместе с друзьями'),
          meta: (
            <>
              <span>{t('Кто играет')}</span>
              <span>{t('Зайти к другу')}</span>
              <span>{t('Чат')}</span>
              <span>{t('Звонки')}</span>
            </>
          ),
          play: { label: t('Войти'), run: () => showLogin(), track: 'login', icon: 'i-login' },
        }}
      />
      {/* Свой сервер — то, ради чего офлайн-ник зашёл в «Друзья»: бесплатно, после входа (живой тест 06.12.2026). */}
      <button className="fps-host" data-scene-tint="" data-tile data-sound="open" data-track="friends_gate_host" onClick={() => showLogin('hosting')}>
        <img src="/lobby/duo@2x.webp" alt="" draggable={false} />
        <span>
          <b>{t('Свой сервер бесплатно')}</b>
          <span>{t('Позови друзей — запуск за минуту')}</span>
        </span>
      </button>
    </>
  )
}

type Folder = 'all' | 'friends' | 'groups' | 'requests'
const FOLDER_KEY = 'm-chat-folder'
const LAST_KEY = 'm-chat-last'
const FOLDERS: Folder[] = ['all', 'friends', 'groups', 'requests']
const savedFolder = (): Folder => {
  const v = localStorage.getItem(FOLDER_KEY) as Folder
  return FOLDERS.includes(v) ? v : 'all'
}

/** «+» у поиска: добавить друга, собрать группу, позвать по ссылке; тут же мой ник и невидимка. */
function PlusMenu({ onAdd, onInvite }: { onAdd: () => void; onInvite: () => void }) {
  const t = useT()
  const nick = useGameNick((s) => s.accountNick)
  const visible = usePrivacy((s) => s.settings.showActivity)
  const copy = async () => {
    const ok = await copyText(nick)
    showToast(ok ? t('Ник скопирован: {nick}', { nick }) : t('Не удалось скопировать ник'), ok ? 'ok' : 'error')
  }
  const hide = () =>
    void usePrivacy
      .getState()
      .patch({ showActivity: !visible })
      .then(() => showToast(visible ? t('Невидимка: друзья видят тебя не в сети') : t('Ты снова в сети для друзей')))
      .catch(() => showToast(t('Не удалось сменить статус — попробуй ещё раз'), 'error'))
  const items: MenuItem[] = [
    { icon: 'i-user', label: t('Добавить друга'), track: 'add_friend_open', run: onAdd },
    { icon: 'i-users', label: t('Новая группа'), track: 'room_create', run: openRoomCreate },
    { icon: 'i-gift', label: t('Позвать друга'), track: 'friends_invite_open', run: onInvite },
    ...(nick && !isTechnicalNick(nick) ? [{ icon: 'i-copy', label: t('Мой ник: {nick}', { nick }), track: 'copy_my_nick', run: () => void copy() }] : []),
    { icon: 'i-eye', label: visible ? t('Стать невидимкой') : t('Показать, что я в сети'), track: 'friends_invisible', run: hide },
  ]
  return <MenuButton icon="i-plus" label={t('Новый чат')} track="chat_plus" items={items} />
}

/**
 * «Друзья» — мессенджер, как Telegram (владелец 26.12.2026: «чтобы хотелось туда возвращаться»): слева чаты по времени с
 * последней строкой, над ними папки Все · Друзья · Группы · Заявки, справа разговор на всю высоту. На узком окне —
 * одна колонка: список, потом чат, папки внизу.
 */
export function Friends({ on }: { on: boolean }) {
  const t = useT()
  const millida = useHasMillida()
  const { friends, reqIn, reqOut, failed, chatOpen, chatWith, chatRoom, chatNick } = useFriends()
  const rooms = useRooms((s) => s.rooms)
  const me = useRooms((s) => s.me)
  const pins = useChatLocal((s) => s.pins)
  const from = useChatFrom((s) => s.from)
  const setBack = useTopBar((s) => s.setBack)
  const setTitle = useTopBar((s) => s.setTitle)
  const myNick = useGameNick((s) => s.accountNick)
  const invites = useInviteData(on && millida)
  const [folder, setFolder] = useState<Folder>(savedFolder)
  const [q, setQ] = useState('')
  const [inviting, setInviting] = useState(false)
  const [blocked, setBlocked] = useState<Blocked[]>([])
  const [ready, setReady] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const booted = useRef(false)

  const pick = (f: Folder) => {
    setFolder(f)
    setQ('')
    localStorage.setItem(FOLDER_KEY, f)
  }

  const loadBlocked = () =>
    void api('/core/blocks')
      .then((r) => setBlocked(Array.isArray(r?.items) ? r.items : []))
      .catch(() => setBlocked([]))

  useEffect(() => {
    if (!on || !millida) return
    void Promise.all([loadFriends(), loadRooms()]).finally(() => setReady(true))
    // Ссылку друга открыли до входа: код дождался, теперь можно дружить.
    void befriendPending()
    void useFriendStreaks.getState().load()
    void refreshGameNick()
    void loadPrivacy().catch(() => {})
    loadBlocked()
    window.addEventListener(BLOCKED_EVENT, loadBlocked)
    return () => window.removeEventListener(BLOCKED_EVENT, loadBlocked)
  }, [on, millida])

  useEffect(() => {
    if (on && millida) void loadLines(friends, rooms)
  }, [on, millida, friends, rooms])

  // Уведомление о заявке открывает папку «Заявки», приглашение — доску наград.
  const asked = useFriendsTab((s) => s.tab)
  useEffect(() => {
    if (!on || !asked) return
    useFriendsTab.setState({ tab: null })
    if (asked === 'invite') return setInviting(true)
    setInviting(false)
    pick('requests')
  }, [on, asked])

  const open = chatOpen && (chatWith || chatRoom) ? chatKey(chatRoom || chatWith, !!chatRoom) : ''
  useEffect(() => {
    if (!open) return
    if (!useFriendsTab.getState().tab) setInviting(false)
    localStorage.setItem(LAST_KEY, open)
  }, [open])

  const openTalk = (x: Talk) => void (x.room ? openRoomChat(x.id, x.title) : openChat(x.id, x.title))
  const talks = useMemo(() => allTalks(friends, rooms, pins, open), [friends, rooms, pins, open])

  // Вход: последний разговор открывается сам, если в нём нет непрочитанного — чужое сообщение не отметится прочитанным без нажатия.
  useEffect(() => {
    if (!on || !ready || booted.current) return
    booted.current = true
    if (open || window.innerWidth <= 700) return
    const last = talks.find((x) => x.key === localStorage.getItem(LAST_KEY) && !x.unread)
    if (last) openTalk(last)
  }, [on, ready, open, talks])

  // «Назад»: с доски приглашений — к чатам, из разговора, открытого с другого экрана, — туда, откуда пришли.
  useEffect(() => {
    if (!on || (!inviting && !from)) return
    setBack(() => (inviting ? setInviting(false) : setScreen(from!)))
    return () => setBack(null)
  }, [on, inviting, from, setBack])
  useEffect(() => {
    if (!on || !inviting) return
    setTitle(t('Позвать друга'))
    return () => setTitle(null)
  }, [on, inviting, setTitle, t])

  // Esc закрывает разговор, а не весь экран; открытое меню или окно поверх закрываются первыми.
  useEffect(() => {
    if (!on || !open) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.modal-bg.vis, .v8-ov, .msg-menu, .tg-menu, .lightbox')) return
      const s = useFriends.getState()
      if (s.chatReplyTo || s.chatEditing) return
      e.preventDefault()
      e.stopPropagation()
      closeTalk()
    }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [on, open])

  const needle = norm(q)
  const found = useMemo(() => (needle ? talks.filter((x) => talkMatches(x, needle)) : talks), [talks, needle])
  const persons = useMemo(() => people(friends).filter((f) => !needle || norm(f.nickname).includes(needle) || norm(f.gameNick).includes(needle)), [friends, needle])
  const candidate = millida ? addCandidate(q, friends, reqOut, isTechnicalNick(myNick) ? '' : myNick) : ''
  const { list: strangers, done } = useNickLookup(candidate)
  const said = useFoundMessages(needle)
  const clear = () => setQ('')

  if (!millida)
    return (
      <section className={'screen' + (on ? ' on' : '')} id="s-friends">
        <PageHeader title={t('Друзья')} />
        <Gate on={on} />
      </section>
    )

  const peer = friends.find((f) => f.userId === chatWith)
  const room = chatRoom ? rooms.find((r) => r.id === chatRoom) : undefined
  const loading = (!ready || failed) && !friends.length && !rooms.length
  const next = invites.data?.tiers.find((x) => !x.reached)
  const chatIds = new Set(found.filter((x) => !x.room).map((x) => x.id))

  /** Enter в поиске: первое, что нашлось; ничего — заявка по нику. */
  const enter = () => {
    if (!needle) return
    const first = found[0]
    if (first) return (openTalk(first), clear())
    if (persons[0]) return (void openChat(persons[0].userId, persons[0].nickname || ''), clear())
    if (candidate) void sendRequest(requestFor(candidate, exactOf(candidate, strangers) ?? strangers.find((u) => u.gameNick) ?? null), clear)
  }
  const unblock = (b: Blocked, nick: string) =>
    api('/core/blocks/' + encodeURIComponent(b.blockedId), { method: 'DELETE' })
      .then(() => showToast(t('{nick} разблокирован', { nick })))
      .catch((e) => {
        trackFailure('friends', e, { step: 'unblock' })
        showToast(apiErrorText(e, t('Не удалось разблокировать')), 'error')
      })
      .finally(loadBlocked)

  const talkRows = (list: Talk[]) => list.map((x) => <TalkRow key={x.key} talk={x} on={x.key === open} me={me} onOpen={() => openTalk(x)} />)
  const personRows = (list: typeof friends) => list.map((f) => <PersonRow key={f.userId} f={f} on={chatKey(f.userId, false) === open} onOpen={() => void openChat(f.userId, f.nickname || '')} />)
  const add = () => field.current?.focus()
  // Первой строкой у чатов и друзей: ближайшая награда и сколько до неё. Числа и картинка — из ответа службы.
  const prize = next ? tierArts(next, 44, t, true) : []
  const invite = (
    <button className="tg-row tg-call" data-track="friends_invite_open" onClick={() => setInviting(true)}>
      <span className="tg-face art">{(prize.find((x) => x.key === 'chest') ?? prize[0])?.node ?? <Icon id="i-gift" />}</span>
      <span className="tg-row-t">
        <span>
          <b>{t('Позвать друга')}</b>
        </span>
        {next ? <span className="tg-line">{(next.chest ? t('До сундука ещё {n}', { n: next.friends - invites.data!.qualified }) : t('До награды ещё {n}', { n: next.friends - invites.data!.qualified }))}</span> : null}
      </span>
      {next ? <strong>{t('{n} из {max}', { n: invites.data!.qualified, max: next.friends })}</strong> : null}
    </button>
  )

  const listOf = (): React.ReactNode => {
    if (loading) return <Skeleton kind="row" n={7} />
    if (needle) {
      const rest = persons.filter((f) => !chatIds.has(f.userId))
      return (
        <>
          {found.length ? <h3>{t('Чаты')}</h3> : null}
          {talkRows(found)}
          {rest.length ? <h3>{t('Друзья')}</h3> : null}
          {personRows(rest)}
          {said.length ? <h3>{t('Сообщения')}</h3> : null}
          <FoundMessages list={said} q={needle} friends={friends} rooms={rooms} me={me} onOpen={clear} />
          {candidate ? <h3>{t('Игроки Millida')}</h3> : null}
          {candidate ? <AddRows nick={candidate} found={strangers} done={done} onSent={clear} /> : !found.length && !rest.length && !said.length ? <p className="tg-none">{t('Никого не нашли')}</p> : null}
        </>
      )
    }
    if (folder === 'friends')
      return (
        <>
          {invite}
          {personRows(persons)}
        </>
      )
    if (folder === 'groups')
      return (
        <>
          {talkRows(talks.filter((x) => x.room))}
          <button className="tg-row tg-call" data-track="room_create" onClick={openRoomCreate}>
            <span className="tg-face plus">
              <Icon id="i-plus" flat />
            </span>
            <span className="tg-row-t">
              <span>
                <b>{t('Новая группа')}</b>
              </span>
            </span>
          </button>
        </>
      )
    if (folder === 'requests')
      return (
        <>
          {reqIn.map((r) => (
            <ReqRow key={r.id} r={r} />
          ))}
          {reqOut.map((r) => (
            <SentRow key={r.id} r={r} />
          ))}
          {!reqIn.length && !reqOut.length ? <p className="tg-none">{t('Заявок нет')}</p> : null}
          {blocked.length ? <h3>{t('Заблокированы')}</h3> : null}
          {blocked.map((b) => {
            const nick = b.user?.nickname || b.user?.displayName || t('Пользователь')
            return (
              <div className="fp-row req off" key={b.blockedId}>
                <Head nick={b.user?.nickname} size={40} />
                <span className="fp-txt">
                  <b className="fp-nick">
                    <bdi>{nick}</bdi>
                  </b>
                </span>
                <button className="tg-quiet" data-track="unblock" onClick={() => void unblock(b, nick)}>
                  {t('Вернуть')}
                </button>
              </div>
            )
          })}
        </>
      )
    return (
      <>
        {invite}
        {talks.length ? talkRows(talks) : <p className="tg-none">{t('Чатов пока нет')}</p>}
      </>
    )
  }

  const unread = (list: Talk[]) => list.reduce((n, x) => n + (x.unread ? 1 : 0), 0)
  const folders: { key: Folder; icon: string; label: string; n: number }[] = [
    { key: 'all', icon: 'i-msg', label: t('Все'), n: unread(talks) },
    { key: 'friends', icon: 'i-user', label: t('Друзья'), n: 0 },
    { key: 'groups', icon: 'i-users', label: t('Группы'), n: unread(talks.filter((x) => x.room)) },
    { key: 'requests', icon: 'i-inbox', label: t('Заявки'), n: reqIn.length },
  ]

  return (
    <section className={'screen tg' + (on ? ' on' : '') + (open ? ' talking' : '')} id="s-friends">
      <PageHeader title={t('Друзья')} />
      {inviting ? (
        <InviteBoard data={invites.data} setData={invites.setData} retry={invites.retry} />
      ) : (
        <div className="tg-win">
          <aside className="tg-side">
            <div className="tg-top">
              <label className="tg-find">
                <Icon id="i-search" flat />
                <input
                  ref={field}
                  id="frQ"
                  dir="auto"
                  placeholder={t('Поиск или ник друга')}
                  value={q}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') enter()
                    else if (e.key === 'Escape' && q) {
                      e.preventDefault()
                      e.stopPropagation()
                      clear()
                    }
                  }}
                />
                {q ? (
                  <button aria-label={t('Очистить')} data-track="search_clear" onClick={clear}>
                    <Icon id="i-x" flat />
                  </button>
                ) : null}
              </label>
              <PlusMenu onAdd={add} onInvite={() => setInviting(true)} />
            </div>
            <nav className="tg-folders" role="tablist">
              {folders.map((f) => (
                <button key={f.key} role="tab" aria-selected={!needle && folder === f.key} data-track={'chat_folder_' + f.key} onClick={() => pick(f.key)}>
                  <Icon id={f.icon} flat />
                  <span>{f.label}</span>
                  {f.n ? <em>{f.n}</em> : null}
                </button>
              ))}
            </nav>
            <div className="tg-list" id="frList" data-section={'chat_list_' + folder}>
              {listOf()}
            </div>
          </aside>
          <main className="tg-main">
            {open ? (
              <>
                {room ? <GroupHead room={room} me={me} onBack={closeTalk} /> : <PeerHead uid={chatWith} nick={chatNick} f={peer} onBack={closeTalk} />}
                <ChatThread />
              </>
            ) : (
              <p className="tg-pick">{t('Выбери, кому написать')}</p>
            )}
          </main>
        </div>
      )}
      <FriendsTrack data={invites.data} nick={myNick} plain={inviting} />
    </section>
  )
}
