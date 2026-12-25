import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../components/Icon'
import { Head } from '../../components/Head'
import { Overlay } from '../../components/v8/Overlay'
import { AddToServerButton } from '../../components/hosting/AddToServerButton'
import { api } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { encodeInvite, joinPageUrl } from '../../lib/invite'
import { usePolling } from '../../lib/usePolling'
import { track } from '../../lib/telemetry'
import { intlTag, useT } from '../../i18n'
import { useFriends } from '../../state/friends'
import { showToast } from '../../state/ui'
import { uiConfirm } from '../../state/confirm'
import { errText, host, P } from './api'
import type { HostingInstall } from './api'
import { uploadChatImage } from '../../lib/chatMedia'
import { Seg, Toggle } from './kit'
import '../../styles/pixel/hosting-home.css'

const WORLD_ART = ['/bg/bg3-wide.webp', '/bg/bg4-wide.webp', '/bg/bg5.jpg']

interface Slots {
  available: boolean
  refusal: string | null
  active: string
  max: number
  slots: { id: string; name: string; active: boolean; previewUrl?: string | null }[]
}
interface Backup {
  id: string
  sizeMb: number
  status?: string
  createdAt: string
}
interface Online {
  name: string
  uuid: string
}
export interface HomeRules {
  gamemode?: string
  difficulty?: string
  pvp?: boolean
}

/**
 * Первый раздел своего сервера, как Minecraft Realms: миры слотами и три блока (игроки, настройки мира, копии).
 * Имя, статус, адрес, подписка и главная кнопка — в шапке страницы (HostingManage).
 * Данные слотов, копий и игроков читает сам; питание, настройки и переходы получает от страницы.
 */
export function ServerHome(p: {
  serverId: string
  name: string
  status: string
  address: string
  version?: string
  inviteUrl?: string
  rules: HomeRules
  saving: string | null
  busyPower: boolean
  pendingRestart: boolean
  crash: { title: string; text: string } | null
  online: number
  maxPlayers: number
  onPower: (path: string, label: string, ok: string) => void
  onSave: (patch: Partial<HomeRules>, key: string) => void
  onGo: (tab: string) => void
  onChanged: () => void
  /** Картинка открытого мира — сцена страницы. */
  onArt: (url: string | null) => void
}) {
  const t = useT()
  const running = p.status === 'RUNNING'
  const server = { id: p.serverId, name: p.name }

  return (
    <div className="sh">
      {p.crash ? (
        <div className="sh-note is-bad">
          <Icon id="i-alert" />
          <b>{p.crash.title}</b>
          <span>{p.crash.text}</span>
        </div>
      ) : null}
      {p.pendingRestart && running ? (
        <div className="sh-note">
          <Icon id="i-restart" />
          <b>{t('Нужен перезапуск')}</b>
          <button className="btn sm secondary" disabled={p.busyPower} onClick={() => p.onPower('/restart', t('Перезапускаем…'), t('Перезапуск запущен'))}>
            {t('Перезапустить')}
          </button>
        </div>
      ) : null}

      <Worlds serverId={p.serverId} server={server} running={running} onChanged={p.onChanged} onHero={p.onArt} />

      <div className="sh-panel">
        <i className="mk-px-ring" aria-hidden="true" />
        <PlayersBlock p={p} running={running} />
        <div className="sh-sec">
          <h2>{t('Настройки мира')}</h2>
          <div className="sh-set">
            <Seg
              value={p.rules.gamemode || 'survival'}
              busy={p.saving === 'gamemode'}
              options={[
                ['survival', t('Выживание')],
                ['creative', t('Творческий')],
                ['adventure', t('Приключение')],
              ]}
              onPick={(v) => p.onSave({ gamemode: v }, 'gamemode')}
            />
            <Seg
              value={p.rules.difficulty || 'normal'}
              busy={p.saving === 'difficulty'}
              options={[
                ['peaceful', t('Мирная')],
                ['easy', t('Лёгкая')],
                ['normal', t('Нормальная')],
                ['hard', t('Сложная')],
              ]}
              onPick={(v) => p.onSave({ difficulty: v }, 'difficulty')}
            />
            <span className="sh-pvp">
              PvP <Toggle on={!!p.rules.pvp} busy={p.saving === 'pvp'} onChange={(v) => p.onSave({ pvp: v }, 'pvp')} />
            </span>
            <button className="btn sm secondary sh-end" onClick={() => p.onGo('settings')}>
              <Icon id="i-settings" /> {t('Все настройки')}
            </button>
          </div>
        </div>
        <BackupsBlock serverId={p.serverId} />
      </div>

    </div>
  )
}

