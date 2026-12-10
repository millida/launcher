import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { api, hasMillidaAccount, openExt } from '../../lib/api'
import { SECRETS_CHANGED_EVENT } from '../../lib/secure'
import { moneyText, refreshMoney, showMoneyError } from '../../lib/useMoney'
import { getLocale } from '../../i18n'
import { moneyShortfall } from '../../lib/money'
import { loadPlanViews, type PlanView } from '../../lib/hostingPlans'
import { marketFit, type PlanMode } from '../../lib/hostingPlanNorms'
import { FromPrice, PlanFit, planBlockSrc } from '../hosting/PlanFit'
import { TermPick, termPay } from '../hosting/TermPick'
import { apiErrorText } from '../../lib/apiError'
import { track } from '../../lib/telemetry'
import { quickJoin } from '../../lib/joinServer'
import { roomNameProfane } from '../../lib/roomName'
import { orderRoomServer, openRoomWhenUp, siteOrderUrl, type OrderedServer, type RoomOrder } from '../../lib/roomOrder'
import { uiConfirm } from '../../state/confirm'
import { showToast } from '../../state/ui'
import { signInForRoom } from '../../lib/roomLink'
import { Flag } from './RoomsBrowser'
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

const SLOTS = [2, 4, 8, 16, 30]
const LANGS = ['ru', 'en', 'uk', 'kk']
/** Версии хостинга по умолчанию — для обычного выживания и случайной карты. */
const BASE_VERSIONS = ['1.21.11', '1.21.4', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5']
const RELEASE = /^\d+\.\d+(\.\d+)?$/
const byVersionDesc = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true })
export const WIZARD_KEY = 'm-room-wizard'

/** Шаги мастера: во что играем → название и версия → тариф → срок и оплата → сервер встаёт → комната открыта; свой сервер — сбоку. */
const Step = { Kind: 0, Plan: 1, Name: 2, Term: 3, Making: 4, Done: 5, Own: 6 } as const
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
    return d.step === Step.Making || d.step === Step.Done ? null : d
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
  const [lang, setLang] = useState(draft?.lang ?? (LANGS.includes(getLocale()) ? getLocale() : 'ru'))
  const [plans, setPlans] = useState<PlanView[] | null>(null)
  const [period, setPeriod] = useState<'month' | 'year'>(draft?.period ?? 'year')
  const [crossplay, setCrossplay] = useState(draft?.crossplay ?? false)
  const [planCode, setPlanCode] = useState(draft?.planCode ?? '')
  const [seeking, setSeeking] = useState<number | null>(null)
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
    api<{ searching?: number }>('/rooms/demand')
      .then((d) => live && setSeeking(Number(d?.searching) || null))
      .catch(() => {})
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

  /** Оплата — заказ хостинга с кошелька Millida, как «Новый сервер»; нехватка денег — тот же заказ на сайте. */
  const pay = async () => {
    if (!order || !chosen || busy) return
    if (!hasMillidaAccount()) {
      signInForRoom()
      return
    }
    const ok = await uiConfirm(t('{price} спишем с кошелька Millida.', { price: payText }), {
      title: t('Тариф «{name}»', { name: chosen.name }),
      confirmLabel: t('Оплатить {price}', { price: payText }),
      danger: false,
    })
    if (!ok) return
    setBusy(true)
    setFailed(false)
    track('store_open', { where: 'rooms_create', plan: chosen.code })
    let srv: OrderedServer
    try {
      srv = await orderRoomServer(order)
    } catch (e) {
      setBusy(false)
      if (moneyShortfall(e)) {
        void refreshMoney()
        const url = siteOrderUrl(order)
        if (url) openExt(url)
        else showMoneyError(e)
      } else showToast(apiErrorText(e, t('Не получилось — попробуй ещё раз')), 'error')
      return
    }
    dropDraft()
    setBusy(false)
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
  const canNext = step === Step.Kind ? !!picked : step === Step.Name ? name.trim().length >= 3 && !nameBad && !!version : step === Step.Plan ? !!chosen : true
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

  return (
    <div className={'rmw' + (step === Step.Kind ? ' fill' : '')}>
      {step !== Step.Own ? (
        <div className="rmw-steps" aria-hidden="true">
          {[Step.Kind, Step.Plan, Step.Name, Step.Term].map((n) => (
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

      {step === Step.Name ? (
        <>
          <b className="rmw-h">{t('Название и версия')}</b>
          <label className={'rooms-field' + (nameBad ? ' bad' : '')}>
            <span>{t('Название')}</span>
            <span className="input">
              <input value={name} maxLength={32} onChange={(e) => setName(e.target.value)} placeholder={t('Моя комната')} aria-invalid={nameBad} autoFocus />
            </span>
            {nameBad ? <i>{t('Выбери другое название')}</i> : null}
          </label>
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

      {step === Step.Plan ? (
        <>
          <b className="rmw-h">{t('Новый сервер для комнаты')}</b>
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
          />
            {seeking ? (
              <p className="rmw-seek">
                <i aria-hidden="true" />
                {t('Сейчас ищут комнату: {n}', { n: seeking })}
              </p>
            ) : null}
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
          <div className="rmw-total">
            <span>{t('К оплате')}</span>
            <b>{payText}</b>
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
        <button className="btn md secondary" onClick={step === Step.Kind ? back : () => setStep(step === Step.Own ? Step.Plan : ((step - 1) as Step))}>
          <Icon id="i-chev-l" />
          {t('Назад')}
        </button>
        {step === Step.Kind ? (
          <div className="rmw-fit" aria-live="polite">
            <div className="segs" role="group" aria-label={t('Сколько вас')}>
              {SLOTS.map((n) => (
                <button key={n} className={'seg' + (slots === n ? ' on' : '')} aria-pressed={slots === n} data-track="rooms_wizard_slots" onClick={() => setSlots(n)}>
                  <Icon id="i-users" />
                  {n === 30 ? '30+' : n}
                </button>
              ))}
            </div>
            {fitPlan ? (
              <span className="rmw-fit-plan">
                <img src={planBlockSrc(fitPlan.code)} alt="" width={28} height={28} />
                <span>
                  <i>{t('Подойдёт')}</i>
                  <b>
                    {fitPlan.name} <FromPrice p={fitPlan} big={false} />
                  </b>
                </span>
              </span>
            ) : (
              <span className="rmw-fit-plan rooms-skel" aria-hidden="true" />
            )}
          </div>
        ) : null}
        {step === Step.Kind || step === Step.Name || step === Step.Plan ? (
          <button className="btn md primary rmw-next" disabled={!canNext} onClick={() => setStep((step + 1) as Step)}>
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
