/*
 * Поиск прощает раскладку и транслит (владелец 16.12.2026: «должно предлагать миллиард вариантов»):
 * «ghbdtn» — это «привет», набранный в английской раскладке; «borya» — «боря» латиницей.
 * Модуль чистый: без React и сети.
 */

const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`"
const RU = 'йцукенгшщзхъфывапролджэячсмитьбюё'
const EN_TO_RU = new Map<string, string>([...EN].map((c, i) => [c, RU[i]!]))
const RU_TO_EN = new Map<string, string>([...RU].map((c, i) => [c, EN[i]!]))

/** Текст, набранный не в той раскладке: «ghbdtn» → «привет», «ьщвы» → «mods». Регистр сохраняется. */
export function swapLayout(s: string): string {
  const latin = /[a-z]/i.test(s)
  const map = latin ? EN_TO_RU : RU_TO_EN
  return [...s]
    .map((c) => {
      const low = c.toLowerCase()
      const out = map.get(low)
      if (!out) return c
      return c === low ? out : out.toUpperCase()
    })
    .join('')
}

const TRANSLIT: Array<[string, string]> = [
  ['shch', 'щ'],
  ['sch', 'щ'],
  ['yo', 'ё'],
  ['zh', 'ж'],
  ['kh', 'х'],
  ['ts', 'ц'],
  ['ch', 'ч'],
  ['sh', 'ш'],
  ['yu', 'ю'],
  ['ya', 'я'],
  ['ye', 'е'],
  ['a', 'а'],
  ['b', 'б'],
  ['c', 'к'],
  ['d', 'д'],
  ['e', 'е'],
  ['f', 'ф'],
  ['g', 'г'],
  ['h', 'х'],
  ['i', 'и'],
  ['j', 'й'],
  ['k', 'к'],
  ['l', 'л'],
  ['m', 'м'],
  ['n', 'н'],
  ['o', 'о'],
  ['p', 'п'],
  ['q', 'к'],
  ['r', 'р'],
  ['s', 'с'],
  ['t', 'т'],
  ['u', 'у'],
  ['v', 'в'],
  ['w', 'в'],
  ['x', 'кс'],
  ['y', 'ы'],
  ['z', 'з'],
]

/** Латиница русским звучанием: «borya» → «боря», «shaderi» → «шадери». Не латиница — как есть. */
export function translitRu(s: string): string {
  const low = s.toLowerCase()
  if (!/^[a-z0-9 \-']+$/.test(low)) return s
  let out = ''
  for (let i = 0; i < low.length; ) {
    const hit = TRANSLIT.find(([lat]) => low.startsWith(lat, i))
    if (hit) {
      out += hit[1]
      i += hit[0].length
    } else {
      out += low[i]
      i += 1
    }
  }
  return out
}

/**
 * Что ещё искать, кроме набранного: другая раскладка и транслит. Только для запроса без кириллицы
 * (или без латиницы — для раскладки обратно), без повторов и без исходного текста.
 */
export function searchVariants(q: string): string[] {
  const s = q.trim()
  if (s.length < 2) return []
  const out: string[] = []
  const add = (v: string) => {
    const x = v.trim()
    if (x && x.toLowerCase() !== s.toLowerCase() && !out.includes(x)) out.push(x)
  }
  const latinOnly = /^[a-z0-9 \-'[\];,.`]+$/i.test(s) && /[a-z]/i.test(s)
  const cyrOnly = /^[а-яё0-9 \-]+$/i.test(s) && /[а-яё]/i.test(s)
  if (latinOnly) {
    add(swapLayout(s))
    add(translitRu(s))
  } else if (cyrOnly) add(swapLayout(s))
  return out
}
