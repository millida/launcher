import { TierMark } from '../TierMark'
import { ModalX } from '../ModalX'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { playUiSound } from '../../lib/uiSound'
import { wearNow } from '../../state/wearIntent'
import { intlTag, useT } from '../../i18n'
import { plural } from '../../lib/format'
import { shownTone } from './sheetTones'

/**
 * Одно окно подтверждения на любую покупку магазина (ТЗ v3, 06.10.2026):
 * вещь, набор, ящик, пакет, PLUS. Большая картинка того, что получишь, кнопка
 * с ценой и «Отмена». После оплаты в том же окне — результат (набор на
 * персонаже со вспышкой, рубины досчитываются), потом окно закрывается само.
 *
 * `run` бросает ошибку — окно закрывается, ошибку показывает вызвавший (тост).
 * `run` вернул `null` — окно просто закрывается: результат покажет другой
 * экран (открытие ящика, страница оплаты PLUS).
 */
export interface SheetDone {
  /** Что показать после покупки; без него — та же картинка со вспышкой. */
  art?: ReactNode
  /** Рубины досчитываются от `from` до `to`. */
  rubies?: { from: number; to: number }
  /** «Надеть» под результатом. */
  onWear?: () => void
  /** «Ещё к этому» рядом с «Надеть»: связанная вещь той же коллекции; окно не закрывается само. */
  more?: { label: ReactNode; onClick: () => void }
  /** Следующее предложение под результатом (например, «Второй шаг» после первой оплаты): окно не закрывается само. */
  next?: { label: ReactNode; onClick: () => void }
}

export interface SheetSpec {
  /** Метка для замеров: set / item / case / pack / plus / topup. */
  kind: string
  art: ReactNode
  /** Имя одной строкой (можно не давать, если картинка говорит сама). */
  name?: string
  /** Цвет подложки картинки. */
  tone?: string
  /** Содержимое главной кнопки: «Купить ◆1020», «199 ₽», «PLUS 299 ₽». */
  confirm: ReactNode
  /** Своя вещь: 'on' — «Надеть», зелёная; 'off' — «Снять», тёмная. */
  wear?: 'on' | 'off'
  run: () => Promise<SheetDone | null>
  /** Второй вариант под кнопками. */
  extra?: ReactNode
  /** Поле над кнопками (записка к подарку). */
  note?: ReactNode
  /** Выбор из нескольких вариантов бок о бок (PLUS / Diamond): у каждого своя картинка и кнопка. */
  choices?: { key: string; /** Тариф: главная кнопка красится в его цвет. */ tier?: 'PLUS' | 'DIAMOND'; art: ReactNode; confirm: ReactNode; tone?: string; run: () => Promise<SheetDone | null> }[]
  /** Закрыли, не нажав главную кнопку (замер воронки). */
  onCancel?: () => void
  /** «Подарить» рядом с главной кнопкой: окно закрывается и открывается выбор друга. */
  gift?: () => void
  /** «Подарить» с подписью, отдельной строкой под главной кнопкой. */
  giftWide?: boolean
  /** Расцветки вещи: кружки под картинкой, выбранная подменяет картинку, имя, кнопку, покупку и подарок. */
  tones?: SheetTone[]
  /** Код вещи: рядом с «Купить» появляется «Примерить» — вещь встаёт на фигуру в гардеробе. */
  tryCode?: string
  /** Цена вещи в рубинах строкой под именем; у другой расцветки рядом видна прежняя. */
  price?: number
  /** Цена до скидки: зачёркнута рядом с новой. */
  was?: number
  /** Рубинов не хватает: сколько, метка нажатия и выбор пакета второй кнопкой. */
  gap?: { short: number; track: string; packs: () => void }
  /** С какой расцветки окно открывается: та, что нажали на карточке. Без неё — первая. */
  toneAt?: number
}

export interface SheetTone {
  color: string | null
  title: string
  view: () => Pick<SheetSpec, 'art' | 'name' | 'confirm' | 'run' | 'gift' | 'tryCode' | 'price' | 'was' | 'gap'>
}

interface SheetState {
  spec: SheetSpec | null
  open: (spec: SheetSpec) => void
  close: () => void
}

export const useBuySheet = create<SheetState>((set) => ({
  spec: null,
  open: (spec) => set({ spec }),
  close: () => set({ spec: null }),
}))

export const openSheet = (spec: SheetSpec) => useBuySheet.getState().open(spec)

/** Не хватает рубинов: чего и за сколько докупить. Никогда не «Купить»: люди не ждали рублей и закрывали оплату (24.12.2026). */
export function GapLabel({ short, sum }: { short: number; sum: string }) {
  const t = useT()
  const v = { n: short.toLocaleString(intlTag()), sum }
  return <span>{plural(short, t('Докупить {n} рубин за {sum}', v), t('Докупить {n} рубина за {sum}', v), t('Докупить {n} рубинов за {sum}', v))}</span>
}

