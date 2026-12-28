import { api } from './api'
import { keepAnimations, releaseAnimations } from './animGate'
import { webkit } from './renderGate'

/** Имя в списке `launcherOff` (GET /mod/server-events): тот же список читает ядро, engine/game/switches.rs. */
export const SWITCH = 'webkit-anim-release'
const KEY = 'm-keep-anim'
const EVERY_MS = 15 * 60_000

/** Выключено ли в этом ответе; null — это вовсе не тот документ, верим прежнему ответу. */
export function offIn(doc: unknown): boolean | null {
  const d = doc as { servers?: unknown; launcherOff?: unknown } | null
  if (!d || !Array.isArray(d.servers)) return null
  return Array.isArray(d.launcherOff) && d.launcherOff.includes(SWITCH)
}

const read = () => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

async function ask() {
  // '1' поставлен руками на этом ПК: сервер его не отменяет. Свой ответ помним как 'server'.
  if (read() === '1') return
  const off = offIn(await api('/mod/server-events').catch(() => null))
  if (off === null) return
  keepAnimations(off)
  try {
    if (off) localStorage.setItem(KEY, 'server')
    else localStorage.removeItem(KEY)
  } catch (e) {
    console.warn('[anim-gate] switch was not remembered', e)
  }
}

/** Соединяет отпускание движений (animGate) с выключателем. Нужен только WebKit: на Windows лишних запросов нет. */
export function initAnimGate() {
  if (!webkit()) return
  keepAnimations(read() !== null)
  releaseAnimations()
  void ask()
  setInterval(() => void ask(), EVERY_MS)
}
