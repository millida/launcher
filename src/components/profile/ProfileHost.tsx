import { useMemo } from 'react'
import '../../styles/pixel/shop2.css'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { useT } from '../../i18n'
import { closeProfile, useProfileView, type ProfileTarget } from '../../state/profileView'
import { setScreen, showToast } from '../../state/ui'
import { getAccount, profileSlug } from '../../state/accounts'
import { useFriends, type Friend } from '../../state/friends'
import { usePlus } from '../../state/plus'
import { usePlayStats } from '../../state/playStats'
import { useDaily } from '../../state/daily'
import { PageMenu, type MenuItem } from '../../stage/PageMenu'
import { StagePage } from '../../stage/StagePage'
import { WAVE } from '../../stage/scenes'
import { friendServer, statusText } from '../../lib/friendStatus'
import { canonAddr } from '../../lib/serverAddr'
import { useServers } from '../../state/servers'
import { useFriendActions } from '../friends/useFriendActions'
import { blockFriend, removeFriend } from '../friends/friendOps'
import { sendRequest } from '../friends/FriendSearch'
import { copyText } from '../../lib/clipboard'
import { SHOWCASE_MAX, type ProfileCard } from '../../lib/profile'
import { withCard } from '../../lib/profileFlex'
import { HomeWait, ProfileHome, usePals } from './ProfileHome'
import { useCollection } from './useCollection'
import { copyProfileLink, useFlex } from './useFlex'
import { keepPins, useFriendProfile, useMyProfile } from './useProfileData'

function useCopyNick(nick: string): MenuItem {
  const t = useT()
  return {
    icon: 'i-copy',
    label: t('Скопировать ник'),
    run: () => void copyText(nick).then((ok) => ok && showToast(t('Ник скопирован'))),
  }
}

const linkItem = (label: string, nick: string): MenuItem => ({ icon: 'i-link', label, track: 'profile_link', run: () => copyProfileLink(nick) })

/** Строка «где сейчас»: играет — с иконкой сервера, иначе точка «в сети». */
function Status({ on, text, server }: { on: boolean; text: string; server?: string | null }) {
  const known = useServers((s) => (server ? s.list.find((v) => canonAddr(v.ip) === canonAddr(server)) : undefined))
  return (
    <span className={'svp-live' + (on ? '' : ' off')}>
      {known?.logo ? <img src={known.logo} alt="" width={20} height={20} /> : <i />}
      {text}
    </span>
  )
}

function OwnProfile() {
  const t = useT()
  const { mine, setMine, error, reload } = useMyProfile()
  const tier = usePlus((s) => (s.diamond ? 'DIAMOND' : s.active ? 'PLUS' : null))
  const nick = mine?.card.nick || getAccount()?.nick || t('Профиль')
  const copy = useCopyNick(nick)
  // Офлайн-ник может совпасть с чужим ником на millida.net: числа грузим только вошедшему.
  const ref = profileSlug() || (mine && !mine.card.local ? mine.card.nick : '')
  const flex = useFlex(mine && ref ? ref : null)
  const pals = usePals(null)
  const played = usePlayStats((s) => s.stats.servers)
  const streak = useDaily((s) => s.status?.streak ?? 0)
  const shown = useMemo(() => (mine && flex !== undefined ? withCard(flex, mine.card, 0, { servers: played, streak }) : null), [mine, flex, played, streak])
  const known = useMemo(() => mine?.items?.map((i) => i.code) ?? null, [mine?.items])
  const got = useCollection({ ref, flex: shown, pins: mine?.pins, known })
  /** Закреплённая встаёт первой сразу; служба не приняла — остаётся на этом ПК. */
  const pin = (codes: string[]) => {
    if (!mine) return
    const pins = codes.slice(0, SHOWCASE_MAX)
    setMine({ ...mine, pins })
    void keepPins(pins).then((where) => where === 'local' && ref && showToast(t('Сохранено на этом ПК')))
  }
  const acts = (share: () => void) => (
    <>
      <button type="button" className="btn lg primary sp-play" data-autofocus data-track="profile_share" onClick={share}>
        <Icon id="i-image" flat /> {t('Показать друзьям')}
      </button>
      <PageMenu
        track="profile_menu"
        items={[
          {
            icon: 'i-shirt',
            label: t('Открыть гардероб'),
            run: () => {
              closeProfile()
              setScreen('skins')
            },
          },
          copy,
          ...(ref ? [linkItem(t('Копировать ссылку'), ref)] : []),
        ]}
      />
    </>
  )
  return (
    <StagePage bare scene={WAVE} title={nick} onClose={closeProfile} label={t('Профиль')} section="profile">
      {error ? (
        <Failed retry={() => void reload()} />
      ) : !mine || !shown ? (
        <HomeWait />
      ) : (
        <ProfileHome card={mine.card} nick={nick} flex={shown} got={got} own tier={tier} status={<Status on text={t('В лаунчере')} />} acts={acts} friends={pals} pins={mine.pins} onPin={pin} />
      )}
    </StagePage>
  )
}

