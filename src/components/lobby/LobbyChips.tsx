import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { hasMillidaAccount } from '../../lib/api'
import { lobbyTargetKey, partyFull } from '../../lib/party'
import { targetForMode } from '../../lib/partyPlay'
import { Head } from '../Head'
import type { LobbyMode } from '../../state/lobbyMode'
import { openPvp } from '../../state/pvp'
import { useTiers } from '../../state/tiers'
import { stopMateSearch, useMateSearch } from '../../state/mateSearch'
import { joinRoom, loadHere, loadSeeking, partyWithOthers, quickParty, usePartyStore } from '../../state/party'
import { showLogin } from '../../lib/session'
import { tierNick } from '../top/TierBoard'
import { useT } from '../../i18n'
import { TIERS_SECTION_PUBLIC } from '../../lib/tiersSection'
import { liveInterval } from '../../lib/liveInterval'

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

/** Счётчик поиска на самой кнопке: тикает, только пока поиск идёт. */
function SearchClock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    return liveInterval(() => setNow(Date.now()), 1000)
  }, [])
  return <span className="lchip-clock">{clock(now - since)}</span>
}

/**
 * Над доком «Играть» — топ недели и пати. Неделя считается по приросту ELO в
 * рейтинговых боях, а не по тиру (владелец 12.10.2026): в топе — твоё место и
 * прирост, нет — зовёт войти.
 *
 * Пати — две кнопки рядом (владелец 12.10.2026: «позвать друга — другая кнопка
 * около поиска пати; отмену сделай интуитивной»): «Найти пати» на том же месте
 * превращается в «Отмена · 0:12», как Play → Cancel в Fortnite; «Позвать друга»
 * открывает меню с друзьями в сети. В пати и при поиске топ недели уходит.
 */
