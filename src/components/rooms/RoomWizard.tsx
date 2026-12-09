import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../Icon'
import { api } from '../../lib/api'
import { hostingPlanPrice, moneyText } from '../../lib/useMoney'
import { getLocale } from '../../i18n'
import type { MoneyCurrency } from '../../lib/money'
import { Flag } from './RoomsBrowser'
import { loadListing, isJavaCard, categoryLabel } from '../catalog/site'
import { RoomSelect } from './RoomSelect'
import { fmtN } from '../../lib/format'
import { Head } from '../Head'
import { loadCatalogPacks, blockArt } from '../playhub/data'
import { roomModeIcon } from '../playhub/roomModeIcon'
import { useT } from '../../i18n'

/** Сервер игрока из `GET /v2/rooms/mine` (то, что нужно мастеру). */
export interface WizardServer {
  id: string
  name: string
  canCreateRoom: boolean
  isRoom: boolean
}

type Kind = 'survival' | 'maps' | 'mini' | 'pack'

/** Конкретный выбор «во что играем»: мир, карта, мини-игра или сборка. */
interface Choice {
  kind: Kind
  id: string
  title: string
  /** Версии, которые поддерживает выбранное; null — любые. */
  versions: string[] | null
  art?: string | null
  block?: number
  /** Вторая и третья строки списка миров: «автор · версия» и категория со скачиваниями. */
  by?: string
  cat?: string
  downloads?: number
  /** `<источник>:<id>` для `/hosting/new?install=` (modrinth, curseforge, ftb); пусто, если у карточки нет внешнего источника. */
  install?: string
  /** `<раздел>/<slug>` каталога Millida для `/hosting/new?na-server=`. */
  intent?: string
}

export interface WizardPick {
  slots: number
  kind: Kind
  /** Что именно: slug карты или сборки, код мини-игры; 'random' — случайная карта. */
  item: string
  version: string
  name: string
  lang: string
}

interface HostPlan {
  code: string
  name: string
  ramMb: number
  priceKopecks: number
  playersComfort?: number
  maxPlayers?: number
  featured?: boolean
  ddos?: boolean
  backupKeepDays?: number
}

/** Срок оплаты из персональной котировки: суммы в валюте показа (`displayCurrency`), несмотря на имя «Kopecks». */
interface QuoteTerm {
  months: number
  listKopecks: number
  payKopecks: number
  perMonthKopecks: number
  discountBps: number
  holiday?: boolean
}
interface PlanQuote {
  code: string
  displayCurrency: MoneyCurrency
  priceMinor: number
  terms?: QuoteTerm[]
}
/** Тариф вместе с ценой именно этого игрока: группа опыта, праздничные и валютные цены приходят из котировок. */
interface PlanView extends HostPlan {
  cur: MoneyCurrency
  monthMinor: number
  year: QuoteTerm | null
  holiday: QuoteTerm | null
}

const SLOTS = [2, 4, 8, 16, 30]
const HEADS = ['Steve', 'Alex', 'Kirpich', 'Grom228', 'Nastya_Lis']
const LANGS = ['ru', 'en', 'uk', 'kk']
/** Версии хостинга по умолчанию — для обычного выживания и случайной карты. */
const BASE_VERSIONS = ['1.21.11', '1.21.4', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5']
/** Категории каталога карт, которые годятся для игры. */
const MAP_CATEGORIES = ['приключения', 'паркур', 'хоррор', 'выживание', 'pvp', 'мини-игры']
/** Технические сборки: бенчмарки, тесты FPS, датапаки без карты. */
const TECH_MAP = /benchmark|stress|fps|\btest(er)?\b|тест|data.?pack|датапак/i
const RELEASE = /^\d+\.\d+(\.\d+)?$/
const byVersionDesc = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true })
/** Воксельный блок ступени — как на странице тарифов millida.net. */
const BLOCK: Record<string, number> = { 'mc-4': 10, 'mc-8': 9, 'mc-12': 1, 'mc-16': 20, 'mc-24': 32, 'mc-32': 22, 'mc-64': 4 }
export const WIZARD_KEY = 'm-room-wizard'

