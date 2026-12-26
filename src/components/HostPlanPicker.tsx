import { useEffect, useRef, useState } from 'react'
import { PayWait } from './hosting/PayWait'
import { BalancePill } from './hosting/HostKit'
import { EmptyState } from './v8/EmptyState'
import { StagePage } from '../stage/StagePage'
import { versionScene } from '../lib/sceneArt'
import { copyText } from '../lib/clipboard'
import { joinPageUrl } from '../lib/invite'
import { Icon } from './Icon'
import { deviceFingerprint } from '../lib/deviceFingerprint'
import { api } from '../lib/api'
import { track } from '../lib/telemetry'
import { planTitle } from '../lib/planTitle'
import { showToast } from '../state/ui'
import { uiConfirm } from '../state/confirm'
import { mirrorAsset } from '../lib/api'
import { apiErrorText } from '../lib/apiError'
import { showReward } from './reward/RewardReveal'
import { formatFixed, intlTag, t, useT } from '../i18n'
import { withCatalogLang } from './catalog/catalogLang'
import { hostingPackCards, packInstallRequest, type PackCard } from './hostingPackCards'
import { loadHostingPacks } from './playhub/data'
import { affords, hostingPlanPrice, hostingQuote, moneyText, refreshMoney, showMoneyError, useMoney } from '../lib/useMoney'
import { moneyShortfall, type MoneyShortfall } from '../lib/money'
import { hostingNewIntent, hostingPlanIntent, topupForShortfall, walletSplit } from '../lib/hostingPay'
import { beginHostPay, cancelHostPay, clearHostPay, useHostPayFor, type AfterCreate } from '../lib/hostingPayWatch'
import { loadPlanViews, type PlanView } from '../lib/hostingPlans'
import { marketFit, type PlanMode } from '../lib/hostingPlanNorms'
import { PlanFit } from './hosting/PlanFit'
import { TermPick, termPay } from './hosting/TermPick'
import '../styles/pixel/host-wizard.css'
import '../screens/servers-stage.css'
import './hosting/create-pages.css'

/** Импортёр дописывает к названию сборки «— скачать сборку…»: в выборе это шум. */
const packTitle = (title: string): string => title.replace(/\s+[—–-]\s+(скачать|download).*$/i, '')

export interface HostPlan {
  code: string
  name: string
  tagline?: string
  ramMb?: number
  maxPlayers?: number
  // У платных тарифов maxPlayers = 0 (слоты не режутся), комфортный онлайн
  // отдаётся отдельным числом.
  playersComfort?: number
  diskMb?: number
  cpuCores?: number
  priceKopecks?: number
  priceYearKopecks?: number
  featured?: boolean
}

const PLAY_KINDS = ['vanilla', 'modpack', 'map', 'minigames']
/** Арт обновления, похожий на вид игры: он и на плитке, и во всё окно. */
const KIND_ART: Record<string, string> = { vanilla: '1.21.5', modpack: '1.21.9', map: '1.20.1', minigames: '1.12.2' }

const kindLabel = (kind: string): string =>
  kind === 'vanilla' ? t('Выживание') : kind === 'modpack' ? t('Сборка модов') : kind === 'map' ? t('Карта') : t('Мини-игры')

const gb = (mb?: number) => formatFixed((mb || 0) / 1024, (mb || 0) % 1024 === 0 ? 0 : 1)

/** Свой сервер создан — большой миг награды. */
const noteBorn = (_sub: string): void => {}
const serverBorn = (sub: string) =>
  showReward({ items: [{ name: t('Сервер'), icon: 'server' }], tone: 'var(--m-accent)', kicker: t('Свой сервер'), title: t('Сервер создаётся'), sub })

export interface CurseMap {
  id: number
  slug: string
  name: string
  summary?: string
  iconUrl?: string | null
  downloads?: number
}



async function mapGameVersion(modId: number): Promise<string | null> {
  try {
    const p = await api('/hosting/catalog/curseforge/' + modId)
    const files: Array<{ gameVersions?: string[] }> = p?.files || []
    for (const f of files) {
      const v = (f.gameVersions || []).find((x) => /^\d+(\.\d+)+$/.test(x) || /^2\d\.\d/.test(x))
      if (v) return v
    }
  } catch {}
  return null
}

