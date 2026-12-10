import { useEffect, useState } from 'react'
import { ModalX } from './ModalX'
import { Icon } from './Icon'
import { deviceFingerprint } from '../lib/deviceFingerprint'
import { api } from '../lib/api'
import { track } from '../lib/telemetry'
import { getMillidaAccount } from '../state/accounts'
import { showToast } from '../state/ui'
import { uiConfirm } from '../state/confirm'
import { backdropClose } from '../lib/dismiss'
import { mirrorAsset } from '../lib/api'
import { apiErrorText } from '../lib/apiError'
import { showReward } from './reward/RewardReveal'
import { formatFixed, intlTag, t, useT } from '../i18n'
import { withCatalogLang } from './catalog/catalogLang'
import { hostingPackCards, packInstallRequest, type PackCard } from './hostingPackCards'
import { loadHostingPacks } from './playhub/data'
import { affords, balanceText, hostingPlanPrice, hostingQuote, moneyText, openTopup, refreshMoney, showMoneyError, useMoney } from '../lib/useMoney'
import { moneyShortfall, type MoneyShortfall } from '../lib/money'
import { hostingNewIntent, hostingPlanIntent, topupForShortfall, walletSplit } from '../lib/hostingPay'
import { beginHostPay, cancelHostPay, clearHostPay, openHostPay, useHostPayFor, type AfterCreate } from '../lib/hostingPayWatch'
import { loadPlanViews, type PlanView } from '../lib/hostingPlans'
import { marketFit, type PlanMode } from '../lib/hostingPlanNorms'
import { PlanFit } from './hosting/PlanFit'
import { TermPick, termPay } from './hosting/TermPick'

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

const PLAY_KINDS: [string, string][] = [
  ['vanilla', 'i-blocks'],
  ['modpack', 'i-box'],
  ['map', 'i-grid'],
  ['minigames', 'i-users'],
]

const playKindLabel = (kind: string): string =>
  kind === 'vanilla' ? t('Обычный') : kind === 'modpack' ? t('Сборка модов') : kind === 'map' ? t('Карта') : t('Мини-игры')

const gb = (mb?: number) => formatFixed((mb || 0) / 1024, (mb || 0) % 1024 === 0 ? 0 : 1)

/** Свой сервер создан — большой миг награды. */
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

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
}

