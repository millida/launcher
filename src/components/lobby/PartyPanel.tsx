import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { hasTauri } from '../../ipc/tauri'
import { PARTY_SHOWCASE } from '../../lib/demo'
import { partyFull, sameIdentity, type Party, type PartyMember } from '../../lib/party'
import { partyPlayPressed } from '../../lib/partyPlay'
import { usePartyStarting } from '../../state/partyStarting'
import { isTargetServer, serverTarget, usePartyServers, type PartyServer } from '../../lib/partyServers'
import { joinPartyVoice, setPeerVolume, toggleDeafen, toggleMute, useCall } from '../../state/call'
import { Slider } from '../Slider'
import { uiConfirm } from '../../state/confirm'
import type { LobbyMode } from '../../state/lobbyMode'
import { stopMateSearch, useMateSearch } from '../../state/mateSearch'
import {
  isLeader,
  closeRoom,
  copyPartyLink,
  kickFromParty,
  partyWithOthers,
  setPartyCapacity,
  setPartyTarget,
  usePartyStore,
} from '../../state/party'
import { usePartyFlow } from '../../state/partyFlow'
import { showToast } from '../../state/ui'
import { openHosting } from '../../state/hostingEntry'
import '../../styles/pixel/party-panel.css'
import { useT } from '../../i18n'
import { liveInterval } from '../../lib/liveInterval'


const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

/** Тикает раз в секунду, пока панель видна: счётчик поиска и срок предложения. */
function useNow(live: boolean, fast = false) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!live) return
    return liveInterval(() => setNow(Date.now()), fast ? 250 : 1000)
  }, [live, fast])
  return now
}

function MemberRow({ party, m, me, leader }: { party: Party; m: PartyMember; me: string; leader: boolean }) {
  const t = useT()
  // This row's own flags only: a voice level of anyone in the talk must not re-render every row.
  const peerHere = useCall((s) => s.parts.some((p) => p.userId === m.userId))
  const peerSpeaking = useCall((s) => !!s.parts.find((p) => p.userId === m.userId)?.speaking)
  const peerMuted = useCall((s) => !!s.parts.find((p) => p.userId === m.userId)?.muted)
  const callRoom = useCall((s) => s.roomId)
  const iSpeak = useCall((s) => s.speaking)
  const iMuted = useCall((s) => s.muted)
  const relayed = useCall((s) => s.relayed)
  const volume = useCall((s) => s.peerVolume[m.userId] ?? 100)
  const [tune, setTune] = useState(false)
  const inVoice = callRoom === party.id
  const mine = m.userId === me
  const part = inVoice && !mine && peerHere
  const heard = mine ? inVoice : part || party.voice.some((v) => v.userId === m.userId)
  const speaking = mine ? inVoice && iSpeak : part && peerSpeaking
  const muted = mine ? iMuted : part ? peerMuted : !!party.voice.find((v) => v.userId === m.userId)?.muted
  const ready = m.role === 'leader' || (m.ready && !!party.target && sameIdentity(m.have, party.target))
  const nick = m.nickname || t('Игрок')
  // Громкость человека — через голос Millida: запасной режим её не знает.
  const canTune = !mine && !!part && relayed
  const volumeButton = canTune ? (
    <button
      className={'pty-ico pty-vol-btn' + (tune ? ' on' : '') + (volume === 0 ? ' off' : '')}
      aria-pressed={tune}
      aria-label={t('Громкость {nick}', { nick })}
      data-track="party_peer_volume"
      onClick={() => setTune((v) => !v)}
    >
      <Icon id={volume === 0 ? 'i-mute' : 'i-volume'} />
    </button>
  ) : null
  if (canTune && tune) {
    return (
      <div className={'pty-mate tune' + (speaking ? ' speaking' : '')}>
        <Head nick={nick} src={m.avatarUrl} size={28} className="pty-mate-head" />
        <b>{nick}</b>
        <span className="pty-vol">
          <Slider value={volume} min={0} max={200} step={10} onChange={(v) => setPeerVolume(m.userId, v)} />
          <i>{volume}%</i>
        </span>
        {volumeButton}
      </div>
    )
  }
  return (
    <div className={'pty-mate' + (speaking ? ' speaking' : '')}>
      <Head nick={nick} src={m.avatarUrl} size={28} className="pty-mate-head" />
      <b>{nick}</b>
      {m.role === 'leader' ? <Icon id="i-crown" className="icon pty-crown" /> : null}
      {party.target && ready && m.role !== 'leader' ? <Icon id="i-check" className="icon pty-ready" /> : null}
      <span className="pty-mate-end">
        {heard && !mine ? <Icon id={muted ? 'i-mic-off' : 'i-mic'} className={'icon pty-mic' + (muted ? ' off' : '')} /> : null}
        {volumeButton}
        {mine ? (
          <MyVoice party={party} />
        ) : (
          <>
            {leader ? (
              <button
                className="pty-ico"
                aria-label={t('Исключить {nick}', { nick })}
                data-track="party_kick"
                onClick={() =>
                  void uiConfirm(t('Убрать {nick} из компании?', { nick }), { confirmLabel: t('Исключить'), danger: true }).then((ok) => {
                    if (ok) void kickFromParty(m.userId)
                  })
                }
              >
                <Icon id="i-x" />
              </button>
            ) : null}
            <button
              className="pty-ico"
              aria-label={t('Пожаловаться на {nick}', { nick })}
              onClick={() => usePartyStore.getState().set({ reportAsk: { userId: m.userId, nick, context: 'party' } })}
            >
              <Icon id="i-flag" />
            </button>
          </>
        )}
      </span>
    </div>
  )
}

