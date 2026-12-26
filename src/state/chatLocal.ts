import { create } from 'zustand'

/** Закреплённые чаты и черновики: на этом компьютере, служба их не хранит. */
const PINS_KEY = 'm-chat-pins'
const DRAFTS_KEY = 'm-chat-drafts'
const MAX_PINS = 5

function read<T>(key: string, ok: (v: unknown) => v is T, none: T): T {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) || 'null')
    return ok(v) ? v : none
  } catch {
    return none
  }
}
const write = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* хранилище закрыто — останется до перезапуска */
  }
}
const isList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')
const isMap = (v: unknown): v is Record<string, string> => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string')

export const useChatLocal = create<{ pins: string[]; drafts: Record<string, string> }>(() => ({
  pins: read(PINS_KEY, isList, []),
  drafts: read(DRAFTS_KEY, isMap, {}),
}))

export function togglePin(key: string) {
  const { pins } = useChatLocal.getState()
  const next = pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key].slice(-MAX_PINS)
  useChatLocal.setState({ pins: next })
  write(PINS_KEY, next)
}

export function keepDraft(key: string, text: string) {
  const { drafts } = useChatLocal.getState()
  const clean = text.trim() ? text : ''
  if ((drafts[key] || '') === clean) return
  const next = { ...drafts }
  if (clean) next[key] = clean
  else delete next[key]
  useChatLocal.setState({ drafts: next })
  write(DRAFTS_KEY, next)
}