/* ───────────── Миры: 3 слота мира и слот «Карта» ───────────── */

function Worlds({ serverId, server, running, onChanged, onHero }: { serverId: string; server: { id: string; name: string }; running: boolean; onChanged: () => void; onHero: (url: string | null) => void }) {
  const t = useT()
  const [slots, setSlots] = useState<Slots | null>(null)
  const [map, setMap] = useState<HostingInstall | null | undefined>(undefined)
  const [busy, setBusy] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const pickFor = useRef<string | null>(null)

  const load = () => {
    void api<Slots>(P(serverId) + '/world-slots')
      .then(setSlots)
      .catch(() => setSlots({ available: false, refusal: null, active: '', max: 0, slots: [] }))
    void host
      .installs(serverId)
      .then((l) => setMap((Array.isArray(l) ? l : []).find((i) => i.kind === 'MAP' && i.status === 'INSTALLED') || null))
      .catch(() => setMap(null))
  }
  useEffect(load, [serverId])
  useEffect(() => {
    onHero(slots?.slots.find((s) => s.active)?.previewUrl || null)
  }, [slots, onHero])

  const changePicture = (file: File) => {
    const id = pickFor.current
    pickFor.current = null
    if (!id) return
    track('hosting_action', { action: 'world_preview' })
    void run(
      'p' + id,
      async () => {
        const att = await uploadChatImage(file)
        await api(P(serverId) + '/world-slots/' + encodeURIComponent(id) + '/preview', { method: 'PATCH', body: JSON.stringify({ url: att.url }) })
      },
      t('Картинка обновлена'),
    )
  }

  const run = async (key: string, job: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    try {
      await job()
      showToast(ok)
      load()
      onChanged()
    } catch (e) {
      showToast(errText(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const activate = async (s: { id: string; name: string }) => {
    const msg = running ? t('Сервер перезапустится и откроет мир «{name}».', { name: s.name }) : t('Откроем мир «{name}».', { name: s.name })
    if (!(await uiConfirm(msg, { title: t('Переключить мир?'), confirmLabel: t('Переключить') }))) return
    track('hosting_action', { action: 'world_activate' })
    void run('a' + s.id, () => api(P(serverId) + '/world-slots/' + encodeURIComponent(s.id) + '/activate', { method: 'POST' }), t('Мир переключается'))
  }

  const create = () => {
    const n = name.trim()
    if (!n) return
    track('hosting_action', { action: 'world_create' })
    void run('new', () => api(P(serverId) + '/world-slots', { method: 'POST', body: JSON.stringify({ name: n }) }), t('Мир создан')).then(() => {
      setNaming(false)
      setName('')
    })
  }

  const list = slots?.slots || []
  const total = slots?.available ? Math.max(1, Math.min(3, slots.max || 3)) : Math.max(1, list.length)
  const cells = Array.from({ length: Math.min(3, total) }, (_, i) => list[i] || null)

  if (!slots) {
    return (
      <div className="sh-worlds" aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <span className="skel sh-skel" key={i}></span>
        ))}
      </div>
    )
  }

  const art = (i: number) => WORLD_ART[i % WORLD_ART.length]
  return (
    <div className="sh-worlds">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files && e.target.files[0]
          e.target.value = ''
          if (f) changePicture(f)
        }}
      />
      {cells.map((s, i) => (
        <div className={'sh-w' + (s?.active ? ' is-on' : '') + (s ? '' : ' is-empty')} key={s ? s.id : 'e' + i}>
          {s ? (
            <button className="sh-w-pic" disabled={!!busy || s.active} data-track="host_world_switch" aria-label={s.name} aria-current={s.active} onClick={() => void activate(s)}>
              <img src={s.previewUrl || art(i)} alt="" />
              <i className="mk-px-ring" aria-hidden="true" />
            </button>
          ) : naming ? (
            <div className="sh-w-pic is-new">
              <form
                className="sh-name"
                onSubmit={(e) => {
                  e.preventDefault()
                  create()
                }}
              >
                <input autoFocus maxLength={32} value={name} placeholder={t('Название')} onChange={(e) => setName(e.target.value)} />
                <button className="btn sm primary" type="submit" disabled={!name.trim() || !!busy}>
                  {t('Создать')}
                </button>
              </form>
            </div>
          ) : (
            <button
              className="sh-w-pic is-new"
              disabled={!slots.available || !!busy}
              data-track="host_world_new"
              onClick={() => {
                setNaming(true)
                setName(t('Мир {n}', { n: list.length + 1 }))
              }}
            >
              <Icon id="i-plus" /> {t('Новый мир')}
            </button>
          )}
          {s ? (
            <button
              className="sh-w-edit"
              disabled={!!busy}
              data-track="host_world_picture"
              aria-label={t('Сменить картинку')}
              title={t('Сменить картинку')}
              onClick={() => {
                pickFor.current = s.id
                fileRef.current?.click()
              }}
            >
              <Icon id="i-edit" />
              <i className="mk-px-ring" aria-hidden="true" />
            </button>
          ) : null}
          {s ? <b className="sh-w-name">{s.name}</b> : null}
        </div>
      ))}

      <div
        className={'sh-w sh-w-map' + (map ? ' is-on' : ' is-empty')}
        onClick={(e) => {
          const cta = e.currentTarget.querySelector<HTMLElement>('.sh-w-cta')
          if (cta && !cta.contains(e.target as Node)) cta.click()
        }}
      >
        <div className="sh-w-pic is-static">
          {map === undefined ? (
            <span className="skel sh-prev-skel"></span>
          ) : map?.iconUrl ? (
            <img src={map.iconUrl} alt="" />
          ) : (
            <img src="/catalog-art/maps.png" alt="" />
          )}
          <AddToServerButton
          servers={[server]}
          section="maps"
          label={map ? t('Сменить карту') : t('Поставить карту')}
          track="host_set_map"
            icon="i-map"
            className="btn sm secondary sh-w-cta"
          />
        </div>
        <b className="sh-w-name">{map ? map.name : t('Карта')}</b>
      </div>
    </div>
  )
}

