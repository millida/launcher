/**
 * «Рекомендуем» (владелец 18.12.2026): самое покупаемое за 30 дней вперемешку с новинками и вещами эпик и выше,
 * через одну, а не блоками: хит, новинка, эпик+, хит… Без повторов. Остаток — по популярности.
 * Чистая функция: порядок входа служит последним тай-брейком.
 */
export interface RecipeOf<T> {
  /** Покупки за 30 дней; нет поля — 0. */
  sales: (x: T) => number
  /** Дата выхода ISO; нет — давняя. */
  released: (x: T) => string
  /** Числовая ступень редкости (больше — реже). */
  rank: (x: T) => number
  /** С какой ступени вещь считается «эпик и выше». */
  epicRank: number
  /** Сколько вещей берёт каждая из трёх очередей до остатка. */
  take?: number
}

export function recommend<T>(list: readonly T[], o: RecipeOf<T>): T[] {
  const take = o.take ?? 20
  const idx = new Map<T, number>(list.map((x, i) => [x, i]))
  const stable = (cmp: (a: T, b: T) => number) => (a: T, b: T) => cmp(a, b) || (idx.get(a)! - idx.get(b)!)
  const bySales = stable((a, b) => o.sales(b) - o.sales(a))
  const hits = [...list].filter((x) => o.sales(x) > 0).sort(bySales)
  const fresh = [...list].sort(stable((a, b) => o.released(b).localeCompare(o.released(a))))
  const epics = [...list].filter((x) => o.rank(x) >= o.epicRank).sort(stable((a, b) => o.sales(b) - o.sales(a) || o.rank(b) - o.rank(a)))
  const queues = [hits, fresh, epics].map((q) => q.slice(0, take))
  const used = new Set<T>()
  const out: T[] = []
  const pos = [0, 0, 0]
  for (let more = true; more; ) {
    more = false
    for (let k = 0; k < 3; k++) {
      const q = queues[k]!
      while (pos[k]! < q.length && used.has(q[pos[k]!]!)) pos[k]!++
      if (pos[k]! < q.length) {
        const x = q[pos[k]!++]!
        used.add(x)
        out.push(x)
        more = true
      }
    }
  }
  const rest = list.filter((x) => !used.has(x)).sort(bySales)
  return out.concat(rest)
}
