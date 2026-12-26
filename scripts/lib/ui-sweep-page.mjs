// Page side of scripts/ui-sweep.mjs. Both functions are sent into the browser as source text,
// so neither may use anything from this module: every helper lives inside.

/** Runs before the page's own scripts and leaves the helpers in `window.__sweep`. */
export function installSweep() {
  const CLICK = 'button, a[href], [role=button], [role=tab], [role=menuitem], [role=switch], input:not([type=hidden]), select, summary, label[for]'
  const els = new Map()
  let next = 1

  const css = (e) => getComputedStyle(e)
  const shown = (e) => {
    const r = e.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    return e.checkVisibility ? e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) : true
  }
  const alpha = (e) => {
    let o = 1
    for (let p = e; p; p = p.parentElement) o *= Number(css(p).opacity)
    return o
  }
  const sel = (e) => {
    const one = (n) => n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + [...n.classList].slice(0, 3).map((c) => '.' + c).join('')
    const p = e.parentElement
    return (p && p !== document.body ? one(p) + ' > ' : '') + one(e)
  }
  const text = (e) => (e.getAttribute?.('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60)

  /** The part of `r` that the clipping ancestors of `e` (with `own` — `e` itself too: lines past its clamp) leave visible. */
  const visible = (e, r, own = false) => {
    let x = Math.max(0, r.left)
    let y = Math.max(0, r.top)
    let x2 = Math.min(innerWidth, r.right)
    let y2 = Math.min(innerHeight, r.bottom)
    let fixed = css(e).position === 'fixed'
    for (let p = own ? e : e.parentElement; p && (!fixed || p === e); p = p.parentElement) {
      const s = css(p)
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const b = p.getBoundingClientRect()
        x = Math.max(x, b.left)
        y = Math.max(y, b.top)
        x2 = Math.min(x2, b.right)
        y2 = Math.min(y2, b.bottom)
      }
      fixed = s.position === 'fixed'
    }
    return x2 - x < 1 || y2 - y < 1 ? null : { x, y, w: x2 - x, h: y2 - y }
  }

  const textNodes = (e) => {
    const out = []
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) if (walk.currentNode.data.trim()) out.push(walk.currentNode)
    return out
  }
  const lines = (node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1)
  }
  const icons = (e) => [...e.querySelectorAll('svg, img, canvas'), ...(e.matches('svg, img, canvas') ? [e] : [])].filter((i) => !i.parentElement.closest('svg'))

  /** What an element draws by itself: lines of text and icons, in window pixels, already clipped. */
  const inks = (e) => {
    const out = []
    for (const n of textNodes(e)) {
      const p = n.parentElement
      if (!shown(p) || alpha(p) < 0.05) continue
      const size = parseFloat(css(p).fontSize)
      if (size < 6) continue
      for (const r of lines(n)) {
        const v = visible(p, r, true)
        // A sliver of a line past the clamp is not a label anyone reads.
        if (v && v.w > 3 && v.h > r.height * 0.5) out.push({ ...v, sel: sel(p), text: n.data.trim().slice(0, 60), type: 'text' })
      }
    }
    for (const i of icons(e)) {
      if (i.tagName !== 'svg' && i.tagName !== 'SVG') continue
      if (!shown(i) || alpha(i) < 0.05) continue
      const r = i.getBoundingClientRect()
      const v = r.width <= 64 && visible(i, r)
      if (v && v.w > 3 && v.h > 3) out.push({ ...v, sel: sel(i), text: 'значок: ' + (text(e) || sel(e)), type: 'icon' })
    }
    return out
  }

  /** A full-screen curtain (greeting, reward, tour) is in front: only what is inside it counts. */
  const reachable = (e, v) => {
    const hit = document.elementFromPoint(v.x + v.w / 2, v.y + v.h / 2)
    return !!hit && (e.contains(hit) || hit.contains(e) || (hit.closest(CLICK) && hit.closest(CLICK) === e))
  }

  const clickables = () =>
    [...document.querySelectorAll(CLICK), ...[...document.querySelectorAll('div, li, article, span')].filter((e) => css(e).cursor === 'pointer' && css(e.parentElement || e).cursor !== 'pointer')].filter(
      (e) => shown(e) && !e.closest('[aria-hidden=true], [inert]'),
    )

  const idOf = (e) => {
    if (!e.__sweepId) {
      e.__sweepId = next++
      els.set(e.__sweepId, e)
    }
    return e.__sweepId
  }

  window.__sweep = {
    els, css, shown, alpha, sel, text, visible, textNodes, lines, icons, inks, clickables, reachable, CLICK,
    inksOf: inks,
    // Half-faded labels are on their way in or out: their contrast is measured when they arrive.
    inks: (id) => (els.get(id)?.isConnected && alpha(els.get(id)) > 0.9 ? inks(els.get(id)) : []),
    /** A frame around the finding on its picture, so the eye goes to the place at once. */
    frame(r) {
      let f = document.getElementById('sweep-frame')
      if (!r) return f?.remove()
      if (!f) {
        f = document.createElement('div')
        f.id = 'sweep-frame'
        document.body.appendChild(f)
      }
      f.style.cssText = `position:fixed;pointer-events:none;z-index:2147483647;outline:2px solid #ff2bd6;outline-offset:2px;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`
    },
    scan() {
      const out = []
      for (const e of clickables()) {
        const look = e.tagName + '|' + [...e.classList].filter((c) => !/\d{3,}/.test(c)).sort().join('.') + '|' + (e.parentElement?.className || '')
        out.push({ id: idOf(e), look, sel: sel(e), text: text(e) })
      }
      return out
    },
    /** Scrolls the element into view and says where to put the cursor; `null` when it is covered. */
    reveal(id) {
      const e = els.get(id)
      if (!e?.isConnected || !shown(e)) return null
      const before = visible(e, e.getBoundingClientRect())
      if (!before || before.h < e.getBoundingClientRect().height - 1) e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      const v = visible(e, e.getBoundingClientRect())
      return v && reachable(e, v) ? { x: v.x + v.w / 2, y: v.y + v.h / 2 } : null
    },
    mark(id) {
      document.querySelectorAll('[data-sweep]').forEach((n) => n.removeAttribute('data-sweep'))
      els.get(id)?.setAttribute('data-sweep', '')
    },
    hideInk(on) {
      let s = document.getElementById('sweep-ink')
      if (!s) {
        s = document.createElement('style')
        s.id = 'sweep-ink'
        s.textContent =
          'html.sweep-ink [data-sweep], html.sweep-ink [data-sweep] *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;-webkit-text-stroke-color:transparent!important;transition:none!important;caret-color:transparent!important}' +
          'html.sweep-ink [data-sweep] svg{visibility:hidden!important}'
        document.head.appendChild(s)
      }
      document.documentElement.classList.toggle('sweep-ink', on)
    },
    /** Tabs of the open screen, the current one excluded. */
    tabs() {
      return [...document.querySelectorAll('[role=tablist] [role=tab]')]
        .filter((e) => shown(e) && e.getAttribute('aria-selected') !== 'true')
        .slice(0, 12)
        .map((e, n) => ({ n: n + 1, text: text(e).slice(0, 24) }))
    },
    /** What may open a window: one element per look, without tabs, links out of the app and the way back. */
    openers() {
      const seen = new Set()
      const out = []
      for (const e of clickables()) {
        if (e.matches('[role=tab], input, select, a[href^=http], [aria-label="Закрыть"], [data-track=close]') || e.closest('.titlebar, #tbar, [role=tablist]') || e.disabled) continue
        const look = e.tagName + '|' + [...e.classList].filter((c) => !/\d{3,}/.test(c)).sort().join('.') + '|' + (e.dataset.track || '') + '|' + (e.dataset.track ? '' : text(e).slice(0, 24))
        if (seen.has(look)) continue
        seen.add(look)
        out.push({ look, text: text(e) || sel(e) })
      }
      return out
    },
    press(look) {
      const e = clickables().find((x) => x.tagName + '|' + [...x.classList].filter((c) => !/\d{3,}/.test(c)).sort().join('.') + '|' + (x.dataset.track || '') + '|' + (x.dataset.track ? '' : text(x).slice(0, 24)) === look)
      if (!e) return false
      e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      e.click()
      return true
    },
    /** The window in front, if there is one: a dialog, a menu or anything fixed that takes a good part of the view. */
    layer() {
      const at = [[0.5, 0.5], [0.5, 0.3], [0.3, 0.5], [0.7, 0.5], [0.5, 0.75]]
      for (const [x, y] of at) {
        for (let e = document.elementFromPoint(innerWidth * x, innerHeight * y); e && e !== document.body; e = e.parentElement) {
          const named = e.matches('[role=dialog], [role=alertdialog], [role=menu], [popover], dialog')
          const r = e.getBoundingClientRect()
          if (named || (css(e).position === 'fixed' && Number(css(e).zIndex) > 1 && r.width * r.height > innerWidth * innerHeight * 0.08)) {
            const title = e.querySelector('h1, h2, h3, [class*=title]')
            return { sig: e.tagName + (e.id ? '#' + e.id : '') + '.' + [...e.classList].slice(0, 2).join('.'), title: (title ? text(title) : text(e)).slice(0, 40) }
          }
        }
      }
      return null
    },
    openTab(t) {
      const e = [...document.querySelectorAll('[role=tablist] [role=tab]')].find((x) => shown(x) && text(x).slice(0, 24) === t.text)
      e?.click()
      return !!e
    },
  }
}