/* ───────────── Игроки ───────────── */

function PlayersBlock({ p, running }: { p: { serverId: string; name: string; address: string; version?: string; inviteUrl?: string; online: number; maxPlayers: number }; running: boolean }) {
  const t = useT()
  const [list, setList] = useState<Online[]>([])
  const [inv, setInv] = useState(false)
  usePolling(
    () => {
      void api(P(p.serverId) + '/online')
        .then((r) => setList((r && r.players) || []))
        .catch(() => {})
    },
    8000,
    { enabled: running, hiddenMs: 0 },
  )
  const act = (nick: string, action: string) => {
    track('hosting_action', { action })
    host
      .playerAction(p.serverId, nick, action)
      .then(() => showToast(t('Готово')))
      .catch((e) => showToast(errText(e), 'error'))
  }
  const shown = running ? list.slice(0, 6) : []
  return (
    <div className="sh-sec">
      <h2>
        {t('Игроки')} <small>{p.online}{p.maxPlayers ? ' / ' + p.maxPlayers : ''}</small>
      </h2>
      <div className="sh-pls">
        {shown.length ? (
          shown.map((o) => (
            <span className="sh-pl" key={o.uuid || o.name} tabIndex={0}>
              <Head nick={o.name} size={28} />
              <b>{o.name}</b>
              <button className="btn sm ghost" data-track="host_op" onClick={() => act(o.name, 'op')}>
                OP
              </button>
              <button className="btn sm ghost" aria-label={t('Кикнуть')} data-track="host_kick" onClick={() => act(o.name, 'kick')}>
                <Icon id="i-logout" />
              </button>
            </span>
          ))
        ) : (
          <span className="sh-empty">{running ? t('Никого в игре') : t('Сервер выключен')}</span>
        )}
      </div>
      <button className="btn sm secondary sh-end" data-track="host_invite_friends" onClick={() => setInv(true)}>
        <Icon id="i-send" /> {t('Позвать')}
      </button>
      {inv ? <HostInvite p={p} onClose={() => setInv(false)} /> : null}
    </div>
  )
}

