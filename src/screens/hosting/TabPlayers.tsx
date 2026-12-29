import { useState } from 'react'
import { Icon } from '../../components/Icon'
import { Head } from '../../components/Head'
import { useT } from '../../i18n'
import { Empty } from './kit'
import '../../styles/pixel/hosting-players.css'

export interface RosterRow {
  id: string
  nickname: string
  role: string
  banned: boolean
}
export interface OnlineRow {
  name: string
  uuid?: string
}

interface Row {
  key: string
  nick: string
  online: boolean
  roster?: RosterRow
}

/**
 * Игроки: один список (в сети сверху), у строки ровно два действия — «Права» и «Выгнать».
 * Сверху «Пригласить»; белый список и бан — в «Ещё».
 */
export function TabPlayers({
  running,
  online,
  roster,
  loading,
  onInvite,
  onOp,
  onKick,
  onRole,
  onWhitelist,
  onBan,
  onUnban,
}: {
  running: boolean
  online: OnlineRow[]
  roster: RosterRow[]
  loading?: boolean
  onInvite: () => void
  onOp: (nick: string) => void
  onKick: (nick: string) => void
  onRole: (p: RosterRow, role: string) => void
  onWhitelist: (nick: string) => Promise<void> | void
  onBan: (nick: string) => void
  onUnban: (p: RosterRow) => void
}) {
  const t = useT()
  const [more, setMore] = useState(false)
  const [nick, setNick] = useState('')
  const map = new Map<string, Row>()
  for (const o of online) map.set(o.name.toLowerCase(), { key: o.name.toLowerCase(), nick: o.name, online: true })
  for (const r of roster) {
    if (r.banned) continue
    const k = r.nickname.toLowerCase()
    const cur = map.get(k)
    map.set(k, { key: k, nick: r.nickname, online: !!cur?.online, roster: r })
  }
  const rows = [...map.values()].sort((a, b) => Number(b.online) - Number(a.online) || a.nick.localeCompare(b.nick))
  const banned = roster.filter((r) => r.banned)
  const isOp = (r: Row) => r.roster?.role === 'ADMIN' || r.roster?.role === 'OWNER'
  const label = (r: Row) => (r.roster?.role === 'OWNER' ? t('Владелец') : isOp(r) ? t('Оператор') : r.roster?.role === 'MODERATOR' ? t('Модератор') : t('Игрок'))

  return (
    <div className="pl">
      <div className="pl-top">
        <h2>
          {t('Игроки')} <small>{online.length}</small>
        </h2>
        <button className="btn md secondary" data-track="host_invite_friends" onClick={onInvite}>
          <Icon id="i-send" /> {t('Пригласить')}
        </button>
      </div>
      {loading ? (
        <div className="pl-list" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="skel pl-skel" />
          ))}
        </div>
      ) : rows.length ? (
        <div className="pl-list">
          {rows.map((r) => (
            <div className={'pl-row' + (r.online ? ' on' : '')} key={r.key}>
              <Head nick={r.nick} size={32} />
              <span className="pl-dot" aria-label={r.online ? t('В сети') : t('Не в сети')} />
              <b className="pl-nick">{r.nick}</b>
              <span className="pl-role">{label(r)}</span>
              {r.roster?.role === 'OWNER' ? null : (
                <>
                  <button
                    className="btn sm secondary"
                    data-track="host_player_rights"
                    onClick={() => (r.roster ? onRole(r.roster, isOp(r) ? 'PLAYER' : 'ADMIN') : onOp(r.nick))}
                  >
                    <Icon id="i-key" /> {isOp(r) ? t('Снять права') : t('Права')}
                  </button>
                  <button className="btn sm secondary" disabled={!r.online} data-track="host_player_kick" onClick={() => onKick(r.nick)}>
                    <Icon id="i-logout" /> {t('Выгнать')}
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <Empty icon={running ? 'i-users' : 'i-power'} text={running ? t('Никого нет в игре') : t('Сервер выключен')} />
      )}
      <button className={'hsx-adv' + (more ? ' open' : '')} aria-expanded={more} onClick={() => setMore(!more)}>
        <b>{t('Ещё')}</b>
        <Icon id="i-chev-d" />
      </button>
      {more ? (
        <div className="pl-more">
          <div className="host-ask">
            <div className="input sm" style={{ flex: 1 }}>
              <input placeholder={t('Ник в Minecraft')} value={nick} maxLength={32} onChange={(e) => setNick(e.target.value)} />
            </div>
            <button
              className="btn sm secondary"
              disabled={!nick.trim()}
              data-track="host_whitelist_add"
              onClick={async () => {
                await onWhitelist(nick.trim())
                setNick('')
              }}
            >
              {t('В белый список')}
            </button>
            <button
              className="btn sm secondary"
              disabled={!nick.trim()}
              data-track="host_ban_add"
              onClick={() => {
                onBan(nick.trim())
                setNick('')
              }}
            >
              <Icon id="i-ban" /> {t('Забанить')}
            </button>
          </div>
          {banned.map((b) => (
            <div className="pl-row" key={b.id}>
              <Head nick={b.nickname} size={32} />
              <b className="pl-nick">{b.nickname}</b>
              <span className="pl-role">{t('забанен')}</span>
              <button className="btn sm secondary" onClick={() => onUnban(b)}>
                {t('Разбанить')}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
