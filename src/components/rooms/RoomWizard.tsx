import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { hasMillidaAccount, openExt } from '../../lib/api'
import { SECRETS_CHANGED_EVENT } from '../../lib/secure'
import { moneyText, refreshMoney, showMoneyError, useMoney } from '../../lib/useMoney'
import { getLocale } from '../../i18n'
import { moneyShortfall, type MoneyShortfall } from '../../lib/money'
import { topupForShortfall, walletSplit } from '../../lib/hostingPay'
import { beginHostPay, cancelHostPay, clearHostPay, openHostPay, useHostPayFor } from '../../lib/hostingPayWatch'
import { loadPlanViews, type PlanView } from '../../lib/hostingPlans'
import { marketFit, type PlanMode } from '../../lib/hostingPlanNorms'
import { PlanFit } from '../hosting/PlanFit'
import { TermPick, termPay } from '../hosting/TermPick'
import { apiErrorText } from '../../lib/apiError'
import { track } from '../../lib/telemetry'
import { quickJoin } from '../../lib/joinServer'
import { roomNameProfane } from '../../lib/roomName'
import { orderAfter, orderIntent, orderRoomServer, openRoomWhenUp, siteOrderUrl, type OrderedServer, type RoomOrder } from '../../lib/roomOrder'
import { uiConfirm } from '../../state/confirm'
import { showToast } from '../../state/ui'
import { signInForRoom } from '../../lib/roomLink'
import { AVAILABLE_LOCALES, localeInfo, type Locale } from '../../i18n'
import { localeFromSystem } from '../../i18n/locales'
import { RoomPick, SURVIVAL_ID } from './RoomPick'
import type { PlayChoice, PlayKind } from '../../lib/roomCatalog'
import { useT } from '../../i18n'

/** Сервер игрока из `GET /v2/rooms/mine` (то, что нужно мастеру). */
export interface WizardServer {
  id: string
  name: string
  canCreateRoom: boolean
  isRoom: boolean
}

type Kind = PlayKind

export interface WizardRoom {
  address: string
  code: string
  name: string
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

/** Версии хостинга по умолчанию — для обычного выживания и случайной карты. */
/** Язык лобби по умолчанию: язык интерфейса лаунчера, иначе язык системы. */
function defaultLobbyLang(): Locale {
  const ui = getLocale()
  if (AVAILABLE_LOCALES.some((l) => l.code === ui)) return ui
  return localeFromSystem([...(navigator.languages || []), navigator.language])
}

const BASE_VERSIONS = ['1.21.11', '1.21.4', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5']
const RELEASE = /^\d+\.\d+(\.\d+)?$/
const byVersionDesc = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true })
export const WIZARD_KEY = 'm-room-wizard'

/**
 * Шаги мастера: во что играем → название и версия → тариф → срок и оплата → сервер встаёт → комната открыта; свой сервер — сбоку.
 * Paying — не хватило денег: ждём оплату недостающего, выбор не теряется.
 */
const Step = { Kind: 0, Plan: 1, Name: 2, Term: 3, Making: 4, Done: 5, Own: 6, Paying: 7 } as const
type Step = (typeof Step)[keyof typeof Step]
/** Черновик мастера живёт полчаса: вход в Millida на шаге оплаты возвращает ровно туда же. */
const DRAFT_TTL_MS = 30 * 60_000

interface Draft {
  step: Step
  slots: number
  kind: Kind
  choice: PlayChoice | null
  version: string
  name: string
  lang: string
  planCode: string
  period: 'month' | 'year'
  crossplay?: boolean
  at: number
}

function readDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(WIZARD_KEY) || 'null') as Draft | null
    if (!d || typeof d.at !== 'number' || Date.now() - d.at > DRAFT_TTL_MS || typeof d.step !== 'number') return null
    if (d.step === Step.Making || d.step === Step.Done) return null
    // Старый шаг «Название и версия» слился с тарифом: черновик с ним открывается на общем экране.
    // Ожидание оплаты черновик не держит: его возвращает сама оплата (useHostPayFor), иначе — срок.
    return d.step === Step.Name ? { ...d, step: Step.Plan } : d.step === Step.Paying ? { ...d, step: Step.Term } : d
  } catch {
    return null
  }
}
const dropDraft = () => {
  try {
    localStorage.removeItem(WIZARD_KEY)
  } catch {}
}

