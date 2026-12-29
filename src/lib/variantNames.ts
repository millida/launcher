/**
 * Вещь-расцветка (модель v3.1, решение владельца 24.09.2026, 19:37): каждая
 * расцветка — отдельная вещь со своим именем, рангом и ценой, своя карточка в
 * магазине и в гардеробе. Код — «КОД~имя» у вещей с двумя и больше
 * расцветками (базовая тоже), иначе код самой вещи.
 *
 * Имя: базовая — имя вещи, остальные — имя вещи + существительное в
 * родительном падеже по цвету («Плащ заката»). Служба присылает своё имя
 * (variants[].title); здесь — зеркало variants.catalog.ts службы для старой
 * службы и демо.
 */

export const VARIANT_SEP = '~'

const TITLE_WORDS: [RegExp, string][] = [
  [/rainbow/, 'радуги'],
  [/prism|chroma/, 'призмы'],
  [/galaxy|cosmic|space|star/, 'галактики'],
  [/holo/, 'голограммы'],
  [/aurora/, 'северного сияния'],
  [/void/, 'пустоты'],
  [/aether/, 'эфира'],
  [/herobrine/, 'Херобрина'],
  [/wither/, 'иссушения'],
  [/(^|_)ender|end($|_)/, 'Края'],
  [/portal/, 'портала'],
  [/soul/, 'душ'],
  [/magma|lava/, 'магмы'],
  [/fire|flame|blaze/, 'огня'],
  [/(^|_)ice($|_)|frost|snow/, 'инея'],
  [/lightning|thunder|storm/, 'грозы'],
  [/neon/, 'неона'],
  [/glow|light($|_)/, 'сияния'],
  [/blood/, 'крови'],
  [/acid|toxic|poison/, 'яда'],
  [/diamond/, 'алмаза'],
  [/emerald/, 'изумруда'],
  [/amethyst/, 'аметиста'],
  [/netherite/, 'незерита'],
  [/obsidian/, 'обсидиана'],
  [/copper/, 'меди'],
  [/iron|silver|steel/, 'луны'],
  [/gold/, 'солнца'],
  [/crimson|scarlet|ruby/, 'багрянца'],
  [/red/, 'заката'],
  [/orange|amber/, 'пламени'],
  [/yellow|lemon/, 'полудня'],
  [/lime/, 'лайма'],
  [/green|mint|forest/, 'леса'],
  [/teal|cyan|aqua|turquoise/, 'лагуны'],
  [/light_blue|sky/, 'неба'],
  [/navy|dark_blue/, 'шторма'],
  [/blue/, 'глубин'],
  [/purple|violet|lavender/, 'сумерек'],
  [/magenta|pink|rose/, 'сакуры'],
  [/white|pearl/, 'снега'],
  [/black|dark|shadow/, 'ночи'],
  [/gray|grey|ash/, 'пепла'],
  [/brown|wood|choco/, 'коры'],
]

const TITLE_SPARE = ['рассвета', 'бури', 'тумана', 'прилива', 'полуночи', 'грёз', 'вьюги', 'зари', 'миража', 'эха', 'бездны', 'зенита']

// Слова-хвосты, которые служба дописывает расцветке («Простой плащ глубин», «Броня рыцаря заката»): красивая
// цепочка исчерпывается, и «синий» читается как «глубин». Для цвета, который мы знаем, хвост заменяется прилагательным.
const GENERATED_TAIL = new Set([...TITLE_WORDS.map(([, w]) => w), ...TITLE_SPARE])

/** Основные цвета: мужской род; женский и средний образуются окончанием. */
const COLOR_ADJ: Record<string, string> = {
  black: 'чёрный', white: 'белый', red: 'красный', blue: 'синий', green: 'зелёный', yellow: 'жёлтый', orange: 'оранжевый',
  purple: 'фиолетовый', violet: 'фиолетовый', pink: 'розовый', brown: 'коричневый', gray: 'серый', grey: 'серый', gold: 'золотой',
  golden: 'золотой', silver: 'серебристый', navy: 'тёмно-синий', beige: 'бежевый', cyan: 'бирюзовый', teal: 'бирюзовый',
  lime: 'салатовый', magenta: 'малиновый', rainbow: 'радужный', iron: 'серебристый',
}
const SHADE: Record<string, string> = { dark: 'тёмно-', light: 'светло-', pastel: 'светло-' }

