// Authors offered while a code is typed. The service ranks them (GET /creator-codes/suggest); here is only the pause between letters and the answers already seen.
import { useEffect, useState } from 'react'
import { api } from './api'

export interface SuggestedAuthor {
  code: string
  name: string
  avatarUrl: string | null
}

export const SUGGEST_FROM = 2
const PAUSE_MS = 160
const KEEP = 60
const seen = new Map<string, SuggestedAuthor[]>()

export const suggestKey = (typed: string): string => typed.trim().toLowerCase()

export function readSuggested(raw: unknown): SuggestedAuthor[] {
  const list = (raw as { authors?: unknown } | null)?.authors
  if (!Array.isArray(list)) return []
  return list
    .filter((a): a is Partial<SuggestedAuthor> & { code: string } => typeof a?.code === 'string' && !!a.code)
    .slice(0, 5)
    .map((a) => ({ code: a.code, name: a.name || a.code, avatarUrl: a.avatarUrl ?? null }))
}

export const isExact = (a: SuggestedAuthor | undefined, typed: string): boolean => a?.code.toLowerCase() === suggestKey(typed)

/** null while nothing is known for these letters; a failed request offers nothing and stays silent. */
export function useAuthorSuggestions(typed: string, on: boolean): { key: string; list: SuggestedAuthor[] } | null {
  const key = suggestKey(typed)
  const asks = on && key.length >= SUGGEST_FROM
  const [found, setFound] = useState<{ key: string; list: SuggestedAuthor[] } | null>(null)
  useEffect(() => {
    if (!asks) return setFound(null)
    const ready = seen.get(key)
    if (ready) return setFound({ key, list: ready })
    let alive = true
    const id = window.setTimeout(() => {
      api<unknown>('/creator-codes/suggest?q=' + encodeURIComponent(key))
        .then((raw) => {
          const list = readSuggested(raw)
          if (seen.size >= KEEP) seen.delete(seen.keys().next().value as string)
          seen.set(key, list)
          if (alive) setFound({ key, list })
        })
        .catch(() => alive && setFound(null))
    }, PAUSE_MS)
    return () => {
      alive = false
      window.clearTimeout(id)
    }
  }, [asks, key])
  return asks ? found : null
}
