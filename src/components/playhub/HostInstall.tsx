import { Overlay } from '../v8/Overlay'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'
import { HostPlanPicker, type HostPreset } from '../HostPlanPicker'
import { ServerIcon, StatusBadge, buildLabel } from '../hosting/HostKit'
import { api, hasMillidaAccount } from '../../lib/api'
import { showLogin } from '../../lib/session'
import { setScreen } from '../../state/ui'
import { track } from '../../lib/telemetry'
import { errText, host, P } from '../../screens/hosting/api'
import type { HostServer } from '../../screens/Hosting'
import type { HostingPack } from './data'
import '../../styles/pixel/playhub.css'
import { useT } from '../../i18n'
import { LoadFail } from '../loadfail/LoadFail'
import { openPackPurchase, usePackAccess } from '../../lib/packAccess'
import { Toggle } from '../SetKit'
import { WizDots } from '../hosting/WizDots'
import '../../styles/pixel/host-wizard.css'

/**
 * «На сервер» — одно окно на весь лаунчер (приказ владельца 23.09.2026 и
 * 24.09.2026, 18:35): страница сборки, строки «Ресурсов» и вкладка контента
 * панели сервера ставят через него.
 *
 * - нет сервера — «Создать сервер» с пометкой, что поставим потом;
 * - один сервер — сразу «Поставить X на <сервер>?»;
 * - несколько — выбор сервера (неподходящие — с причиной, выбрать нельзя).
 *
 * Пути установки — те же, что у сайта и панели хостинга:
 * - материал каталога Millida (`catalog`: раздел + адрес) — `GET
 *   /hosting/servers/compatible` решает, какие серверы подходят, `POST
 *   /hosting/servers/:id/install-catalog` ставит (файл под ядро и версию
 *   подбирает бэкенд; как `hosting-catalog-install.tsx` сайта);
 * - Modrinth / CurseForge по номеру проекта — `POST /installs`;
 * - наша сборка хостинга — `POST /installs/partner` по ключу (GET /hosting/packs).
 * Сборка и карта заменяют мир — сервер останавливаем, мир уходит в копию.
 */
export type HostTarget =
  | { kind: 'modrinth'; projectId: string; title: string }
  | { kind: 'partner'; pack: HostingPack; title: string }
  | { kind: 'catalog'; section: string; slug: string; title: string }
  | { kind: 'curseforge'; projectId: string; title: string; map?: boolean }

/**
 * «Создать свой сервер»: тот же материал, но на новый сервер — тариф выбирают в окне создания,
 * сервер встаёт сразу с ним (карта заменяет мир нового сервера, это его первый мир).
 * Сборка с ключом активации так не ставится: ключ вводят в «На хостинг».
 */
export function hostPreset(target: HostTarget, kind: 'map' | 'modpack'): HostPreset | null {
  const playKind = kind
  if (target.kind === 'partner')
    return target.pack.requireKey ? null : { title: target.title, playKind, install: { path: '/installs/partner', body: { packKey: target.pack.key, backup: false } } }
  if (target.kind === 'catalog')
    return { title: target.title, playKind, install: { path: '/install-catalog', body: { section: target.section, slug: target.slug, ...(kind === 'map' ? { replaceWorld: true } : {}) } } }
  const id = Number(target.projectId)
  return {
    title: target.title,
    playKind,
    ...(target.kind === 'curseforge' && Number.isFinite(id) && kind === 'map' ? { mapId: id } : {}),
    install: { path: '/installs', body: { projectId: target.projectId, source: target.kind } },
  }
}

/** Этап установки (шаг 4 мастера). */
type Stage = 'idle' | 'stop' | 'install' | 'start' | 'done'

const RUNNING = ['RUNNING', 'STARTING']
const LIVE = ['RUNNING', 'STARTING', 'STOPPING']

/** Ответ `/hosting/servers/compatible` — как `CatalogCompatibleResult` сайта. */
interface Compat {
  item: { title: string; kind: string; replacesWorld: boolean; changesCore: boolean }
  servers: {
    id: string
    name: string
    address: string
    coreLabel: string
    version: string
    status: string
    online: boolean
    compatible: boolean
    reason: string | null
    fileVersion: string | null
  }[]
}

