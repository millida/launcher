import { useEffect, useMemo, useState } from 'react'
import type { ShopPack } from '../../lib/rubies'
import { loadGap, type GapOffer, type GapTarget } from '../../lib/gapPay'
import { itemPayKopecks, packFor } from '../../lib/nyPay'
import { accountCurrency, affords, rubyQuote, shortfallFor, useMoney } from '../../lib/useMoney'
import { formatMoney, isQuote } from '../../lib/money'

export interface PackGap {
  pack: ShopPack
  /** Сумма, которую попросит касса: недостающее до цены пакета, не меньше минимального пополнения. */
  sum: string
}

/** Пакет под нехватку рубинов: тот же, что возьмёт служба. null — счёт не в рублях или пакетов нет. */
export function packGap(packs: readonly ShopPack[], short: number): PackGap | null {
  const pack = short > 0 && accountCurrency() === 'RUB' ? packFor(packs, short) : null
  if (!pack) return null
  const quote = rubyQuote(pack.code)
  const charge = quote && isQuote(quote) && quote.displayCurrency === 'RUB' ? quote.chargeKopecks : pack.kopecks
  return { pack, sum: formatMoney(itemPayKopecks(charge, shortfallFor(quote)?.missingKopecks ?? null, affords(quote) === true), 'RUB') }
}

/** Сколько рублей на кнопке «Докупить»: сумма службы, а без её ответа — пакета. null — рубинов хватает или считать не из чего. */
export function useGapSum(target: GapTarget | null, price: number, balance: number, packs: readonly ShopPack[]): { short: number; sum: string } | null {
  useMoney()
  const short = target ? Math.max(0, price - balance) : 0
  const key = target ? JSON.stringify(target) + price : ''
  const [offer, setOffer] = useState<{ key: string; offer: GapOffer } | null>(null)
  useEffect(() => {
    if (!short || !target) return
    let alive = true
    void loadGap(target).then((q) => alive && q?.offer && q.price === price && setOffer({ key, offer: q.offer }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, short])
  const own = useMemo(() => packGap(packs, short), [packs, short])
  const sum = offer?.key === key ? offer.offer.sum : own?.sum
  return short && sum ? { short, sum } : null
}
