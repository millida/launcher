import { useEffect, useRef, useState } from 'react'
import { PageHeader } from '../components/v8/PageHeader'
import '../styles/17-v8-kit.css'
import { Icon } from '../components/Icon'
import { tx, useT } from '../i18n'
import { LoadFail } from '../components/loadfail/LoadFail'
import { HostingManage } from './HostingManage'
import { api, hasMillidaAccount, openExt } from '../lib/api'
import { HostPlanPicker } from '../components/HostPlanPicker'
import { CreateServer } from '../components/hosting/CreateServer'
import { Tile } from '../components/v8/Tile'
import { TileGrid } from '../components/v8/TileGrid'
import { Section } from '../components/v8/Section'
import { loadMillidaProfile, showLogin } from '../lib/session'
import { hasTauri } from '../ipc/tauri'
import { addServer, pinServerDat } from '../ipc/commands'
import { forgetHostPin, hostPinReplaces, rememberHostPin } from '../lib/hostPin'
import { rememberServerName } from '../state/playStats'
import { useHasMillida } from '../state/auth'
import { noteHostingServers } from '../state/navHint'
import { takePlanPick } from '../state/hostingEntry'
import { joinStarted, joinWithAuth, showLaunchError } from '../lib/launch'
import { buildForHostedServer } from '../lib/joinServer'
import { serverVersions } from '../lib/mcVersion'
import { anyGameRunning, isGameRunning } from '../state/game'
import { uiConfirm } from '../state/confirm'
import { setScreen, showToast } from '../state/ui'
import { usePolling } from '../lib/usePolling'
import { noteMyServers } from '../state/playInvite'
import { InviteChip } from '../components/friends/InviteChip'
import { BalancePill } from '../components/hosting/HostKit'
import { AddToServerButton } from '../components/hosting/AddToServerButton'
import { HostTile, hostKey } from '../components/hosting/hostLook'
import { StageFriend } from '../components/friends/StageFriend'
import { friendServer } from '../lib/friendStatus'
import { versionScene } from '../lib/sceneArt'
import { HubStage } from '../stage/HubStage'
import type { StageItem } from '../stage/store'
import { useFriends } from '../state/friends'
// Стиль экрана подключается здесь: App импортируется в main.tsx после кита и
// 12-pixel.css, поэтому порядок правил сохраняется.
import '../styles/pixel/hosting2.css'
import '../styles/pixel/hosting-scene.css'
import '../styles/pixel/hosting-panel.css'
import './servers-stage.css'
import './friends-stage.css'
import './hosting-stage.css'
import { useMoney } from '../lib/useMoney'

export interface HostServer {
  id: string
  name?: string
  slug?: string
  status?: string
  address?: string
  icon?: string
  core?: string
  version?: string
  preset?: string
  planName?: string
  planCode?: string
  planRamMb?: number
  planDiskMb?: number
  planFullAccess?: boolean
  ramMb?: number
  maxPlayers?: number
  planMaxPlayers?: number
  playersOnline?: number
  inviteUrl?: string
  pendingRestart?: string[]
  planPriceKopecks?: number | null
  expiresAt?: string | null
  worldDeleteAt?: string | null
  lastSeenAt?: string | null
  diskUsedMb?: number
}

type View = 'initial' | 'gate' | 'loading' | 'error' | 'empty' | 'list'

