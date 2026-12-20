/**
 * Расцветки в окне вещи (20.12.2026). Окно открывалось на первой расцветке каталога, а не на нажатой:
 * игрок жал «Олений ободок, тёмно-коричневый» за ◆90 с ночного рынка, а окно предлагало чёрный
 * за ◆150 по цене гардероба. Рубинов на чёрный не хватало, и кнопка становилась «Купить · 100 ₽»
 * с QR, хотя на нажатую вещь рубинов хватало. Теперь окно открывается на нажатой расцветке.
 */

/**
 * Кружки расцветок в порядке каталога и место нажатой среди них. Нажатая есть всегда (её цену уже
 * знает карточка); остальные — только с ценой службы. Нажатой нет в каталоге — ею считается первая.
 * Одна расцветка — кружков нет.
 */
export function itemTones<W extends { id: string }, T>(
  ways: readonly W[],
  cardCode: string,
  priceOf: (way: W) => number | null | undefined,
  make: (way: W, price: number | null) => T,
): { tones: T[] | undefined; toneAt: number } {
  const cardAt = Math.max(0, ways.findIndex((w) => w.id === cardCode))
  const list: T[] = []
  let toneAt = 0
  ways.forEach((way, i) => {
    if (i === cardAt) {
      toneAt = list.length
      list.push(make(way, null))
      return
    }
    const price = priceOf(way)
    if (price == null) return
    list.push(make(way, price))
  })
  return list.length > 1 ? { tones: list, toneAt } : { tones: undefined, toneAt: 0 }
}

/** Какую расцветку показывает окно: выбранную кружком, иначе ту, с которой его открыли. */
export function shownTone(spec: { tones?: readonly unknown[]; toneAt?: number } | null | undefined, picked: number | null): number {
  const n = spec?.tones?.length ?? 0
  const at = picked ?? spec?.toneAt ?? 0
  return Number.isInteger(at) && at >= 0 && at < n ? at : 0
}
