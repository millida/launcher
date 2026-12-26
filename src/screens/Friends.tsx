import { Skeleton as KitSkeleton } from '../components/v8/Skeleton'
import { EmptyState } from '../components/v8/EmptyState'
import { PageHeader } from '../components/v8/PageHeader'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { useT } from '../i18n'
import { Head } from '../components/Head'
import { PROFILE_URL, api, openExt } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { apiErrorText } from '../lib/apiError'
import { trackFailure } from '../lib/telemetry'
import { showLogin } from '../lib/session'
import { showToast } from '../state/ui'
import { useHasMillida } from '../state/auth'
import { refreshGameNick, useGameNick } from '../state/gameNick'
import { loadFriends, openFriendProfile, unreadTotal, useFriends } from '../state/friends'
import { hoursOf, loadFriendHours, useFriendHours } from '../state/friendHours'
import { loadRooms, roomsUnreadTotal, useRooms } from '../state/rooms'
import { openMessages } from '../state/chatScreen'
import { BLOCKED_EVENT } from '../components/friends/friendOps'
import { InviteLadder, InviteStrip, useInvites } from '../components/friends/InviteSimple'
import { ReqRow, SentRow, scrollToSection } from '../components/friends/FriendsPage'
import { INVITE_KEY, InviteTile, StageFriend, friendKey } from '../components/friends/StageFriend'
import { Company } from '../components/friends/Company'
import { HubStage } from '../stage/HubStage'
import { versionScene } from '../lib/sceneArt'
import { Section } from '../components/v8/Section'
import { AddRows, exactOf, isTechnicalNick, requestFor, sendRequest, useNickLookup } from '../components/friends/FriendSearch'
import { unreadText } from '../components/friends/ChatRow'
import { useFriendStreaks } from '../state/friendStreaks'
import '../styles/pixel/retention.css'
import {
  addCandidate,
  matchFriend,
  matchRequest,
  norm,
} from '../components/friends/friendsView'
import type { FriendsTab } from '../components/friends/friendsView'
import { FRIENDS_TAB_EVENT } from '../components/friends/friendsView'
import type { Friend } from '../state/friends'
import '../styles/pixel/friends.css'
import '../styles/pixel/v8-chat.css'
import '../styles/pixel/friends-ps.css'
import '../styles/pixel/invite.css'
import './servers-stage.css'
import './friends-stage.css'

/** Только dev: два вида первого экрана на выбор владельцу, `?company=row|doors`. */
const LOOK = import.meta.env.DEV ? (new URLSearchParams(location.search).get('company') as 'row' | 'doors' | null) : null

interface Blocked {
  blockedId: string
  user?: { id: string; nickname?: string; displayName?: string; avatarUrl?: string | null } | null
}