/** Сервер в списке окна: общий вид для обоих ответов. */
interface Row {
  id: string
  name: string
  sub: string
  status: string
  icon?: string
  ok: boolean
  reason: string | null
  online?: boolean
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function HostInstall({
  target,
  serverId,
  onClose,
  onDone,
}: {
  target: HostTarget
  /** Панель сервера: ставим на этот сервер, без выбора. */
  serverId?: string
  onClose: () => void
  /** Установка принята — панель обновляет список «Сейчас на сервере». */
  onDone?: (info: { title: string; kind: string }) => void
}) {
  const t = useT()
  const signed = hasMillidaAccount()
  const [list, setList] = useState<Row[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [code, setCode] = useState('')
  // Шаги мастера: 2 «На какой сервер», 3 «Что произойдёт», 4 «Установка» (шаг 1 — материал, он уже выбран).
  const [wz, setWz] = useState<2 | 3 | 4>(2)
  const [stage, setStage] = useState<Stage>('idle')
  const [core, setCore] = useState(false)
  const [okReplace, setOkReplace] = useState(false)
  const [flow, setFlow] = useState({ stop: false, start: false })
  const autoSkip = useRef(false)
  const [error, setError] = useState('')
  const [picker, setPicker] = useState(false)
  // Материал меняет мир (карта, сборка): ответ `compatible` или 409 confirm_replace.
  const [replaces, setReplaces] = useState(target.kind === 'partner' || (target.kind === 'curseforge' && !!target.map))
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  // Купившему сборку код не нужен: сервер засчитывает покупку вместо кода (владелец 16.12.2026: «только купившим»).
  const owned = usePackAccess(target.kind === 'partner' ? target.pack : null)
  const needCode = target.kind === 'partner' && target.pack.requireKey && owned === false
  const asking = target.kind === 'partner' && target.pack.requireKey && owned === null

  const load = () => {
    if (!signed) return
    setFailed(false)
    const ask: Promise<Row[]> =
      target.kind === 'catalog'
        ? api<Compat>('/hosting/servers/compatible?' + new URLSearchParams({ section: target.section, slug: target.slug }).toString()).then(
            (r) => {
              if (r && r.item && r.item.replacesWorld) setReplaces(true)
              if (r && r.item && r.item.changesCore) setCore(true)
              return (r && Array.isArray(r.servers) ? r.servers : []).map((s) => ({
                id: s.id,
                name: s.name,
                sub: [s.coreLabel + ' ' + s.version, s.online ? t('Онлайн') : '', s.compatible && s.fileVersion ? t('встанет {version}', { version: s.fileVersion }) : '']
                  .filter(Boolean)
                  .join(' · '),
                status: s.status,
                online: s.online,
                ok: s.compatible,
                reason: s.compatible ? null : s.reason,
              }))
            },
          )
        : api<HostServer[]>('/hosting/servers/me').then((l) =>
            (Array.isArray(l) ? l : []).map((s) => ({
              id: s.id,
              name: s.name || s.slug || t('Мой сервер'),
              sub: [s.address, buildLabel(s)].filter((x) => x && x !== '—').join(' · '),
              status: s.status || '',
              icon: s.icon,
              ok: true,
              reason: null,
            })),
          )
    ask
      .then((arr) => {
        const rows = serverId ? arr.filter((s) => s.id === serverId) : arr
        setList(rows)
        const fit = rows.filter((s) => s.ok)
        setSel((cur) => cur || (fit.length === 1 || serverId ? (fit[0] || rows[0])?.id || null : null))
      })
      .catch(() => setFailed(true))
  }
  useEffect(load, [])

  // Пока открыто окно установки, полоску шагов страницы «Добавить на сервер» прячем: мастер один.
  useEffect(() => {
    document.body.classList.add('as-hi-open')
    return () => document.body.classList.remove('as-hi-open')
  }, [])
  const busy = stage === 'stop' || stage === 'install' || stage === 'start'

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy])

  const server = (list || []).find((s) => s.id === sel) || null
  const single = !!list && list.length === 1
  // Сервер уже известен (панель сервера или он единственный и подходит) — шаг 2 пропускаем.
  useEffect(() => {
    if (!list || autoSkip.current) return
    autoSkip.current = true
    if (list.length === 1 && list[0].ok) setWz(3)
  }, [list])

  /** Мир не заменить на работающем сервере: останавливаем и ждём, пока встанет. */
  const stopFirst = async (id: string, status: string) => {
    if (!LIVE.includes(status)) return
    setStage('stop')
    await api(P(id) + '/stop', { method: 'POST' })
    for (let i = 0; i < 30; i++) {
      await wait(2000)
      const fresh = await api<HostServer>(P(id)).catch(() => null)
      if (!fresh || !LIVE.includes(fresh.status || '')) break
    }
  }