/** «Купить ◆1 020» — главная кнопка покупки за рубины. */
export function BuyLabel({ verb, price }: { verb?: string; price: number }) {
  const t = useT()
  return (
    <>
      {verb ?? t('Купить')}
      <Ruby size={18} />
      {price.toLocaleString(intlTag())}
    </>
  )
}

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Число рубинов досчитывается до нового баланса за ~0,9 с. */
function CountUp({ from, to }: { from: number; to: number }) {
  const [n, setN] = useState(reduced() ? to : from)
  useEffect(() => {
    if (reduced()) return setN(to)
    const start = performance.now()
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 900)
      setN(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [from, to])
  return (
    <span className="bs-count">
      <Ruby size={44} />
      <b>{n.toLocaleString(intlTag())}</b>
    </span>
  )
}

/** Сколько висит результат, если человек его не трогает. */
const DONE_MS = 2600

export function BuySheetHost() {
  const asked = useBuySheet((s) => s.spec)
  // Кружок, выбранный в этом окне; новое окно открывается на своей расцветке (toneAt), без кадра чужой.
  const [picked, setPicked] = useState<{ of: SheetSpec; i: number; was?: number } | null>(null)
  const tone = shownTone(asked, picked && picked.of === asked ? picked.i : null)
  const setTone = (i: number) => asked && setPicked({ of: asked, i, was: spec?.price })
  const toneView = asked?.tones?.[tone]?.view()
  const spec = asked && toneView ? { ...asked, ...toneView } : asked
  const shut = useBuySheet((s) => s.close)
  const [phase, setPhase] = useState<'ask' | 'busy' | 'done'>('ask')
  const [done, setDone] = useState<SheetDone | null>(null)
  const t = useT()
  const hold = useRef(false)
  const timer = useRef(0)

  useEffect(() => {
    setPhase('ask')
    setDone(null)
    hold.current = false
    window.clearTimeout(timer.current)
  }, [asked])

  useEffect(() => {
    if (!spec) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (phase === 'ask') spec.onCancel?.()
      if (phase !== 'busy') shut()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [spec, phase, shut])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  if (!spec) return null

  const close = () => {
    if (phase === 'ask') spec.onCancel?.()
    shut()
  }

  const autoClose = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      if (hold.current) return autoClose()
      shut()
    }, DONE_MS)
  }

  const buy = async (run: () => Promise<SheetDone | null> = spec.run) => {
    if (phase !== 'ask') return
    setPhase('busy')
    try {
      const res = await run()
      if (useBuySheet.getState().spec !== asked) return
      if (!res) return shut()
      playUiSound('success')
      setDone(res)
      setPhase('done')
      if (!res.next && !res.more) autoClose()
    } catch {
      if (useBuySheet.getState().spec === asked) shut()
    }
  }

  const isDone = phase === 'done'
  // Другая расцветка: рядом её прежний выбор, а под скидкой — своя цена до скидки.
  const moved = !!picked && picked.of === asked && !!picked.was && picked.was !== spec.price
  const was = spec.was ?? (moved ? picked!.was! : 0)
  const giftInRow = !!spec.gift && !spec.giftWide
  const giftButton = (cls: string, label: boolean) => (
    <button
      className={'btn lg secondary ' + cls}
      disabled={phase === 'busy'}
      aria-label={t('Подарить')}
      title={label ? undefined : t('Подарить')}
      data-track={'sheet_gift_' + spec.kind}
      onClick={() => {
        const gift = spec.gift
        shut()
        gift?.()
      }}
    >
      <Icon id="i-gift" />
      {label ? t('Подарить') : null}
    </button>
  )
  return createPortal(
    <div className="modal-bg open vis bs-bg" onClick={() => phase !== 'busy' && close()}>
      <div
        className={'modal bs' + (isDone ? ' is-done' : '') + (spec.choices ? ' is-choice' : '')}
        role="dialog"
        aria-label={spec.name || t('Покупка')}
        data-kind={'sheet_' + spec.kind}
        style={spec.tone ? { ['--sh-tone' as string]: spec.tone } : undefined}
        onClick={(e) => e.stopPropagation()}
        onPointerEnter={() => (hold.current = true)}
        onPointerLeave={() => (hold.current = false)}
      >
        <ModalX onClick={close} disabled={phase === 'busy'} />
        {spec.kind === 'plus' && spec.choices?.[0]?.tier ? <span className="mk-px-ring bs-tier-ring" data-tier={spec.choices[0].tier} aria-hidden="true" /> : null}
        {spec.choices && !isDone ? (
          <div className="bs-choices">
            {spec.choices.map((c) => (
              <div key={c.key} className="bs-choice" style={c.tone ? { ['--sh-tone' as string]: c.tone } : undefined}>
                <div className="bs-art">{c.art}</div>
                <button className={'btn lg primary bs-buy' + (spec.kind === 'plus' ? ' pv-main is-' + (c.tier ? c.tier.toLowerCase() : c.key) : '')} disabled={phase === 'busy'} data-track={'sheet_buy_' + spec.kind + '_' + c.key} onClick={() => void buy(c.run)}>
                  {phase === 'busy' ? <span className="bs-spin" aria-label={t('Ждём')} /> : spec.kind === 'plus' ? <><TierMark tier={(c.tier ?? (c.key === 'diamond' ? 'DIAMOND' : 'PLUS')) === 'DIAMOND' ? 'DIAMOND' : 'PLUS'} size={30} white />{c.confirm}</> : c.confirm}
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="bs-art" hidden={!!spec.choices && !isDone}>
          {isDone && done?.rubies ? <CountUp from={done.rubies.from} to={done.rubies.to} /> : isDone && done?.art ? done.art : spec.art}
          {isDone ? (
            <>
              <i className="bs-flash" aria-hidden="true" />
              <span className="bs-ok" aria-label={t('Готово')}>
                <Icon id="i-check" />
              </span>
            </>
          ) : null}
        </div>
        {spec.tones && spec.tones.length > 1 && !isDone ? (
          <div className="bs-tones" role="radiogroup" aria-label={t('Расцветка')}>
            {spec.tones.map((x, i) => (
              <button
                key={i}
                role="radio"
                aria-checked={i === tone}
                aria-label={x.title}
                title={x.title}
                className={'bs-tone' + (i === tone ? ' on' : '')}
                style={x.color ? { background: '#' + x.color } : undefined}
                disabled={phase === 'busy'}
                data-track={'sheet_tone_' + spec.kind}
                onClick={() => setTone(i)}
              />
            ))}
          </div>
        ) : null}
        {spec.name && !spec.choices ? <b className="bs-name">{spec.name}</b> : null}
        {spec.price && !isDone ? (
          <span key={spec.price} className={'bs-price' + (moved ? ' is-new' : '')} aria-live="polite">
            <Ruby size={20} />
            <b>{spec.price.toLocaleString(intlTag())}</b>
            {was ? <s>{was.toLocaleString(intlTag())}</s> : null}
            {spec.gap ? <em>{t('не хватает {n}', { n: spec.gap.short.toLocaleString(intlTag()) })}</em> : null}
          </span>
        ) : null}
        {!isDone && spec.note ? <div className="bs-note">{spec.note}</div> : null}
        <div className={'bs-acts' + (giftInRow && !isDone ? ' has-gift' : '') + (spec.gap && !isDone ? ' is-gap' : '')}>
          {isDone ? (
            done?.onWear ? (
              <>
                <button className="btn lg primary wear-on" data-track={'sheet_wear_' + spec.kind} onClick={() => (close(), done.onWear?.())}>
                  {t('Надеть')}
                </button>
                {done.more ? (
                  <button className="btn lg secondary" data-track={'sheet_more_' + spec.kind} onClick={() => (close(), done.more?.onClick())}>
                    {done.more.label}
                  </button>
                ) : null}
              </>
            ) : done?.next ? (
              <>
                <button className="btn lg primary" data-track={'sheet_next_' + spec.kind} onClick={() => (close(), done.next?.onClick())}>
                  {done.next.label}
                </button>
                <button className="btn lg secondary" data-track={'sheet_ok_' + spec.kind} onClick={close}>
                  {t('Ок')}
                </button>
              </>
            ) : (
              <button className="btn lg primary" data-track={'sheet_ok_' + spec.kind} onClick={close}>
                {t('Ок')}
              </button>
            )
          ) : (
            <>
              {spec.choices ? null : (
                <button className={'btn lg bs-buy ' + (spec.wear === 'off' ? 'secondary' : spec.wear ? 'primary wear-on' : spec.gap ? 'primary bs-gap' : 'primary')} disabled={phase === 'busy'} data-track={spec.gap?.track ?? 'sheet_buy_' + spec.kind} onClick={() => void buy()}>
                  {phase === 'busy' ? <span className="bs-spin" aria-label={t('Ждём')} /> : spec.confirm}
                </button>
              )}
              {giftInRow ? giftButton('bs-gift', !!spec.choices) : null}
              {spec.gap ? (
                <button className="btn lg secondary" disabled={phase === 'busy'} data-track="buy_gap_packs" onClick={() => (shut(), spec.gap?.packs())}>
                  <Ruby size={20} />
                  {t('Пакеты')}
                </button>
              ) : null}
              {spec.tryCode ? (
                <button
                  className="btn lg secondary bs-try"
                  disabled={phase === 'busy'}
                  data-track={'sheet_try_' + spec.kind}
                  onClick={() => {
                    const code = spec.tryCode!
                    shut()
                    wearNow([{ code }])
                  }}
                >
                  <Icon id="i-shirt" />
                  {t('Примерить')}
                </button>
              ) : null}
            </>
          )}
        </div>
        {!isDone && spec.gift && spec.giftWide ? giftButton('bs-gift-wide', true) : null}
        {!isDone && spec.extra ? <div className="bs-extra">{spec.extra}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