export function Friends({ on }: { on: boolean }) {
  const t = useT()
  const friends = useFriends((s) => s.friends)
  const reqIn = useFriends((s) => s.reqIn)
  const reqOut = useFriends((s) => s.reqOut)
  const failed = useFriends((s) => s.failed)
  const rooms = useRooms((s) => s.rooms)
  const millida = useHasMillida()
  const inv = useInvites(on && millida)
  const [q, setQ] = useState('')
  const [view, setView] = useState<'now' | 'hours'>('now')
  const [blocked, setBlocked] = useState<Blocked[]>([])
  const [ready, setReady] = useState(false)
  const hoursMap = useFriendHours((s) => s.sec)
  const findRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (on) void useFriendStreaks.getState().load()
  }, [on])

  // Уведомление о заявке зовёт к «Заявкам»: страница одна, якорь прокручивает.
  useEffect(() => {
    const on = (e: Event) => {
      const t = (e as CustomEvent).detail as FriendsTab
      if (t) setTimeout(() => scrollToSection(t), 0)
    }
    window.addEventListener(FRIENDS_TAB_EVENT, on)
    return () => window.removeEventListener(FRIENDS_TAB_EVENT, on)
  }, [])

  const loadBlocked = async () => {
    try {
      const r = await api('/core/blocks')
      setBlocked(Array.isArray(r?.items) ? r.items : [])
    } catch {
      setBlocked([])
    }
  }
  useEffect(() => {
    if (!on || !millida) return
    void Promise.all([loadFriends(), loadRooms()]).finally(() => setReady(true))
    void loadBlocked()
    void refreshGameNick()
  }, [on, millida])

  useEffect(() => {
    const again = () => void loadBlocked()
    window.addEventListener(BLOCKED_EVENT, again)
    return () => window.removeEventListener(BLOCKED_EVENT, again)
  }, [])

  // Часы приходят по одному из профиля: список их не отдаёт (см. state/friendHours).
  useEffect(() => {
    if (!on || !millida || !friends.length) return
    loadFriendHours(friends.map((f) => f.userId))
  }, [on, millida, friends])

  // Тост успеха — только после ответа службы: на сбое игрок видел
  // «заблокирован», а человек оставался в друзьях.
  const unblock = (b: Blocked) => {
    const nick = b.user?.nickname || b.user?.displayName || ''
    api('/core/blocks/' + encodeURIComponent(b.blockedId), { method: 'DELETE' })
      .then(() => showToast(t('{nick} разблокирован', { nick })))
      .catch((e) => {
        trackFailure('friends', e, { step: 'unblock' })
        showToast(apiErrorText(e, t('Не удалось разблокировать')), 'error')
      })
      .finally(() => void loadBlocked())
  }

  const gated = !millida
  const accountNick = useGameNick((s) => s.accountNick)
  const myNick = accountNick && !isTechnicalNick(accountNick) ? accountNick : ''
  const copyNick = async () => {
    const ok = await copyText(myNick)
    showToast(ok ? t('Ник скопирован: {nick}', { nick: myNick }) : t('Не удалось скопировать ник'), ok ? 'ok' : 'error')
  }

  // ── Поиск: одно поле фильтрует вкладку и превращается в заявку ─────────────
  const needle = norm(q)
  const visible = useMemo(() => friends.filter((f) => matchFriend(f, needle)), [friends, needle])
  const inShown = reqIn.filter((r) => matchRequest(r, needle))
  const outShown = reqOut.filter((r) => matchRequest(r, needle))
  const candidate = gated ? '' : addCandidate(q, friends, reqOut, myNick)
  const found = useNickLookup(candidate)
  const clearQ = () => setQ('')

  /// Порядок «Онлайн»: в игре, в сети, остальные.
  const rank = (f: Friend) => (f.playing ? 0 : f.online ? 1 : 2)
  const byOnline = useMemo(() => visible.slice().sort((a, b) => rank(a) - rank(b)), [visible])
  /// «По часам»: у кого часы известны — по убыванию, остальные следом без выдуманного нуля.
  const byHours = useMemo(() => {
    const val = (f: Friend) => hoursMap[f.userId] ?? -1
    return visible.slice().sort((a, b) => val(b) - val(a))
  }, [visible, hoursMap])
  /// Часы отдаёт только профиль друга (всего за время в лаунчере); нет ни у кого — переключателя нет.
  const hasHours = friends.some((f) => (hoursMap[f.userId] ?? 0) > 0)
  const hoursMode = view === 'hours' && hasHours
  const shown = hoursMode ? byHours : byOnline

  /// Что сделает Enter: первое, что стоит в списке вкладки. Строка «Добавить»
  /// первая, только когда совпадений нет — иначе «Kir» + Enter отправлял бы
  /// заявку незнакомцу вместо того, чтобы открыть Kirpich.
  const addFirst = !!candidate && (!needle || visible.length === 0)
  const addRows = candidate ? <AddRows nick={candidate} found={found} onSent={clearQ} lead={addFirst} /> : null
  const enter = () => {
    if (!needle) return
    if (visible.length) {
      const first = shown[0]
      void openFriendProfile(first.userId, first.nickname || '')
      return
    }
    if (candidate && addFirst) void sendRequest(requestFor(candidate, exactOf(candidate, found)), clearQ)
  }


  const chatUnread = unreadTotal(friends) + roomsUnreadTotal(rooms)
  const loading = !ready && !friends.length && !rooms.length

  const progress = <span>{t('{n} из {m}', { n: inv.done, m: inv.goal })}</span>
  const friendsList = () => {
    if (loading || (failed && !friends.length)) return <div className="fps-grid"><KitSkeleton kind="tile" n={6} /></div>
    if (friends.length && !visible.length) return needle && !candidate ? <EmptyState icon="i-search" title={t('Никого не нашли')} /> : null
    let place = 0
    return (
      <div className="fps-grid">
        {needle ? null : <InviteTile promise={inv.promise} progress={progress} onCall={() => void inv.call()} />}
        {shown.map((f) => {
          const h = hoursMode ? hoursOf(hoursMap, f.userId) : null
          return <StageFriend key={f.userId} f={f} hours={h} place={h && ++place <= 3 ? place : undefined} />
        })}
      </div>
    )
  }
  // На сцене с первого кадра — тот, к кому можно зайти; никого нет в сети — приглашение.
  const lead = byOnline.find((f) => f.online)

  return (
    <section className={'screen' + (on ? ' on' : '')} id="s-friends">
      <PageHeader title={t('Друзья')} />

      {gated ? (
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
              scene: versionScene('1.14'),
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
      ) : (
        <>
          <div className="fps-bar" data-scene-tint="">
            <label className="input fps-q">
              <Icon id="i-search" />
              <input
                ref={findRef}
                id="frQ"
                dir="auto"
                placeholder={t('Ник или код')}
                value={q}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') enter()
                  else if (e.key === 'Escape') {
                    e.stopPropagation()
                    clearQ()
                  }
                }}
              />
              {q ? (
                <button className="fr-q-x" aria-label={t('Очистить')} data-track="search_clear" onClick={clearQ}>
                  <Icon id="i-x" />
                </button>
              ) : null}
            </label>
            {/* Рефералка — первой строкой экрана (владелец 18.12.2026: «чтобы хотелось звать»). */}
            <InviteStrip inv={inv} />
            {/* Переписки и группы — свой экран, как в Telegram (владелец 24.09.2026). */}
            <button className="btn md secondary fr-to-chat" data-track="nav_messages" onClick={openMessages}>
              <Icon id="i-msg" />
              {t('Сообщения')}
              {chatUnread ? <span className="fr-tab-n hot">{unreadText(chatUnread)}</span> : null}
            </button>
          </div>
          {LOOK ? (
            <Company on={on} me={myNick || accountNick || ''} friends={byOnline} onCall={() => void inv.call()} view={LOOK} />
          ) : (
            <HubStage screen="friends" on={on} home={lead ? friendKey(lead) : INVITE_KEY} />
          )}

          <div className="fps-body" data-scene-tint="" id="frList" data-private data-section="friends_list">
            {inShown.length || outShown.length ? (
              <Section id="fp-requests" title={t('Заявки')}>
                <div className="fps-reqs">
                  {inShown.map((r) => <ReqRow key={r.id} r={r} />)}
                  {outShown.map((r) => <SentRow key={r.id} r={r} />)}
                </div>
              </Section>
            ) : null}

            <Section
              id="fp-friends"
              title={
                <>
                  {t('Друзья')} <em className="fps-count">{friends.length}</em>
                </>
              }
              action={
                hasHours && friends.length > 1 ? (
                  <span className="segs fr-sort">
                    <button className={'seg' + (!hoursMode ? ' on' : '')} aria-pressed={!hoursMode} data-track="friends_sort_now" onClick={() => setView('now')}>
                      {t('Онлайн')}
                    </button>
                    <button className={'seg' + (hoursMode ? ' on' : '')} aria-pressed={hoursMode} data-track="friends_sort_hours" onClick={() => setView('hours')}>
                      <Icon id="i-clock" />
                      {t('По часам')}
                    </button>
                  </span>
                ) : undefined
              }
            >
              {addFirst ? addRows : null}
              {friendsList()}
              {!addFirst && needle ? addRows : null}
            </Section>

            {!needle && inv.tiers.length ? (
              <Section title={t('Награды за друзей')}>
                <InviteLadder inv={inv} />
              </Section>
            ) : null}

            {!needle && blocked.length ? (
              <Section title={t('Заблокированные · {n}', { n: blocked.length })}>
                <div className="fps-reqs">
                  {blocked.map((b) => {
                    const nick = b.user?.nickname || b.user?.displayName || t('Пользователь')
                    return (
                      <div className="fp-row req off" key={b.blockedId}>
                        <Head nick={b.user?.nickname} size={36} />
                        <span className="fp-txt">
                          <b className="fp-nick">
                            <bdi>{nick}</bdi>
                          </b>
                          <span className="fp-st">{t('Заблокирован')}</span>
                        </span>
                        <button className="btn sm secondary" data-track="unblock" onClick={() => unblock(b)}>
                          <Icon id="i-check" /> {t('Разблокировать')}
                        </button>
                      </div>
                    )
                  })}
                </div>
              </Section>
            ) : null}
          </div>

          {friends.length && !needle ? (
            <div className="fr-nick-note">
              {myNick ? (
                <p className="faint-note">
                  {t('Твой ник для друзей:')} <b>{myNick}</b>
                </p>
              ) : (
                <p className="faint-note">{t('Ник служебный — друзья тебя не найдут')}</p>
              )}
              {myNick ? (
                <button className="btn sm ghost" data-track="copy_my_nick" onClick={() => void copyNick()}>
                  <Icon id="i-copy" />
                  {t('Скопировать')}
                </button>
              ) : (
                <button className="btn sm ghost" data-track="set_nick" onClick={() => openExt(PROFILE_URL)}>
                  <Icon id="i-user" />
                  {t('Задать ник')}
                </button>
              )}
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}
