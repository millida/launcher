import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { api } from '../../lib/api'
import { roomErrorCode, type Room } from '../../lib/rooms'
import { uiConfirm } from '../../state/confirm'
import { showToast } from '../../state/ui'
import { useFriends } from '../../state/friends'
import { useT } from '../../i18n'

interface Player {
  name: string
  uuid: string
  since: number
  role: 'owner' | 'mod' | ''
}

const CODE_OK = /^[A-Za-z0-9]{4,12}$/

const parsePlayers = (raw: unknown): Player[] => {
  const list = Array.isArray((raw as { players?: unknown })?.players) ? (raw as { players: unknown[] }).players : []
  return list
    .map((x) => (x || {}) as Record<string, unknown>)
    .filter((o) => typeof o.name === 'string' && o.name)
    .map((o) => ({
      name: String(o.name),
      uuid: typeof o.uuid === 'string' ? o.uuid : '',
      since: Number(o.since) || Date.parse(String(o.since || '')) || Date.now(),
      role: o.role === 'owner' || o.role === 'mod' ? o.role : '',
    }))
}

/** Кто я в комнате: служба отдаёт `me` ('owner' | 'mod'); без поля — хозяин (в «Управление» ведёт только он). */
const parseMe = (raw: unknown): 'owner' | 'mod' => ((raw as { me?: unknown })?.me === 'mod' ? 'mod' : 'owner')

const minutes = (since: number) => Math.max(0, Math.floor((Date.now() - since) / 60_000))

/**
 * «Управление комнатой» у хозяина: кто сейчас внутри и быстрые кик, бан и модератор у каждого, поиск по нику;
 * ниже — название, вход по коду, белый список и «Закрыть комнату». Ручки — `/v2/rooms/:id/*` (millida-services #359).
 */