/** Рубли округляем вверх до целого: «от 233,5» читается как ошибка; доллары остаются с центами. */
const roundUp = (minor: number, cur: MoneyCurrency) => (cur === 'USD' ? minor : Math.ceil(minor / 100) * 100)
const priceOf = (p: PlanView) => moneyText(p.holiday?.months === 1 ? p.holiday.payKopecks : p.monthMinor, p.cur) ?? hostingPlanPrice(p.code) ?? ''
const comfort = (p: HostPlan) => p.playersComfort || p.maxPlayers || 0

/**
 * «Создать комнату»: сколько людей → во что играем (мир, карта, мини-игра, сборка) → версия, название, язык →
 * все платные тарифы хостинга, подходящий отмечен. Есть платный сервер — вместо тарифов выбираешь его.
 * Оплата — прежний путь хостинга (`toHosting`), мастер лишь запоминает выбор.
 */
export function RoomWizard({
  servers,
  create,
  toHosting,
  mineRooms,
  enter,
  back,
}: {
  servers: WizardServer[]
  create: (server: WizardServer, pick: WizardPick) => Promise<boolean>
  toHosting: () => void
  mineRooms: () => void
  enter: () => void
  back: () => void
}) {
  const t = useT()
  const own = servers.filter((s) => s.canCreateRoom && !s.isRoom)
  const [step, setStep] = useState(0)
  const [slots, setSlots] = useState(10)
  const [kind, setKind] = useState<Kind>('survival')
  const [choice, setChoice] = useState<Choice | null>(null)
  const [version, setVersion] = useState('')
  const [name, setName] = useState('')
  const [lang, setLang] = useState('ru')
  const [plans, setPlans] = useState<PlanView[] | null>(null)
  const [fit, setFit] = useState('')
  const [period, setPeriod] = useState<'month' | 'year'>('month')
  const [planCode, setPlanCode] = useState('')
  const [seeking, setSeeking] = useState<number | null>(null)
  const [serverId, setServerId] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const minigames: Choice[] = useMemo(
    () =>
      [
        ['bedwars', 'BedWars', 26],
        ['skywars', 'SkyWars', 20],
        ['hide', t('Прятки'), 2],
        ['murder', 'Murder Mystery', 23],
        ['buildbattle', 'Build Battle', 43],
        ['lucky', 'Lucky Blocks', 48],
      ].map(([id, title, block]) => ({ kind: 'mini' as const, id: String(id), title: String(title), versions: ['1.21.11', '1.21.4'], block: Number(block) })),
    [t],
  )
  const [maps, setMaps] = useState<Choice[] | null>(null)
  const [mapsMore, setMapsMore] = useState(false)
  const [mapsPage, setMapsPage] = useState(1)
  const [mapsBusy, setMapsBusy] = useState(false)
  const [packs, setPacks] = useState<Choice[] | null>(null)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')

  const fetchMaps = async (page: number, query: string, category: string) => {
    const cats = category === 'all' ? MAP_CATEGORIES : [category]
    const lists = await Promise.all(cats.map((c) => loadListing({ section: 'maps', category: c, sort: 'popular', perPage: 20, page, q: query || undefined }).catch(() => null)))
    const cards = lists.flatMap((l) => l?.items ?? []).filter(isJavaCard).filter((c) => !TECH_MAP.test(c.title + ' ' + (c.summary || '') + ' ' + (c.slug || '')))
    const items: Choice[] = cards.map((c) => {
      const x = c as unknown as { versions?: string[]; categories?: string[]; author?: string | null; downloads?: number | null; curseforgeId?: number | null; sourceUrl?: string | null }
      const mr = /modrinth\.com\/[a-z-]+\/([A-Za-z0-9._~-]+)/.exec(x.sourceUrl || '')
      return { kind: 'maps' as const, id: c.slug, title: c.title, versions: (x.versions || []).filter((v) => RELEASE.test(v)), art: c.icon || c.cover, by: x.author || '', cat: x.categories?.[0] ? categoryLabel(x.categories[0]) : '', downloads: x.downloads || 0, install: x.curseforgeId ? 'curseforge:' + x.curseforgeId : mr ? 'modrinth:' + mr[1] : undefined, intent: 'maps/' + c.slug }
    })
    return { items, more: lists.some((l) => !!l && l.page < l.pages) }
  }
  const mergeMaps = (old: Choice[], add: Choice[]) => {
    const seen = new Set(old.map((m) => m.id))
    return [...old, ...add.filter((m) => !seen.has(m.id) && seen.add(m.id))].sort((a, b) => (b.downloads || 0) - (a.downloads || 0))
  }
  // Первая страница при открытии списка карт и при смене поиска или категории.
  useEffect(() => {
    if (kind !== 'maps') return
    let live = true
    setMaps(null)
    const id = setTimeout(() => {
      fetchMaps(1, q.trim(), cat)
        .then((r) => {
          if (!live) return
          setMaps(mergeMaps([], r.items))
          setMapsMore(r.more)
          setMapsPage(1)
        })
        .catch(() => live && setMaps([]))
    }, q ? 300 : 0)
    return () => {
      live = false
      clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, q, cat])
  const moreMaps = () => {
    if (mapsBusy || !mapsMore || !maps) return
    setMapsBusy(true)
    fetchMaps(mapsPage + 1, q.trim(), cat)
      .then((r) => {
        setMaps((old) => mergeMaps(old || [], r.items))
        setMapsMore(r.more)
        setMapsPage((n) => n + 1)
      })
      .catch(() => setMapsMore(false))
      .finally(() => setMapsBusy(false))
  }
  useEffect(() => {
    let live = true
    loadCatalogPacks()
      .then((l) => live && setPacks(l.filter((p) => !p.accessRequired).map((p) => ({ kind: 'pack' as const, id: p.slug, title: p.title, versions: p.game ? [p.game] : null, art: p.cover, by: p.partner?.name || p.author || '', downloads: p.downloads || 0, intent: 'modpacks/' + p.slug }))))
      .catch(() => live && setPacks([]))
    return () => {
      live = false
    }
  }, [])

  const survival: Choice = { kind: 'survival', id: 'survival', title: t('Стандартный мир'), versions: null, block: 51 }
  const random: Choice = { kind: 'maps', id: 'random', title: t('Случайная карта'), versions: null, block: 52 }
  const local = (l: Choice[]) => (q.trim() ? l.filter((c) => c.title.toLowerCase().includes(q.trim().toLowerCase())) : l)
  const options: Choice[] = kind === 'survival' ? [survival] : kind === 'maps' ? [random, ...(maps || [])] : kind === 'mini' ? local(minigames) : local(packs || [])
  const loading = (kind === 'maps' && maps === null) || (kind === 'pack' && packs === null)
  const picked = choice && choice.kind === kind ? choice : kind === 'survival' ? survival : null

  /** Версии под выбранное: у карты, сборки и мини-игры — свои. */
  const versions = useMemo(() => {
    const own = picked?.versions
    if (!own || !own.length) return BASE_VERSIONS
    return [...new Set(own.filter((v) => RELEASE.test(v)))].sort(byVersionDesc).slice(0, 8)
  }, [picked])
  useEffect(() => {
    if (!versions.includes(version)) setVersion(versions[0] || '')
  }, [versions, version])

  useEffect(() => {
    if (step !== 3 || own.length) return
    let live = true
    const lang = getLocale()
    // Цена и скидка — персональные котировки (`/plans/quotes/mine`, у гостя общие): как на сайте, та же группа опыта.
    const quotes = api<PlanQuote[]>('/hosting/plans/quotes/mine?brand=millida&lang=' + lang)
      .catch(() => api<PlanQuote[]>('/hosting/plans/quotes?brand=millida&lang=' + lang))
      .catch(() => [] as PlanQuote[])
    Promise.all([api<HostPlan[]>('/hosting/plans?brand=millida'), quotes])
      .then(([l, qs]) => {
        if (!live) return
        const byCode = new Map((Array.isArray(qs) ? qs : []).map((q) => [q.code, q]))
        const all: PlanView[] = (Array.isArray(l) ? l : [])
          .filter((p) => p.priceKopecks > 0)
          .sort((a, b) => a.priceKopecks - b.priceKopecks)
          .map((p) => {
            const q = byCode.get(p.code)
            const terms = q?.terms || []
            return {
              ...p,
              cur: q?.displayCurrency || 'RUB',
              monthMinor: q?.priceMinor ?? p.priceKopecks,
              year: terms.find((x) => x.months === 12 && !x.holiday && x.payKopecks > 0) || null,
              holiday: terms.find((x) => x.holiday) || null,
            }
          })
        // Как на millida.net (evenLadder): семь платных — прячем 24 ГБ, ряд ровный; «Подходит» выбирается среди оставшихся.
        const paid = all.length === 7 ? all.filter((p) => p.code !== 'mc-24') : all
        setPlans(paid)
        // Сборки модов тяжелее: от 8 ГБ.
        const local = paid.find((p) => comfort(p) >= slots && (kind !== 'pack' || p.ramMb >= 8192)) || paid[paid.length - 1]
        api<{ tariff?: string }>('/rooms/wizard/plan?slots=' + slots + '&pack=' + (kind === 'pack' ? 'modpack' : 'other'))
          .then((r) => live && paid.some((p) => p.code === r?.tariff) && setFit(r.tariff!))
          .catch(() => {})
        setFit(local?.code || '')
      })
      .catch(() => live && setPlans([]))
    api<{ searching?: number }>('/rooms/demand')
      .then((d) => live && setSeeking(Number(d?.searching) || null))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [step, slots, kind, own.length])

  const pick: WizardPick = { slots, kind, item: picked?.id || '', version, name: name.trim(), lang }

  const finish = async () => {
    const sv = own.find((s) => s.id === (serverId || own[0]?.id))
    if (!sv || busy) return
    setBusy(true)
    setFailed(false)
    const ok = await create(sv, pick)
    setBusy(false)
    if (ok) setStep(5)
    else setFailed(true)
  }

  const pay = (code: string) => {
    try {
      // `months` — то же поле срока, что у заказа хостинга (`POST /hosting/servers`).
      localStorage.setItem(WIZARD_KEY, JSON.stringify({ ...pick, planCode: code, months: period === 'year' ? 12 : 1, install: picked?.install, intent: picked?.intent, playKind: kind === 'pack' ? 'modpack' : 'vanilla', openRoom: true, roomName: pick.name, roomLang: pick.lang, at: Date.now() }))
    } catch {}
    toHosting()
  }

  const canNext = step === 1 ? !!picked : step === 2 ? name.trim().length >= 3 && !!version : true
  /** Короткая подпись ступени — те же строки, что на странице тарифов millida.net. */
  const planLine = (code: string) =>
    code === 'mc-8' ? t('Плагины и небольшие сборки')
    : code === 'mc-12' ? t('Средние сборки модов')
    : code === 'mc-16' ? t('Крупные сборки модов')
    : code === 'mc-24' ? t('Сборка и мини-игры разом')
    : code === 'mc-32' ? t('Публичный проект с онлайном')
    : code === 'mc-64' ? t('Сеть серверов и большой онлайн')
    : t('Выживание с друзьями без модов')
  const chosen = plans?.find((p) => p.code === planCode) || null
  const kinds: [Kind, string][] = [
    ['survival', t('Выживание')],
    ['maps', t('Карты')],
    ['mini', t('Мини-игры')],
    ['pack', t('Сборки')],
  ]

  if (step === 5)
    return (
      <div className="rmw rmw-done">
        <Icon id="i-check" className="icon rmw-done-ico" />
        <b className="rmw-h">{t('Комната открыта')}</b>
        <div className="rmw-acts">
          <button className="btn md primary" data-track="rooms_wizard_enter" onClick={enter}>
            <Icon id="i-play" />
            {t('Играть')}
          </button>
          <button className="btn md secondary" onClick={back}>
            {t('К комнатам')}
          </button>
        </div>
      </div>
    )

  return (
    <div className={'rmw' + (step === 1 ? ' fill' : '')}>
      <div className="rmw-steps" aria-hidden="true">
        {(own.length ? [0, 1, 2, 3] : [0, 1, 2, 3, 4]).map((n) => (
          <i key={n} className={n === step ? 'now' : n < step ? 'done' : ''} />
        ))}
      </div>

      {step === 0 ? (
        <>
          <b className="rmw-h">{t('Сколько вас?')}</b>
          <p className="rmw-pitch">{t('К тебе сразу подключатся люди')}</p>
          <div className="rmw-slots">
            {SLOTS.map((n, i) => (
              <button
                key={n}
                className={'card rmw-slot' + (slots === n ? ' on' : '')}
                data-track="rooms_wizard_slots"
                onClick={() => {
                  setSlots(n)
                  setStep(1)
                }}
              >
                <span className="rmw-heads" aria-hidden="true">
                  {HEADS.slice(0, Math.min(5, i + 2)).map((h) => (
                    <Head key={h} nick={h} size={28} />
                  ))}
                </span>
                <b>{n === 30 ? '30+' : n}</b>
              </button>
            ))}
          </div>
        </>
      ) : null}

      {step === 1 ? (
        <>
          <b className="rmw-h">{t('Во что играем?')}</b>
          <div className="segs">
            {kinds.map(([k, label]) => (
              <button key={k} className={'seg' + (kind === k ? ' on' : '')} aria-pressed={kind === k} onClick={() => setKind(k)}>
                <KindIcon k={k} />
                {label}
              </button>
            ))}
          </div>
          {kind !== 'survival' ? (
            <div className="rmw-find">
              <label className="input rt-find">
                <Icon id="i-search" />
                <input value={q} placeholder={t('Поиск')} maxLength={48} onChange={(e) => setQ(e.target.value)} />
              </label>
              {kind === 'maps' ? (
                <RoomSelect
                  label={t('Категория')}
                  value={cat}
                  onChange={setCat}
                  options={[{ value: 'all', label: t('Все') }, ...MAP_CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) }))]}
                />
              ) : null}
            </div>
          ) : null}
          <div
            className="rmw-worlds"
            role="listbox"
            aria-label={t('Во что играем?')}
            onScroll={(e) => {
              const el = e.currentTarget
              if (kind === 'maps' && el.scrollTop + el.clientHeight > el.scrollHeight - 160) moreMaps()
            }}
          >
            {loading ? (
              [0, 1, 2, 3].map((i) => <div key={i} className="rmw-world rooms-skel" aria-hidden="true" />)
            ) : options.length ? (
              options.map((o) => (
                <button key={o.id} role="option" aria-selected={picked?.id === o.id} className={'rmw-world' + (picked?.id === o.id ? ' on' : '')} onClick={() => setChoice(o)}>
                  {o.art ? <img src={o.art} alt="" loading="lazy" /> : <ModeTile title={o.title} kind={o.kind === 'mini' ? 'minigame' : o.kind === 'pack' ? 'build' : 'server'} block={o.block} />}
                  <span className="rmw-world-text">
                    <b>{o.title}</b>
                    <i>{[o.by, o.versions?.[0]].filter(Boolean).join(' · ') || '\u00a0'}</i>
                    <i>
                      {o.cat ? o.cat + ' ' : ''}
                      {o.downloads ? <><Icon id="i-download" />{fmtN(o.downloads)}</> : null}
                      {!o.cat && !o.downloads ? '\u00a0' : null}
                    </i>
                  </span>
                </button>
              ))
            ) : (
              <div className="rooms-empty">
                <b>{t('Ничего не найдено')}</b>
              </div>
            )}
            {mapsBusy ? <div className="rmw-world rooms-skel" aria-hidden="true" /> : null}
          </div>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <b className="rmw-h">{t('Название и язык')}</b>
          <div className="rooms-field">
            <span>{t('Версия')}</span>
            <div className="segs">
              {versions.map((v) => (
                <button key={v} className={'seg' + (version === v ? ' on' : '')} aria-pressed={version === v} onClick={() => setVersion(v)}>
                  {v}
                </button>
              ))}
            </div>
          </div>
          <label className="rooms-field">
            <span>{t('Название')}</span>
            <span className="input">
              <input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder={t('Моя комната')} autoFocus />
            </span>
          </label>
          <div className="rooms-field">
            <span>{t('Язык')}</span>
            <div className="segs">
              {LANGS.map((l) => (
                <button key={l} className={'seg' + (lang === l ? ' on' : '')} aria-pressed={lang === l} onClick={() => setLang(l)}>
                  <Flag lang={l} />
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}

      {step === 3 ? (
        own.length ? (
          <>
            <b className="rmw-h">{t('Твой сервер')}</b>
            <div className="rmw-servers">
              {own.map((s) => (
                <button key={s.id} className={'card rmw-srv' + ((serverId || own[0]!.id) === s.id ? ' on' : '')} onClick={() => setServerId(s.id)}>
                  <Icon id="i-server" />
                  <b>{s.name}</b>
                </button>
              ))}
            </div>
            {failed ? <p className="rooms-note">{t('Не удалось открыть комнату')}</p> : null}
          </>
        ) : (
          <>
            <b className="rmw-h">{t('Поставить можно на любой платный тариф хостинга Millida')}</b>
            <div className="rmw-plans" style={{ gridTemplateColumns: 'repeat(' + (plans && plans.length % 4 !== 0 && plans.length % 3 === 0 ? 3 : 4) + ', minmax(0, 1fr))' }}>
              {plans === null
                ? [0, 1, 2, 3].map((i) => <div key={i} className="card rmw-plan rooms-skel" aria-hidden="true" />)
                : plans.map((p, i) => {
                    const prev = plans[i - 1]
                    const popular = !!p.featured && plans.findIndex((x) => x.featured) === i
                    const cols = plans.length % 4 === 0 ? 4 : plans.length % 3 === 0 ? 3 : 4
                    const rest = plans.length % cols
                    return (
                      <div key={p.code} className={'card rmw-plan' + (fit === p.code ? ' on' : '')} style={rest && i === plans.length - 1 ? { gridColumn: 'span ' + (cols + 1 - rest) } : undefined}>
                        <span className="rmw-flags">
                          {popular ? <em>{t('Популярный')}</em> : null}
                          {fit === p.code ? <em className="fit">{t('Подходит')}</em> : null}
                        </span>
                        <span className="rmw-plan-head">
                          <img src={'/hosting-blocks/Block' + (BLOCK[p.code] || 10) + '.png'} alt="" width={36} height={36} />
                          <b>{p.name}</b>
                        </span>
                        <span className="rmw-plan-vs">
                          {prev ? t('+{ram} ГБ и +{n} игроков к «{prev}»', { ram: Math.round((p.ramMb - prev.ramMb) / 1024), n: Math.max(0, comfort(p) - comfort(prev)), prev: prev.name }) : t('Начальный платный тариф')}
                        </span>
                        <ul className="rmw-perks">
                          <li>
                            <Icon id="i-check" />
                            {t('{n} игроков', { n: comfort(p) })}
                          </li>
                          <li>
                            <Icon id="i-check" />
                            {planLine(p.code)}
                          </li>
                          {p.ddos !== false ? (
                            <li>
                              <Icon id="i-check" />
                              {t('Защита от DDoS')}
                            </li>
                          ) : null}
                          {p.backupKeepDays ? (
                            <li>
                              <Icon id="i-check" />
                              {t('Бэкапы каждый день')}
                            </li>
                          ) : null}
                        </ul>
                        <span className="rmw-plan-price">{t('{price}/мес', { price: priceOf(p) })}</span>
                        <button
                          className="btn md primary"
                          data-track="rooms_wizard_pick_plan"
                          onClick={() => {
                            setPlanCode(p.code)
                            setStep(4)
                          }}
                        >
                          {t('Выбрать')}
                        </button>
                      </div>
                    )
                  })}
            </div>
            {seeking ? (
              <p className="rmw-seek">
                <i aria-hidden="true" />
                {t('Сейчас ищут комнату: {n}', { n: seeking })}
              </p>
            ) : null}
          </>
        )
      ) : null}

      {step === 4 && chosen ? (
        <>
          <b className="rmw-h">{t('Срок оплаты')}</b>
          <div className="rmw-terms" role="group" aria-label={t('Срок оплаты')}>
            <button className={'card rmw-term' + (period === 'month' ? ' on' : '')} aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>
              <b>{t('Месяц')}</b>
              <span className="rmw-term-sub">{priceOf(chosen)}</span>
            </button>
            {chosen.year ? (
              <button className={'card rmw-term' + (period === 'year' ? ' on' : '')} aria-pressed={period === 'year'} onClick={() => setPeriod('year')}>
                {chosen.year.discountBps > 0 ? <span className="rmw-flag">−{Math.round(chosen.year.discountBps / 100)}%</span> : null}
                <b>{t('Год')}</b>
                <span className="rmw-term-sub">
                  {period === 'year' && chosen.year.discountBps > 0 ? <s>{moneyText(roundUp(chosen.monthMinor, chosen.cur), chosen.cur)}</s> : null}
                  {t('{price}/мес', { price: moneyText(roundUp(chosen.year.perMonthKopecks, chosen.cur), chosen.cur) ?? '' })}
                </span>
                <span className="rmw-term-note">{t('{price} за год', { price: moneyText(chosen.year.payKopecks, chosen.cur) ?? '' })}</span>
              </button>
            ) : null}
          </div>
          {period === 'year' && chosen.year && chosen.year.discountBps > 0 ? (
            <p className="rmw-gain">{t('Экономия {price} за год', { price: moneyText(Math.max(0, chosen.monthMinor * 12 - chosen.year.payKopecks), chosen.cur) ?? '' })}</p>
          ) : null}
          <div className="rmw-total">
            <span>{t('К оплате')}</span>
            <b>
              {period === 'year' && chosen.year && chosen.year.discountBps > 0 ? <s>{moneyText(chosen.monthMinor * 12, chosen.cur)}</s> : null}
              {period === 'year' && chosen.year ? moneyText(chosen.year.payKopecks, chosen.cur) : priceOf(chosen)}
            </b>
          </div>
          <button className="btn md primary rmw-pay" data-track="rooms_wizard_pay" onClick={() => pay(chosen.code)}>
            {t('Оплатить')}
          </button>
        </>
      ) : null}

      <div className="rmw-nav">
        <button className="btn md secondary" onClick={step === 0 ? back : () => setStep(step - 1)}>
          <Icon id="i-chev-l" />
          {t('Назад')}
        </button>
        {step === 0 ? (
          <button className="btn md secondary rmw-mine" onClick={mineRooms}>
            {t('Мои комнаты')}
          </button>
        ) : null}
        {step === 1 || step === 2 ? (
          <button className="btn md primary rmw-next" disabled={!canNext} onClick={() => setStep(step + 1)}>
            {t('Дальше')}
          </button>
        ) : step === 3 && own.length ? (
          <button className="btn md primary rmw-next" data-track="rooms_wizard_open" disabled={busy} onClick={() => void finish()}>
            {t('Открыть комнату')}
          </button>
        ) : null}
      </div>
    </div>
  )
}

/** Плитка выбора как в Realms: яркая мозаика цвета режима и пиксельная иконка поверх. */
function ModeTile({ title, kind, block }: { title: string; kind: string; block?: number }) {
  const art = roomModeIcon(title, kind)
  if (!art) return <img className="px" src={blockArt(block || 2)} alt="" />
  return (
    <span className="rmw-mode" style={{ backgroundColor: art.color, backgroundImage: 'url(' + art.bg + ')' }}>
      <img src={art.icon} alt="" />
    </span>
  )
}

const KIND_CODE: Record<string, string> = { survival: 'Выживание', maps: 'Карты', mini: 'Мини-игры', pack: 'Моя сборка' }
function KindIcon({ k }: { k: string }) {
  const art = roomModeIcon(KIND_CODE[k] || '', 'server')
  return art ? <img className="rmw-kind-ico" src={art.icon} alt="" /> : null
}