/** Действия с другом: главное одно — зайти, если есть куда, иначе написать. */
function FriendActs({ f, copy }: { f: Friend; copy: MenuItem }) {
  const t = useT()
  const a = useFriendActions(f)
  const leave = (run: () => void) => () => {
    closeProfile()
    run()
  }
  const invite: MenuItem = { icon: 'i-server', label: t('Пригласить'), track: 'profile_invite', run: a.invite }
  return (
    <>
      {a.canJoin ? (
        <button type="button" className="btn lg primary sp-play" data-autofocus data-track={f.room?.id ? 'friend_join_room' : 'friend_join'} data-src="friend" onClick={leave(a.join)}>
          <Icon id="i-play" flat /> {t('Зайти')}
        </button>
      ) : (
        <button type="button" className="btn lg primary sp-play" data-autofocus data-track="profile_write" onClick={leave(a.write)}>
          <Icon id="i-msg" flat /> {t('Написать')}
        </button>
      )}
      {a.canJoin ? (
        <button type="button" className="btn lg secondary pfh-sq" aria-label={t('Написать')} title={t('Написать')} data-track="profile_write" onClick={leave(a.write)}>
          <Icon id="i-msg" flat />
        </button>
      ) : null}
      <PageMenu
              track="profile_menu"
        items={[
          ...(a.canJoin || !f.online ? [invite] : []),
          copy,
          { icon: 'i-trash', label: t('Убрать из друзей'), track: 'friend_remove', run: () => void removeFriend(f).then((ok) => ok && closeProfile()) },
          { icon: 'i-ban', label: t('Заблокировать'), track: 'friend_block', run: () => void blockFriend(f).then((ok) => ok && closeProfile()) },
        ]}
      />
    </>
  )
}

function PlayerProfile({ target }: { target: ProfileTarget }) {
  const t = useT()
  const { view, error } = useFriendProfile(target)
  const friend = useFriends((s) => s.friends.find((f) => (target.uid && f.userId === target.uid) || (!!target.nick && (f.nickname || '').toLowerCase() === target.nick.toLowerCase())))
  // Ник тот же, что был на плитке: название едет со сцены в шапку.
  const nick = friend?.nickname || target.nick || view?.card?.nick || ''
  const copy = useCopyNick(nick)
  const card: ProfileCard = view?.card ?? { nick, skinUrl: null, slim: false, locked: false, tier: null, showcase: null, stats: null }
  const flex = useFlex(view && !card.locked && nick ? nick : null)
  const pals = usePals(view && !card.locked && nick ? nick : '')
  const shown = useMemo(() => (view && flex !== undefined ? withCard(flex, card, view.hours) : null), [view, flex])
  const got = useCollection({ ref: view && !card.locked ? nick : '', flex: shown, pins: shown?.pins, versus: profileSlug() })
  const online = view ? view.online : !!friend?.online
  const status = friend ? statusText(friend) : !view ? '' : view.playing && view.serverName ? t('Играет · {where}', { where: view.serverName }) : view.text || (view.online ? t('В сети') : t('Не в сети'))
  const live = status ? <Status on={online} text={status} server={friend?.playing ? friendServer(friend) : null} /> : undefined
  const acts = () => friend ? (
    <FriendActs f={friend} copy={copy} />
  ) : view ? (
    <>
      <button type="button" className="btn lg primary sp-play" data-autofocus data-track="profile_add" onClick={() => void sendRequest({ nickname: nick }, () => {})}>
        <Icon id="i-plus" flat /> {t('В друзья')}
      </button>
      <PageMenu track="profile_menu" items={[copy, linkItem(t('Копировать ссылку'), nick)]} />
    </>
  ) : null
  return (
    <StagePage bare scene={WAVE} title={nick} onClose={closeProfile} label={t('Профиль')} section="profile">
      {error ? (
        <Failed retry={() => useProfileView.getState().open({ ...target })} />
      ) : !view || !shown ? (
        <HomeWait />
      ) : card.locked ? (
        <Shut nick={nick} />
      ) : (
        <ProfileHome card={card} nick={nick} flex={shown} got={got} own={false} tier={card.tier} status={live} acts={acts} friends={pals} />
      )}
    </StagePage>
  )
}

/** Хозяин закрыл страницу: видно, что это не сбой. */
function Shut({ nick }: { nick: string }) {
  const t = useT()
  return (
    <div className="pfh-shut">
      <Head nick={nick} size={96} />
      <h1>{nick}</h1>
      <b>{t('Профиль скрыт')}</b>
    </div>
  )
}

function Failed({ retry }: { retry: () => void }) {
  const t = useT()
  return (
    <div className="pfh-shut">
      <Icon id="i-alert" />
      <b>{t('Профиль не открылся')}</b>
      <button type="button" className="btn lg primary" onClick={retry}>
        {t('Повторить')}
      </button>
    </div>
  )
}

/** Страница игрока поверх экранов: своя или чужая. */
export function ProfileHost() {
  const target = useProfileView((s) => s.target)
  if (!target) return null
  return target.own ? <OwnProfile key="own" /> : <PlayerProfile key={target.uid + '|' + target.nick} target={target} />
}