export function RoomManage({ room, back, closed }: { room: Room; back: () => void; closed: () => void }) {
  const t = useT()
  const base = '/rooms/' + encodeURIComponent(room.id)
  const [players, setPlayers] = useState<Player[] | null>(null)
  const [mods, setMods] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState('')
  const [name, setName] = useState(room.name)
  const [priv, setPriv] = useState(room.private)
  const [code, setCode] = useState('')
  const [whitelist, setWhitelist] = useState(false)
  const [me, setMe] = useState<'owner' | 'mod'>('owner')
  const owner = me === 'owner'

  useEffect(() => {
    let live = true
    api<unknown>(base + '/players')
      .then((r) => {
        if (!live) return
        const list = parsePlayers(r)
        setPlayers(list)
        setMe(parseMe(r))
        setMods(new Set(list.filter((p) => p.role === 'mod').map((p) => p.name)))
      })
      .catch(() => live && setPlayers([]))
    return () => {
      live = false
    }
  }, [base])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (players || []).filter((p) => !needle || p.name.toLowerCase().includes(needle))
  }, [players, q])

  const act = async (key: string, run: () => Promise<unknown>, done: string) => {
    if (busy) return
    setBusy(key)
    try {
      await run()
      showToast(done)
    } catch (e) {
      const why = roomErrorCode(e)
      showToast(
        why === 'ROOM_OWNER_ONLY'
          ? t('Это может только хозяин комнаты')
          : why === 'ROOM_PLAYER_PROTECTED'
            ? t('Хозяина и модераторов кикнуть нельзя')
            : why === 'ROOM_BAD_SETTINGS'
              ? t('Проверь название и код')
              : t('Не получилось, попробуй ещё раз'),
        'error',
      )
    } finally {
      setBusy('')
    }
  }
  const post = (path: string, player: string) => api(base + path, { method: 'POST', body: JSON.stringify({ player }) })
  const drop = (player: string) => setPlayers((l) => (l ? l.filter((p) => p.name !== player) : l))

  const kick = (p: Player) => act('kick:' + p.name, () => post('/kick', p.name).then(() => drop(p.name)), t('{nick} кикнут', { nick: p.name }))
  const ban = (p: Player) =>
    void uiConfirm(t('Забанить {nick} в комнате? Снова не зайдёт.', { nick: p.name }), { confirmLabel: t('Забанить'), danger: true }).then(
      (ok) => {
        if (ok) void act('ban:' + p.name, () => post('/ban', p.name).then(() => drop(p.name)), t('{nick} забанен', { nick: p.name }))
      },
    )
  const mod = (p: Player) => {
    const on = mods.has(p.name)
    return act(
      'mod:' + p.name,
      () =>
        (on ? api(base + '/mods/' + encodeURIComponent(p.name), { method: 'DELETE' }) : post('/mods', p.name)).then(() =>
          setMods((s) => {
            const n = new Set(s)
            if (on) n.delete(p.name)
            else n.add(p.name)
            return n
          }),
        ),
      on ? t('{nick} больше не модератор', { nick: p.name }) : t('{nick} теперь модератор', { nick: p.name }),
    )
  }

  /** Модератор не трогает хозяина и других модераторов — кнопок у них нет. */
  const guarded = (p: Player) => p.role === 'owner' || (!owner && mods.has(p.name))

  const invite = () =>
    room.code
      ? void act('invite', () => Promise.resolve(navigator.clipboard?.writeText('https://millida.net/room/' + room.code)), t('Ссылка-приглашение скопирована'))
      : void act(
      'invite',
      () =>
        api<{ code?: string; link?: string }>(base + '/invite').then((r) => {
          const text = r?.code ? 'https://millida.net/room/' + r.code : r?.link || ''
          if (!text) throw new Error('no-invite')
          return navigator.clipboard?.writeText(text)
        }),
      t('Ссылка-приглашение скопирована'),
    )

  const codeBad = priv && code !== '' && !CODE_OK.test(code)
  const save = () => {
    if (codeBad || !name.trim()) return
    void act(
      'save',
      () => api(base, { method: 'PATCH', body: JSON.stringify({ name: name.trim(), private: priv, ...(priv && code ? { code } : {}), whitelist }) }),
      t('Сохранено'),
    )
  }
  const closeRoom = () =>
    void uiConfirm(t('Закрыть комнату? Её уберут из списка.'), { confirmLabel: t('Закрыть комнату'), danger: true }).then(
      (ok) => {
        if (ok) void act('close', () => api(base, { method: 'DELETE' }).then(closed), t('Комната закрыта'))
      },
    )

  return (
    <div className="rooms-manage">
      <div className="rooms-manage-col">
        <div className="rooms-manage-cap">
          <b>{t('Игроки')}</b>
          <span>{players ? players.length + (room.max ? '/' + room.max : '') : ''}</span>
        </div>
        {players && players.length > 6 ? (
          <label className="rooms-search">
            <Icon id="i-search" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Ник')} aria-label={t('Поиск по нику')} maxLength={16} />
          </label>
        ) : null}
        <div className="rooms-players">
          {players === null ? (
            [0, 1, 2].map((i) => <div key={i} className="rooms-player rooms-skel" aria-hidden="true" />)
          ) : shown.length ? (
            shown.map((p) => (
              <div key={p.uuid || p.name} className="rooms-player">
                <Head nick={p.name} size={28} />
                <span className="rooms-text">
                  <b>
                    {p.name}
                    {mods.has(p.name) ? <Icon id="i-shield" className="icon rooms-mod-mark" /> : null}
                  </b>
                  <i>{t('{n} мин', { n: minutes(p.since) })}</i>
                </span>
                {guarded(p) ? (
                  <span className="rooms-player-acts">
                    {p.role === 'owner' ? <Icon id="i-crown" className="icon rooms-mod-mark" /> : null}
                  </span>
                ) : (
                <span className="rooms-player-acts">
                  <button className="pty-ico" aria-label={t('Кикнуть {nick}', { nick: p.name })} title={t('Кикнуть')} disabled={!!busy} onClick={() => void kick(p)}>
                    <Icon id="i-logout" />
                  </button>
                  <button className="pty-ico danger" aria-label={t('Забанить {nick}', { nick: p.name })} title={t('Забанить')} disabled={!!busy} onClick={() => ban(p)}>
                    <Icon id="i-ban" />
                  </button>
                  {owner ? (
                  <button
                    className={'pty-ico' + (mods.has(p.name) ? ' on' : '')}
                    aria-pressed={mods.has(p.name)}
                    aria-label={t('Модератор {nick}', { nick: p.name })}
                    title={mods.has(p.name) ? t('Снять модератора') : t('Сделать модератором')}
                    disabled={!!busy}
                    onClick={() => void mod(p)}
                  >
                    <Icon id="i-shield" />
                  </button>
                  ) : null}
                </span>
                )}
              </div>
            ))
          ) : (
            <div className="pim-empty">
              <b>{players.length ? t('Никого с таким ником') : t('В комнате пока пусто')}</b>
            </div>
          )}
        </div>
      </div>

      {owner ? (
      <div className="rooms-manage-col rooms-settings">
        <div className="rooms-manage-cap">
          <b>{t('Настройки')}</b>
        </div>
        <label className="rooms-field">
          <span>{t('Название')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={48} />
        </label>
        <div className="rooms-field rooms-fact">
          <span>{t('Слоты')}</span>
          <b>{room.max || '—'}</b>
          <i>{t('как у сервера')}</i>
        </div>
        <div className="rooms-field rooms-fact">
          <span>{t('Версия')}</span>
          <b>{room.version || '—'}</b>
          <i>{room.modpack || room.loader || t('Ванилла')}</i>
        </div>
        <button className={'rooms-switch' + (priv ? ' on' : '')} aria-pressed={priv} onClick={() => setPriv((v) => !v)}>
          <Icon id="i-lock" />
          <span>{t('Вход по коду')}</span>
          <i aria-hidden="true" />
        </button>
        {priv ? (
          <label className={'rooms-field' + (codeBad ? ' bad' : '')}>
            <span>{t('Код')}</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, '').slice(0, 12))} placeholder="ABCD12" />
            {codeBad ? <i>{t('4–12 латинских букв или цифр')}</i> : null}
          </label>
        ) : null}
        <button className={'rooms-switch' + (whitelist ? ' on' : '')} aria-pressed={whitelist} onClick={() => setWhitelist((v) => !v)}>
          <Icon id="i-users" />
          <span>{t('Белый список')}</span>
          <i aria-hidden="true" />
        </button>
        {whitelist ? <p className="rooms-note">{t('Применится со следующего запуска сервера')}</p> : null}
        <button className="btn secondary rooms-invite" data-track="rooms_invite" disabled={busy === 'invite'} onClick={invite}>
          <Icon id="i-link" />
          {t('Пригласить')}
        </button>
        <FriendCall roomId={room.id} />
        <div className="rooms-settings-acts">
          <button className="btn primary" disabled={busy === 'save' || codeBad || !name.trim()} onClick={save}>
            {t('Сохранить')}
          </button>
          <button className="btn secondary" onClick={back}>
            {t('Назад')}
          </button>
        </div>
        <button className="btn secondary rooms-close" disabled={busy === 'close'} onClick={closeRoom}>
          <Icon id="i-x" />
          {t('Закрыть комнату')}
        </button>
      </div>
      ) : null}
    </div>
  )
}