export function HostInvite({ p, onClose }: { p: { serverId: string; name: string; address: string; version?: string; inviteUrl?: string }; onClose: () => void }) {
  const t = useT()
  const friends = useFriends((s) => s.friends).filter((f) => f.online)
  const [sent, setSent] = useState<Record<string, boolean>>({})
  const [nick, setNick] = useState('')
  const link = p.inviteUrl || joinPageUrl(p.address, p.name, p.version)

  const copy = () => {
    void copyText(link).then((ok) => showToast(ok ? t('Ссылка скопирована') : t('Не получилось — попробуй ещё раз'), ok ? undefined : 'error'))
  }
  const byAccount = async () => {
    const n = nick.trim()
    if (!n) return
    try {
      await api(P(p.serverId) + '/players/invite-account', { method: 'POST', body: JSON.stringify({ nickname: n }) })
      setNick('')
      showToast(t('Приглашение отправлено: {nick}', { nick: n }))
    } catch (e) {
      showToast(errText(e), 'error')
    }
  }
  const send = async (uid: string, fnick: string) => {
    if (!p.address) {
      showToast(t('Сервер ещё запускается — адрес появится позже'), 'error')
      return
    }
    try {
      await api('/friends/chat/' + encodeURIComponent(uid), { method: 'POST', body: JSON.stringify({ text: encodeInvite(p.address, p.name, p.version) }) })
      setSent((s) => ({ ...s, [uid]: true }))
      showToast(t('Приглашение отправлено: {nick}', { nick: fnick }))
    } catch {
      showToast(t('Не получилось — попробуй ещё раз'), 'error')
    }
  }
  return (
    <Overlay center size={480} title={t('Позвать друга')} onClose={onClose}>
      <div className="sh-inv">
        <button className="btn md primary" disabled={!link} data-track="host_copy_link" onClick={copy}>
          <Icon id="i-copy" /> {t('Скопировать ссылку')}
        </button>
        <form
          className="sh-name"
          onSubmit={(e) => {
            e.preventDefault()
            void byAccount()
          }}
        >
          <input value={nick} placeholder={t('Ник друга')} onChange={(e) => setNick(e.target.value)} />
          <button className="btn md secondary" type="submit" disabled={!nick.trim()}>
            {t('Пригласить')}
          </button>
        </form>
        {friends.length ? (
          friends.map((f) => (
            <div className="sh-row" key={f.userId}>
              <Head nick={f.nickname} src={f.avatarUrl || undefined} size={32} />
              <b>{f.nickname}</b>
              <button className="btn sm primary" disabled={sent[f.userId]} data-track="invite_friend" onClick={() => void send(f.userId, f.nickname || '')}>
                {sent[f.userId] ? t('Позвали') : t('Позвать')}
              </button>
            </div>
          ))
        ) : (
          <span className="sh-empty">{t('Никого нет в сети')}</span>
        )}
      </div>
    </Overlay>
  )
}

/* ───────────── Копии ───────────── */

function BackupsBlock({ serverId }: { serverId: string }) {
  const t = useT()
  const [list, setList] = useState<Backup[] | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => {
    void api(P(serverId) + '/backups')
      .then((b) => setList(Array.isArray(b) ? b : []))
      .catch(() => setList([]))
  }
  useEffect(load, [serverId])

  const make = () => {
    setBusy(true)
    track('hosting_action', { action: 'backup' })
    api(P(serverId) + '/backups', { method: 'POST' })
      .then(() => {
        showToast(t('Копия ставится в очередь'))
        setTimeout(load, 1500)
      })
      .catch((e) => showToast(errText(e), 'error'))
      .finally(() => setBusy(false))
  }
  const restore = async (b: Backup) => {
    const date = new Date(b.createdAt).toLocaleString(intlTag())
    if (!(await uiConfirm(t('Восстановить сервер из копии от {date}? Текущий мир заменится.', { date }), { confirmLabel: t('Восстановить') }))) return
    track('hosting_action', { action: 'restore' })
    api(P(serverId) + '/backups/' + b.id + '/restore', { method: 'POST' })
      .then(() => showToast(t('Восстановление запущено')))
      .catch((e) => showToast(errText(e), 'error'))
  }
  const last = list && list[0]
  return (
    <div className="sh-sec">
      <h2>{t('Бэкапы')}</h2>
      <div className="sh-pls">
        {list === null ? (
          <span className="skel sh-row-skel"></span>
        ) : last ? (
          <span className="sh-bk">
            <Icon id="i-box2" />
            <b>{new Date(last.createdAt).toLocaleDateString(intlTag(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b>
            <button className="btn sm ghost" disabled={(last.status || '').toLowerCase() === 'pending'} data-track="host_restore" onClick={() => void restore(last)}>
              {t('Восстановить')}
            </button>
          </span>
        ) : (
          <span className="sh-empty">{t('Копий пока нет')}</span>
        )}
      </div>
      <button className="btn sm secondary sh-end" disabled={busy} data-track="host_backup" onClick={make}>
        <Icon id="i-plus" /> {t('Создать копию')}
      </button>
    </div>
  )
}
