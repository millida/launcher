/**
 * Картинка, уменьшенная до w×h, для подсчёта её цветов. Раскодирует и уменьшает браузер вне главного потока (blob →
 * createImageBitmap): холст, которому дали саму картинку, раскодировал бы её целиком посреди кадра — 150–200 мс на слабом ПК.
 * Адрес не отдаёт файл запросом — вернётся обычная картинка, уже раскодированная.
 */
export async function shrink(src: string, w: number, h?: number): Promise<CanvasImageSource> {
  try {
    const r = await fetch(src, { mode: 'cors', credentials: 'omit' })
    if (!r.ok) throw new Error(String(r.status))
    return await createImageBitmap(await r.blob(), { resizeWidth: w, ...(h ? { resizeHeight: h } : null), resizeQuality: 'medium' })
  } catch {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = src
    await img.decode()
    return img
  }
}