  const live = !!server && LIVE.includes(server.status)

  const run = async () => {
    // Enter в окне (onSubmit Overlay) не должен запустить вторую установку, пока идёт первая
    if (!server || !server.ok || busy) return
    setError('')
    setWz(4)
    setFlow({ stop: live && (replaces || (target.kind === 'curseforge' && !!target.map)), start: replaces && live })
    setStage('install')
    try {
      if (target.kind === 'modrinth') {
        await host.install(server.id, { projectId: target.projectId, source: 'modrinth' })
      } else if (target.kind === 'curseforge') {
        if (target.map) await stopFirst(server.id, server.status)
        setStage('install')
        await host.install(server.id, { projectId: target.projectId, source: 'curseforge' })
      } else if (target.kind === 'catalog') {
        if (replaces) await stopFirst(server.id, server.status)
        setStage('install')
        await api(P(server.id) + '/install-catalog', {
          method: 'POST',
          body: JSON.stringify({ section: target.section, slug: target.slug, ...(replaces ? { replaceWorld: true } : {}) }),
        })
      } else {
        // Партнёрскую сборку бэкенд не ставит на работающий сервер: она
        // заменяет мир и файлы. Останавливаем сами, мир уходит в копию.
        if (RUNNING.includes(server.status)) {
          setStage('stop')
          await api(P(server.id) + '/stop', { method: 'POST' })
        }
        setStage('install')
        await api(P(server.id) + '/installs/partner', {
          method: 'POST',
          body: JSON.stringify({ packKey: target.pack.key, backup: true, ...(needCode ? { code: code.trim() } : {}) }),
        })
      }
      if (!alive.current) return
      track('hosting_action', { action: 'install', kind: target.kind, section: target.kind === 'catalog' ? target.section : '' })
      onDone?.({ title: target.title, kind: target.kind === 'catalog' ? target.section : target.kind })
      // Сервер, что мы остановили под замену мира, запускаем обратно; в конце — «Готово — Играть».
      if (replaces && live) {
        setStage('start')
        await api(P(server.id) + '/start', { method: 'POST' }).catch(() => {})
      }
      if (!alive.current) return
      setStage('done')
      return
    } catch (e) {
      if (!alive.current) return
      // Бэкенд просит подтвердить замену мира — возвращаем на шаг 3, там выбор заменить явно.
      if (/confirm_replace|заменит мир|http 409/i.test(String(e)) && !replaces) {
        setReplaces(true)
        setStage('idle')
        setWz(3)
        return
      }
      setError(errText(e))
      setStage('idle')
    }
  }

  const titles = [t('Что ставим'), t('На какой сервер'), t('Что произойдёт'), t('Установка')]
  const sec = target.kind === 'catalog' ? target.section : target.kind === 'partner' ? 'modpacks' : target.kind === 'curseforge' && target.map ? 'maps' : 'mods'
  const matIcon = sec === 'maps' ? 'i-map' : sec === 'modpacks' || sec === 'server-packs' ? 'i-box' : sec === 'plugins' ? 'i-server-cog' : 'i-blocks'
  const matKind =
    sec === 'maps' ? t('Карты') : sec === 'modpacks' || sec === 'server-packs' ? t('Сборки') : sec === 'plugins' ? t('Плагины') : sec === 'mods' ? t('Моды') : ''
  // Карта на известный сервер: одно подтверждение вместо трёх шагов, переключатель замены не нужен — кнопка «Поставить» и есть согласие.
  const isMap = sec === 'maps'
  const quick = isMap && !!serverId
  const canPlan = !!server && server.ok && !asking && (!needCode || code.trim().length >= 4) && (!replaces || okReplace || isMap)

  /** Что произойдёт: 2–4 строки по фактам запуска. */
  const planLines: string[] = []
  if (replaces) {
    if (live) planLines.push(t('Сервер остановится на ~1 мин'))
    // Копию мира перед заменой делают путь каталога и сборка хостинга; прямая установка с CurseForge — нет.
    planLines.push(target.kind === 'curseforge' ? t('Мир заменится') : isMap ? t('Текущий мир сохраним в копию') : t('Мир сохраним копией'))
    planLines.push(core ? t('Поставим «{name}» и сменим ядро', { name: target.title }) : t('Поставим «{name}»', { name: target.title }))
    if (live) planLines.push(t('Запустим снова'))
  } else {
    planLines.push(t('«{name}» встанет при запуске сервера', { name: target.title }))
    planLines.push(t('Сервер не трогаем'))
  }

