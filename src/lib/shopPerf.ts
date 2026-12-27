/* Только DEV: замер скорости карточек магазина. Пишет window.__perf и sessionStorage.perf:
 * card — первая .si-card/.pv-item-art в DOM, img — первая видимая картинка, d8 — готово 3D у первых 8, мс от начала загрузки. */
export function startShopPerf(): void {
  const m: Record<string, number> = {}
  const cardsSel = '.sic, .si-card, .pv-item-art'
  const tick = () => {
    const cs = [...document.querySelectorAll(cardsSel)].slice(0, 8)
    const now = Math.round(performance.now())
    if (cs.length && m.card === undefined) m.card = now
    if (m.img === undefined && cs.some((c) => { const i = c.querySelector('img'); return !!i && i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity !== '0' })) m.img = now
    const n = cs.filter((c) => c.querySelector('[data-art="3d"]')).length
    m.n3 = n
    if (n > 0 && m['n3_' + n] === undefined) m['n3_' + n] = now
    const mk = (window as unknown as { __marks?: Record<string, number> }).__marks
    if (mk) for (const k of Object.keys(mk)) m['m_' + k] = mk[k]!
    m.cnt = cs.length
    m.canv = document.querySelectorAll('.si-card canvas, .pv-item-art canvas').length
    if (cs.length && n >= cs.length && m.d8 === undefined) m.d8 = now
    ;(window as unknown as { __perf: unknown }).__perf = m
    try { sessionStorage.setItem('perf', JSON.stringify(m)) } catch {}
    window.setTimeout(tick, 20)
  }
  tick()
}