/**
 * «Создать комнату»: во что играем (мир, карта, мини-игра, сборка) → название, версия, язык, сколько вас →
 * тарифы хостинга (подходящий выбран) → срок, 12 месяцев по умолчанию → оплата тем же заказом хостинга,
 * что «Новый сервер» → сервер встаёт → комната открыта. Готовый свой сервер — мелкая ссылка под тарифами.
 * Вход в Millida нужен только на оплате и возвращает на тот же шаг.
 */
export function RoomWizard({
  servers,
  create,
  toHosting,
  back,
}: {
  servers: WizardServer[]
  create: (server: WizardServer, pick: WizardPick) => Promise<WizardRoom | null>
  toHosting: () => void
  back: () => void
}) {
  const t = useT()
  const own = servers.filter((s) => s.canCreateRoom && !s.isRoom)
  const [draft] = useState(readDraft)
  const [step, setStep] = useState<Step>(draft?.step ?? Step.Kind)
  const [slots, setSlots] = useState(draft?.slots ?? 4)
  const [choice, setChoice] = useState<PlayChoice | null>(draft?.choice ?? null)
  const [version, setVersion] = useState(draft?.version ?? '')
  const [name, setName] = useState(draft?.name ?? '')
  const [lang, setLang] = useState(draft?.lang ?? defaultLobbyLang())
  const [plans, setPlans] = useState<PlanView[] | null>(null)
  const [period, setPeriod] = useState<'month' | 'year'>(draft?.period ?? 'year')
  const [crossplay, setCrossplay] = useState(draft?.crossplay ?? false)
  const [planCode, setPlanCode] = useState(draft?.planCode ?? '')
  const [metaOpen, setMetaOpen] = useState(false)
  const [serverId, setServerId] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [authed, setAuthed] = useState(hasMillidaAccount)
  const [made, setMade] = useState<WizardRoom | null>(null)
  const alive = useRef(true)
  useEffect(() => () => void (alive.current = false), [])
  useEffect(() => {
    const on = () => setAuthed(hasMillidaAccount())
    window.addEventListener(SECRETS_CHANGED_EVENT, on)
    return () => window.removeEventListener(SECRETS_CHANGED_EVENT, on)
  }, [])

  const survival: PlayChoice = { kind: 'survival', id: SURVIVAL_ID, title: t('Стандартный мир'), line: '', cover: null, art: 'Выживание', versions: null }
  const picked = choice ?? survival
  // Название по умолчанию — то, во что играем: одно поле меньше до оплаты.
  const nameTouched = useRef(!!draft?.name)
  useEffect(() => {
    if (!nameTouched.current && picked.title) setName(picked.title.slice(0, 32))
  }, [picked.title])
  const kind: Kind = picked.kind
  /** Версии под выбранное: у карты, сборки и мини-игры — свои. */
  const versions = useMemo(() => {
    const own = picked.versions
    if (!own || !own.length) return BASE_VERSIONS
    return [...new Set(own.filter((v) => RELEASE.test(v)))].sort(byVersionDesc).slice(0, 8)
  }, [picked])
  useEffect(() => {
    if (!versions.includes(version)) setVersion(versions[0] || '')
  }, [versions, version])

  // Тарифы — сразу при открытии: «подойдёт тариф X» видно уже на выборе, во что играем.
  useEffect(() => {
    let live = true
    loadPlanViews()
      .then((l) => live && setPlans(l))
      .catch(() => live && setPlans([]))
    return () => {
      live = false
    }
  }, [])
  /** Моды задаёт выбор: сборка — с модами, всё остальное — без. Нормы подбора те же, что на сайте (`lib/hostingPlanNorms`). */
  const planMode: PlanMode = kind === 'pack' ? 'mods' : 'vanilla'
  const fitPlan = useMemo(() => (plans?.length ? marketFit(plans, slots, planMode, crossplay) : null), [plans, slots, planMode, crossplay])
  const fit = fitPlan?.code || ''
  // Пока игрок сам не выбрал тариф, выбран подходящий.
  const planTouched = useRef(!!draft?.planCode)
  useEffect(() => {
    if (!planTouched.current && fit) setPlanCode(fit)
  }, [fit])
  const choosePlan = (code: string) => {
    planTouched.current = true
    setPlanCode(code)
  }

  const pick: WizardPick = { slots, kind, item: picked.target?.slug || picked.id, version, name: name.trim(), lang }
  const chosen = plans?.find((p) => p.code === planCode) || null
  const months: 1 | 12 = period === 'year' && chosen?.year ? 12 : 1
  const order: RoomOrder | null = chosen ? { planCode: chosen.code, months, playKind: kind === 'pack' ? 'modpack' : 'vanilla', name: pick.name, version, target: picked.target, crossplay } : null

  // Черновик: вход в Millida посреди мастера и повторное открытие окна не сбрасывают выбор.
  useEffect(() => {
    if (step === Step.Making || step === Step.Done) return
    try {
      localStorage.setItem(WIZARD_KEY, JSON.stringify({ step, slots, kind, choice, version, name, lang, planCode, period, crossplay, at: Date.now() } satisfies Draft))
    } catch {}
  }, [step, slots, kind, choice, version, name, lang, planCode, period, crossplay])

  const finish = async () => {
    const sv = own.find((s) => s.id === (serverId || own[0]?.id))
    if (!sv || busy) return
    setBusy(true)
    setFailed(false)
    const room = await create(sv, pick)
    setBusy(false)
    if (room) {
      setMade(room)
      dropDraft()
      setStep(Step.Done)
    } else setFailed(true)
  }

  const payText = chosen ? (moneyText(termPay(chosen, months), chosen.cur) ?? '') : ''
  // Хватает ли баланса — видно до нажатия: при нехватке «С баланса» и «К оплате» вместо полной цены.
  const money = useMoney()
  const split = chosen ? walletSplit(termPay(chosen, months), chosen.cur, money.view) : ({ kind: 'unknown' } as const)

  /** Сервер оплачен и создан: комната открывается, когда он встанет. */
  const openWhenUp = async (srv: OrderedServer) => {
    dropDraft()
    setStep(Step.Making)
    try {
      const room = await openRoomWhenUp(srv.id, () => alive.current)
      if (!alive.current) return
      setMade({ address: room.address || srv.address, code: room.code, name: srv.name })
      setStep(Step.Done)
    } catch {
      if (!alive.current) return
      // Сервер оплачен и есть в «Моих серверах»: комнату из него сделают в один клик, когда он встанет.
      showToast(t('Сервер создан, комната откроется из «Моих серверов»'), 'error')
      toHosting()
    }
  }

  // Оплата нехватки: ждём деньги, потом сервер — и дальше тот же путь, что после оплаты с баланса.
  const hostPay = useHostPayFor('rooms')
  useEffect(() => {
    if (!hostPay.mine) return
    if (hostPay.phase === 'pay') setStep(Step.Paying)
    else if (hostPay.phase === 'making') setStep(Step.Making)
    else if (hostPay.phase === 'ready' && hostPay.server) {
      const srv = { id: hostPay.server.id, name: hostPay.server.name || name.trim(), address: hostPay.server.address || '' }
      clearHostPay()
      void openWhenUp(srv)
    } else if (hostPay.phase === 'late') {
      clearHostPay()
      dropDraft()
      showToast(t('Сервер создан, комната откроется из «Моих серверов»'), 'error')
      toHosting()
    } else if (hostPay.phase === 'failed') {
      clearHostPay()
      setStep(Step.Term)
      showToast(t('Оплата не прошла'), 'error')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostPay.mine, hostPay.phase, hostPay.server])

  /**
   * Не хватило денег: сразу оплата недостающего пополнением с намерением (тот же путь, что у сайта), служба после
   * оплаты сама создаст сервер с этим тарифом, сроком и комнатой. Пополнение не завелось — прежний заказ на сайте.
   */
  const payShortfall = async (o: RoomOrder, s: MoneyShortfall) => {
    const view = await refreshMoney().catch(() => null)
    const amount = topupForShortfall(s, view)
    try {
      if (!amount) throw new Error('no-amount')
      await beginHostPay({ intent: orderIntent(o, lang), pay: amount, from: 'rooms', after: { ...orderAfter(o), ...(o.name.trim() ? { name: o.name.trim() } : {}) } })
    } catch {
      const url = siteOrderUrl(o)
      if (url) openExt(url)
      else showMoneyError(s)
    } finally {
      setBusy(false)
    }
  }

  /** Оплата — заказ хостинга с кошелька Millida, как «Новый сервер»; нехватка денег — сразу оплата недостающего. */
  const pay = async () => {
    if (!order || !chosen || busy) return
    if (!hasMillidaAccount()) {
      signInForRoom()
      return
    }
    setBusy(true)
    // Баланса заведомо не хватает — подтверждать списание с кошелька нечего: следующий экран и есть оплата.
    const now = walletSplit(termPay(chosen, months), chosen.cur, await refreshMoney().catch(() => null))
    if (now.kind !== 'short') {
      const ok = await uiConfirm(t('{price} спишем с кошелька Millida.', { price: payText }), {
        title: t('Тариф «{name}»', { name: chosen.name }),
        confirmLabel: t('Оплатить {price}', { price: payText }),
        danger: false,
      })
      if (!ok) {
        setBusy(false)
        return
      }
    }
    setFailed(false)
    track('store_open', { where: 'rooms_create', plan: chosen.code })
    let srv: OrderedServer
    try {
      // При нехватке служба откажет без списания и назовёт точную сумму — по ней и платим.
      srv = await orderRoomServer(order)
    } catch (e) {
      const short = moneyShortfall(e)
      if (short) return payShortfall(order, short)
      setBusy(false)
      showToast(apiErrorText(e, t('Не получилось — попробуй ещё раз')), 'error')
      return
    }
    setBusy(false)
    await openWhenUp(srv)
  }

  const copyInvite = () => {
    const a = made
    if (!a) return
    const text = a.code ? 'https://millida.net/room/' + a.code : a.address
    void navigator.clipboard?.writeText(text).then(() => showToast(t('Приглашение скопировано')), () => {})
  }
  const play = () => {
    const a = made
    if (a?.address) void quickJoin(a.address, a.name).then(back).catch(() => {})
  }

  const nameBad = !!name.trim() && roomNameProfane(name)
  const canNext = step === Step.Kind ? !!picked : step === Step.Plan ? !!chosen && name.trim().length >= 3 && !nameBad && !!version : true
  if (step === Step.Done)
    return (
      <div className="rmw rmw-done">
        <Icon id="i-check" className="icon rmw-done-ico" />
        <b className="rmw-h">{t('Комната открыта')}</b>
        <div className="rmw-acts">
          <button className="btn md primary" data-track="rooms_wizard_enter" onClick={made ? play : back}>
            <Icon id="i-play" />
            {t('Играть')}
          </button>
          {made ? (
            <button className="btn md secondary" data-track="rooms_wizard_invite" onClick={copyInvite}>
              <Icon id="i-link" />
              {t('Скопировать приглашение')}
            </button>
          ) : (
            <button className="btn md secondary" onClick={back}>
              {t('К комнатам')}
            </button>
          )}
        </div>
      </div>
    )

  if (step === Step.Paying)
    return (
      <div className="rmw rmw-done">
        <Icon id="i-wallet" className="icon rmw-done-ico" />
        <b className="rmw-h">{t('Ждём оплату')}</b>
        {hostPay.pay ? (
          <span className="rmw-seek">
            <i />
            {moneyText(hostPay.pay.amountMinor, hostPay.pay.currency)}
          </span>
        ) : null}
        <div className="rmw-acts">
          <button className="btn md primary" data-track="rooms_wizard_pay_open" onClick={() => void openHostPay()}>
            {t('Открыть оплату')}
          </button>
          <button
            className="btn md secondary"
            data-track="rooms_wizard_pay_cancel"
            onClick={() => {
              cancelHostPay()
              setStep(Step.Term)
            }}
          >
            {t('Отменить')}
          </button>
        </div>
      </div>
    )

  if (step === Step.Making)
    return (
      <div className="rmw rmw-done" aria-busy="true">
        <Icon id="i-server" className="icon rmw-done-ico" />
        <b className="rmw-h">{t('Сервер создаётся')}</b>
        <span className="rmw-seek" aria-hidden="true">
          <i />
        </span>
      </div>
    )

  return (
    <div className={'rmw' + (step === Step.Kind ? ' fill' : '')}>
      {step !== Step.Own ? (
        <div className="rmw-steps" aria-hidden="true">
          {[Step.Kind, Step.Plan, Step.Term].map((n) => (
            <i key={n} className={n === step ? 'now' : n < step ? 'done' : ''} />
          ))}
        </div>
      ) : null}

      {step === Step.Kind ? (
        <>
          <b className="rmw-h">{t('Во что играем?')}</b>
          <RoomPick picked={picked} onPick={setChoice} />
        </>
      ) : null}

      {step === Step.Plan ? (
        <>
          <PlanFit
            plans={plans}
            pickedCode={planCode}
            onPick={choosePlan}
            players={slots}
            onPlayers={setSlots}
            mode={planMode}
            onMode={() => {}}
            lockedMode={planMode}
            crossplay={crossplay}
            onCrossplay={setCrossplay}
            compact
          />
          <div className="rmw-one">
            <label className={'rooms-field rmw-name' + (nameBad ? ' bad' : '')}>
              <span className="input">
                <input
                  value={name}
                  maxLength={32}
                  onChange={(e) => {
                    nameTouched.current = true
                    setName(e.target.value)
                  }}
                  placeholder={t('Название')}
                  aria-label={t('Название')}
                  aria-invalid={nameBad}
                />
              </span>
            </label>
            <div className="rmw-meta">
              <span>{localeInfo((AVAILABLE_LOCALES.find((l) => l.code === lang)?.code ?? 'en') as Locale).native} · {version}</span>
              <button className="rmw-link tiny" aria-expanded={metaOpen} onClick={() => setMetaOpen(!metaOpen)}>
                {t('изменить')}
              </button>
              {metaOpen ? (
                <>
                  <select aria-label={t('Язык')} value={lang} onChange={(e) => setLang(e.target.value)}>
                    {AVAILABLE_LOCALES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.native}
                      </option>
                    ))}
                  </select>
                  <select aria-label={t('Версия')} value={version} onChange={(e) => setVersion(e.target.value)}>
                    {versions.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
            </div>
          </div>
          <div className="rmw-links">
            {own.length ? (
              <button className="rmw-link" data-track="rooms_wizard_own" onClick={() => setStep(Step.Own)}>
                {t('На моём сервере ({n})', { n: own.length })}
              </button>
            ) : null}
            <button className="rmw-link tiny" data-track="rooms_wizard_free" onClick={toHosting}>
              {t('Попробовать бесплатно')}
            </button>
          </div>
        </>
      ) : null}

      {step === Step.Term && chosen ? (
        <>
          <b className="rmw-h">{t('Срок')}</b>
          <TermPick plan={chosen} months={months} onChange={(m) => setPeriod(m === 12 ? 'year' : 'month')} />
          {split.kind === 'short' && split.fromBalance > 0 ? (
            <div className="rmw-total is-sub">
              <span>{t('С баланса')}</span>
              <b>{'\u2212' + (moneyText(split.fromBalance, split.currency) ?? '')}</b>
            </div>
          ) : null}
          <div className="rmw-total">
            <span>{t('К оплате')}</span>
            <b>{split.kind === 'short' ? moneyText(split.due, split.currency) : payText}</b>
          </div>
          {authed ? (
            <button className="btn md primary rmw-pay" data-track="rooms_wizard_pay" disabled={busy} onClick={() => void pay()}>
              {t('Оплатить')}
            </button>
          ) : (
            <button className="btn md primary rmw-pay" data-track="rooms_wizard_login" onClick={signInForRoom}>
              <Icon id="i-login" />
              {t('Войти и оплатить')}
            </button>
          )}
        </>
      ) : null}

      {step === Step.Own ? (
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
      ) : null}

      <div className="rmw-nav">
        <button className="btn md secondary" onClick={step === Step.Kind ? back : () => setStep(step === Step.Own || step === Step.Term ? Step.Plan : ((step - 1) as Step))}>
          <Icon id="i-chev-l" />
          {t('Назад')}
        </button>
        {step === Step.Kind || step === Step.Plan ? (
          <button className="btn md primary rmw-next" data-track={step === Step.Plan ? 'rooms_wizard_to_pay' : undefined} disabled={!canNext} onClick={() => setStep(step === Step.Plan ? Step.Term : Step.Plan)}>
            {t('Дальше')}
          </button>
        ) : step === Step.Own ? (
          <button className="btn md primary rmw-next" data-track="rooms_wizard_open" disabled={busy} onClick={() => void finish()}>
            {t('Открыть комнату')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