/**
 * Geometry findings of what is on screen now. With `id` — only around that element, so a hover
 * is checked against its neighbours and not against the whole page again.
 */
export function collectPage(id) {
  const S = window.__sweep
  const out = []
  const focus = id === null ? null : S.els.get(id)
  const zone = focus?.isConnected ? focus.getBoundingClientRect() : null
  const near = (r) => !zone || (r.left < zone.right + 60 && r.right > zone.left - 60 && r.top < zone.bottom + 60 && r.bottom > zone.top - 60)
  const cross = (a, b) => {
    const x = Math.max(a.x, b.x)
    const y = Math.max(a.y, b.y)
    const w = Math.min(a.x + a.w, b.x + b.w) - x
    const h = Math.min(a.y + a.h, b.y + b.h) - y
    return w > 2 && h > 2 ? { x, y, w, h } : null
  }
  const box = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })
  const paints = (e) => {
    const s = S.css(e)
    return !/^rgba\(.*, 0\)$|^transparent$/.test(s.backgroundColor) || s.backgroundImage !== 'none' || parseFloat(s.borderTopWidth) > 0
  }

  const scroller = (e) => {
    for (let p = e.parentElement; p; p = p.parentElement) {
      const s = S.css(p)
      if ((/auto|scroll/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 2) || (/auto|scroll/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 2)) return p
      if (s.position === 'fixed') return null
    }
    return null
  }
  /** Rows slide under a header, chips under the arrow of their strip: only things that move together can collide. */
  const together = (a, b) => scroller(a) === scroller(b)

  const buttons = S.clickables().filter((e) => near(e.getBoundingClientRect()) && S.alpha(e) > 0.15)
  const drawn = buttons.map((e) => ({ e, v: S.visible(e, e.getBoundingClientRect()), inks: S.inksOf(e).filter((k) => k.w > 4 && k.h > 4), solid: paints(e) })).filter((d) => d.v)

  // Two buttons over each other: a label of one lies under the body or the label of the other.
  for (let i = 0; i < drawn.length; i++) {
    for (let j = i + 1; j < drawn.length; j++) {
      const a = drawn[i]
      const b = drawn[j]
      if (a.e.contains(b.e) || b.e.contains(a.e) || !cross(a.v, b.v)) continue
      // A toast lies over the screen for a few seconds by design.
      if (a.e.closest('.toast') !== b.e.closest('.toast') || !together(a.e, b.e)) continue
      let hit = null
      for (const [p, q] of [[a, b], [b, a]]) {
        for (const k of p.inks) {
          const target = q.solid ? [q.v] : q.inks
          for (const t of target) {
            const c = cross(k, t)
            // Both must really be there: one of them behind a dialog is not a finding.
            if (!c || (c.w * c.h) / (k.w * k.h) < 0.12) continue
            const stack = document.elementsFromPoint(c.x + c.w / 2, c.y + c.h / 2)
            if (stack.some((n) => p.e.contains(n)) && stack.some((n) => q.e.contains(n))) hit = c
          }
        }
      }
      // A card whose whole face is a button may carry smaller buttons on top: that is a layout, unless labels touch.
      if (!hit) continue
      const inside = (p, q) => p.v.x >= q.v.x - 1 && p.v.y >= q.v.y - 1 && p.v.x + p.v.w <= q.v.x + q.v.w + 1 && p.v.y + p.v.h <= q.v.y + q.v.h + 1
      const labels = a.inks.some((k) => b.inks.some((t) => cross(k, t)))
      const covers = (p, q) => p.solid && q.inks.some((k) => cross(k, p.v))
      const onFace = (inside(a, b) && !covers(a, b)) || (inside(b, a) && !covers(b, a))
      if (onFace && !labels) continue
      out.push({ kind: 'overlap', sel: S.sel(a.e), other: S.sel(b.e), text: `«${S.text(a.e)}» × «${S.text(b.e)}»`, rect: { x: Math.min(a.v.x, b.v.x), y: Math.min(a.v.y, b.v.y), w: Math.max(a.v.x + a.v.w, b.v.x + b.v.w) - Math.min(a.v.x, b.v.x), h: Math.max(a.v.y + a.v.h, b.v.y + b.v.h) - Math.min(a.v.y, b.v.y) }, detail: `пересечение ${Math.round(hit.w)}×${Math.round(hit.h)}` })
    }
  }

  // Labels: cut by their own box, by a clipping parent, or sticking out of the button.
  const scrolls = (s, axis) => /auto|scroll/.test(axis === 'x' ? s.overflowX : s.overflowY)
  for (const d of drawn) {
    const br = d.e.getBoundingClientRect()
    for (const n of S.textNodes(d.e)) {
      const p = n.parentElement
      if (!S.shown(p) || S.alpha(p) < 0.15) continue
      const name = n.data.trim().slice(0, 60)
      for (const r of S.lines(n)) {
        if (r.height < 6) continue
        let cut = ''
        for (let c = p; c; c = c.parentElement) {
          const s = S.css(c)
          const cb = c.getBoundingClientRect()
          const inline = s.display === 'inline' || s.display === 'contents'
          if (!inline && !scrolls(s, 'x') && s.overflowX !== 'visible' && (r.right > cb.right + 1.5 || r.left < cb.left - 1.5) && cb.width > 0) {
            if (s.textOverflow === 'ellipsis') cut = c.matches('button, [role=tab]') || c.closest('button, [role=tab]') === d.e && d.e.matches('.btn') ? 'подпись кнопки с многоточием' : ''
            else cut = 'обрезан сбоку'
            break
          }
          if (!inline && !scrolls(s, 'y') && s.overflowY !== 'visible' && s.webkitLineClamp === 'none' && (r.bottom > cb.bottom + r.height * 0.25 || r.top < cb.top - r.height * 0.25)) {
            // A line fully outside is hidden on purpose (a slider, a collapsed row); a line cut through is not.
            if (r.top < cb.bottom - 2 && r.bottom > cb.top + 2) cut = 'обрезан по высоте'
            break
          }
          if (scrolls(s, 'x') || scrolls(s, 'y') || s.position === 'fixed') break
        }
        if (!cut && d.e.matches('.btn, button') && d.solid && (r.right > br.right + 2 || r.left < br.left - 2 || r.bottom > br.bottom + 3 || r.top < br.top - 3)) cut = 'вышел из кнопки'
        if (cut) out.push({ kind: 'text', sel: S.sel(p), text: name, rect: box(br), detail: cut })
      }
    }
  }

  // Labels over labels, whatever they belong to: a badge that slid onto a title, a counter onto a name.
  const all = []
  for (const n of S.textNodes(document.body)) {
    const p = n.parentElement
    if (!p || !S.shown(p) || S.alpha(p) < 0.25 || !near(p.getBoundingClientRect())) continue
    const size = parseFloat(S.css(p).fontSize)
    if (size < 7) continue
    for (const r of S.lines(n)) {
      const v = S.visible(p, r, true)
      // The line box is taller than the letters: compare the band the letters really take.
      if (v && v.h > r.height * 0.5) all.push({ p, name: n.data.trim().slice(0, 40), r: { x: v.x, y: r.top + r.height / 2 - size * 0.36, w: v.w, h: size * 0.72 } })
    }
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i]
      const b = all[j]
      if (a.p === b.p || !together(a.p, b.p)) continue
      const c = cross(a.r, b.r)
      if (!c || c.w < 5 || c.h < Math.min(a.r.h, b.r.h) * 0.25) continue
      const stack = document.elementsFromPoint(c.x + c.w / 2, c.y + c.h / 2)
      const at = (e) => stack.findIndex((n) => n === e || n.contains(e))
      const top = stack[0]
      if (at(a.p) < 0 || at(b.p) < 0) continue
      // One of them is on another layer (a dialog, a menu): the top layer covers the other one entirely.
      const layer = (e) => e.closest('[role=dialog], [role=menu], [popover], .modal, .toast')
      if (layer(a.p) !== layer(b.p) || (top && layer(top) !== layer(a.p))) continue
      out.push({ kind: 'overlap', sel: S.sel(a.p), other: S.sel(b.p), text: `«${a.name}» × «${b.name}»`, rect: { x: Math.min(a.r.x, b.r.x), y: Math.min(a.r.y, b.r.y), w: Math.max(a.r.x + a.r.w, b.r.x + b.r.w) - Math.min(a.r.x, b.r.x), h: Math.max(a.r.y + a.r.h, b.r.y + b.r.h) - Math.min(a.r.y, b.r.y) }, detail: `текст на тексте ${Math.round(c.w)}×${Math.round(c.h)}` })
    }
  }

  // Pictures: heroes and items are cut-outs on transparent ground, so any crop of the figure itself is visible.
  // The figure is measured, not the file: an empty margin outside the frame is not a crop.
  const figure = (img) => {
    if (img.__figure !== undefined) return img.__figure
    img.__figure = null
    try {
      const n = 48
      const c = document.createElement('canvas')
      c.width = c.height = n
      const x = c.getContext('2d', { willReadFrequently: true })
      x.drawImage(img, 0, 0, n, n)
      const px = x.getImageData(0, 0, n, n).data
      let clear = 0
      let l = n
      let t = n
      let r = 0
      let b = 0
      for (let i = 0; i < n * n; i++) {
        if (px[i * 4 + 3] < 40) {
          clear++
          continue
        }
        l = Math.min(l, i % n)
        r = Math.max(r, (i % n) + 1)
        t = Math.min(t, Math.floor(i / n))
        b = Math.max(b, Math.floor(i / n) + 1)
      }
      if (clear > n * n * 0.12 && r > l) img.__figure = { l: l / n, t: t / n, r: r / n, b: b / n }
    } catch {
      /* another origin without CORS: the pixels are closed, the picture is skipped */
    }
    return img.__figure
  }
  for (const img of document.querySelectorAll('img')) {
    if (!img.complete || !img.naturalWidth || !S.shown(img) || S.alpha(img) < 0.3) continue
    const box0 = img.getBoundingClientRect()
    if (box0.width < 28 || box0.height < 28 || !near(box0) || box0.bottom < 0 || box0.top > innerHeight) continue
    const f = figure(img)
    if (!f) continue
    const s = S.css(img)
    let w = box0.width
    let h = box0.height
    if (s.objectFit === 'cover' || s.objectFit === 'contain') {
      const k = Math[s.objectFit === 'cover' ? 'max' : 'min'](w / img.naturalWidth, h / img.naturalHeight)
      w = img.naturalWidth * k
      h = img.naturalHeight * k
    }
    const [ox, oy] = s.objectPosition.split(' ').map((v) => (v.endsWith('%') ? parseFloat(v) / 100 : 0.5))
    const x = box0.left + (box0.width - w) * ox
    const y = box0.top + (box0.height - h) * oy
    const fig = { l: x + f.l * w, t: y + f.t * h, r: x + f.r * w, b: y + f.b * h }
    const frames = s.objectFit === 'cover' ? [img] : []
    for (let c = img.parentElement; c; c = c.parentElement) {
      const cs = S.css(c)
      if (scrolls(cs, 'x') || scrolls(cs, 'y') || cs.position === 'fixed') break
      // A clip-path drawn with negative offsets lets the figure stand out of its card on purpose.
      const stepped = cs.clipPath !== 'none' && !/(^|[\s(,])-\d/.test(cs.clipPath)
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || stepped) frames.push(c)
    }
    for (const frame of frames) {
      const b = frame.getBoundingClientRect()
      const fw = fig.r - fig.l
      const fh = fig.b - fig.t
      const lost = { 'слева': (b.left - fig.l) / fw, 'справа': (fig.r - b.right) / fw, 'сверху': (b.top - fig.t) / fh, 'снизу': (fig.b - b.bottom) / fh }
      // A figure standing behind the lower edge of its card is a common pose; the other three sides are not.
      // Wholly outside is hidden on purpose: a slide that waits, a picture that has not risen yet.
      const bad = Object.entries(lost).filter(([side, v]) => v > (side === 'снизу' ? 0.4 : 0.05) && v < 1)
      if (!bad.length) continue
      out.push({ kind: 'image', sel: S.sel(img), other: S.sel(frame), text: img.alt || img.src.split('/').pop().slice(0, 60), rect: { x: box0.left, y: box0.top, w: box0.width, h: box0.height }, detail: bad.map(([side, v]) => `обрезано ${side} ${Math.round(v * 100)} %`).join(', ') })
      break
    }
  }
  return out
}
