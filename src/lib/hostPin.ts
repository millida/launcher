import type { ServerEntry } from '../ipc/commands'

const HOST_PIN_KEY = 'm-host-pin'
const ROUTES_REMEMBERED = 4

export type HostPin = { name: string; addr: string; was: ServerEntry[] }

export function parseHostPin(raw: string | null): HostPin | null {
  if (!raw) return null
  try {
    const { name, addr, was } = JSON.parse(raw) as { name?: unknown; addr?: unknown; was?: unknown }
    if (typeof addr !== 'string' || !addr) return null
    const routes = Array.isArray(was)
      ? was.filter((e): e is ServerEntry => !!e && typeof e.name === 'string' && typeof e.ip === 'string' && !!e.ip)
      : []
    return { name: typeof name === 'string' ? name : '', addr, was: routes }
  } catch {
    return null
  }
}

export function nextHostPin(prev: HostPin | null, name: string, addr: string): HostPin {
  const earlier = prev ? [{ name: prev.name, ip: prev.addr }, ...prev.was] : []
  const was: ServerEntry[] = []
  for (const e of earlier) {
    if (e.ip === addr || was.some((w) => w.ip === e.ip && w.name === e.name)) continue
    was.push(e)
  }
  return { name, addr, was: was.slice(0, ROUTES_REMEMBERED) }
}

export function readHostPin(): HostPin | null {
  try {
    return parseHostPin(localStorage.getItem(HOST_PIN_KEY))
  } catch {
    return null
  }
}

export function rememberHostPin(name: string, addr: string): void {
  try {
    localStorage.setItem(HOST_PIN_KEY, JSON.stringify(nextHostPin(readHostPin(), name, addr)))
  } catch {}
}

export function forgetHostPin(): void {
  try {
    localStorage.removeItem(HOST_PIN_KEY)
  } catch {}
}

export function hostPinReplaces(addr: string): ServerEntry[] {
  const pin = readHostPin()
  return pin && pin.addr === addr ? pin.was : []
}
