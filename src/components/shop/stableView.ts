import { useRef } from 'react'

type Fn = (...args: unknown[]) => unknown
type Bag = Record<string, unknown>

const isPlain = (v: unknown): v is Bag => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype

const hasFn = (o: Bag) => Object.values(o).some((v) => typeof v === 'function')

function shallowEqual(a: Bag, b: Bag): boolean {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => Object.is(a[k], b[k]))
}

function sameView(a: Bag, b: Bag): boolean {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => {
    const x = a[k]
    const y = b[k]
    if (Object.is(x, y)) return true
    return isPlain(x) && isPlain(y) && hasFn(x) && hasFn(y) && shallowEqual(x, y)
  })
}

function readPath(root: unknown, path: readonly string[]): unknown {
  let v = root
  for (const p of path) v = isPlain(v) ? v[p] : undefined
  return v
}

export interface StableViewCache {
  latest: Bag
  delegates: Map<string, Fn>
  view: Bag | null
}

export const newStableViewCache = (): StableViewCache => ({ latest: {}, delegates: new Map(), view: null })

/**
 * Projects `value` into an object whose identity only changes when a data field changes.
 * Functions (top level and inside nested plain objects that hold functions) become stable
 * delegates that always call the latest version, so a memoized consumer that skips a render
 * never runs a stale closure.
 */
export function stableView<T extends Bag>(cache: StableViewCache, value: T): T {
  cache.latest = value
  const delegate = (path: string[]): Fn => {
    const key = path.join('\u0000')
    let f = cache.delegates.get(key)
    if (!f) {
      f = (...args) => (readPath(cache.latest, path) as Fn)(...args)
      cache.delegates.set(key, f)
    }
    return f
  }
  const project = (obj: Bag, path: string[], deep: boolean): Bag => {
    const out: Bag = {}
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'function') out[k] = delegate([...path, k])
      else if (deep && isPlain(v) && hasFn(v)) out[k] = project(v, [...path, k], false)
      else out[k] = v
    }
    return out
  }
  const next = project(value, [], true)
  if (cache.view && sameView(cache.view, next)) return cache.view as T
  cache.view = next
  return next as T
}

export function useStableView<T extends Bag>(value: T): T {
  const cache = useRef<StableViewCache | null>(null)
  cache.current ??= newStableViewCache()
  return stableView(cache.current, value)
}
