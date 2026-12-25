import { useEffect, useMemo, useRef, useState } from 'react'
import { PayWait } from '../hosting/PayWait'
import { StagePage } from '../../stage/StagePage'
import { versionScene } from '../../lib/sceneArt'
import { roomModeCode } from '../playhub/roomModeIcon'
import { modeSceneOf } from '../servers/serverScene'
import { BalancePill } from '../hosting/HostKit'
import { Select } from '../Select'
import '../hosting/create-pages.css'
import { Icon } from '../Icon'
import { LangPicker } from '../LangPicker'
import { hasMillidaAccount, openExt } from '../../lib/api'
import { SECRETS_CHANGED_EVENT } from '../../lib/secure'
import { moneyText, refreshMoney, showMoneyError, useMoney } from '../../lib/useMoney'
import { getLocale } from '../../i18n'
import { moneyShortfall, type MoneyShortfall } from '../../lib/money'
import { topupForShortfall, walletSplit } from '../../lib/hostingPay'
import { beginHostPay, cancelHostPay, clearHostPay, useHostPayFor } from '../../lib/hostingPayWatch'
import { loadPlanViews, type PlanView } from '../../lib/hostingPlans'
import { marketFit, type PlanMode } from '../../lib/hostingPlanNorms'
import { PlanFit } from '../hosting/PlanFit'
import { TermPick, termPay } from '../hosting/TermPick'
import { apiErrorText } from '../../lib/apiError'
import { track } from '../../lib/telemetry'
import { planTitle } from '../../lib/planTitle'
import { quickJoin } from '../../lib/joinServer'
import { roomNameProfane } from '../../lib/roomName'
import { ACCESS_OPTIONS, ROOM_ACCESS_STEP, roomAccessFields, type RoomAccess } from './roomAccess'
import { orderAfter, orderIntent, orderRoomServer, openRoomWhenUp, siteOrderUrl, type OrderedServer, type RoomOrder } from '../../lib/roomOrder'
import { uiConfirm } from '../../state/confirm'
import { showToast } from '../../state/ui'
import { signInForRoom } from '../../lib/roomLink'
import { AVAILABLE_LOCALES, type Locale } from '../../i18n'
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
  /** Только при включённом ROOM_ACCESS_STEP. */
  access?: RoomAccess
  voice?: boolean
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
const Step = { Kind: 0, Plan: 1, Name: 2, Term: 3, Making: 4, Done: 5, Own: 6, Paying: 7, Access: 8 } as const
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
  access?: RoomAccess
  voice?: boolean
  at: number
}

function readDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(WIZARD_KEY) || 'null') as Draft | null
    if (!d || typeof d.at !== 'number' || Date.now() - d.at > DRAFT_TTL_MS || typeof d.step !== 'number') return null
    if (d.step === Step.Making || d.step === Step.Done) return null
    if (d.step === Step.Access && !ROOM_ACCESS_STEP) return { ...d, step: Step.Term }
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
  close,
}: {
  servers: WizardServer[]
  create: (server: WizardServer, pick: WizardPick) => Promise<WizardRoom | null>
  toHosting: () => void
  back: () => void
  /** Закрыть и список под мастером: комната открыта, идём играть. */
  close: () => void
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
  const [access, setAccess] = useState<RoomAccess>(draft?.access ?? 'all')
  const [voice, setVoice] = useState(draft?.voice ?? true)
  const [planCode, setPlanCode] = useState(draft?.planCode ?? '')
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

  const pick: WizardPick = { slots, kind, item: picked.target?.slug || picked.id, version, name: name.trim(), lang, ...roomAccessFields(access, voice) }
  const chosen = plans?.find((p) => p.code === planCode) || null
  const months: 1 | 12 = period === 'year' && chosen?.year ? 12 : 1
  const order: RoomOrder | null = chosen ? { planCode: chosen.code, months, playKind: kind === 'pack' ? 'modpack' : 'vanilla', name: pick.name, version, target: picked.target, crossplay, ...roomAccessFields(access, voice) } : null

  // Черновик: вход в Millida посреди мастера и повторное открытие окна не сбрасывают выбор.
  useEffect(() => {
    if (step === Step.Making || step === Step.Done) return
    try {
      localStorage.setItem(WIZARD_KEY, JSON.stringify({ step, slots, kind, choice, version, name, lang, planCode, period, crossplay, access, voice, at: Date.now() } satisfies Draft))
    } catch {}
  }, [step, slots, kind, choice, version, name, lang, planCode, period, crossplay, access, voice])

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
      const room = await openRoomWhenUp(srv.id, () => alive.current, undefined, roomAccessFields(access, voice))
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
        title: t('Тариф «{name}»', { name: planTitle(chosen.name, t) }),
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
    if (a?.address) void quickJoin(a.address, a.name).then(close).catch(() => {})
  }

  const nameBad = !!name.trim() && roomNameProfane(name)
  const canNext = step === Step.Plan ? !!chosen && name.trim().length >= 3 && !nameBad && !!version : true
  const code = roomModeCode(picked.art || picked.title, kind === 'mini' ? 'minigame' : kind === 'pack' ? 'premium' : 'server')
  const scene = modeSceneOf(code) ?? versionScene(version || '1.14')
  const what = name.trim() || picked.title

  if (step === Step.Done)
    return (
      <StagePage
        key="done"
        scene={scene}
        title={made?.name || what}
        line={
          <span className="svp-live">
            <i />
            {t('Комната открыта')}
          </span>
        }
        onClose={back}
        section="room_done"
        acts={
          <>
            {made ? (
              <button className="btn lg secondary" data-track="rooms_wizard_invite" onClick={copyInvite}>
                <Icon id="i-link" flat /> {t('Скопировать приглашение')}
              </button>
            ) : null}
            <button className="btn lg primary sp-play" data-autofocus data-track="rooms_wizard_enter" onClick={made ? play : back}>
              <Icon id="i-play" flat /> {t('Играть')}
            </button>
          </>
        }
      >
        <span className="hcr-wait" />
      </StagePage>
    )

  if (step === Step.Paying) {
    const cancel = () => {
      cancelHostPay()
      setStep(Step.Term)
    }
    return (
      <StagePage key="pay" scene={scene} title={what} onClose={cancel} section="room_pay">
        <div className="hcr-wait">
          <PayWait pay={hostPay.pay} track="rooms_wizard_pay" onCancel={cancel} />
        </div>
      </StagePage>
    )
  }

  if (step === Step.Making)
    return (
      <StagePage key="making" scene={scene} title={what} onClose={back} section="room_making">
        <div className="hcr-wait" aria-busy="true">
          <span className="pw-spin" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <b className="pw-h">{t('Сервер создаётся')}</b>
        </div>
      </StagePage>
    )

  if (step === Step.Kind)
    return (
      <StagePage key="kind" scene={scene} title={t('Во что играем?')} corner={<BalancePill />} onClose={back} section="room_create">
        <RoomPick
          picked={picked}
          onPick={(c) => {
            setChoice(c)
            setStep(Step.Plan)
          }}
        />
      </StagePage>
    )

  if (step === Step.Access)
    return (
      <StagePage
        key="access"
        scene={scene}
        title={t('Кто войдёт?')}
        onClose={() => setStep(Step.Plan)}
        section="room_create"
        acts={
          <button className="btn lg primary sp-play" data-autofocus onClick={() => setStep(Step.Term)}>
            {t('Дальше')}
          </button>
        }
      >
        <div className="rmw-servers" role="radiogroup" aria-label={t('Кто войдёт?')}>
          {ACCESS_OPTIONS.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={access === o.id} className={'card rmw-srv' + (access === o.id ? ' on' : '')} data-sound="nav" onClick={() => setAccess(o.id)}>
              <Icon id={o.icon} />
              <b>{o.id === 'all' ? t('Все') : o.id === 'friends' ? t('Друзья') : t('По коду')}</b>
            </button>
          ))}
        </div>
        <label className="rmw-voice">
          <Icon id={voice ? 'i-mic' : 'i-mic-off'} />
          <b>{t('Голос')}</b>
          <span className={'tgl' + (voice ? ' on' : '')} role="switch" aria-checked={voice} tabIndex={0} onClick={() => setVoice(!voice)} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), setVoice(!voice))}></span>
        </label>
      </StagePage>
    )

  if (step === Step.Own)
    return (
      <StagePage
        key="own"
        scene={scene}
        title={t('Твой сервер')}
        onClose={() => setStep(Step.Plan)}
        section="room_create"
        acts={
          <button className="btn lg primary sp-play" data-autofocus data-track="rooms_wizard_open" disabled={busy} onClick={() => void finish()}>
            {t('Открыть комнату')}
          </button>
        }
      >
        <div className="rmw-servers">
          {own.map((s) => (
            <button key={s.id} className={'card rmw-srv' + ((serverId || own[0]!.id) === s.id ? ' on' : '')} onClick={() => setServerId(s.id)}>
              <Icon id="i-server" />
              <b>{s.name}</b>
            </button>
          ))}
        </div>
        {failed ? <p className="rooms-note">{t('Не удалось открыть комнату')}</p> : null}
      </StagePage>
    )

  if (step === Step.Term && chosen)
    return (
      <StagePage
        key="term"
        scene={scene}
        title={t('Срок и оплата')}
        line={
          <>
            <span>{what}</span>
            <span>{planTitle(chosen.name, t)}</span>
            {split.kind === 'short' && split.fromBalance > 0 ? <span>{t('С баланса') + ' ' + (moneyText(split.fromBalance, split.currency) ?? '')}</span> : null}
          </>
        }
        corner={<BalancePill />}
        onClose={() => setStep(ROOM_ACCESS_STEP ? Step.Access : Step.Plan)}
        section="room_create"
        acts={
          authed ? (
            <button className="btn lg primary sp-play" data-autofocus data-track="rooms_wizard_pay" disabled={busy} onClick={() => void pay()}>
              <Icon id="i-wallet" flat /> {t('Оплатить {price}', { price: (split.kind === 'short' ? moneyText(split.due, split.currency) : payText) ?? '' })}
            </button>
          ) : (
            <button className="btn lg primary sp-play" data-autofocus data-track="rooms_wizard_login" onClick={signInForRoom}>
              <Icon id="i-login" flat /> {t('Войти и оплатить')}
            </button>
          )
        }
      >
        <div className="hcr-plan">
          <TermPick plan={chosen} months={months} onChange={(m) => setPeriod(m === 12 ? 'year' : 'month')} />
        </div>
      </StagePage>
    )

  return (
    <StagePage
      key="plan"
      scene={scene}
      title={picked.title}
      line={chosen ? <span>{planTitle(chosen.name, t)}</span> : undefined}
      corner={<BalancePill />}
      onClose={() => setStep(Step.Kind)}
      section="room_create"
      acts={
        <>
          <button className="btn lg secondary" data-track="rooms_wizard_free" onClick={toHosting}>
            {t('Попробовать бесплатно')}
          </button>
          <button className="btn lg primary sp-play" data-autofocus data-track="rooms_wizard_to_pay" disabled={!canNext} onClick={() => setStep(ROOM_ACCESS_STEP ? Step.Access : Step.Term)}>
            {t('Дальше')}
          </button>
        </>
      }
    >
      <div className="hcr-plan">
        <div className="rst-name">
          <label className={'input' + (nameBad ? ' bad' : '')}>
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
          </label>
          <LangPicker variant="field" value={lang} onPick={(c) => setLang(c)} caption={t('Язык')} />
          <Select width={150} value={version} onChange={setVersion} options={versions.map((v) => ({ value: v, label: v }))} />
          {own.length ? (
            <button className="btn md secondary" data-track="rooms_wizard_own" onClick={() => setStep(Step.Own)}>
              <Icon id="i-server" /> {t('На моём сервере ({n})', { n: own.length })}
            </button>
          ) : null}
        </div>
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
      </div>
    </StagePage>
  )
}