function hostAddressPreview(nick: string): string {
  const slug = nick
    .toLowerCase()
    .split('')
    .map((ch) => (ch in TRANSLIT ? TRANSLIT[ch] : ch))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
  return slug.length >= 3 ? slug + '.millida.host' : ''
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

export function HostPlanPicker({
  mode,
  serverId,
  currentCode,
  focus,
  freeServer,
  onClose,
  onDone,
  onOpenServer,
  then,
}: {
  mode: 'create' | 'upgrade'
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
  const [vis, setVis] = useState(false)
  const [name, setName] = useState('')
  const [playKind, setPlayKind] = useState('vanilla')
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
  const millidaAcc = getMillidaAccount()
  const ownNick = (millidaAcc && millidaAcc.nick) || ''
  const autoAddress = ownNick && !name.trim() ? hostAddressPreview(ownNick) : ''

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
    if (!views?.length || !lockedFit) return
    setPickedCode(marketFit(views, players, lockedFit, crossplay)?.code || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedFit])
  const chosenView = views?.find((v) => v.code === pickedCode) || null

  useEffect(() => {
    const t = setTimeout(() => setVis(true), 10)
    api('/hosting/plans?brand=millida')
      .then((r) => setPlans(paidFirst((Array.isArray(r) ? r : []).filter((p: HostPlan) => p.code))))
      .catch(() => setPlans([]))
    return () => clearTimeout(t)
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
        const mapVer = mapPick ? await mapGameVersion(mapPick.id) : null
        const after: AfterCreate = {
          ...(name.trim() ? { name: name.trim() } : {}),
          ...(mapPick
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

  const pick = async (p: HostPlan, term: 1 | 12 = 1) => {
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
        title: t('Тариф «{name}»', { name: p.name }),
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
        if (isFree && srv && srv.id) {
          await api('/hosting/servers/' + srv.id + '/settings', {
            method: 'PATCH',
            body: JSON.stringify({ onlineMode: false }),
          }).catch(() => {})
        }
        if (mapPick && srv && srv.id) {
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
            serverBorn(t('С картой «{name}»', { name: mapPick.name }))
          } catch (e) {
            console.error('[hosting] map install', '' + e)
            serverBorn(t('Появится в списке через минуту'))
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
            serverBorn(t('Со сборкой «{name}»', { name: packPick.title }))
          } catch (e) {
            console.error('[hosting] pack install', '' + e)
            serverBorn(t('Появится в списке через минуту'))
            showToast(
              t('Сервер создан, но сборка «{name}» не поставилась: {error}. Поставь её в панели сервера', {
                name: packPick.title,
                error: apiErrorText(e, t('каталог не ответил')),
              }),
              'error',
            )
          }
        } else {
          serverBorn(t('Появится в списке через минуту'))
        }
      } else {
        await api('/hosting/servers/' + serverId + '/plan', {
          method: 'POST',
          body: JSON.stringify({ code: p.code, period: 'month' }),
        })
        showReward({ level: 'mid', items: [{ name: p.name, icon: 'server' }], title: t('Тариф изменён'), sub: '«' + p.name + '»' })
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
  if (waiting)
    return (
      <div className={'modal-bg open' + (vis ? ' vis' : '')} {...backdropClose(onClose)}>
        <div className="modal mw-lg hpp-wait" aria-busy="true">
          <Icon id={waiting.phase === 'pay' ? 'i-wallet' : 'i-server'} className="icon hpp-wait-ico" />
          <h2>{waiting.phase === 'pay' ? t('Ждём оплату') : mode === 'create' ? t('Сервер создаётся') : t('Оформляем…')}</h2>
          <span className="rmw-seek">
            <i />
            {waiting.phase === 'pay' && waiting.pay ? moneyText(waiting.pay.amountMinor, waiting.pay.currency) : null}
          </span>
          {waiting.phase === 'pay' ? (
            <div className="hpp-wait-acts">
              <button className="btn md primary" data-track="hosting_pay_open" onClick={() => void openHostPay()}>
                {t('Открыть оплату')}
              </button>
              <button className="btn md secondary" data-track="hosting_pay_cancel" onClick={cancelHostPay}>
                {t('Отменить')}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    )

  return (
    <div
      className={'modal-bg open' + (vis ? ' vis' : '')}
      {...backdropClose(onClose)}
    >
      <div className={'modal mw-lg' + (mode === 'create' ? ' hpp-create' : '')}>
        <ModalX onClick={onClose} esc />
        <h2>{mode === 'create' ? t('Новый сервер') : t('Сменить тариф')}</h2>
        {mode === 'create' && then ? <span className="sub hpp-then">{t('Потом поставим «{name}»', { name: then })}</span> : null}

        {mode === 'create' ? (
          <>
            <div className="field" style={{ marginBottom: '12px' }}>
              <label>{t('Название')}</label>
              <div className="input">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={ownNick || t('Мой сервер')}
                  maxLength={40}
                />
              </div>
              {autoAddress ? (
                <div className="faint-note hs-addr" style={{ marginTop: '6px', fontSize: '12px' }}>
                  <Icon id="i-link" /> {autoAddress}
                </div>
              ) : null}
            </div>
            <div className="field" style={{ marginBottom: '16px' }}>
              <label>{t('Во что играем')}</label>
              <div className="segs">
                {PLAY_KINDS.map(([k, ic]) => (
                  <button
                    key={k}
                    className={'seg' + (playKind === k ? ' on' : '')}
                    onClick={() => {
                      setPlayKind(k)
                      if (k !== 'map') setMapPick(null)
                    }}
                  >
                    <Icon id={ic} />
                    {playKindLabel(k)}
                  </button>
                ))}
              </div>
            </div>

            {playKind === 'map' ? (
              <div className="field" style={{ marginBottom: '16px' }}>
                <label>{mapPick ? t('Карта: {name}', { name: mapPick.name }) : t('Выбери карту')}</label>
                <div className="input" style={{ marginBottom: '10px' }}>
                  <input
                    value={mapQuery}
                    onChange={(e) => setMapQuery(e.target.value)}
                    placeholder={t('Поиск: Diversity, Parkour, Escape…')}
                    maxLength={60}
                  />
                </div>
                {mapErr ? (
                  <p className="faint-note" style={{ color: 'var(--danger)' }} data-err={mapErr}>
                    {t('Каталог карт не ответил')}
                  </p>
                ) : maps === null ? (
                  <div style={{ display: 'grid', gap: '8px' }} aria-busy="true">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="skel" style={{ display: 'block', height: '48px' }}></span>
                    ))}
                  </div>
                ) : maps.length === 0 ? (
                  <p className="faint-note">{t('Ничего не нашлось')}</p>
                ) : (
                  <div style={{ display: 'grid', gap: '8px', maxHeight: '230px', overflowY: 'auto' }}>
                    {maps.map((m) => (
                      <button
                        key={m.id}
                        className={'plan-card' + (mapPick?.id === m.id ? ' cur' : '')}
                        style={{ display: 'flex', gap: '10px', alignItems: 'center', textAlign: 'left', cursor: 'pointer' }}
                        onClick={() => setMapPick(mapPick?.id === m.id ? null : m)}
                      >
                        {m.iconUrl ? (
                          <img src={mirrorAsset(m.iconUrl)} alt="" width={36} height={36} style={{ borderRadius: '8px', flexShrink: 0 }} />
                        ) : null}
                        <span style={{ minWidth: 0 }}>
                          <span className="plan-name" style={{ display: 'block' }}>{m.name}</span>
                          <span className="plan-tag" style={{ display: 'block' }}>
                            {m.downloads ? t('{n} загрузок', { n: m.downloads.toLocaleString(intlTag()) }) : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {playKind === 'modpack' ? (
              <div className="field" style={{ marginBottom: '16px' }}>
                <label>{packPick ? t('Сборка: {name}', { name: packPick.title }) : t('Выбери сборку')}</label>
                <div className="input" style={{ marginBottom: '10px' }}>
                  <input
                    value={packQuery}
                    onChange={(e) => setPackQuery(e.target.value)}
                    placeholder={t('Поиск: Arcania, Create, Cobblemon…')}
                    maxLength={60}
                  />
                </div>
                {packErr ? (
                  <p className="faint-note" style={{ color: 'var(--danger)' }}>
                    {t('Каталог сборок не ответил')}
                  </p>
                ) : packs === null ? (
                  <div style={{ display: 'grid', gap: '8px' }} aria-busy="true">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="skel" style={{ display: 'block', height: '48px' }}></span>
                    ))}
                  </div>
                ) : packs.length === 0 ? (
                  <p className="faint-note">{t('Ничего не нашлось')}</p>
                ) : (
                  <div style={{ display: 'grid', gap: '8px', maxHeight: '230px', overflowY: 'auto' }}>
                    {packs.map((c) => (
                      <button
                        key={c.slug}
                        className={'plan-card' + (packPick?.slug === c.slug ? ' cur' : '')}
                        style={{ display: 'flex', gap: '10px', alignItems: 'center', textAlign: 'left', cursor: 'pointer' }}
                        onClick={() => setPackPick(packPick?.slug === c.slug ? null : c)}
                      >
                        {c.icon || c.cover ? (
                          <img src={mirrorAsset((c.icon || c.cover) as string)} alt="" width={36} height={36} style={{ borderRadius: '8px', flexShrink: 0, objectFit: 'cover' }} />
                        ) : null}
                        <span style={{ minWidth: 0 }}>
                          <span className="plan-name" style={{ display: 'block' }}>{packTitle(c.title)}</span>
                          <span className="plan-tag" style={{ display: 'block' }}>
                            {c.downloads ? t('{n} загрузок', { n: c.downloads.toLocaleString(intlTag()) }) : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {playKind === 'modpack' && packPick ? (
              <p className="faint-note" style={{ marginBottom: '12px' }}>
                {t('Со сборкой «{name}»', { name: packTitle(packPick.title) })}
              </p>
            ) : null}

            {freeServer ? (
              <div className="field" style={{ marginBottom: '16px' }}>
                <p className="faint-note">{t('Бесплатный сервер уже есть — один на аккаунт')}</p>
                {onOpenServer ? (
                  <button
                    className="btn sm secondary"
                    style={{ marginTop: '8px' }}
                    onClick={() => {
                      onOpenServer(freeServer.id)
                      onClose()
                    }}
                  >
                    {t('Открыть «{name}»', { name: freeServer.name || t('мой сервер') })}
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}

        <div className="plan-wallet">
          <span>
            <Icon id="i-wallet" />
            {t('Баланс Millida:')} <b>{balanceText() ?? '—'}</b>
          </span>
          <button className="btn sm ghost" onClick={() => openTopup()}>
            {t('Пополнить')}
          </button>
        </div>

        {mode === 'create' ? (
          <div className="hpp-fit">
            <PlanFit
              plans={views}
              pickedCode={pickedCode}
              onPick={setPickedCode}
              players={players}
              onPlayers={setPlayers}
              mode={fitMode}
              onMode={setFitMode}
              lockedMode={lockedFit}
              crossplay={crossplay}
              onCrossplay={setCrossplay}
            />
            {chosenView ? (
              <>
                <TermPick plan={chosenView} months={chosenView.year ? months : 1} onChange={setMonths} />
                <button
                  className="btn md primary hpp-pay"
                  data-track="hosting_create_pay"
                  disabled={!!busy || (playKind === 'map' && !mapPick)}
                  onClick={() => {
                    const base = plans.find((x) => x.code === chosenView.code)
                    if (base) void pick(base, chosenView.year ? months : 1)
                  }}
                >
                  <Icon id="i-wallet" />
                  {busy
                    ? t('Оформляем…')
                    : playKind === 'map' && !mapPick
                      ? t('Сначала выбери карту')
                      : t('Оплатить {price}', { price: termDueText(chosenView, chosenView.year ? months : 1) })}
                </button>
              </>
            ) : null}
          </div>
        ) : null}

        <div className="plan-list" hidden={mode === 'create'}>
          {plans.length === 0 ? (
            /* Канон 3.9: скелетон формы тарифных карточек вместо текста «Загружаем…» */
            <>
              {[0, 1, 2, 3].map((i) => (
                <div className="plan-card" key={i} aria-busy="true">
                  <div className="skel skel-line" style={{ width: '64%' }} />
                  <div className="skel skel-line" style={{ width: '44%', height: '22px', marginTop: '12px' }} />
                  <div className="skel skel-line" style={{ width: '100%', marginTop: '14px' }} />
                  <div className="skel skel-line" style={{ width: '80%', marginTop: '8px' }} />
                </div>
              ))}
            </>
          ) : (
            shown.map((p, _i, all) => {
              // Одна зелёная кнопка на окно: первый доступный тариф (бесплатный,
              // если он ещё свободен). Девять зелёных подряд читались стеной.
              const free0 = (x: HostPlan) => !x.priceKopecks
              const free = !p.priceKopecks
              const taken = (x: HostPlan) =>
                (currentCode && x.code === currentCode) || (mode === 'create' && free0(x) && !!freeServer)
              const open = all.filter((x) => !taken(x))
              // Пришли с платной дороги — зелёная кнопка на том, что берут чаще
              // всего (featured в /hosting/plans), иначе на самом дешёвом платном.
              const mainCode =
                focus === 'paid'
                  ? (open.find((x) => !free0(x) && x.featured) || open.find((x) => !free0(x)) || open[0])?.code
                  : focus === 'free'
                    ? (open.find(free0) || open[0])?.code
                    : open[0]?.code
              const isCur = currentCode && p.code === currentCode
              const freeBlocked = mode === 'create' && free && !!freeServer
              const needMap = mode === 'create' && playKind === 'map' && !mapPick
              return (
                <div className={'plan-card' + (isCur ? ' cur' : '')} key={p.code}>
                  <div className="plan-head">
                    <span className="plan-name">{p.name}</span>
                    {free && /бесплат/i.test(p.name) ? null : (
                      <span className="plan-price">{free ? t('Бесплатно') : t('{price}/мес', { price: hostingPlanPrice(p.code) ?? '' })}</span>
                    )}
                  </div>
                  {p.featured ? <div className="plan-pick">{t('Берут чаще всего')}</div> : p.tagline ? <div className="plan-tag">{p.tagline}</div> : null}
                  <div className="plan-specs">
                    {p.ramMb ? <span><Icon id="i-monitor" /> {t('{n} ГБ', { n: gb(p.ramMb) })}</span> : null}
                    {p.maxPlayers || p.playersComfort ? (
                      <span>
                        <Icon id="i-users" /> {p.maxPlayers ? t('{n} игроков', { n: p.maxPlayers }) : t('до {n} игроков', { n: p.playersComfort ?? 0 })}
                      </span>
                    ) : null}
                    {p.diskMb ? <span><Icon id="i-box" /> {t('{n} ГБ диск', { n: gb(p.diskMb) })}</span> : null}
                  </div>
                  <button
                    className={'btn sm ' + (isCur ? 'ghost' : p.code === mainCode ? 'primary' : 'secondary')}
                    style={{ width: '100%', marginTop: '10px' }}
                    disabled={!!isCur || busy === p.code || freeBlocked || needMap}
                    onClick={() => void pick(p)}
                  >
                    {isCur ? null : free ? <Icon id="i-play" /> : <Icon id="i-wallet" />}
                    {isCur
                      ? t('Текущий тариф')
                      : busy === p.code
                        ? t('Оформляем…')
                        : freeBlocked
                          ? t('Бесплатный уже есть')
                          : needMap
                            ? t('Сначала выбери карту')
                            : free
                              ? t('Запустить бесплатно')
                              : t('Оплатить {price}', { price: hostingPlanPrice(p.code) ?? '' })}
                  </button>
                </div>
              )
            })
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px' }}>
          {freePlan ? (
            <button type="button" className="btn ghost" style={{ height: 24, padding: '0 6px', fontSize: 12 }} data-track="host_try_free" disabled={!!busy} onClick={() => void pick(freePlan)}>
              {t('Попробовать бесплатно')}
            </button>
          ) : (
            <span />
          )}
        </div>
      </div>
    </div>
  )
}
