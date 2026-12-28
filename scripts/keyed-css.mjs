/**
 * `:root:root :is(.btn, .seg)` has no class of its own on the right, so the browser tries it on every element of the
 * window. There were four hundred such rules, and a scrolled feed spent most of its time on them (25.12.2026). Written
 * out as `:root:root .btn, :root:root .seg` the rule is found by class and costs the others nothing.
 *
 * The meaning stays the same to the letter. `:is()` weighs as its heaviest part, so a lighter one is written out with its
 * class repeated: `.btn.btn`. What cannot be made equal (a tag next to a class) stays in a shorter `:is()` beside them.
 */

/** Classes that <html> itself wears: `:root :is(.m-lite .x)` must not become `:root .m-lite .x`. Watched by the test. */
export const ROOT_CLASSES = ['m-lite', 'm-quiet', 'color-fade', 'tb-scrolled', 'lay-classic', 'fs-plain', 'fs-on', 'overlay-root']

const OPEN = { '(': ')', '[': ']' }

/** Splits by commas (or cuts by `at`) outside brackets and quotes. */
export function splitList(text) {
  const out = []
  let depth = 0
  let quote = ''
  let cur = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') {
      cur += ch + (text[++i] ?? '')
      continue
    }
    if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch in OPEN) depth++
    else if (ch === ')' || ch === ']') depth--
    else if (ch === ',' && !depth) {
      out.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur.trim())
  return out
}

const NAME = /^(?:\\[0-9a-fA-F]{1,6}\s?|\\.|[\w-]|[^\x00-\x7f])+/

/** One compound into its simple parts; null if something unknown is met. */
function simples(text) {
  const out = []
  let i = 0
  while (i < text.length) {
    const rest = text.slice(i)
    let m
    if (rest[0] === '*') m = '*'
    else if (rest[0] === '.' || rest[0] === '#') m = rest[0] + (NAME.exec(rest.slice(1))?.[0] ?? '')
    else if (rest[0] === '[') m = rest.slice(0, closing(rest, 0) + 1)
    else if (rest[0] === ':') {
      const lead = rest[1] === ':' ? '::' : ':'
      m = lead + (NAME.exec(rest.slice(lead.length))?.[0] ?? '')
      if (m === lead) return null
      if (rest[m.length] === '(') m = rest.slice(0, closing(rest, m.length) + 1)
    } else m = NAME.exec(rest)?.[0]
    if (!m || m === '.' || m === '#') return null
    out.push(m)
    i += m.length
  }
  return out
}

function closing(text, from) {
  let depth = 0
  let quote = ''
  for (let i = from; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') i++
    else if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch in OPEN) depth++
    else if ((ch === ')' || ch === ']') && --depth === 0) return i
  }
  return text.length
}

/** Everything up to the last combinator, and the compound after it. */
function lastCompound(text) {
  let depth = 0
  let quote = ''
  let cut = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') i++
    else if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch in OPEN) depth++
    else if (ch === ')' || ch === ']') depth--
    else if (!depth && /[\s>+~]/.test(ch)) cut = i + 1
  }
  return [text.slice(0, cut), text.slice(cut)]
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
const heaviest = (list) => list.reduce((a, b) => (a && b && cmp(b, a) > 0 ? b : a && b ? a : null))

/** Specificity; null when not sure. */
export function weight(selector) {
  let sum = [0, 0, 0]
  let rest = selector.trim()
  while (rest) {
    const [pre, last] = lastCompound(rest)
    const parts = simples(last)
    if (!parts) return null
    for (const p of parts) {
      const w = simpleWeight(p)
      if (!w) return null
      sum = add(sum, w)
    }
    rest = pre.replace(/[\s>+~]+$/, '')
  }
  return sum
}

function simpleWeight(p) {
  if (p === '*') return [0, 0, 0]
  if (p[0] === '#') return [1, 0, 0]
  if (p[0] === '.' || p[0] === '[') return [0, 1, 0]
  if (p.startsWith('::') || /^:(before|after)$/.test(p)) return [0, 0, 1]
  if (p[0] !== ':') return [0, 0, 1]
  const fn = /^:([\w-]+)\((.*)\)$/s.exec(p)
  if (!fn) return [0, 1, 0]
  if (fn[1] === 'where') return [0, 0, 0]
  if (/^(is|not|has|-webkit-any|matches)$/.test(fn[1])) return heaviest(splitList(fn[2]).map((s) => weight(s.replace(/^[>+~]\s*/, ''))))
  if (/^(nth-(last-)?of-type|nth-(last-)?child)$/.test(fn[1])) return /\sof\s/.test(fn[2]) ? null : [0, 1, 0]
  return fn[1] === 'lang' || fn[1] === 'dir' ? [0, 1, 0] : null
}

