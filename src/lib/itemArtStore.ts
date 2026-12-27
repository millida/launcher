import { idbGet, idbSet } from './idbCache'

/*
 * Рендеры вещей для карточек магазина без three.js: память и IndexedDB. Сам рендер (itemArt.ts)
 * тянет 3D и грузится лениво; готовый кадр с диска показывается сразу.
 * ART_VER растёт, когда меняется ракурс или кадр: старые рендеры тогда игнорируются.
 */
export const ART_VER = 'v4'

/** Где вещь рисуется на манекене: голова, всё тело или сама по себе. */
export type ArtMount = 'head' | 'body' | 'solo'

const HEAD = new Set(['HAT', 'HEAD', 'FACE', 'EARS'])
const BODY = new Set(['TOP', 'PANTS', 'SHOES', 'FEET', 'ARMS', 'HAND', 'FULL_BODY', 'SKIRT', 'WAIST', 'ACCESSORY'])
/** Всё «за спиной» и на плечах: без манекена, со спины чуть вбок (владелец 19.12.2026: серый блок над плащом). */
const SOLO = new Set(['BACK', 'CAPE', 'WINGS', 'PET', 'BANNER', 'SHOULDERS', 'SHOULDER'])

/** null — слот не рисуется 3D-снимком (эмоции и частицы живут движением): остаётся картинка каталога. */
export function artMount(slot: string): ArtMount | null {
  if (HEAD.has(slot)) return 'head'
  if (BODY.has(slot)) return 'body'
  if (SOLO.has(slot)) return 'solo'
  return null
}

/**
 * Вещи, которые 3D-рендер собирает неверно (части рассыпаны, рамка-платформа в кадре): рисуются картинкой каталога,
 * пока не найдена причина. Дополнять осознанно: рендер остаётся стандартом.
 */
export const ART_FLAT = new Set(['MILLIDA_GREAT_DRAGON_WINGS', 'MILLIDA_STELLAR_HAT'])

export const artKey = (code: string) => ART_VER + '|' + code

/** Готовые адреса картинок этого сеанса (и промахи на время сеанса не держим). */
export const artMem = new Map<string, Promise<string | null>>()

/** Уже готовые адреса: повторный заход ставит 3D в первый кадр, без очереди и промежуточного состояния. */
export const artDone = new Map<string, string>()
export const artNow = (code: string): string | null => artDone.get(artKey(code)) ?? null

export async function storedArt(key: string): Promise<string | null> {
  const row = await idbGet<Blob>(key)
  return row && row.value instanceof Blob ? URL.createObjectURL(row.value) : null
}

export function saveArt(key: string, blob: Blob): void {
  void idbSet(key, blob)
}

/** Только DEV: метки времени этапов рендера (window.__marks), мс от начала загрузки. */
export function mark(name: string): void {
  if (!import.meta.env.DEV) return
  const w = window as unknown as { __marks?: Record<string, number> }
  const m = (w.__marks ??= {})
  if (m[name] === undefined) m[name] = Math.round(performance.now())
}