/// Paid plans first, the free one last (owner 09.12.2026): the list sells before it gives away.
export const paidFirst = (list: HostPlan[]): HostPlan[] => [...list.filter((p) => !!p.priceKopecks), ...list.filter((p) => !p.priceKopecks)]

/** «Создать свой сервер» с карточки материала: тариф выбирают здесь, сервер встаёт сразу с этим материалом. */
export interface HostPreset {
  title: string
  playKind: 'map' | 'modpack' | 'vanilla'
  install: { path: string; body: Record<string, unknown> }
  /** Номер карты CurseForge: по нему подбирается версия игры сервера. */
  mapId?: number
}

export function HostPlanPicker({
  mode,
  preset,
  serverId,
  currentCode,
  focus,
  freeServer,
  onClose,
  onDone,
  onOpenServer,
  then,
  start,
}: {
  mode: 'create' | 'upgrade'
  preset?: HostPreset
  /** Мастер «Создать свой сервер» заранее задаёт название и вид игры; оплата и выбор тарифа не меняются. */
  start?: { name?: string; playKind?: string }
  /** Что поставим на новый сервер после создания («На сервер» из каталога). */
  then?: string
  serverId?: string
  currentCode?: string | null
  // С какой дороги пришли с первого экрана: зелёная кнопка встаёт на тот тариф.
  focus?: 'free' | 'paid'
  freeServer?: { id: string; name?: string } | null
  onClose: () => void
  onDone: () => void
  onOpenServer?: (id: string) => void
}) {
  const t = useT()
  const money = useMoney()
  /** На кнопке — то, что заплатят сейчас: при нехватке баланса доплата, а не вся цена. */
  const termDueText = (v: PlanView, m: 1 | 12): string => {
    const split = walletSplit(termPay(v, m), v.cur, money.view)
    return (split.kind === 'short' ? moneyText(split.due, split.currency) : moneyText(termPay(v, m), v.cur)) ?? ''
  }
  const [plans, setPlans] = useState<HostPlan[]>([])
  const name = start?.name ?? ''
  const [playKind, setPlayKind] = useState<string>(preset ? preset.playKind : (start?.playKind ?? 'vanilla'))
  const [busy, setBusy] = useState('')
  const [mapQuery, setMapQuery] = useState('')
  const [maps, setMaps] = useState<CurseMap[] | null>(null)
  const [mapPick, setMapPick] = useState<CurseMap | null>(null)
  const [mapErr, setMapErr] = useState('')
  const [packQuery, setPackQuery] = useState('')
  const [packs, setPacks] = useState<PackCard[] | null>(null)
  const [packPick, setPackPick] = useState<PackCard | null>(null)
  const [packErr, setPackErr] = useState(false)
  // Подбор тарифа и срок как на сайте (owner 10.12.2026): только для «Новый сервер».
  const [views, setViews] = useState<PlanView[] | null>(null)
  const [players, setPlayers] = useState(4)
  const [fitMode, setFitMode] = useState<PlanMode>('vanilla')
  const [crossplay, setCrossplay] = useState(false)
  const [pickedCode, setPickedCode] = useState('')
  const [months, setMonths] = useState<1 | 12>(12)
  // Страницы: 1 во что играем (и какая сборка или карта), 2 сколько вас, тариф и оплата, 3 готово. С карточки материала вид уже выбран.
  const [step, setStep] = useState<1 | 2 | 3>(preset ? 2 : 1)
  const [born, setBorn] = useState<{ id?: string; name?: string; address?: string; slug?: string; inviteUrl?: string } | null>(null)
  const bornRef = useRef<{ id?: string; name?: string; address?: string; slug?: string; inviteUrl?: string } | null>(null)
  /** Вид игры выбран, теперь — какая сборка или карта. */
  const [picking, setPicking] = useState(false)
  /** Над какой плиткой стоит рамка: её арт на сцене. */
  const [look, setLook] = useState('vanilla')

  useEffect(() => {
    if (mode !== 'create') return
    let live = true
    loadPlanViews()
      .then((l) => live && setViews(l))
      .catch(() => live && setViews([]))
    return () => {
      live = false
    }
  }, [mode])
  const lockedFit: PlanMode | undefined = playKind === 'modpack' ? 'mods' : undefined
  // Пока тариф не выбран руками, выбран подходящий по ответам — как на сайте.
  useEffect(() => {
    if (!views?.length) return
    setPickedCode((was) => was || marketFit(views, players, lockedFit ?? fitMode, crossplay)?.code || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views])
  useEffect(() => {
    if (!views?.length) return
    setPickedCode(marketFit(views, players, lockedFit ?? fitMode, crossplay)?.code || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedFit])
  const chosenView = views?.find((v) => v.code === pickedCode) || null

  useEffect(() => {
    api('/hosting/plans?brand=millida')
      .then((r) => setPlans(paidFirst((Array.isArray(r) ? r : []).filter((p: HostPlan) => p.code))))
      .catch(() => setPlans([]))
  }, [])

  useEffect(() => {
    if (mode !== 'create' || playKind !== 'map') return
    let dead = false
    const timer = setTimeout(() => {
      setMaps(null)
      setMapErr('')
      const qs = mapQuery.trim() ? '&query=' + encodeURIComponent(mapQuery.trim()) : ''
      api('/hosting/catalog/curseforge?type=map' + qs)
        .then((r) => {
          if (dead) return
          setMaps(Array.isArray(r?.hits) ? r.hits : [])
          if (r?.error) setMapErr(String(r.error))
          else if (r && r.enabled === false) setMapErr(t('Каталог карт сейчас недоступен'))
        })
        .catch(() => {
          if (!dead) {
            setMaps([])
            setMapErr(t('Каталог карт сейчас недоступен'))
          }
        })
    }, 350)
    return () => {
      dead = true
      clearTimeout(timer)
    }
  }, [mode, playKind, mapQuery])

  // Сборки для сервера: тот же список и порядок, что в мастере на сайте (каталог, hostable, релевантность хостинга).
  useEffect(() => {
    if (mode !== 'create' || playKind !== 'modpack') return
    let dead = false
    const timer = setTimeout(() => {
      setPacks(null)
      setPackErr(false)
      const q = packQuery.trim() ? '&q=' + encodeURIComponent(packQuery.trim()) : ''
      Promise.all([
        api(withCatalogLang('/catalog/listing?section=modpacks&sort=hosting&perPage=12&hostable=1' + q)),
        loadHostingPacks(),
      ])
        .then(([r, known]) => {
          if (dead) return
          const items: PackCard[] = Array.isArray(r?.items) ? r.items : []
          setPacks(hostingPackCards(items, new Set(known.map((k) => k.key))))
        })
        .catch(() => {
          if (!dead) {
            setPacks([])
            setPackErr(true)
          }
        })
    }, 350)
    return () => {
      dead = true
      clearTimeout(timer)
    }
  }, [mode, playKind, packQuery])

  // The lineup is the paid plans; the free one is a small link under it (owner 09.12.2026). The «free» road
  // from a banner (focus="free") still shows its card.
  const hideFree = mode === 'create' && focus !== 'free' && !freeServer && plans.some((x) => !!x.priceKopecks)
  const shown = hideFree ? plans.filter((x) => !!x.priceKopecks) : plans
  // «Новый сервер»: тарифы — лента подбора (только платные), бесплатный — маленькая ссылка под ней, если он ещё свободен.
  const freePlan = (mode === 'create' ? !freeServer : hideFree) ? plans.find((x) => !x.priceKopecks) : undefined

  // Оплата нехватки: окно ждёт деньги и покупку; итог — тот же, что после оплаты с баланса.
  const hostPay = useHostPayFor(mode === 'create' ? 'hosting-new' : 'hosting-plan')
  // «Сменить тариф» показывает ожидание только своего сервера.
  const ours = hostPay.mine && (mode === 'create' || hostPay.pay?.serverId === serverId)
  useEffect(() => {
    if (!ours) return
    const { phase, server, setupError, pay } = hostPay
    if (phase === 'failed') {
      clearHostPay()
      showToast(t('Оплата не прошла'), 'error')
      return
    }
    if (phase !== 'ready' && phase !== 'late') return
    clearHostPay()
    if (pay?.kind === 'hosting-plan') {
      if (phase === 'ready') showReward({ level: 'mid', items: [{ name: plans.find((x) => x.code === pay.planCode)?.name || server?.name || t('Сервер'), icon: 'server' }], title: t('Тариф изменён') })
      else showToast(t('Оформляем…'), 'ok')
    } else {
      serverBorn(t('Появится в списке через минуту'))
      if (setupError) showToast(apiErrorText(setupError, t('Не получилось — попробуй ещё раз')), 'error')
    }
    onDone()
    onClose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ours, hostPay.phase])

  /**
   * Не хватило денег: сразу оплата недостающего пополнением с намерением (тот же путь, что у сайта) — служба после
   * оплаты сама создаст сервер или сменит тариф, выбор заново не проходят. Пополнение не завелось — прежний тост.
   */
  const payShortfall = async (p: HostPlan, term: 1 | 12, s: MoneyShortfall) => {
    const view = await refreshMoney().catch(() => null)
    const amount = topupForShortfall(s, view)
    try {
      if (!amount) throw new Error('no-amount')
      if (mode === 'create') {
        const mapVer = preset ? (preset.mapId ? await mapGameVersion(preset.mapId) : null) : mapPick ? await mapGameVersion(mapPick.id) : null
        const after: AfterCreate = {
          ...(name.trim() ? { name: name.trim() } : {}),
          ...(preset
            ? { ...(mapVer ? { version: mapVer } : {}), install: preset.install }
            : mapPick
            ? { ...(mapVer ? { version: mapVer } : {}), install: { path: '/installs', body: { projectId: String(mapPick.id), source: 'curseforge' } } }
            : playKind === 'modpack' && packPick
              ? { install: packInstallRequest(packPick) }
              : {}),
        }
        await beginHostPay({ intent: hostingNewIntent({ planCode: p.code, months: term, playKind, crossplay }), pay: amount, from: 'hosting-new', after })
      } else if (serverId) {
        await beginHostPay({ intent: hostingPlanIntent(serverId, p.code, 1), pay: amount, from: 'hosting-plan' })
      } else throw new Error('no-server')
    } catch {
      showMoneyError(s)
    }
  }

  // Двойной Enter/клик не должен завести два создания и две оплаты: пока идёт первый вызов (с подтверждением и проверкой
  // баланса), кнопка выключена и второй вызов отбрасывается. Логика цены и оплаты внутри pickOnce не менялась.
  const inFlight = useRef(false)
  const [arming, setArming] = useState(false)
  const pick = async (p: HostPlan, term: 1 | 12 = 1) => {
    if (busy || inFlight.current) return
    inFlight.current = true
    setArming(true)
    try {
      await pickOnce(p, term)
    } finally {
      inFlight.current = false
      setArming(false)
    }
  }
  const pickOnce = async (p: HostPlan, term: 1 | 12 = 1) => {
    if (busy) return
    const isFree = !p.priceKopecks
    // Год списывается суммой за год: её показывает подтверждение, нехватку ловит ответ службы (showMoneyError).
    const view = term === 12 ? views?.find((v) => v.code === p.code) : undefined
    const sum = view ? moneyText(termPay(view, 12), view.cur) : null
    // Баланса заведомо не хватает на новый сервер — подтверждать списание нечего: следующий экран и есть оплата.
    let short = false
    if (!isFree && mode === 'create') {
      const mv = await refreshMoney().catch(() => null)
      const pv = views?.find((v) => v.code === p.code)
      short = pv ? walletSplit(termPay(pv, term), pv.cur, mv).kind === 'short' : affords(hostingQuote(p.code)) === false
    }
    // Платный тариф списывается с кошелька сразу — раньше без единого шага
    // подтверждения (аудит 22.09.2026, docs/audit-2026-09-22/hosting-settings.md).
    if (
      !isFree &&
      !short &&
      !(await uiConfirm(sum ? t('{price} спишем с кошелька Millida.', { price: sum }) : t('{price} в месяц спишем с кошелька Millida.', { price: hostingPlanPrice(p.code) ?? '' }), {
        title: t('Тариф «{name}»', { name: planTitle(p.name, t) }),
        confirmLabel: t('Оплатить {price}', { price: sum ?? hostingPlanPrice(p.code) ?? '' }),
        danger: false,
      }))
    )
      return
    setBusy(p.code)
    track('store_open', { where: mode === 'create' ? 'hosting_create' : 'hosting_plan', plan: p.code })
    try {
      if (mode === 'create') {
        const body: Record<string, unknown> = { playKind }
        if (!isFree) {
          body.planCode = p.code
          if (term === 12) body.months = 12
          if (crossplay && playKind === 'vanilla') body.crossplay = true
        } else body.fingerprint = await deviceFingerprint()
        if (name.trim()) body.name = name.trim()
        const srv = await api('/hosting/servers', { method: 'POST', body: JSON.stringify(body) })
        bornRef.current = srv
        if (isFree && srv && srv.id) {
          await api('/hosting/servers/' + srv.id + '/settings', {
            method: 'PATCH',
            body: JSON.stringify({ onlineMode: false }),
          }).catch(() => {})
        }
        if (preset && srv && srv.id) {
          // Сервер уже создан и оплачен: не вставший материал не должен выглядеть как «попробуй ещё раз».
          try {
            const ver = preset.mapId ? await mapGameVersion(preset.mapId) : null
            if (ver) await api('/hosting/servers/' + srv.id + '/core', { method: 'PATCH', body: JSON.stringify({ version: ver }) }).catch(() => {})
            await api('/hosting/servers/' + srv.id + preset.install.path, { method: 'POST', body: JSON.stringify(preset.install.body) })
            await api('/hosting/servers/' + srv.id + '/start', { method: 'POST' }).catch(() => {})
            noteBorn(preset.playKind === 'map' ? t('С картой «{name}»', { name: preset.title }) : t('Со сборкой «{name}»', { name: preset.title }))
          } catch (e) {
            console.error('[hosting] preset install', '' + e)
            noteBorn(t('Появится в списке через минуту'))
            showToast(
              preset.playKind === 'map'
                ? t('Сервер создан, но карта «{name}» не поставилась: {error}. Поставь её в панели сервера', {
                    name: preset.title,
                    error: apiErrorText(e, t('каталог карт не ответил')),
                  })
                : t('Сервер создан, но сборка «{name}» не поставилась: {error}. Поставь её в панели сервера', {
                    name: preset.title,
                    error: apiErrorText(e, t('каталог не ответил')),
                  }),
              'error',
            )
          }
        } else if (mapPick && srv && srv.id) {
          // The server exists and is paid for by now: a map that failed to install
          // must not read as «try again», which creates and charges a second server.
          try {
            const ver = await mapGameVersion(mapPick.id)
            if (ver) {
              await api('/hosting/servers/' + srv.id + '/core', {
                method: 'PATCH',
                body: JSON.stringify({ version: ver }),
              }).catch(() => {})
            }
            await api('/hosting/servers/' + srv.id + '/installs', {
              method: 'POST',
              body: JSON.stringify({ projectId: String(mapPick.id), source: 'curseforge' }),
            })
            noteBorn(t('С картой «{name}»', { name: mapPick.name }))
          } catch (e) {
            console.error('[hosting] map install', '' + e)
            noteBorn(t('Появится в списке через минуту'))
            showToast(
              t('Сервер создан, но карта «{name}» не поставилась: {error}. Поставь её в панели сервера', {
                name: mapPick.name,
                error: apiErrorText(e, t('каталог карт не ответил')),
              }),
              'error',
            )
          }
        } else if (playKind === 'modpack' && packPick && srv && srv.id) {
          // Сервер уже создан и оплачен: не вставшая сборка не должна выглядеть как «попробуй ещё раз».
          try {
            const req = packInstallRequest(packPick)
            await api('/hosting/servers/' + srv.id + req.path, { method: 'POST', body: JSON.stringify(req.body) })
            noteBorn(t('Со сборкой «{name}»', { name: packPick.title }))
          } catch (e) {
            console.error('[hosting] pack install', '' + e)
            noteBorn(t('Появится в списке через минуту'))
            showToast(
              t('Сервер создан, но сборка «{name}» не поставилась: {error}. Поставь её в панели сервера', {
                name: packPick.title,
                error: apiErrorText(e, t('каталог не ответил')),
              }),
              'error',
            )
          }
        } else {
          noteBorn(t('Появится в списке через минуту'))
        }
      } else {
        await api('/hosting/servers/' + serverId + '/plan', {
          method: 'POST',
          body: JSON.stringify({ code: p.code, period: 'month' }),
        })
        showReward({ level: 'mid', items: [{ name: p.name, icon: 'server' }], title: t('Тариф изменён'), sub: '«' + p.name + '»' })
      }
      if (mode === 'create') {
        // Сервер создан и оплачен: показываем «Готово» с адресом, закрытие окна сообщит списку (onDone).
        setBorn(bornRef.current || {})
        setStep(3)
        return
      }
      onDone()
      onClose()
    } catch (e) {
      // При нехватке служба отказывает без списания и называет точную сумму — по ней и платим.
      const lack = isFree ? null : moneyShortfall(e)
      if (lack) await payShortfall(p, term, lack)
      else if (!showMoneyError(e)) {
        console.error('[hosting] plan pick', '' + e)
        showToast(apiErrorText(e, t('Не получилось — попробуй ещё раз')), 'error')
      }
    } finally {
      setBusy('')
    }
  }

  const waiting = ours && (hostPay.phase === 'pay' || hostPay.phase === 'making') ? hostPay : null

  // Закрыли страницу на «Готово» — список серверов узнаёт о новом сервере.
  const closeAll = () => {
    if (born) onDone()
    onClose()
  }
  const base = plans.find((x) => x.code === chosenView?.code)
  const term = chosenView?.year ? months : 1
  const picked = preset?.title ?? (playKind === 'map' ? mapPick?.name : playKind === 'modpack' && packPick ? packTitle(packPick.title) : undefined)
  const scene = versionScene(KIND_ART[step === 1 && !picking ? look : playKind] ?? '1.14')
  const what = picked ?? kindLabel(playKind)

  if (waiting)
    return (
      <StagePage portal key="pay" scene={scene} title={mode === 'create' ? what : t('Сменить тариф')} onClose={waiting.phase === 'pay' ? cancelHostPay : closeAll} section="host_pay">
        {waiting.phase === 'pay' ? (
          <div className="hcr-wait">
            <PayWait pay={waiting.pay} onCancel={cancelHostPay} track="hosting_pay" />
          </div>
        ) : (
          <div className="hcr-wait" aria-busy="true">
            <span className="pw-spin" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <b className="pw-h">{mode === 'create' ? t('Сервер создаётся') : t('Оформляем…')}</b>
          </div>
        )}
      </StagePage>
    )

  if (mode === 'upgrade')
    return (
      <StagePage portal key="upgrade" scene={versionScene('1.14')} title={t('Сменить тариф')} corner={<BalancePill />} onClose={closeAll} section="host_upgrade">
        <PlanCards plans={shown} currentCode={currentCode} busy={busy} arming={arming} focus={focus} onPick={(p) => void pick(p)} />
      </StagePage>
    )

  /** Выбрали, во что играем: сборке и карте — ещё что именно, остальным сразу тариф. */
  const choose = (k: string) => {
    setPlayKind(k)
    if (k !== 'map') setMapPick(null)
    if (k !== 'modpack') setPackPick(null)
    setPicking(k === 'map' || k === 'modpack')
    if (k !== 'map' && k !== 'modpack') setStep(2)
  }

  if (step === 1 && !picking)
    return (
      <StagePage
        portal
        key="kind"
        scene={scene}
        title={t('Во что играем?')}
        line={then ? <span>{t('Потом поставим «{name}»', { name: then })}</span> : undefined}
        corner={<BalancePill />}
        onClose={closeAll}
        section="host_create"
      >
        <div className="hcr-kinds">
          {PLAY_KINDS.map((k, i) => (
            <button
              key={k}
              type="button"
              className="hcr-kind"
              data-tile
              data-autofocus={i === 0 ? '' : undefined}
              data-sound="open"
              data-track="host_wiz_kind"
              onPointerEnter={() => setLook(k)}
              onFocus={() => setLook(k)}
              onClick={() => choose(k)}
            >
              <img src={versionScene(KIND_ART[k]!).src} alt="" draggable={false} />
              <b>{kindLabel(k)}</b>
            </button>
          ))}
        </div>
        <div className="hcr-foot">
          {freeServer ? (
            onOpenServer ? (
              <button
                type="button"
                className="btn md secondary"
                data-track="host_open_free"
                onClick={() => {
                  onOpenServer(freeServer.id)
                  onClose()
                }}
              >
                <Icon id="i-server" /> {t('Открыть «{name}»', { name: freeServer.name || t('мой сервер') })}
              </button>
            ) : null
          ) : freePlan ? (
            <button type="button" className="btn md secondary" data-track="host_try_free" disabled={!!busy || arming} onClick={() => void pick(freePlan)}>
              <Icon id="i-play" /> {t('Попробовать бесплатно')}
            </button>
          ) : null}
        </div>
      </StagePage>
    )

  if (step === 1) {
    const map = playKind === 'map'
    const list = map
      ? maps?.map((m) => ({ key: String(m.id), name: m.name, icon: m.iconUrl, downloads: m.downloads, take: () => setMapPick(m) }))
      : packs?.map((c) => ({ key: c.slug, name: packTitle(c.title), icon: c.icon || c.cover, downloads: c.downloads, take: () => setPackPick(c) }))
    const failed = map ? !!mapErr : packErr
    return (
      <StagePage
        portal
        key="pick"
        scene={scene}
        title={kindLabel(playKind)}
        corner={<BalancePill />}
        onClose={() => setPicking(false)}
        section="host_create"
        acts={
          map ? null : (
            // Сервер с модами можно взять и пустым, а сборку поставить потом.
            <button
              type="button"
              className="btn lg secondary"
              data-sound="open"
              data-track="host_wiz_next"
              onClick={() => {
                setPackPick(null)
                setStep(2)
              }}
            >
              {t('Далее')}
            </button>
          )
        }
      >
        <label className="input mr-search hcr-q">
          <Icon id="i-search" />
          <input
            value={map ? mapQuery : packQuery}
            onChange={(e) => (map ? setMapQuery(e.target.value) : setPackQuery(e.target.value))}
            placeholder={map ? t('Поиск: Diversity, Parkour, Escape…') : t('Поиск: Arcania, Create, Cobblemon…')}
            maxLength={60}
          />
        </label>
        {failed ? (
          <div data-err={mapErr || undefined}>
            <EmptyState icon="i-alert" title={map ? t('Каталог карт не ответил') : t('Каталог сборок не ответил')} />
          </div>
        ) : list && !list.length ? (
          <EmptyState icon="i-search" title={t('Ничего не нашлось')} />
        ) : (
          <div className="hcr-grid" aria-busy={!list}>
            {list
              ? list.map((x) => (
                  <button
                    key={x.key}
                    type="button"
                    className="hcr-pick"
                    data-tile
                    data-sound="open"
                    data-track={map ? 'host_wiz_map' : 'host_wiz_pack'}
                    onClick={() => {
                      x.take()
                      setStep(2)
                    }}
                  >
                    <span className="hcr-pick-ic">{x.icon ? <img src={mirrorAsset(x.icon)} alt="" loading="lazy" draggable={false} /> : <Icon id={map ? 'i-map' : 'i-box'} />}</span>
                    <span className="hcr-pick-t">
                      <b>{x.name}</b>
                      {x.downloads ? <small>{t('{n} загрузок', { n: x.downloads.toLocaleString(intlTag()) })}</small> : null}
                    </span>
                  </button>
                ))
              : Array.from({ length: 12 }, (_, i) => <span key={i} className="hcr-pick skel" aria-hidden="true" />)}
          </div>
        )}
      </StagePage>
    )
  }

  if (step === 2)
    return (
      <StagePage
        portal
        key="plan"
        scene={scene}
        title={what}
        line={
          <>
            {picked ? <span>{kindLabel(playKind)}</span> : null}
            {chosenView ? <span>{planTitle(chosenView.name, t)}</span> : null}
          </>
        }
        corner={<BalancePill />}
        onClose={preset ? closeAll : () => setStep(1)}
        section="host_create"
        acts={
          <button
            type="button"
            className="btn lg primary sp-play"
            data-track="hosting_create_pay"
            disabled={!!busy || arming || !base}
            onClick={() => {
              if (base) void pick(base, term)
            }}
          >
            <Icon id="i-wallet" flat />
            {busy || !chosenView ? t('Оформляем…') : t('Оплатить {price}', { price: termDueText(chosenView, term) })}
          </button>
        }
      >
        <div className="hcr-plan">
          <PlanFit
            plans={views}
            pickedCode={pickedCode}
            onPick={setPickedCode}
            players={players}
            onPlayers={setPlayers}
            mode={fitMode}
            onMode={setFitMode}
            lockedMode={lockedFit ?? 'vanilla'}
            crossplay={crossplay}
            onCrossplay={setCrossplay}
          />
          {chosenView ? <TermPick plan={chosenView} months={term} onChange={setMonths} /> : <span className="skel hcr-term-skel" aria-busy="true" />}
        </div>
      </StagePage>
    )

  const addr = born?.address || (born?.slug ? born.slug + '.millida.host' : '')
  return (
    <StagePage
      portal
      key="done"
      scene={scene}
      title={born?.name || t('Свой сервер')}
      line={
        <span className="svp-live is-warn">
          <i />
          {t('Сервер запускается')}
        </span>
      }
      onClose={closeAll}
      section="host_done"
      acts={
        <>
          <button
            type="button"
            className="btn lg secondary"
            data-track="host_invite_friends"
            onClick={() => {
              if (!addr) return showToast(t('Сервер ещё запускается — адрес появится позже'), 'error')
              void copyText(born?.inviteUrl || joinPageUrl(addr, born?.name)).then((ok) => showToast(ok ? t('Ссылка скопирована') : t('Не получилось — попробуй ещё раз'), ok ? undefined : 'error'))
            }}
          >
            <Icon id="i-send" flat /> {t('Позвать друзей')}
          </button>
          <button
            type="button"
            className="btn lg primary sp-play"
            data-autofocus
            data-track="host_done_open"
            onClick={() => {
              onDone()
              onClose()
              if (born?.id) onOpenServer?.(born.id)
            }}
          >
            <Icon id="i-play" flat /> {t('Открыть сервер')}
          </button>
        </>
      }
    >
      {addr ? (
        <button
          type="button"
          className="hpp-addr"
          data-track="host_copy_addr"
          onClick={() => void copyText(addr).then((ok) => showToast(ok ? t('Адрес скопирован') : t('Не получилось — попробуй ещё раз'), ok ? undefined : 'error'))}
        >
          <Icon id="i-link" /> {addr} <Icon id="i-copy" />
        </button>
      ) : null}
    </StagePage>
  )
}

/** Тарифы плитками: смена тарифа у готового сервера. Громкая кнопка одна — на первом, куда можно перейти. */
function PlanCards({ plans, currentCode, busy, arming, focus, onPick }: { plans: HostPlan[]; currentCode?: string | null; busy: string; arming: boolean; focus?: 'free' | 'paid'; onPick: (p: HostPlan) => void }) {
  const t = useT()
  if (!plans.length)
    return (
      <div className="plan-list" aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <span className="plan-card skel hcr-card-skel" key={i} />
        ))}
      </div>
    )
  const open = plans.filter((x) => x.code !== currentCode)
  const paid = open.filter((x) => !!x.priceKopecks)
  const main = (focus === 'paid' ? (paid.find((x) => x.featured) ?? paid[0] ?? open[0]) : focus === 'free' ? (open.find((x) => !x.priceKopecks) ?? open[0]) : open[0])?.code
  return (
    <div className="plan-list">
      {plans.map((p) => {
        const free = !p.priceKopecks
        const cur = !!currentCode && p.code === currentCode
        return (
          <div className={'plan-card' + (cur ? ' cur' : '')} key={p.code}>
            <div className="plan-head">
              <span className="plan-name">{planTitle(p.name, t)}</span>
              {free && /бесплат/i.test(p.name) ? null : <span className="plan-price">{free ? t('Бесплатно') : t('{price}/мес', { price: hostingPlanPrice(p.code) ?? '' })}</span>}
            </div>
            {p.featured ? <div className="plan-pick">{t('Берут чаще всего')}</div> : p.tagline ? <div className="plan-tag">{p.tagline}</div> : null}
            <div className="plan-specs">
              {p.ramMb ? (
                <span>
                  <Icon id="i-monitor" /> {t('{n} ГБ', { n: gb(p.ramMb) })}
                </span>
              ) : null}
              {p.maxPlayers || p.playersComfort ? (
                <span>
                  <Icon id="i-users" /> {p.maxPlayers ? t('{n} игроков', { n: p.maxPlayers }) : t('до {n} игроков', { n: p.playersComfort ?? 0 })}
                </span>
              ) : null}
              {p.diskMb ? (
                <span>
                  <Icon id="i-box" /> {t('{n} ГБ диск', { n: gb(p.diskMb) })}
                </span>
              ) : null}
            </div>
            <button className={'btn md ' + (cur ? 'ghost' : p.code === main ? 'primary' : 'secondary')} disabled={cur || busy === p.code || arming} onClick={() => onPick(p)}>
              {cur ? null : <Icon id={free ? 'i-play' : 'i-wallet'} />}
              {cur ? t('Текущий тариф') : busy === p.code ? t('Оформляем…') : free ? t('Запустить бесплатно') : t('Оплатить {price}', { price: hostingPlanPrice(p.code) ?? '' })}
            </button>
          </div>
        )
      })}
    </div>
  )
}
