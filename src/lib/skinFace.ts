import { t } from '../i18n'
import { loadImg } from './skinArms'
import { skinCanvas } from './skinFlat'

/** Лицо из картинки скина: голова и слой шапки поверх. */
export async function skinFace(url: string, size = 64): Promise<string> {
  const img = await loadImg(url)
  const s = img.width / 64
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const g = skinCanvas(c)
  if (!g) throw new Error(t('canvas недоступен'))
  g.imageSmoothingEnabled = false
  g.drawImage(img, 8 * s, 8 * s, 8 * s, 8 * s, 0, 0, size, size)
  if (img.height >= img.width) g.drawImage(img, 40 * s, 8 * s, 8 * s, 8 * s, 0, 0, size, size)
  return c.toDataURL('image/png')
}