type Gender = 'm' | 'f' | 'n'
/** Род названия вещи по первому слову: «Простой плащ» — м., «Броня» — ж., «Тело», «Платье» — ср. */
export function genderOf(baseName: string): Gender {
  const w = baseName.trim().split(/\s+/)[0]!.toLowerCase().replace(/[^а-яёa-z]/g, '')
  if (/(ая|яя)$/.test(w)) return 'f'
  if (/(ое|ее)$/.test(w)) return 'n'
  if (/(ый|ой|ий)$/.test(w)) return 'm'
  if (/(тело|платье|пальто|кигуруми)$/.test(w)) return w.endsWith('кигуруми') ? 'm' : 'n'
  if (/[ая]$/.test(w)) return 'f'
  if (/[оеё]$/.test(w)) return 'n'
  return 'm'
}

const inflect = (masc: string, g: Gender): string => {
  if (g === 'm') return masc
  const soft = masc.endsWith('ий')
  const stem = masc.slice(0, -2)
  return g === 'f' ? stem + (soft ? 'яя' : 'ая') : stem + (soft ? 'ее' : 'ое')
}

/** Цвет расцветки словом в роде вещи; null — цвет не из основных, имя остаётся как есть. */
export function colorWord(variant: string, baseName: string): string | null {
  const parts = variant.toLowerCase().split(/[_\-\s]+/).filter(Boolean)
  const g = genderOf(baseName)
  if (parts.length === 1 && COLOR_ADJ[parts[0]!]) return inflect(COLOR_ADJ[parts[0]!]!, g)
  if (parts.length === 2 && SHADE[parts[0]!] && COLOR_ADJ[parts[1]!]) return SHADE[parts[0]!] + inflect(COLOR_ADJ[parts[1]!]!, g)
  return null
}

/**
 * Название расцветки, пришедшее от службы: хвост-«существительное» вроде «Простой плащ глубин» заменяется
 * на «Простой плащ — синий», если цвет известен. Остальные имена (в том числе уже с тире) не трогаем.
 */
export function fixTitle(baseName: string, title: string, variant: string): string {
  if (!title.startsWith(baseName + ' ')) return title
  const tail = title.slice(baseName.length + 1)
  if (!GENERATED_TAIL.has(tail)) return title
  const color = colorWord(variant, baseName)
  return color ? baseName + ' — ' + color : title
}

/** Имена всех расцветок вещи по порядку; уникальны внутри вещи. */
export function variantTitles(baseName: string, names: string[]): string[] {
  const used = new Set<string>()
  return names.map((name, index) => {
    if (index === 0) return baseName
    const color = colorWord(name, baseName)
    if (color && !used.has(color)) {
      used.add(color)
      return baseName + ' — ' + color
    }
    const text = name.toLowerCase()
    const words = TITLE_WORDS.filter(([re]) => re.test(text)).map(([, w]) => w)
    const spare = [...TITLE_SPARE.slice(index % TITLE_SPARE.length), ...TITLE_SPARE]
    const word = [...words, ...spare].find((w) => !used.has(w)) ?? String(index + 1)
    used.add(word)
    return baseName + ' ' + word
  })
}

export const variantCode = (code: string, name: string) => code + VARIANT_SEP + name

/** Код карточки → код вещи и имя расцветки ('' — вещь без расцветок). */
export function splitVariantCode(id: string): { code: string; variant: string } {
  const at = id.indexOf(VARIANT_SEP)
  return at < 0 ? { code: id, variant: '' } : { code: id.slice(0, at), variant: id.slice(at + 1) }
}
