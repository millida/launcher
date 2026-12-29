import { useEffect, useState } from 'react'
import { hasMillidaAccount } from '../lib/api'
import { abArms, abArm } from '../lib/abArm'
import { DEMO_USER } from '../lib/demo'
import { ENTRY_TTL_MS, hostCreatePayload, type HostEntry } from '../lib/hostingEntry'
import { track } from '../lib/telemetry'
import { setScreen, useUi } from './ui'
import { MILLIDA_USER_KEY } from './accounts'
import { loadOwnServers } from './ownServers'

const ENTRY_KEY = 'm-host-entry'
const COUNT_KEY = 'm-host-count'
let mem: HostEntry | null = null

function readEntry(): HostEntry | null {
  if (mem) return mem
  try {
    const v = JSON.parse(sessionStorage.getItem(ENTRY_KEY) || 'null')
    if (v && typeof v.src === 'string' && typeof v.at === 'number') return (mem = v)
  } catch {}
  return null
}

export function noteHostingEntry(src: string) {
  mem = { src, at: Date.now() }
  try {
    sessionStorage.setItem(ENTRY_KEY, JSON.stringify(mem))
  } catch {}
}

/** Единый вход в хостинг: запоминает, откуда пришли, и открывает экран. */
export function openHosting(src: string) {
  noteHostingEntry(src)
  setScreen('hosting')
}

let openTo: { id: string; tab?: string } | null = null

/** Сразу страница одного своего сервера: из лобби список лишний. */
export function openMyServer(id: string, src: string, tab?: string) {
  openTo = { id, tab }
  openHosting(src)
}

export function takeMyServer(): { id: string; tab?: string } | null {
  const was = openTo
  openTo = null
  return was
}

let planPick = false

/// The tariff choice, not the list of servers: the hosting screen opens the plan picker (paid plans first) once it has loaded.
export function openHostingPlans(src: string) {
  planPick = true
  openHosting(src)
}

export function takePlanPick(): boolean {
  const was = planPick
  planPick = false
  return was
}

export function resumeHosting(fallback: string) {
  const entry = readEntry()
  const age = entry ? Date.now() - entry.at : -1
  if (age < 0 || age > ENTRY_TTL_MS) noteHostingEntry(fallback)
  setScreen('hosting')
}

let busy = false
export async function myServerCount(): Promise<number | null> {
  if (DEMO_USER && abArm('host_friends_tile') === 'b') return 0
  if (!hasMillidaAccount()) return null
  return (await loadOwnServers())?.length ?? null
}

/** Список серверов вырос с прошлой проверки — игрок создал сервер. */
export async function checkHostingCreate() {
  if (busy || DEMO_USER) return
  busy = true
  try {
    const n = await myServerCount()
    if (n === null) return
    let prev: number | null = null
    try {
      const uid = localStorage.getItem(MILLIDA_USER_KEY)
      if (!uid) return
      const key = COUNT_KEY + ':' + uid
      const raw = localStorage.getItem(key)
      prev = raw === null ? null : Number(raw)
      localStorage.setItem(key, String(n))
    } catch {}
    if (prev !== null && n > prev) track('hosting_create', hostCreatePayload(readEntry(), Date.now(), abArms()))
  } finally {
    busy = false
  }
}

/** Проверка при старте и каждый раз, когда игрок уходит с экрана хостинга. */
export function watchHostingCreate(): () => void {
  void checkHostingCreate()
  let prev = useUi.getState().screen
  return useUi.subscribe((s) => {
    if (prev === 'hosting' && s.screen !== 'hosting') void checkHostingCreate()
    prev = s.screen
  })
}

/** Сколько у игрока своих серверов хостинга (null — ещё не знаем). */
export function useMyServerCount(): number | null {
  const [n, setN] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    void myServerCount().then((c) => alive && setN(c))
    return () => {
      alive = false
    }
  }, [])
  return n
}
