import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../../components/Icon'
import { Head } from '../../components/Head'
import { Overlay } from '../../components/v8/Overlay'
import { ServerCrew } from '../../components/hosting/ServerCrew'
import { AddToServerButton } from '../../components/hosting/AddToServerButton'
import { api } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { encodeInvite, joinPageUrl } from '../../lib/invite'
import { usePolling } from '../../lib/usePolling'
import { track } from '../../lib/telemetry'
import { intlTag, pluralForm, useT } from '../../i18n'
import { useFriends } from '../../state/friends'
import { showToast } from '../../state/ui'
import { uiConfirm } from '../../state/confirm'
import { errText, host, P } from './api'
import type { HostingInstall } from './api'
import { uploadChatImage } from '../../lib/chatMedia'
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
  keepInventory?: boolean
}

/** Подсказка о падении с сервера: `upgradeTo` — мир новее ядра, хватит поднять версию. */
export interface HomeCrash {
  title: string
  text: string
}

export interface RosterFace {
  id: string
  nickname: string
  role: string
  banned: boolean
}

/**
 * Первый раздел своего сервера — для того, кто играет с друзьями: кто здесь, правила одним нажатием, миры и моды картинками.
 * Имя, статус и «Играть» — в шапке страницы (HostingManage). Консоль, файлы и сеть — строкой внизу, для тех, кому нужны.
 */
export function ServerHome(p: {
  serverId: string
  name: string
  status: string
  address: string
  version?: string
  inviteUrl?: string
  rules: HomeRules
  roster: RosterFace[]
  /** Мир картинкой: в нём стоят игроки. */
  art: string
  saving: string | null
  busyPower: boolean
  pendingRestart: boolean
  crash: HomeCrash | null
  online: number
  /** Плагины или моды — слово и картинка полки. */
  plugins: boolean
  onPower: (path: string, label: string, ok: string) => void
  onSave: (patch: Partial<HomeRules>, key: string) => void
  onGo: (tab: string) => void
  onInvite: () => void
  onRole: (p: RosterFace, role: string) => void
  onChanged: () => void
  /** Картинка открытого мира — фон рамки с игроками. */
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

      <div className="sh-top">
        <People p={p} running={running} />
        <Rules p={p} running={running} />
      </div>

      <Worlds
        serverId={p.serverId}
        server={server}
        running={running}
        onChanged={p.onChanged}
        onHero={p.onArt}
        before={<Shelf art={p.plugins ? '/catalog-art/plugins@2x.png' : '/catalog-art/mods@2x.png'} title={p.plugins ? t('Плагины') : t('Моды')} track="host_shelf_content" onClick={() => p.onGo('content')} />}
        after={<BackTile serverId={p.serverId} onAll={() => p.onGo('world')} />}
      />

      <nav className="sh-pro" aria-label={t('Все разделы')}>
        {(
          [
            ['settings', 'i-settings', t('Все настройки')],
            ['console', 'i-list', t('Консоль')],
            ['files', 'i-folder', t('Файлы')],
            ['network', 'i-link', t('Сеть')],
            ['schedule', 'i-clock', t('Автоматика')],
            ['access', 'i-key', t('Доступ')],
            ['plan', 'i-star', t('Тариф')],
            ['load', 'i-zap', t('Нагрузка')],
          ] as const
        ).map(([tab, icon, label]) => (
          <button key={tab} type="button" data-track={'host_go_' + tab} onClick={() => p.onGo(tab)}>
            <Icon id={icon} /> {label}
          </button>
        ))}
      </nav>
    </div>
  )
}

/** Плитка полки: картинка и слово. */
function Shelf({ art, title, track: tr, onClick }: { art: string; title: string; track: string; onClick: () => void }) {
  return (
    <button type="button" className="sh-w sh-shelf" data-track={tr} onClick={onClick}>
      <span className="sh-w-pic">
        <img src={art} alt="" draggable={false} />
        <i className="mk-px-ring" aria-hidden="true" />
      </span>
      <b className="sh-w-name">{title}</b>
    </button>
  )
}

/* ───────────── Кто здесь ───────────── */