export function LobbyChips({ on, mode = null }: { on: boolean; mode?: LobbyMode | null }) {
  const t = useT()
  const signedIn = hasMillidaAccount()
  const nick = signedIn ? tierNick() : ''
  const week = useTiers((s) => s.periodRows['week:all'])
  const row = nick && week ? week.find((r) => r.name.toLowerCase() === nick.toLowerCase()) ?? null : null
  const party = usePartyStore((s) => s.party)
  const searching = useMateSearch((s) => s.searching)
  const seeking = usePartyStore((s) => s.seeking)
  const since = useMateSearch((s) => s.since)
  const together = partyWithOthers(party)
  const full = !!party && partyFull(party)

  // Цель — то, что на плашке у «Играть»: выбранное игроком или «Начни отсюда» первого дня.
  const picked = mode
  const key = lobbyTargetKey(picked)
  const here = usePartyStore((s) => s.here)
  const [quickBusy, setQuickBusy] = useState(false)

  // Счётчик «ищут» и комнаты на выбранную цель: раз в минуту, только пока лобби и окно на виду, и сразу при смене «Сегодня играем»;
  // ошибка не ускоряет опрос.
  useEffect(() => {
    if (!on || !signedIn) return
    const ping = () => {
      if (document.visibilityState !== 'visible') return
      void (key ? loadHere(key) : loadSeeking()).catch(() => {})
    }
    if (!key) usePartyStore.setState({ here: null })
    ping()
    return liveInterval(ping, 60_000)
  }, [on, signedIn, key])

  useEffect(() => {
    if (on && TIERS_SECTION_PUBLIC) void useTiers.getState().loadPeriod('week', 'all')
  }, [on])

  const open = () => openPvp('play')
  // Без аккаунта — сразу вход со строкой «зачем» и Telegram первым, а не тупик-тост (владелец 06.12.2026).
  const needAccount = () => showLogin('party')
  // «Найти пати» открывает комнаты: видно, кто куда идёт, и вход одной кнопкой.
  const find = () => (signedIn ? usePartyStore.getState().set({ roomsOpen: true }) : needAccount())
  const me = usePartyStore((s) => s.me)
  const mine = !party || party.leaderId === me
  const roomOpen = !!party?.room?.open && mine
  const showHere = !!here && here.key === key && !!here.roomId && !together && !searching && !roomOpen && !full
  const lineCount = showHere && here ? here.people : seeking
  const lineOn = lineCount > 0 && !together && !searching && !roomOpen && !full
  // Один клик: в открытую комнату на цель, а нет её — своя комната, и ждём.
  const quick = async () => {
    if (!signedIn) return needAccount()
    if (showHere && here?.roomId) {
      const p = await joinRoom(here.roomId)
      if (p) usePartyStore.setState({ here: null })
      else if (key) void loadHere(key).catch(() => {})
      return
    }
    if (!picked) return find()
    if (quickBusy) return
    setQuickBusy(true)
    try {
      const target = await targetForMode(picked)
      if (target) await quickParty(target)
    } finally {
      setQuickBusy(false)
    }
  }
  const invite = () => (signedIn ? usePartyStore.getState().set({ inviteOpen: true }) : needAccount())

  return (
    <div className="lobby-chips">
      {TIERS_SECTION_PUBLIC && (
        <button className={'lchip lchip-tier' + (row ? '' : ' bait')} data-track="lobby_top" onClick={open}>
          <Icon id="i-trophy" />
          <b>{t('Топ недели')}</b>
          {row ? (
            <span className="lchip-pos">
              #{row.pos}
              <i>
                {(row.eloDelta ?? 0) >= 0 ? '+' : ''}
                {row.eloDelta ?? 0}
              </i>
            </span>
          ) : (
            <span className="lchip-go">{t('Войти в топ')}</span>
          )}
        </button>
      )}
      {full ? null : searching ? (
        <button className="lchip lchip-cancel" data-sound="close" data-track="party_search_cancel" onClick={() => void stopMateSearch()}>
          <Icon id="i-x" />
          <b>{t('Отмена')}</b>
          <SearchClock since={since} />
        </button>
      ) : roomOpen ? null /* «Отмена» уже в карточке «Ждём ещё одного», вторая красная кнопка лишняя. */ : together && mine ? (
        <button className="lchip lchip-party" data-sound="open" data-track="party_rooms_open" aria-haspopup="dialog" onClick={find}>
          <Icon id="i-search" />
          <b>{t('Найти компанию')}</b>
        </button>
      ) : null}
      {full || searching || roomOpen || (together && !mine) ? null : (
        // Одна полоска у «Играть» (владелец 06.12.2026: «три плашки в два этажа — странно»): «Компания» сажает в комнату
        // на цель или открывает свою, цифра рядом — сколько ищут, открывает список комнат; «+» зовёт друга.
        <div className={'lchip lchip-co' + (showHere ? ' here' : '')}>
          <button className="lchip-co-main" data-sound="open" data-track={showHere ? 'party_here_join' : 'party_quick'} disabled={quickBusy} onClick={() => void quick()}>
            {showHere && here ? (
              <span className="lchip-faces" aria-hidden="true">
                {here.members.slice(0, 3).map((m) => (
                  <Head key={m.userId} nick={m.nickname || 'MHF_Steve'} src={m.avatarUrl} size={22} />
                ))}
              </span>
            ) : (
              <Icon id="i-users" />
            )}
            <b>{t('party|Компания')}</b>
          </button>
          {lineOn ? (
            <button className="lchip-seek" data-sound="open" data-track="party_rooms_open" aria-haspopup="dialog" aria-label={t('Найти компанию')} title={t('Найти компанию')} onClick={find}>
              {lineCount}
            </button>
          ) : null}
        </div>
      )}
      {full ? null : (
        <button className="lchip lchip-invite" data-sound="open" data-track="party_invite_open" aria-haspopup="dialog" onClick={invite}>
          <Icon id="i-link" />
          <b>{t('Позвать')}</b>
        </button>
      )}
    </div>
  )
}