/** Свой голос — на своей строке: подключиться, открыть микрофон, заглушить всех. */
function MyVoice({ party }: { party: Party }) {
  const t = useT()
  const status = useCall((s) => s.status)
  const room = useCall((s) => s.roomId)
  const muted = useCall((s) => s.muted)
  const deafened = useCall((s) => s.deafened)
  const strangers = usePartyFlow((s) => s.strangers)
  const age = usePartyStore((s) => s.safety.ageBracket)
  if (strangers && age !== 'adult') return null
  const inVoice = room === party.id && status !== 'idle'
  if (!inVoice) {
    return (
      <button
        className="pty-mini"
        data-track="party_voice_join"
        onClick={() => {
          if (PARTY_SHOWCASE) return showToast(t('В показе голоса нет'), 'error')
          if (!hasTauri()) return showToast(t('Голос работает в приложении'), 'error')
          void joinPartyVoice(party.id, true)
        }}
      >
        <Icon id="i-headset" />
        {t('Голос')}
      </button>
    )
  }
  return (
    <>
      <button
        className={'pty-mini' + (muted ? '' : ' on')}
        aria-pressed={!muted}
        aria-label={muted ? t('Включить микрофон') : t('Выключить микрофон')}
        data-track={muted ? 'party_mic_on' : 'party_mic_off'}
        disabled={status !== 'active' || deafened}
        onClick={toggleMute}
      >
        <Icon id={muted ? 'i-mic-off' : 'i-mic'} />
        {muted ? t('Микрофон') : t('Говорю')}
      </button>
      <button
        className={'pty-ico pty-deaf' + (deafened ? ' off' : '')}
        aria-pressed={deafened}
        aria-label={deafened ? t('Включить звук') : t('Выключить звук')}
        onClick={toggleDeafen}
      >
        <Icon id={deafened ? 'i-mute' : 'i-volume'} />
      </button>
    </>
  )
}

export function PartyPanel({ on }: { on: boolean; mode: LobbyMode | null; modeTitle: string }) {
  const t = useT()
  const party = usePartyStore((s) => s.party)
  const me = usePartyStore((s) => s.me)
  const searching = useMateSearch((s) => s.searching)
  const since = useMateSearch((s) => s.since)
  const together = partyWithOthers(party)
  // Своя открытая комната, в которую ещё никто не зашёл: ждём игроков.
  const waiting = !!party?.room?.open && !together
  const now = useNow(on && (searching || waiting))

  if (!on || (!together && !searching && !waiting)) return null

  if (party && waiting) {
    return (
      <aside className="pty pty-search" aria-label={t('Комната')}>
        <span className="party-dots pty-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <b className="pty-search-title">{party.target?.title || t('Комната')}</b>
        <span className="pty-search-time">{t('Ждём ещё одного · {time}', { time: clock(now - (party.room?.since || now)) })}</span>
        <button className="btn sm secondary pty-link" data-sound="open" data-track="party_link_copy" onClick={() => void copyPartyLink()}>
          <Icon id="i-link" />
          {t('Ссылка')}
        </button>
        <button className="btn sm secondary pty-host" data-sound="open" data-track="party_wait_host" onClick={() => openHosting('party_wait_host')}>
          <Icon id="i-plus" />
          {t('Свой сервер')}
        </button>
        <button className="btn sm secondary pty-cancel" data-sound="close" data-track="party_room_close" onClick={() => void closeRoom()}>
          <Icon id="i-x" />
          {t('Отмена')}
        </button>
      </aside>
    )
  }

  if (!party || !together) {
    return (
      <aside className="pty pty-search" aria-label={t('Ищем компанию')}>
        <span className="party-dots pty-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <b className="pty-search-title">{t('Ищем компанию')}</b>
        <span className="pty-search-time">{clock(now - since)}</span>
        <button className="btn sm secondary pty-cancel" data-sound="close" data-track="party_search_cancel" onClick={() => void stopMateSearch()}>
          <Icon id="i-x" />
          {t('Отмена')}
        </button>
      </aside>
    )
  }

  return <PartyGroup party={party} me={me} searching={searching} />
}

/**
 * Пати — это люди и сервер: список собравшихся, ниже серверы (наши и серверы клиентов хостинга),
 * лидер выбирает один, «Играть вместе» — и вся группа в игре на нём. Без чата, голосований
 * и отсчётов (владелец 08.12.2026: «как Goose Goose Duck — зашёл и ты сразу в игре»).
 */
