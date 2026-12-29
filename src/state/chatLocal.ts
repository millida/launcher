import { create } from 'zustand'
import { apiErrorText } from '../lib/apiError'
import { chatKey } from '../lib/overlayChats'
import { getMillidaAccount } from './accounts'
import { saveChat, type ChatItem } from './chatSync'
import { showToast } from './ui'
import { t } from '../i18n'

/** Закреплённые чаты и черновики: на этом компьютере сразу, на остальных — через службу. */
const PINS_KEY = 'm-chat-pins'
const DRAFTS_KEY = 'm-chat-drafts'
const SYNCED_KEY = 'm-chat-synced'
const MAX_PINS = 5
const DRAFT_WAIT_MS = 1500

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

const setPins = (pins: string[]) => {
  useChatLocal.setState({ pins })
  write(PINS_KEY, pins)
}
const setDrafts = (drafts: Record<string, string>) => {
  useChatLocal.setState({ drafts })
  write(DRAFTS_KEY, drafts)
}

export function togglePin(key: string) {
  const { pins } = useChatLocal.getState()
  const on = !pins.includes(key)
  const next = on ? [...pins, key].slice(-MAX_PINS) : pins.filter((k) => k !== key)
  setPins(next)
  // Служба держит те же пять: вытесненный открепляем раньше, чем закрепляем новый.
  const dropped = pins.filter((k) => k !== key && !next.includes(k))
  void Promise.all(dropped.map((k) => saveChat(k, { pinned: false })))
    .then(() => saveChat(key, { pinned: on }))
    .catch((e) => {
      setPins(pins)
      showToast(apiErrorText(e, t('Не удалось сохранить')), 'error')
    })
}

/** Что о черновиках знает служба и какие ещё ждут паузы в наборе. */
const known = new Map<string, string>()
const waiting = new Map<string, number>()

function pushDraft(key: string) {
  window.clearTimeout(waiting.get(key))
  waiting.set(
    key,
    window.setTimeout(() => {
      waiting.delete(key)
      const draft = useChatLocal.getState().drafts[key] || ''
      if ((known.get(key) || '') === draft) return
      known.set(key, draft)
      void saveChat(key, { draft }).catch(() => known.delete(key))
    }, DRAFT_WAIT_MS),
  )
}

export function keepDraft(key: string, text: string) {
  const { drafts } = useChatLocal.getState()
  const clean = text.trim() ? text : ''
  if ((drafts[key] || '') === clean) return
  const next = { ...drafts }
  if (clean) next[key] = clean
  else delete next[key]
  setDrafts(next)
  pushDraft(key)
}

/**
 * Ответ службы главнее того, что лежит на компьютере, кроме двух случаев: чат, в котором прямо сейчас печатают, и самый
 * первый ответ на этом аккаунте — тогда закреплённое и недописанное здесь уезжает в службу.
 */
export function takeFromService(items: readonly ChatItem[]) {
  const owner = getMillidaAccount()?.id || ''
  const first = localStorage.getItem(SYNCED_KEY) !== owner
  const { pins, drafts } = useChatLocal.getState()
  const all = new Set(items.map((x) => chatKey(x.id, x.room)))
  const served = items
    .filter((x) => x.pinned)
    .sort((a, b) => a.pinned - b.pinned)
    .map((x) => chatKey(x.id, x.room))
  const mine = first ? pins.filter((k) => all.has(k) && !served.includes(k)).slice(0, Math.max(0, MAX_PINS - served.length)) : []
  const nextPins = [...served, ...mine]
  const nextDrafts: Record<string, string> = {}
  for (const x of items) {
    const key = chatKey(x.id, x.room)
    known.set(key, x.draft)
    const here = drafts[key] || ''
    const text = waiting.has(key) || (first && here) ? here : x.draft
    if (text) nextDrafts[key] = text
    if (first && here && here !== x.draft) pushDraft(key)
  }
  if (nextPins.join() !== pins.join()) setPins(nextPins)
  if (JSON.stringify(nextDrafts) !== JSON.stringify(drafts)) setDrafts(nextDrafts)
  for (const k of mine) void saveChat(k, { pinned: true }).catch(() => {})
  if (first) localStorage.setItem(SYNCED_KEY, owner)
}