/** The part of `:is()` as heavy as `top`, or null: weight can only be added. */
function heavier(selector, w, top) {
  const d = [top[0] - w[0], top[1] - w[1], top[2] - w[2]]
  if (d.some((n) => n < 0)) return null
  const [pre, last] = lastCompound(selector)
  const parts = simples(last)
  const cls = parts.find((p) => p[0] === '.')
  // A pseudo-element closes the compound: weight goes before it.
  const end = parts.findIndex((p) => simpleWeight(p)[2] === 1 && p[0] === ':')
  const pad = ':not(#_)'.repeat(d[0]) + (cls ?? ':not(._)').repeat(d[1]) + ':not(_)'.repeat(d[2])
  return pre + (end < 0 ? last + pad : parts.slice(0, end).join('') + pad + parts.slice(end).join(''))
}

/** `:root:root `, `html.m-lite `: nothing but the page itself can stand there. */
const onlyRoot = (pre) => /^(?=\S*(?::root|^html))[^\s>+~]+ +$/.test(pre)
/** An inner ancestor that may be the page itself has to stay inside `:is()`. */
const mayBeRoot = (ahead) => /^(html|:root|\*|\[|:)/.test(ahead) || ROOT_CLASSES.some((c) => new RegExp(`^[^\\s>+~]*\\.${c}(?![\\w-])`).test(ahead))

const keyed = (p) => p !== '*' && p[0] !== ':'
/** What every engine of ours reads: a list with one unknown part is thrown away whole, an `:is()` is not. */
const plain = (s) => !/:(?!(?:not|is|root|hover|active|focus|disabled|checked|empty|(?:first|last|only)-child|nth-(?:last-)?child|nth-of-type|(?:first|last)-of-type)\b)/.test(s)

/** The same selector as a list where every item is found by its class, id, tag or attribute, as far as it can be. */
export function writeOut(selector) {
  const [pre, last] = lastCompound(selector)
  const parts = simples(last)
  if (!parts || parts.some(keyed)) return [selector]
  const at = parts.findIndex((p) => /^:is\(/.test(p))
  if (at < 0) return [selector]
  const args = splitList(parts[at].slice(4, -1))
  const weights = args.map(weight)
  const top = heaviest(weights)
  if (!top) return [selector]
  const rest = [...parts.slice(0, at), ...parts.slice(at + 1)].join('')
  const good = []
  const left = []
  args.forEach((a, i) => {
    const [ahead] = lastCompound(a)
    // `.x :is(.a .b)` lets .a stand above .x; written out it would not. Above the page nothing stands.
    const free = !ahead || !pre.trim() || (onlyRoot(pre) && !mayBeRoot(ahead))
    const same = free && plain(a) ? heavier(a, weights[i], top) : null
    if (same) good.push(same)
    else left.push(a)
  })
  if (!good.length) return [selector]
  const out = good.flatMap((a) => {
    const [ahead, own] = lastCompound(a)
    return writeOut(pre + ahead + own + rest)
  })
  if (!left.length) return out
  // The weight of `:is()` is that of its heaviest part: one of them stays to hold it.
  if (!args.some((a, i) => left.includes(a) && cmp(weights[i], top) === 0)) left.push(good[0])
  return [...out, pre + [...parts.slice(0, at), `:is(${left.join(', ')})`, ...parts.slice(at + 1)].join('')]
}

/** PostCSS plugin. */
export function keyedCss() {
  return {
    postcssPlugin: 'millida-keyed-css',
    OnceExit(root) {
      root.walkRules((rule) => {
        if (!rule.selector.includes(':is(') || /keyframes$/.test(rule.parent?.name ?? '')) return
        const list = splitList(rule.selector)
        const next = list.flatMap(writeOut)
        if (next.length !== list.length || next.some((s, i) => s !== list[i])) rule.selector = next.join(', ')
      })
    },
  }
}
keyedCss.postcss = true