  const materialCard = (
    <div className="v8-wiz-kinds hi-mat">
      <span className="v8-wiz-kind">
        <Icon id={matIcon} />
        <span className="hi-mat-main">
          <b>{target.title}</b>
          {matKind ? <span>{matKind}</span> : null}
        </span>
        <span className="mk-px-ring" aria-hidden="true" />
      </span>
    </div>
  )

  const noList = !signed || (list && !list.length && !failed)
  const nextLine = [t('Дальше: что произойдёт'), t('Дальше: установка'), t('Не закрывай окно')][wz - 2]

  let body
  if (!signed)
    body = (
      <div className="hi-empty">
        <Icon id="i-server" />
        <b>{t('Серверы привязаны к аккаунту Millida')}</b>
        <button className="btn md primary" data-track="login" onClick={() => showLogin()}>
          <Icon id="i-login" /> {t('Войти')}
        </button>
      </div>
    )
  else if (list && !list.length && !failed)
    // Серверов нет: создаём, а что ставить — помним (правка 24.09.2026, 18:35).
    body = (
      <div className="hi-empty">
        <Icon id="i-server" />
        <b>{t('Своего сервера пока нет')}</b>
        <span className="sub">{t('Создадим — и поставим')}</span>
        <button className="btn md primary" data-track="server_create" onClick={() => setPicker(true)}>
          <Icon id="i-plus" /> {t('Создать сервер')}
        </button>
      </div>
    )
  else {
    const stageRow = (key: string, text: string, state: 'todo' | 'now' | 'ok') => (
      <li key={key} className={'hi-stage ' + state}>
        {state === 'ok' ? <Icon id="i-check" /> : state === 'now' ? <span className="spin" /> : <span className="hi-stage-dot" />}
        {text}
      </li>
    )
    const order: Stage[] = ['stop', 'install', 'start']
    const at = order.indexOf(stage)
    const st = (s: Stage): 'todo' | 'now' | 'ok' => (stage === 'done' || order.indexOf(s) < at ? 'ok' : s === stage ? 'now' : 'todo')
    const doneText =
      stage === 'done'
        ? replaces
          ? target.kind === 'catalog' && target.section === 'maps'
            ? t('Карта установлена')
            : t('«{name}» установлен', { name: target.title })
          : t('«{name}» встанет при запуске сервера', { name: target.title })
        : ''
    body = (
      <div className="hpp-wiz">
        {quick ? null : <WizDots titles={titles} step={wz} label={t('Добавить на сервер')} />}
        <div className="hpp-step" key={wz}>
          {quick ? null : <h3 className="v8-wiz-h">{titles[wz - 1]}</h3>}
          {wz === 2 ? (
            <>
              {materialCard}
              <div className="hi-list" data-private>
                {list === null && !failed ? [0, 1].map((i) => <span key={i} className="skel hi-skel"></span>) : null}
                {failed ? <LoadFail shape="inline" retryKey="host-install" track="retry" onRetry={load} /> : null}
                {(list || []).map((s) => (
                  <button
                    key={s.id}
                    className={'hi-srv' + (sel === s.id ? ' on' : '') + (s.ok ? '' : ' off')}
                    aria-pressed={sel === s.id}
                    disabled={!s.ok || busy}
                    data-track="host_pick"
                    data-kind="own_server"
                    data-id={s.id}
                    onClick={() => setSel(s.id)}
                  >
                    <ServerIcon icon={s.icon} size={36} />
                    <span className="hi-srv-main">
                      <b>{s.name}</b>
                      <span>{s.ok ? s.sub : s.reason || t('Не подходит версия')}</span>
                    </span>
                    <StatusBadge status={s.status} />
                  </button>
                ))}
                {list ? (
                  <button className="hi-srv new" data-track="server_create" disabled={busy} onClick={() => setPicker(true)}>
                    <span className="hi-plus">
                      <Icon id="i-plus" />
                    </span>
                    <span className="hi-srv-main">
                      <b>{t('Новый сервер')}</b>
                    </span>
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
          {wz === 3 ? (
            <>
              {materialCard}
              {server && !quick ? (
                <span className="hi-on" data-private>
                  <Icon id="i-server" />
                  {server.name}
                </span>
              ) : null}
              <ul className="hi-plan">
                {planLines.map((l) => (
                  <li key={l}>
                    <Icon id="i-check" />
                    {l}
                  </li>
                ))}
              </ul>
              {replaces && !isMap ? (
                <div className={'hi-ask' + (okReplace ? ' on' : '')} data-track="host_replace_ok" onClick={() => setOkReplace(!okReplace)}>
                  <span className="hi-mat-main">
                    <b>{t('Заменить мир сервера')}</b>
                    <span>{t('Старый мир уйдёт в копию')}</span>
                  </span>
                  <Toggle on={okReplace} label={t('Заменить мир сервера')} onChange={() => setOkReplace(!okReplace)} />
                  <span className="mk-px-ring" aria-hidden="true" />
                </div>
              ) : null}
              {needCode ? (
                <>
                  <input
                    className="input hi-code"
                    value={code}
                    spellCheck={false}
                    placeholder={t('Код активации сборки')}
                    onChange={(e) => setCode(e.target.value)}
                  />
                  <span className="hi-hint">{t('Код выдаёт автор сборки после покупки')}</span>
                  {target.kind === 'partner' ? (
                    <button type="button" className="btn sm secondary hi-buy" data-track="host_pack_buy" onClick={() => openPackPurchase(target.pack)}>
                      <Icon id="i-crown" /> {t('Купить {name}', { name: target.title })}
                    </button>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
          {wz === 4 ? (
            <>
              {materialCard}
              <ul className="hi-stages">
                {flow.stop ? stageRow('stop', t('Останавливаем сервер'), st('stop')) : null}
                {stageRow('install', t('Ставим «{name}»', { name: target.title }), error ? 'todo' : st('install'))}
                {flow.start ? stageRow('start', t('Запускаем сервер'), st('start')) : null}
              </ul>
              {stage === 'done' ? <b className="hi-done">{doneText}</b> : null}
              {error ? <span className="hi-err">{error}</span> : null}
            </>
          ) : null}
        </div>
        <div className="v8-dlg-btns v8-wiz-btns hpp-nav">
          <span className="v8-wiz-next">{stage === 'done' ? t('Готово') : error || quick ? '' : nextLine}</span>
          {wz === 2 ? (
            <>
              <button className="btn md secondary" data-track="cancel" onClick={onClose}>
                {t('Отмена')}
              </button>
              <button className="btn md primary" data-sound="open" data-track="host_wiz_next" disabled={!server || !server.ok || busy} onClick={() => setWz(3)}>
                {t('Далее')}
              </button>
            </>
          ) : null}
          {wz === 3 ? (
            <>
              <button className={'btn md secondary'} hidden={quick} data-sound="nav" data-track="host_wiz_back" disabled={busy || (!!serverId || single)} onClick={() => setWz(2)}>
                {t('Назад')}
              </button>
              <button className="btn md primary" disabled={!canPlan || busy} data-track="host_install_run" onClick={() => void run()}>
                <Icon id="i-download" /> {t('Поставить')}
              </button>
            </>
          ) : null}
          {wz === 4 && stage === 'done' ? (
            <>
              <button className="btn md secondary" data-track="cancel" onClick={onClose}>
                {t('Закрыть')}
              </button>
              <button
                className="btn md primary"
                data-track="host_play"
                onClick={() => {
                  setScreen('hosting')
                  onClose()
                }}
              >
                <Icon id="i-play" /> {t('Играть')}
              </button>
            </>
          ) : null}
          {wz === 4 && error && !busy ? (
            <button className="btn md primary" data-track="host_install_retry" onClick={() => void run()}>
              <Icon id="i-restart" /> {t('Повторить')}
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  return createPortal(
    <>
      {picker ? null : (
      <Overlay center size={560} title={noList ? t('Куда поставить?') : t('Добавить на сервер')} onClose={() => !busy && onClose()} onSubmit={() => (wz === 2 ? server?.ok && setWz(3) : wz === 3 ? canPlan && void run() : undefined)}>
        {noList ? <span className="sub">{target.title}</span> : null}
        {body}
      </Overlay>
      )}
      {picker ? (
        <HostPlanPicker
          mode="create"
          then={target.title}
          onClose={() => setPicker(false)}
          onOpenServer={(id) => {
            setSel(id)
            setPicker(false)
            load()
          }}
          onDone={() => setTimeout(load, 1500)}
        />
      ) : null}
    </>,
    document.body,
  )
}