function People({ p, running }: { p: { serverId: string; art: string; roster: RosterFace[]; onInvite: () => void; onRole: (f: RosterFace, role: string) => void; onGo: (tab: string) => void }; running: boolean }) {
  const t = useT()
  const [live, setLive] = useState<Online[]>([])
  const [pick, setPick] = useState<string | null>(null)
  usePolling(
    () => {
      void api(P(p.serverId) + '/online')
        .then((r) => setLive((r && r.players) || []))
        .catch(() => {})
    },
    8000,
    { enabled: running, hiddenMs: 0 },
  )
  const here = running ? live : []
  const names = new Set(here.map((o) => o.name.toLowerCase()))
  const byNick = new Map(p.roster.map((r) => [r.nickname.toLowerCase(), r]))
  const boss = (r?: RosterFace) => r?.role === 'OWNER' || r?.role === 'ADMIN'
  // Сначала кто играет, потом свои, кто бывал, — в тени: пустого мира не видно, пока в нём кто-то был.
  const all = [
    ...here.map((o) => ({ nick: o.name, on: true, row: byNick.get(o.name.toLowerCase()) })),
    ...p.roster.filter((r) => !r.banned && !names.has(r.nickname.toLowerCase())).map((r) => ({ nick: r.nickname, on: false, row: r })),
  ]
  const chosen = all.find((f) => f.nick === pick)
  const admin = chosen?.row?.role === 'ADMIN'
  const act = (nick: string, action: string) => {
    track('hosting_action', { action })
    host
      .playerAction(p.serverId, nick, action)
      .then(() => showToast(t('Готово')))
      .catch((e) => showToast(errText(e), 'error'))
  }
  return (
    <section className="sh-people">
      <ServerCrew crew={all.map((f) => ({ nick: f.nick, on: f.on, admin: boss(f.row) }))} art={p.art} night={!running} pick={pick} onPick={setPick} onCall={p.onInvite} />
      <i className="mk-px-ring" aria-hidden="true" />
      {here.length ? <span className="sh-live">{pluralForm(here.length, t('{n} играет', { n: here.length }), t('{n} играют', { n: here.length }), t('{n} играют', { n: here.length }))}</span> : null}
      {chosen ? (
        <div className="sh-face-acts">
          {chosen.row?.role === 'OWNER' ? null : chosen.row ? (
            <button className="btn sm secondary" data-track="host_op" onClick={() => p.onRole(chosen.row!, admin ? 'PLAYER' : 'ADMIN')}>
              <Icon id="i-crown" /> {admin ? t('Снять админа') : t('Сделать админом')}
            </button>
          ) : running ? (
            <button className="btn sm secondary" data-track="host_op" onClick={() => act(chosen.nick, 'op')}>
              <Icon id="i-crown" /> {t('Сделать админом')}
            </button>
          ) : null}
          {chosen.on ? (
            <button className="btn sm secondary" data-track="host_kick" onClick={() => act(chosen.nick, 'kick')}>
              {t('Выгнать')}
            </button>
          ) : null}
          <button className="btn sm secondary" data-track="host_players_all" onClick={() => p.onGo('players')}>
            {t('Все игроки')}
          </button>
        </div>
      ) : null}
    </section>
  )
}

/* ───────────── Правила одним нажатием ───────────── */

const HARD = ['peaceful', 'easy', 'normal', 'hard'] as const

