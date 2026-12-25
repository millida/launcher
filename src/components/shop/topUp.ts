import { apiErrorText } from '../../lib/apiError'
import { topUpConflictText } from '../../lib/eventErrors'
import { loadCosmeticOwned } from '../../lib/gameProfile'
import { completeFragments, loadBalance, loadWorkshop, type ItemRef } from '../../lib/rubies'
import { purchaseFlow } from '../../lib/purchaseTrack'
import { uiConfirm } from '../../state/confirm'
import { showToast, useUi } from '../../state/ui'
import { rememberTopUpReturn } from './almostDone'
import { openPackNeed } from './packNeed'
import { word } from './rarity'
import { intlTag, t } from '../../i18n'

export interface TopUpProgress {
  have: number
  need: number
}

export interface TopUpOpts {
  balance?: number | null
  from?: 'shop' | 'wardrobe'
}

interface Quote {
  price: number
  progress?: TopUpProgress
}

const fmt = (n: number) => n.toLocaleString(intlTag())

const askText = (name: string, q: Quote) =>
  q.progress
    ? t('«{name}»: {have}/{need}, не хватает {n}. Докупить остаток за {price} {word}? Вещь станет твоей навсегда.', {
        name,
        have: q.progress.have,
        need: q.progress.need,
        n: Math.max(0, q.progress.need - q.progress.have),
        price: fmt(q.price),
        word: word(q.price),
      })
    : t('{name}: докупить недостающие фрагменты за {price} {word}', { name, price: fmt(q.price), word: word(q.price) })

export const topUpPaysOff = (topUp: number, whole: number | null | undefined): boolean => whole == null || topUp < whole

async function freshQuote(code: string): Promise<Quote | 'gone' | null> {
  const w = await loadWorkshop().catch(() => null)
  if (!w) return null
  const f = w.fragments?.find((x) => x.item.code === code)
  if (!f) return 'gone'
  return f.topUp && f.topUp > 0 && f.buyable !== false ? { price: f.topUp, progress: { have: f.have, need: f.need } } : null
}

const isOwned = (code: string) =>
  loadCosmeticOwned()
    .then((o) => o.items.includes(code))
    .catch(() => false)

const freshBalance = () =>
  loadBalance()
    .then((b) => b.balance)
    .catch(() => null)

async function offerRubies(item: { code: string; name: string }, price: number, balance: number): Promise<void> {
  const short = price - balance
  const go = await uiConfirm(
    t('Не хватает {n} {word}: на балансе {balance}, докупка стоит {price}. Пополни рубины — потом вернёшься к этой вещи.', {
      n: fmt(short),
      word: word(short),
      balance: fmt(balance),
      price: fmt(price),
    }),
    { title: t('Не хватает рубинов'), confirmLabel: t('Пополнить'), cancelLabel: t('Не сейчас'), danger: false },
  )
  if (!go) return
  const ui = useUi.getState()
  rememberTopUpReturn({ code: item.code, name: item.name, price, from: ui.screen === 'skins' ? 'wardrobe' : 'shop' })
  if (ui.screen !== 'rubies') ui.setScreen('rubies')
  openPackNeed({ target: price, title: t('на «{name}»', { name: item.name }), from: 'almost' })
}

export async function topUpFragments(
  item: { code: string; name: string },
  price: number,
  progress?: TopUpProgress,
  opts: TopUpOpts = {},
): Promise<{ balance: number; granted: ItemRef[] } | null> {
  const guided = !!opts.from
  const result = purchaseFlow('fragments', item.code, price, 'rubies')
  if (guided && opts.balance != null && opts.balance < price) {
    result(false, 'insufficient')
    await offerRubies(item, price, opts.balance)
    return null
  }
  let quote: Quote = { price, progress }
  let changed = false
  for (;;) {
    const ok = await uiConfirm(askText(item.name, quote), {
      title: changed ? t('Цена докупки изменилась') : t('Докупить фрагменты'),
      confirmLabel: t('Докупить'),
      cancelLabel: t('Не сейчас'),
      danger: false,
    })
    if (!ok) {
      result(false, 'cancel')
      return null
    }
    try {
      const res = await completeFragments(item.code, quote.price)
      result(true)
      return res
    } catch (e) {
      const [now, balance] = guided ? await Promise.all([freshQuote(item.code), freshBalance()]) : [null, null]
      if (now === 'gone' && balance !== null && (await isOwned(item.code))) {
        result(true)
        return { balance, granted: [] }
      }
      if (now && now !== 'gone' && balance !== null && balance < now.price) {
        result(false, 'insufficient')
        await offerRubies(item, now.price, balance)
        return null
      }
      if (!changed && now && now !== 'gone' && (now.price !== quote.price || now.progress?.have !== quote.progress?.have)) {
        quote = now
        changed = true
        continue
      }
      result(false, 'error', e)
      showToast(topUpConflictText(e) ?? apiErrorText(e, t('Магазин не ответил, попробуй позже')), 'error')
      return null
    }
  }
}