/** «Позвать в комнату»: другу приходит приглашение в лаунчер и в игру (`POST /v2/rooms/:id/invite {friendId}`). */
function FriendCall({ roomId }: { roomId: string }) {
  const t = useT()
  const friends = useFriends((s) => s.friends)
  const [sent, setSent] = useState<Set<string>>(new Set())
  const list = friends.filter((f) => f.online && f.room?.id !== roomId).slice(0, 4)
  if (!list.length) return null
  const call = async (id: string) => {
    try {
      await api('/rooms/' + encodeURIComponent(roomId) + '/invite', { method: 'POST', body: JSON.stringify({ friendId: id }) })
      setSent((s) => new Set(s).add(id))
    } catch (e) {
      const why = roomErrorCode(e)
      showToast(why === 'INVITE_NOT_FRIEND' ? t('Он не в друзьях') : t('Не удалось позвать'), 'error')
    }
  }
  return (
    <div className="rooms-friendcall">
      {list.map((f) => (
        <div key={f.userId} className="rooms-fc">
          <Head nick={f.nickname} size={24} />
          <b>{f.nickname}</b>
          <button className="btn secondary" data-track="rooms_friend_invite" disabled={sent.has(f.userId)} onClick={() => void call(f.userId)}>
            {sent.has(f.userId) ? <Icon id="i-check" /> : t('Позвать')}
          </button>
        </div>
      ))}
    </div>
  )
}
