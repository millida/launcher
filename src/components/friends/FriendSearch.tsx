import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { api } from '../../lib/api'
import { apiErrorText } from '../../lib/apiError'
import { copyText } from '../../lib/clipboard'
import { loadInvites } from '../../lib/referrals'
import { trackFailure } from '../../lib/telemetry'
import { showToast } from '../../state/ui'
import { loadFriends } from '../../state/friends'
import type { FoundUser } from '../../state/friends'
import { useMessenger } from '../../state/chatSync'
import { norm } from './friendsView'
import { newFriend } from './newFriend'
import { t, useT } from '../../i18n'
import { foundStatusText } from '../../lib/friendStatus'

const TECHNICAL_NICK = /^(skins|smx|guest|user)_\d{6,}$/i
export const isTechnicalNick = (nick?: string) => TECHNICAL_NICK.test((nick || '').trim())

export async function sendRequest(opts: Record<string, string>, clear: () => void) {
  try {
    const r = await api('/friends/request', { method: 'POST', body: JSON.stringify(opts) })
    if (r.status === 'accepted') newFriend(opts.nickname || r.nickname || '')
    else showToast(r.status === 'already_friends' ? t('Уже в друзьях') : t('Заявка отправлена'))
  } catch (e) {
    // Сервер объясняет отказ сам: нет такого ника, человек уже в друзьях, он
    // закрыл заявки. Всё это раньше показывалось как «войди в аккаунт».
    const nick = (opts.nickname || '').trim()
    trackFailure('friends', nick ? String(e).split(nick).join('<nick>') : e, { step: 'request' })
    showToast(apiErrorText(e, t('Не удалось отправить заявку')), 'error')
    return
  } finally {
    void loadFriends()
  }
  clear()
}

/// Заявка тому, кого нашёл поиск Millida, идёт по id; по набранному нику — если
/// поиск такого не вернул (сервер сам скажет, что ника нет).
export const requestFor = (nick: string, found: FoundUser | null): Record<string, string> =>
  found?.userId ? { targetId: found.userId } : { nickname: found?.nickname || nick }

/**
 * Поиск по нику Millida за полем «Ник друга». Спрашивает сервер, только когда
 * набранное может стать заявкой; пока человек печатает — ждёт паузу.
 */
const usersOf = (path: string) => api<{ results?: FoundUser[] }>(path).then((r) => (r?.results || []).filter((u) => !isTechnicalNick(u.nickname)))

export function useNickLookup(nick: string): { list: FoundUser[]; done: boolean } {
  const messenger = useMessenger((s) => s.on)
  const [res, setRes] = useState<{ q: string; list: FoundUser[] }>({ q: '', list: [] })
  useEffect(() => {
    if (!nick) return
    let alive = true
    const t = setTimeout(() => {
      const q = '?q=' + encodeURIComponent(nick)
      // Ник из игры у лицензии свой: друга ищут и под ним.
      Promise.all([usersOf('/friends/search' + q), messenger ? usersOf('/friends/by-game-nick' + q).catch(() => []) : []])
        .then(([byNick, byGame]) => {
          if (!alive) return
          const known = new Set(byNick.map((u) => u.userId))
          setRes({ q: nick, list: [...byGame.filter((u) => !known.has(u.userId)), ...byNick] })
        })
        .catch(() => alive && setRes({ q: '', list: [] }))
    }, 350)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [nick, messenger])
  const done = !!nick && res.q === nick
  return { list: done ? res.list : [], done }
}

export const exactOf = (nick: string, list: FoundUser[]): FoundUser | null =>
  list.find((u) => norm(u.nickname) === norm(nick)) || null

/**
 * «Добавить «ник»»: первая строка поиска, когда в списке такого нет. Ниже —
 * до трёх похожих ников из Millida: набранное могло быть с опечаткой.
 */
export function AddRows({
  nick,
  found,
  done,
  onSent,
}: {
  nick: string
  found: FoundUser[]
  /// Поиск ответил: теперь «такого нет» — факт, а не ожидание.
  done: boolean
  onSent: () => void
}) {
  const t = useT()
  const exact = exactOf(nick, found)
  const similar = found
    .filter((u) => u !== exact && !u.isFriend && !u.pending && u.nickname)
    .slice(0, 3)
  const shown = exact?.nickname || nick
  const stranger = done && !exact
  // Аккаунта с таким ником нет, но кто-то под ним играет: показываем сразу его.
  const byGame = stranger && similar.some((u) => u.gameNick)
  const callByLink = () =>
    void loadInvites()
      .then((d) => copyText(d.link))
      .then((ok) => showToast(ok ? t('Ссылка скопирована — отправь другу') : t('Не удалось скопировать'), ok ? 'ok' : 'error'))
      .catch(() => showToast(t('Не удалось скопировать'), 'error'))
  return (
    <>
      {byGame ? null : (
      <div className="fr-row fr-add">
        {/* Голова по набранному нику грузилась бы на каждую букву и у
            несуществующего ника оставалась пустым квадратом. */}
        <span className="room-ava fr-add-ic">
          <Icon id="i-user" flat />
        </span>
        <span className="fr-body">
          <span className="fr-nick">{shown}</span>
          <span className="fr-status">
            {exact?.isFriend ? t('Уже в друзьях') : exact?.pending ? t('Заявка отправлена') : stranger ? t('Нет в Millida') : t('Нет в друзьях')}
          </span>
        </span>
        {exact?.isFriend || exact?.pending ? null : stranger ? (
          <button className="tg-quiet" data-track="add_friend_link" onClick={callByLink}>
            {t('Позвать')}
          </button>
        ) : (
          <button
            className="tg-quiet"
            data-nick={shown}
            data-track="add_friend"
            data-private
            onClick={() => void sendRequest(requestFor(nick, exact), onSent)}
          >
            {t('Добавить')}
          </button>
        )}
      </div>
      )}
      {similar.map((u) => (
        <div className={'fr-row fr-add' + (u.gameNick ? '' : ' off')} key={u.userId || u.nickname}>
          <Head nick={u.nickname} size={48} />
          <span className="fr-body">
            <span className="fr-nick">{u.nickname}</span>
            <span className="fr-status">{u.gameNick ? t('Играет как {nick}', { nick: u.gameNick }) : foundStatusText(u)}</span>
          </span>
          <button
            className="tg-quiet"
            data-nick={u.nickname}
            data-track="add_friend_similar"
            data-private
            onClick={() => void sendRequest(requestFor(u.nickname || '', u), onSent)}
          >
            {t('Добавить')}
          </button>
        </div>
      ))}
    </>
  )
}
