import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { copyText } from '../../lib/clipboard'
import { useHasMillida } from '../../state/auth'
import { useFriends } from '../../state/friends'
import type { Friend } from '../../state/friends'
import { useFriendHours, loadFriendHours } from '../../state/friendHours'
import { inviteServer, loadMyServers, serverTitle, usePlayInvite } from '../../state/playInvite'
import { showToast } from '../../state/ui'
import { openHosting } from '../../state/hostingEntry'
import { loadInvites } from '../../lib/referrals'
import { useT } from '../../i18n'
import '../../styles/pixel/play-friends.css'

const MAX_CHIPS = 6
const nickOf = (f: Friend) => f.nickname || f.gameNick || ''

/**
 * «Играй с друзьями» (владелец 29.11.2026: 79 отзывов «не могу сыграть с другом»): один блок вместо
 * поиска и отдельного «Создать сервер». Друзья чипами (в сети и чаще игравшие первыми, онлайн уже
 * выбраны), одна кнопка «Создать сервер и позвать»: бесплатный сервер заводится без выбора тарифа,
 * приглашения уходят в чат сами. Друга нет в списке — «Ник» ведёт в поиск в шапке, «Ссылка» зовёт
 * тех, кого в Millida ещё нет (Telegram, Discord: списка контактов у лаунчера нет).
 */
export function PlayWithFriends({ onFind }: { onFind: () => void }) {
  const t = useT()
  const millida = useHasMillida()
  const friends = useFriends((s) => s.friends)
  const hours = useFriendHours((s) => s.sec)
  const servers = usePlayInvite((s) => s.servers)
  const pending = usePlayInvite((s) => s.pending)
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (millida) void loadMyServers()
  }, [millida])

  const list = useMemo(() => {
    const rank = (f: Friend) => (f.playing ? 0 : f.online ? 1 : 2)
    return [...friends]
      .filter((f) => nickOf(f))
      .sort((a, b) => rank(a) - rank(b) || (hours[b.userId] ?? 0) - (hours[a.userId] ?? 0))
      .slice(0, MAX_CHIPS)
  }, [friends, hours])
  useEffect(() => {
    loadFriendHours(list.map((f) => f.userId))
  }, [list])

  if (!millida) return null
  const chosen = picked ?? new Set(list.filter((f) => f.online).slice(0, 4).map((f) => f.userId))
  const toggle = (id: string) => {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }
  const mine = servers ? inviteServer(servers) : null
  const targets = list.filter((f) => chosen.has(f.userId)).map((f) => ({ id: f.userId, nick: nickOf(f) }))

  const go = async () => {
    if (busy) return
    if (!targets.length) {
      openHosting('friends_hosting')
      return
    }
    setBusy(true)
    try {
      await (await import('../../state/playInviteCreate')).createAndInvite(targets)
    } finally {
      setBusy(false)
    }
  }
  const link = async () => {
    try {
      const data = await loadInvites()
      const ok = await copyText(data.link)
      showToast(ok ? t('Ссылка скопирована') : t('Не удалось скопировать'), ok ? 'ok' : 'error')
    } catch {
      showToast(t('Не получилось — попробуй ещё раз'), 'error')
    }
  }

  return (
    <div className="fr-play">
      <img className="fr-play-art" src="/lobby/duo@2x.webp" alt="" draggable={false} />
      <div className="fr-play-main">
        <div className="fr-play-top">
          <b className="fr-play-title">{t('Играй с друзьями')}</b>
          <span className="fr-play-free">{t('Бесплатно · 4 ч')}</span>
        </div>
        <div className="fr-play-chips" role="group" aria-label={t('Кого позвать')}>
          {list.map((f) => (
            <button
              key={f.userId}
              className={'fr-chip' + (chosen.has(f.userId) ? ' on' : '') + (f.online ? '' : ' off')}
              aria-pressed={chosen.has(f.userId)}
              data-track="play_friend_pick"
              data-private
              onClick={() => toggle(f.userId)}
            >
              <Head nick={nickOf(f)} size={24} />
              <span>{nickOf(f)}</span>
            </button>
          ))}
          <button className="fr-chip add" data-track="play_friend_find" onClick={onFind}>
            <Icon id="i-plus" />
            <span>{t('Ник')}</span>
          </button>
          <button className="fr-chip add" data-track="play_friend_link" onClick={() => void link()}>
            <Icon id="i-link" />
            <span>{t('Ссылка')}</span>
          </button>
        </div>
        <div className="fr-play-go">
          <button className="btn md primary" data-track="play_friends_go" data-kind={mine ? 'invite' : 'create'} disabled={busy || (!!pending.length && !mine)} onClick={() => void go()}>
            <Icon id="i-server" />
            {mine ? t('Позвать на «{name}»', { name: serverTitle(mine) }) : t('Создать сервер и позвать')}
            {targets.length ? <i className="fr-play-n">{targets.length}</i> : null}
          </button>
        </div>
      </div>
    </div>
  )
}