function PartyGroup({ party, me, searching }: { party: Party; me: string; searching: boolean }) {
  const t = useT()
  const leader = isLeader(party, me)
  const full = partyFull(party)
  const servers = usePartyServers()
  const [shown, setGoing] = useState(false)
  const going = usePartyStarting((s) => !!s.target) || shown
  const [picking, setPicking] = useState('')
  const leaderNick = party.members.find((m) => m.role === 'leader')?.nickname || t('Лидер')
  const waitFor = party.target ? party.members.filter((m) => m.role !== 'leader' && !m.ready).map((m) => m.nickname || t('Игрок')) : []

  const pick = async (s: PartyServer) => {
    if (!leader || picking || isTargetServer(party.target, s)) return
    setPicking(s.id)
    await setPartyTarget(serverTarget(s))
    setPicking('')
  }
  const play = async () => {
    if (!party.target) return showToast(t('Выбери сервер'), 'error')
    if (waitFor.length) return showToast(t('Ждём: {nicks}', { nicks: waitFor.join(', ') }), 'error')
    // В браузерном показе игры нет: показываем, что группа ушла на сервер.
    if (!hasTauri()) return setGoing(true)
    await partyPlayPressed(null)
  }

  return (
    <aside className="pty pty-group" aria-label={t('Группа')}>
      <div className="pty-head">
        <b>{t('Группа')}</b>
        <span className="pty-count">
          {party.members.length}/{party.capacity}
        </span>
        {leader ? <Slots party={party} /> : null}
        {leader && !full ? (
          <button className="pty-door pty-link" data-sound="open" data-track="party_link_copy" onClick={() => void copyPartyLink()}>
            <Icon id="i-link" />
            {t('Ссылка')}
          </button>
        ) : null}
        {searching && !full ? (
          <span className="pty-seeking">
            <span className="party-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {t('ищем ещё')}
          </span>
        ) : null}
      </div>

      <div className="pty-mates">
        {party.members.map((m) => (
          <MemberRow key={m.userId} party={party} m={m} me={me} leader={leader} />
        ))}
      </div>

      <div className="pty-servers" role="radiogroup" aria-label={t('Сервер')}>
        <span className="pty-servers-cap">{leader ? t('Куда заходим') : t('Сервер выбирает {nick}', { nick: leaderNick })}</span>
        {servers.map((s) => {
          const on = isTargetServer(party.target, s)
          return (
            <button
              key={s.id}
              role="radio"
              aria-checked={on}
              className={'btn secondary pty-srv' + (on ? ' on' : '')}
              data-track="party_server_pick"
              data-kind={s.source}
              disabled={!leader || !!picking}
              onClick={() => void pick(s)}
            >
              <span className="pty-srv-ico">{s.icon ? <img src={s.icon} alt="" /> : <Icon id={s.source === 'hosting' ? 'i-server' : 'i-play'} />}</span>
              <span className="pty-srv-text">
                <b>{s.name}</b>
                <i>{[s.source === 'hosting' ? t('Сервер игрока') : 'Millida', s.mode, s.version].filter(Boolean).join(' · ')}</i>
              </span>
              <span className="pty-srv-online">
                <Icon id="i-users" />
                {s.online}
              </span>
              {on ? <Icon id="i-check" className="icon pty-srv-check" /> : null}
            </button>
          )
        })}
      </div>

      {going && party.target ? (
        <div className="pty-going" role="status">
          <span>{t('Вся группа заходит')}</span>
          <b>{party.target.title}</b>
        </div>
      ) : leader ? (
        <button className="btn primary pty-go" data-sound="open" data-track="party_play_together" disabled={!party.target} onClick={() => void play()}>
          <Icon id="i-play" />
          {waitFor.length ? t('Ждём: {nicks}', { nicks: waitFor.join(', ') }) : t('Играть вместе')}
        </button>
      ) : (
        <div className="pty-going" role="status">
          <span>{party.target ? t('Ждём лидера') : t('Лидер выбирает сервер')}</span>
          {party.target ? <b>{party.target.title}</b> : null}
        </div>
      )}
    </aside>
  )
}

/** Сколько мест в группе: лидер ставит под себя, от числа уже собравшихся до потолка службы. */
function Slots({ party }: { party: Party }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const min = Math.max(2, party.members.length)
  const max = Math.max(min, party.maxCapacity || party.capacity)
  const change = async (n: number) => {
    if (busy || n < min || n > max) return
    setBusy(true)
    await setPartyCapacity(n)
    setBusy(false)
  }
  return (
    <span className="pty-slots" role="group" aria-label={t('Мест в группе')}>
      <button className="pty-ico" aria-label={t('Меньше мест')} disabled={busy || party.capacity <= min} onClick={() => void change(party.capacity - 1)}>
        <Icon id="i-minus" />
      </button>
      <button className="pty-ico" aria-label={t('Больше мест')} disabled={busy || party.capacity >= max} onClick={() => void change(party.capacity + 1)}>
        <Icon id="i-plus" />
      </button>
    </span>
  )
}
