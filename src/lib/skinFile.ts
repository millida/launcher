import { t } from '../i18n'
import { usePlus } from '../state/plus'
import { showToast } from '../state/ui'
import { apiErrorText } from './apiError'
import { loadPlus } from './gameProfile'
import { detectSlimFromUrl, loadImg } from './skinArms'
import { SKIN_SIDE, isSkinSheet, shrinkSkin, skinShape } from './skinFit'
import { trackFailure } from './telemetry'

/** Больше служба не берёт даже с PLUS (cosmetics/textures.rs). */
const HD_SIDE = 1024
const HD_BYTES = 512 * 1024

/** Картинка по адресу → data URL (скин игрока по нику или ссылке). */
export async function dataUrlOf(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob()
  return await new Promise<string>((ok, bad) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => bad(r.error)
    r.readAsDataURL(blob)
  })
}

export interface ReadSkin {
  data: string
  slim: boolean
  /** Каким файл был, если его пришлось уменьшить. */
  was?: { data: string; w: number; h: number }
}

const hasPlus = async () => usePlus.getState().active || !!(await loadPlus().catch(() => null))?.active
const isPng = (data: string) => /^data:image\/png/i.test(data) || !data.startsWith('data:')
const bytesOf = (data: string) => Math.floor((data.length - data.indexOf(',') - 1) * 0.75)

/**
 * Файл → скин, который возьмёт аккаунт. HD остаётся как есть только с PLUS, остальным — та же развёртка в 64×64.
 * null — это не развёртка скина. До 01.01.2027 всё, что не 64×64, отклонялось: по 130–170 человек в день.
 */
export async function readSkin(data: string): Promise<ReadSkin | null> {
  const im = await loadImg(data).catch(() => null)
  const [w, h] = im ? [im.naturalWidth, im.naturalHeight] : [0, 0]
  const refuse = (why: string) => {
    trackFailure('skins', new Error('skin_file: ' + why), { step: 'skin_file', size: w + 'x' + h })
    return null
  }
  if (!im) return refuse('unreadable')
  if (!skinShape(w, h)) return refuse('shape')
  const armsOf = (url: string) => detectSlimFromUrl(url).catch(() => false)
  if (w === SKIN_SIDE && isPng(data)) return { data, slim: await armsOf(data) }
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) return refuse('canvas')
  g.drawImage(im, 0, 0)
  const sheet = { px: g.getImageData(0, 0, w, h).data, w, h }
  if (!isSkinSheet(sheet)) return refuse('picture')
  if (w % SKIN_SIDE === 0 && w > SKIN_SIDE && w <= HD_SIDE && isPng(data) && bytesOf(data) <= HD_BYTES && (await hasPlus()))
    return { data, slim: await armsOf(data) }
  const small = shrinkSkin(sheet)
  c.width = small.w
  c.height = small.h
  g.putImageData(new ImageData(small.px as Uint8ClampedArray<ArrayBuffer>, small.w, small.h), 0, 0)
  const fit = c.toDataURL('image/png')
  return { data: fit, slim: await armsOf(fit), ...(w > SKIN_SIDE ? { was: { data, w, h } } : {}) }
}

/** Скин не наделся: человеку — причина словами, в журнал — шаг. Раньше было «Не удалось загрузить» и тишина в журнале. */
export function skinFailed(step: string, e: unknown) {
  trackFailure('skins', e, { step })
  showToast(apiErrorText(e, t('Не удалось загрузить')), 'error')
}