function Rules({ p, running }: { p: { serverId: string; rules: HomeRules; saving: string | null; onSave: (patch: Partial<HomeRules>, key: string) => void }; running: boolean }) {
  const t = useT()
  const [night, setNight] = useState(false)
  const [rain, setRain] = useState(false)
  const say = (command: string) => {
    track('hosting_action', { action: 'quick', command: command.split(' ').slice(0, 2).join(' ') })
    void api(P(p.serverId) + '/console/command', { method: 'POST', body: JSON.stringify({ command }) }).catch((e) => showToast(errText(e), 'error'))
  }
  const creative = p.rules.gamemode === 'creative'
  const hard = HARD.indexOf((p.rules.difficulty || 'normal') as (typeof HARD)[number])
  const hardName = [t('Мирная'), t('Лёгкая'), t('Нормальная'), t('Сложная')][hard] ?? t('Нормальная')
  const keep = !!p.rules.keepInventory
  const items: { id: string; icon: string; name: string; value: string; on: boolean; run: () => void }[] = [
    {
      id: 'gamemode',
      icon: creative ? 'i-blocks' : 'i-heart',
      name: t('Режим'),
      value: creative ? t('Творческий') : t('Выживание'),
      on: creative,
      run: () => {
        const v = creative ? 'survival' : 'creative'
        p.onSave({ gamemode: v }, 'gamemode')
        // Настройка — для новых игроков; тем, кто уже в мире, режим меняет команда.
        if (running) say('gamemode ' + v + ' @a')
      },
    },
    { id: 'keepInventory', icon: 'i-backpack', name: t('Вещи при смерти'), value: keep ? t('Остаются') : t('Выпадают'), on: keep, run: () => p.onSave({ keepInventory: !keep }, 'keepInventory') },
    {
      id: 'difficulty',
      icon: 'i-flame',
      name: t('Сложность'),
      value: hardName,
      on: hard === 0,
      run: () => {
        const v = HARD[(hard + 1) % HARD.length]!
        p.onSave({ difficulty: v }, 'difficulty')
      },
    },
    { id: 'pvp', icon: 'i-swords', name: t('Драки'), value: p.rules.pvp ? t('Можно') : t('Нельзя'), on: !!p.rules.pvp, run: () => p.onSave({ pvp: !p.rules.pvp }, 'pvp') },
    ...(running
      ? [
          {
            id: 'time',
            icon: night ? 'i-moon' : 'i-sun',
            name: t('Время'),
            value: night ? t('Ночь') : t('День'),
            on: night,
            run: () => {
              say(night ? 'time set day' : 'time set night')
              setNight(!night)
            },
          },
          {
            id: 'weather',
            icon: rain ? 'i-zap' : 'i-star',
            name: t('Погода'),
            value: rain ? t('Дождь') : t('Ясно'),
            on: rain,
            run: () => {
              say(rain ? 'weather clear' : 'weather rain')
              setRain(!rain)
            },
          },
        ]
      : []),
  ]
  return (
    <section className="sh-plate sh-rules">
      <i className="mk-px-ring" aria-hidden="true" />
      <h2>{t('Правила')}</h2>
      <div className="sh-rule-grid">
        {items.map((r) => (
          <button key={r.id} type="button" className={'sh-rule' + (r.on ? ' is-on' : '')} disabled={p.saving === r.id} data-track={'host_rule_' + r.id} onClick={r.run}>
            <Icon id={r.icon} />
            <span>
              <small>{r.name}</small>
              <b>{r.value}</b>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

/* ───────────── Миры: 3 слота мира и слот «Карта» ───────────── */

function Worlds({ serverId, server, running, onChanged, onHero, before, after }: { serverId: string; server: { id: string; name: string }; running: boolean; onChanged: () => void; onHero: (url: string | null) => void; before?: ReactNode; after?: ReactNode }) {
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
      {before}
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
          if (!e.currentTarget.contains(e.target as Node)) return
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
      {after}
    </div>
  )
}

/* ───────────── Позвать друга ───────────── */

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
        <button className="btn md secondary" disabled={!link} data-track="host_copy_link" onClick={copy}>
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
      </div>
    </Overlay>
  )
}

/* ───────────── Копии ───────────── */

function BackTile({ serverId, onAll }: { serverId: string; onAll: () => void }) {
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
  const when = (b: Backup) => {
    const at = new Date(b.createdAt)
    const time = at.toLocaleTimeString(intlTag(), { hour: '2-digit', minute: '2-digit' })
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
    return days === 0 ? t('Сегодня, {time}', { time }) : days === 1 ? t('Вчера, {time}', { time }) : at.toLocaleDateString(intlTag(), { day: 'numeric', month: 'short' }) + ', ' + time
  }
  const restore = async (b: Backup) => {
    const date = new Date(b.createdAt).toLocaleString(intlTag())
    if (!(await uiConfirm(t('Восстановить сервер из копии от {date}? Текущий мир заменится.', { date }), { confirmLabel: t('Восстановить') }))) return
    track('hosting_action', { action: 'restore' })
    api(P(serverId) + '/backups/' + b.id + '/restore', { method: 'POST' })
      .then(() => showToast(t('Восстановление запущено')))
      .catch((e) => showToast(errText(e), 'error'))
  }
  const last = (list || []).find((b) => (b.status || 'ready').toLowerCase() === 'ready')
  return (
    <div className="sh-w sh-back">
      <div className="sh-w-pic is-static">
        <img src="/catalog-art/server-packs@2x.png" alt="" draggable={false} />
        <span className="sh-back-acts">
          {last ? (
            <button className="btn sm secondary" data-track="host_restore" onClick={() => void restore(last)}>
              <Icon id="i-restart" /> {t('Вернуть')}
            </button>
          ) : null}
          <button className="btn sm secondary" disabled={busy} data-track="host_backup" onClick={make}>
            <Icon id="i-plus" /> {t('Копия')}
          </button>
        </span>
      </div>
      <button type="button" className="sh-w-name sh-back-all" data-track="host_backups_all" onClick={onAll}>
        {last ? when(last) : t('Копий пока нет')}
      </button>
    </div>
  )
}
