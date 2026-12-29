import { formatNumber, t } from '../i18n'
import { api } from './api'

/**
 * Экземпляр вещи: вечный номер и износ у мифических и легендарных (владелец 26.12.2026). Числа называет только служба; не
 * прислала — на экране их нет. Износ ни на что не влияет и вида вещи не меняет: это строка в карточке.
 */
export interface Copy {
  number: number
  /** Сколько таких выпущено на сегодня. */
  minted: number
  /** 0–9999, меньше — новее. */
  wear: number
}
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

export function readCopy(v: unknown): Copy | null {
  const c = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const wear = c.wear
  return whole(c.number) && c.number > 0 && whole(wear) && wear >= 0 && wear <= 9999 ? { number: c.number, minted: whole(c.minted) ? Math.max(c.minted, c.number) : 0, wear } : null
}

/** Свои номера по коду карточки: «КОД» или «КОД~расцветка». Ручки ещё нет или она выключена (404) — номеров просто нет. */
export type Copies = Readonly<Record<string, Copy>>
export function readCopies(v: unknown): Copies {
  const all = (v as { copies?: unknown } | null)?.copies
  return Object.fromEntries(Object.entries(all && typeof all === 'object' ? all : {}).flatMap(([k, c]) => { const r = readCopy(c); return r ? [[k, r]] : [] }))
}
let asked: Promise<Copies> | null = null
/** `fresh` — после открытия сундука: ручка сама выдаёт номер новой вещи. */
export function myCopies(fresh = false): Promise<Copies> {
  if (!asked || fresh) asked = api<unknown>('/cosmetics/copies/mine').then(readCopies).catch(() => ((asked = null), {}))
  return asked
}
export const copyIn = (all: Copies, code: string): Copy | null => all[code] ?? all[code.split('~')[0]!] ?? null
/** Номера бывают только у этих вещей: ради остальных службу не спрашиваем. */
export const numbered = (rarity: string | undefined): boolean => rarity === 'LEGENDARY' || rarity === 'MYTHIC' || rarity === 'RELIC'

export type WearKey = 'mint' | 'clean' | 'worn' | 'rough'
/** Ступени и их доли: 3, 37, 35 и 25 % вещей. */
export const WEAR: readonly { key: WearKey; from: number; to: number; tone: string }[] = [
  { key: 'mint', from: 0, to: 300, tone: '#ffe08a' },
  { key: 'clean', from: 300, to: 4000, tone: '#5fce54' },
  { key: 'worn', from: 4000, to: 7500, tone: '#d98a3a' },
  { key: 'rough', from: 7500, to: 10_000, tone: '#8b8e9b' },
]
export const wearStep = (wear: number) => WEAR.find((s) => wear < s.to) ?? WEAR[WEAR.length - 1]!
export const wearName = (key: WearKey): string => (key === 'mint' ? t('Нетронутая') : key === 'clean' ? t('Чистая') : key === 'worn' ? t('Ношеная') : t('Потёртая'))
/** «0,0214»: четыре знака, как в службе. */
export const wearText = (wear: number): string => formatNumber(wear / 10_000, { minimumFractionDigits: 4, maximumFractionDigits: 4 })

export interface CopyPage extends Copy {
  first: boolean
  /** Кто выбил, когда и из чего; скрытый профиль — null. */
  by: string | null
  at: string | null
  from: string | null
  /** У кого № 1. */
  top: { name: string; at: string | null } | null
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const nameOf = (v: unknown): string | null => str((v as { name?: unknown } | null)?.name)
/** Служба шлёт код источника. Незнакомый не показываем. */
const SOURCES: Record<string, () => string> = {
  case: () => t('Сундук'), chest: () => t('Сундук'), xray: () => t('Сундук'),
  purchase: () => t('Магазин'), shards: () => t('Магазин'),
  gift: () => t('Подарок'), welcome: () => t('Подарок'), partner: () => t('Подарок'),
  event: () => t('Событие'), season: () => t('Событие'),
  quest: () => t('Задание'), achievement: () => t('Достижение'), hours: () => t('За игру'), pass: () => t('Батл-пас'), fragments: () => t('Фрагменты'),
}
const sourceName = (v: unknown): string | null => (typeof v === 'string' && Object.keys(SOURCES).includes(v) ? SOURCES[v]!() : null)
export function readCopyPage(v: unknown): CopyPage | null {
  const c = readCopy(v)
  if (!c) return null
  const r = v as Record<string, unknown>
  const top = nameOf(r.firstNumber)
  return { ...c, first: r.firstEdition === true, by: nameOf(r.gotBy), at: str(r.gotAt), from: sourceName(r.source), top: top ? { name: top, at: str((r.firstNumber as Record<string, unknown>).at) } : null }
}
export const loadCopy = (key: string, number: number): Promise<CopyPage | null> => api<unknown>('/cosmetics/copies/' + encodeURIComponent(key) + '/' + number).then(readCopyPage)
