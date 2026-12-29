/** На холсте от картинки что-то осталось. Чужие пиксели прочитать нельзя — считаем, что осталось. */
function paints(img: HTMLImageElement): boolean {
  const probe = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
  const g = probe.getContext('2d', { willReadFrequently: true })
  if (!g) return true
  g.drawImage(img, 0, 0, 64, 64)
  try {
    const px = g.getImageData(0, 0, 64, 64).data
    for (let i = 3; i < px.length; i += 4) if (px[i]! > 0) return true
    return false
  } catch {
    return true
  }
}

/**
 * Дождаться, пока картинку можно нарисовать. WKWebView зовёт onload раньше: холст скина оставался пустым, и фигура выходила
 * тёмным силуэтом (24.12.2026: на медленной сети — в каждом запуске у одного-трёх скинов из семнадцати). false — так и не дождались.
 */
export async function drawable(img: HTMLImageElement): Promise<boolean> {
  for (let i = 0; i < 4; i++) {
    await img.decode?.().catch(() => undefined)
    if (paints(img)) return true
    await new Promise((ok) => setTimeout(ok, 80 * (i + 1)))
  }
  return false
}
