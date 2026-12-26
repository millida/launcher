// Page side of scripts/ui-accept.mjs; sent into the browser as source text, so nothing here may use this module.

/** Defects that need no cursor: too small to press, not translated, emoji, broken pictures, text squeezed or out of its tile. */
export function collectAccept(lang) {
  const S = window.__sweep
  const out = []
  const box = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })
  const inFront = (e, v) => S.reachable(e, v)
  /** Words of other people: titles, nicks and descriptions that come from catalogues. */
  const theirs = (e) => !!e.closest('.mr-list, .mr-row, [class*=card-title], [class*=nick], [class*=desc], .pjx-art, [data-user], .chat-list, .msg, [class*=author], [class*=motd], [class*=pack-name], .ip, h3, [class*=gal-title], [class*=item-name]')

  for (const e of S.clickables()) {
    const r = e.getBoundingClientRect()
    const v = S.visible(e, r)
    if (!v || !inFront(e, v) || S.css(e).display === 'inline' || e.matches('input[type=range], input[type=checkbox], label, summary')) continue
    // Cut by a scroller is not small: the element itself is measured.
    if (Math.min(r.width, r.height) < 24) out.push({ kind: 'small', sel: S.sel(e), text: S.text(e), rect: box(r), detail: `${Math.round(r.width)}×${Math.round(r.height)} px` })
  }

  const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}\u{FE0F}]/u
  for (const n of S.textNodes(document.body)) {
    const p = n.parentElement
    if (!p || p.closest('script, style, noscript, [aria-hidden=true]') || !S.shown(p) || S.alpha(p) < 0.2) continue
    const all = S.lines(n)
    const v = all.length && S.visible(p, all[0], true)
    if (!v || !inFront(p, v)) continue
    const s = n.data.replace(/\s+/g, ' ').trim()
    if (emoji.test(s)) out.push({ kind: 'emoji', sel: S.sel(p), text: s.slice(0, 60), rect: box(p.getBoundingClientRect()), detail: theirs(p) ? 'в чужом тексте' : 'эмодзи в интерфейсе' })
    const latin = (s.match(/[A-Za-z][a-z']{2,}/g) || []).length
    if (lang === 'ru' && !/[а-яё]/i.test(s) && latin >= (theirs(p) ? 4 : 2)) out.push({ kind: 'untranslated', sel: S.sel(p), text: s.slice(0, 80), rect: box(p.getBoundingClientRect()), detail: theirs(p) ? 'описание на английском' : 'английский текст в русском лаунчере' })
    if (lang === 'en' && /[а-яё]{2,}/i.test(s)) out.push({ kind: 'untranslated', sel: S.sel(p), text: s.slice(0, 80), rect: box(p.getBoundingClientRect()), detail: theirs(p) ? 'описание на русском' : 'русский текст в английском лаунчере' })
    const words = s.split(' ').length
    if (all.length >= 3 && words >= 3 && words / all.length <= 1.35 && Math.max(...all.map((l) => l.width)) < 110)
      out.push({ kind: 'squeezed', sel: S.sel(p), text: s.slice(0, 60), rect: box(p.getBoundingClientRect()), detail: `${words} слов в ${all.length} строк` })
    // The line against the tile it is written on.
    let tile = p
    while (tile && tile !== document.body) {
      const c = S.css(tile)
      if (c.display !== 'inline' && (!/^rgba\(.*, 0\)$|^transparent$/.test(c.backgroundColor) || c.backgroundImage !== 'none')) break
      if (/auto|scroll|hidden|clip/.test(c.overflowX + c.overflowY) || c.position === 'absolute' || c.position === 'fixed') { tile = null; break }
      tile = tile.parentElement
    }
    if (tile && tile !== document.body && S.css(tile).overflowX === 'visible') {
      const b = tile.getBoundingClientRect()
      const off = all.find((l) => l.right > b.right + 4 || l.left < b.left - 4 || l.bottom > b.bottom + 5)
      if (off && b.width > 20) out.push({ kind: 'outside', sel: S.sel(p), other: S.sel(tile), text: s.slice(0, 60), rect: box(off), detail: 'текст вышел за свою плитку' })
    }
  }

  for (const i of document.querySelectorAll('img')) {
    if (i.complete && !i.naturalWidth && i.currentSrc && S.shown(i)) out.push({ kind: 'image', sel: S.sel(i), text: i.currentSrc.split('/').pop().slice(0, 60), rect: box(i.getBoundingClientRect()), detail: 'битая картинка' })
  }
  const wide = [document.scrollingElement, ...document.querySelectorAll('.content, main')].find((e) => e && e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(S.css(e).overflowX))
  if (wide) out.push({ kind: 'wide', sel: S.sel(wide), text: '', rect: null, detail: `экран ездит вбок: ${wide.scrollWidth} px при ${wide.clientWidth}` })
  return out
}

/** Counts what a press changes anywhere on the page; `window.__pressed()` tells and stops. */
export function watchPress() {
  let n = 0
  const mo = new MutationObserver((l) => {
    n += l.filter((m) => m.type === 'childList' || !/^(style|data-sweep)$/.test(m.attributeName || '')).length
  })
  mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true })
  const scroll = () => n++
  document.addEventListener('scroll', scroll, true)
  const at = location.href
  const focus = document.activeElement
  window.__pressed = () => {
    mo.disconnect()
    document.removeEventListener('scroll', scroll, true)
    return n + (location.href !== at ? 1 : 0) + (document.activeElement !== focus && document.activeElement?.matches('input, textarea') ? 1 : 0)
  }
}