export function Hosting({ on }: { on: boolean }) {
  const t = useT()
  useMoney()
  const [view, setView] = useState<View>('initial')
  const [err, setErr] = useState('')
  const [list, setList] = useState<HostServer[]>([])
  const [manageId, setManageId] = useState<string | null>(null)
  const [sAll, setSAll] = useState(false)
  const [sOver, setSOver] = useState(false)
  const [picker, setPicker] = useState<{
    mode: 'create' | 'upgrade'
    serverId?: string
    currentCode?: string | null
    focus?: 'free' | 'paid'
  } | null>(null)
  const millida = useHasMillida()
  const friends = useFriends((s) => s.friends)
  const loadedRef = useRef(false)
  // После создания сервера ждём его в списке и открываем его экран (список ids до мастера).
  const awaitNew = useRef(false)
  const knownIds = useRef<Set<string>>(new Set())
  const afterCreate = () => {
    awaitNew.current = true
    let n = 0
    const tick = () => {
      void load(true)
      if (awaitNew.current && ++n < 18) setTimeout(tick, 5000)
    }
    setTimeout(tick, 1500)
  }

  const load = async (silent?: boolean) => {
    if (!hasMillidaAccount()) {
      setView('gate')
      return
    }
    if (!silent) setView('loading')
    let data: HostServer[]
    try {
      data = await api('/hosting/servers/me')
    } catch (e) {
      if (silent) return
      // Текст ошибки нужен логам, а не игроку: на экране — фраза и «Повторить».
      console.error('[hosting] servers/me', e)
      setErr(tx(e))
      setView('error')
      return
    }
    const arr = Array.isArray(data) ? data : []
    loadedRef.current = arr.length > 0
    noteHostingServers(arr.length)
    setList(arr)
    if (!awaitNew.current) knownIds.current = new Set(arr.map((x) => x.id))
    setView(arr.length ? 'list' : 'empty')
    takePlanPick()
    // Только что оплаченный сервер: как появился в списке — сразу его экран.
    if (awaitNew.current) {
      const born = arr.find((x) => !knownIds.current.has(x.id))
      if (born) {
        awaitNew.current = false
        setManageId(born.id)
      }
    }
    // «Позвать играть» из друзей ждёт сервер: как только у него есть адрес,
    // приглашение уходит само (state/playInvite).
    noteMyServers(arr)
    const primary = arr.find((s) => s.address)
    if (primary?.address) rememberHostPin(primary.name || t('Мой сервер'), primary.address)
    else forgetHostPin()
  }

  useEffect(() => {
    if (!on) return
    void load(loadedRef.current)
    if (hasMillidaAccount()) void loadMillidaProfile()
  }, [on])

  usePolling(() => void load(true), 20000, { enabled: on, hiddenMs: 0, immediate: false, realtime: 'hosting' })

  const joinServer = async (s: HostServer) => {
    const addr = s.address || ''
    if (!addr) {
      showToast(t('Сервер ещё запускается'))
      return
    }
    if (!hasTauri()) {
      showToast(t('Вход на сервер — в приложении'))
      return
    }
    const sname = s.name || t('Мой сервер')
    // Свой сервер тоже не пустит клиент чужой версии: сборку выбираем (или
    // предлагаем создать) под версию, на которой он крутится.
    const wanted = serverVersions(s.version ? [s.version] : [])
    const prof = await buildForHostedServer({ ip: addr, name: sname, licensed: false, versions: wanted }, wanted, s.core || '')
    if (!prof) return
    addServer(prof, sname, addr).catch(() => {})
    rememberServerName(addr, sname)
    if (anyGameRunning()) {
      // Вторая копия ради входа на сервер почти всегда не нужна: игра уже
      // запущена, и сервер достаточно закрепить в её списке.
      void pinServerDat(prof, sname, addr, false, hostPinReplaces(addr)).catch(() => {})
      void uiConfirm(
        isGameRunning(prof)
          ? t('Игра уже запущена — «{server}» закреплён первым в списке серверов, зайди прямо из неё. Запустить вторую копию игры?', { server: sname })
          : t('Уже запущена другая сборка. «{server}» закреплён в списке серверов сборки «{build}». Запустить её второй копией?', { server: sname, build: prof }),
        {
          title: t('Игра уже запущена'),
          confirmLabel: t('Запустить вторую копию'),
          cancelLabel: t('Не запускать'),
          danger: false,
        },
      ).then((ok) => {
        if (!ok) return
        joinWithAuth(prof, null, addr, sname, { confirmed: true })
          .then((res) => {
            if (joinStarted(res)) showToast(t('Заходим на твой сервер…'))
          })
          .catch((e) => showLaunchError(e))
      })
      return
    }
    joinWithAuth(prof, null, addr, sname)
      .then((res) => {
        if (joinStarted(res)) showToast(t('Заходим на твой сервер…'))
      })
      .catch((e) => showLaunchError(e))
  }

  const manageServer = on && manageId ? list.find((s) => s.id === manageId) : null

  const create = () => {
    knownIds.current = new Set(list.map((x) => x.id))
    setPicker({ mode: 'create', focus: 'paid' })
  }
  const names = list.map((s) => ({ id: s.id, name: s.name || s.slug || t('Мой сервер') }))
  // Сервер живёт в аккаунте Millida: без входа «Создать» ведёт на вход, после него человек вернётся сюда и выберет тариф.
  const start = view === 'gate' ? () => showLogin('hosting') : create
  const stage: StageItem = {
    title: t('Свой сервер для друзей'),
    scene: versionScene('1.14'),
    object: <img className="hos-duo" src="/lobby/duo@2x.webp" alt="" />,
    play: { label: t('Создать сервер'), run: start, track: 'host_pick_plan', icon: 'i-plus' },
  }
  const online = friends.filter((f) => f.online).sort((a, b) => Number(!!(b.playing && friendServer(b))) - Number(!!(a.playing && friendServer(a))))

  return (
    <section className={'screen' + (on ? ' on' : '')} id="s-hosting">
      <PageHeader title={t('Играть с друзьями')} />
      <div className="hos-bar" data-scene-tint="">
        <InviteChip />
        {millida ? <BalancePill /> : null}
        {list.length && millida ? <AddToServerButton servers={names} /> : null}
        <button className="btn md secondary" id="hostPanel" onClick={() => openExt('https://millida.net/hosting')}>
          {t('Веб-панель')}
          <Icon id="i-ext" />
        </button>
      </div>
      {view === 'error' ? (
        <div data-err={err}>
          <LoadFail shape="page" retryKey="hosting" onRetry={() => load()} />
        </div>
      ) : (
        <>
          <HubStage screen="hosting" on={on} home={list[0] ? hostKey(list[0]) : null} empty={view === 'gate' || view === 'empty' ? stage : undefined} />
          <div className="hos-body" id="hostBody" data-scene-tint="">
            {view === 'initial' || view === 'loading' ? (
              <Section title={t('Мои серверы')}>
                <TileGrid items={[]} loading rows={1} min={196} />
              </Section>
            ) : null}
            {view === 'list' ? (
              <Section title={t('Мои серверы')} onAll={sOver && !sAll ? () => setSAll(true) : undefined} track="servers_all">
                <TileGrid
                  min={196}
                  rows={1}
                  all={sAll}
                  onOverflow={setSOver}
                  data="own_servers"
                  items={[
                    ...list.map((s) => <HostTile key={s.id} server={s} onOpen={() => setManageId(s.id)} onPlay={() => void joinServer(s)} />),
                    <Tile key="new" add title={t('Создать сервер')} track="host_pick_plan" onClick={create} stage={{ key: 'host:new', item: { ...stage, title: t('Создать сервер'), play: undefined, enter: create } }} />,
                  ]}
                />
              </Section>
            ) : null}
            {view === 'list' || view === 'empty' ? (
              <Section title={t('Друзья в сети')}>
                <div className="fps-grid">
                  {online.map((f) => (
                    <StageFriend key={f.userId} f={f} />
                  ))}
                  <button type="button" className="fps-tile fps-call" data-tile data-track="hosting_call_friend" onClick={() => setScreen('friends')}>
                    <span className="fps-ava">
                      <Icon id="i-users" />
                    </span>
                    <span className="fps-txt">
                      <b>{t('Позвать друга')}</b>
                    </span>
                  </button>
                </div>
              </Section>
            ) : null}
          </div>
        </>
      )}
      {manageServer ? (
        <HostingManage
          key={manageServer.id}
          server={manageServer}
          onBack={() => setManageId(null)}
          onPlay={() => void joinServer(manageServer)}
          onRefreshList={() => void load(true)}
          onUpgrade={(sid, code) => setPicker({ mode: 'upgrade', serverId: sid, currentCode: code })}
        />
      ) : null}

      {picker?.mode === 'create' ? (
        <CreateServer freeServer={list.find((s) => !s.planPriceKopecks) ?? null} onOpenServer={(id) => setManageId(id)} onClose={() => setPicker(null)} onDone={afterCreate} />
      ) : picker ? (
        <HostPlanPicker
          mode={picker.mode}
          serverId={picker.serverId}
          currentCode={picker.currentCode}
          focus={picker.focus}
          freeServer={null}
          onOpenServer={(id) => setManageId(id)}
          onClose={() => setPicker(null)}
          onDone={() => setTimeout(() => void load(true), 1500)}
        />
      ) : null}
    </section>
  )
}
