// Build-time CSS step: every `@media (max-width: N)` rule gets a twin that follows the width of the screen area.
// No network, no disk, it only adds rules to our own stylesheets.
//
// With a bigger interface size the webview zooms like Ctrl+ in a browser, but the window is never narrower than 980
// CSS px, and the side panel of the old layout is not in that number at all: the layout stayed as it was and only
// grew. src/lib/uiZoom.ts measures the screen area and writes the steps it is below into html[data-cw], only while
// the interface is enlarged: at 100% the attribute is absent and the twins never match.
// :where() keeps the twin at the weight of its original, so it wins and loses to the same rules. An engine without
// :where() drops the twin and keeps the old behaviour.
import postcss from 'postcss'

export const CW_STEP = 20
export const cwToken = (px) => Math.round(px / CW_STEP) * CW_STEP

const ONLY_MAX_WIDTH = /^\(\s*max-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)$/
/** Drawn over the whole window, not inside the screen area: the window width is the right measure for them. */
const WINDOW_BOUND = /\.modal|#pjModal|\.topbar|\.lobby|\.lg2|\.login|\.pty/

export function twinSelector(selector, token) {
  if (WINDOW_BOUND.test(selector)) return null
  const root = /^(?::root|html)(?:[:.[][^\s>+~]*)*(?=\s)/.exec(selector)
  if (root) return root[0] + `:where([data-cw~="${token}"])` + selector.slice(root[0].length)
  return `:where(:root[data-cw~="${token}"] .content) ` + selector
}

export function addContentWidthTwins(root) {
  root.walkAtRules('media', (media) => {
    const m = ONLY_MAX_WIDTH.exec(media.params.trim())
    if (!m || media.parent?.type !== 'root') return
    const token = cwToken(Number(m[1]))
    const twins = []
    media.each((node) => {
      if (node.type !== 'rule') return
      const selectors = node.selectors.map((s) => twinSelector(s, token)).filter(Boolean)
      if (selectors.length) twins.push(node.clone({ selectors }))
    })
    if (twins.length) media.after(twins)
  })
}

export function contentWidthCss() {
  return { postcssPlugin: 'millida-content-width', Once: addContentWidthTwins }
}
contentWidthCss.postcss = true

export const twinsOf = (css) => {
  const root = postcss.parse(css)
  addContentWidthTwins(root)
  return root.toString()
}
