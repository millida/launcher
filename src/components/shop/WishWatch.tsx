import { useEffect } from 'react'
import { hasMillidaAccount } from '../../lib/api'
import { loadShopDay, type ShopDay } from '../../lib/rubies'
import { openShopAt } from '../../lib/openShopAt'
import { showToast } from '../../state/ui'
import { t } from '../../i18n'
import { CAT_OF, catAnchor } from './wardrobeLayout'
import { shopCards } from './wish'

/**
 * Вещь из «Хочу» появилась на витрине или ярмарке — сказать один раз (ТЗ нового года, раздел 9:
 * пожелания из письма эльфам попадают в «Хочу», «игрок получит уведомление, когда вещь появится»).
 * Один запрос магазина после простоя; про ту же вещь в тот же день витрины второй раз не говорим.
 */
const SEEN_KEY = 'm-wish-seen'

interface Seen {
  day: string
  codes: string[]
}

function readSeen(): Seen {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null') as Seen | null
    return v && typeof v.day === 'string' && Array.isArray(v.codes) ? v : { day: '', codes: [] }
  } catch {
    return { day: '', codes: [] }
  }
}

function writeSeen(seen: Seen) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen))
  } catch {
    /* без хранилища скажем ещё раз при следующем запуске — не беда */
  }
}

/** Новые для игрока вещи из «Хочу» на сегодняшней витрине: имя первой и сколько всего. */
export function freshWishes(day: ShopDay, seen: Seen): { names: string[]; codes: string[]; slots: string[]; dayKey: string } {
  const dayKey = day.day.refreshAt
  const known = new Set(seen.day === dayKey ? seen.codes : [])
  const wished = new Set(day.wishlist)
  const hits = shopCards(day).filter(([c]) => wished.has(c.item.code) && !c.owned && !known.has(c.item.code))
  const codes = [...new Set(hits.map(([c]) => c.item.code))]
  const items = codes.map((code) => hits.find(([c]) => c.item.code === code)![0].item)
  return { names: items.map((it) => it.name), codes, slots: items.map((it) => it.slot), dayKey }
}

export default function WishWatch() {
  useEffect(() => {
    if (!hasMillidaAccount()) return
    let alive = true
    loadShopDay()
      .then((day) => {
        if (!alive || !day.wishlist?.length) return
        const seen = readSeen()
        const fresh = freshWishes(day, seen)
        if (!fresh.codes.length) return
        writeSeen({ day: fresh.dayKey, codes: [...(seen.day === fresh.dayKey ? seen.codes : []), ...fresh.codes] })
        const text =
          fresh.names.length === 1
            ? t('Вещь из «Хочу» сегодня в магазине: {name}', { name: fresh.names[0]! })
            : t('Вещей из «Хочу» сегодня в магазине: {n}', { n: fresh.names.length })
        const cat = CAT_OF[fresh.slots[0]!]
        showToast(text, 'ok', false, { label: t('Открыть'), run: () => openShopAt(cat ? catAnchor(cat) : 'shop-items') })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])
  return null
}
