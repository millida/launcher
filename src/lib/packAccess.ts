import { useEffect, useState } from 'react'
import { api, hasMillidaAccount, openExt } from './api'
import type { HostingPack } from '../components/playhub/data'

/*
 * Открыта ли платная сборка хостинга (Arcania и др.) этому аккаунту без кода.
 * Сервер уже засчитывает покупку в каталоге вместо кода активации (`HostingPackService.redeem` →
 * `catalogAccessOpensPack`); здесь только спрашиваем его тем же путём, что и мастер, — `POST
 * /hosting/packs/:key/check` с пустым кодом. Ответ запоминается на сессию: у ручки лимит 5 в минуту.
 */
const cache = new Map<string, Promise<boolean>>()

export function checkPackAccess(key: string): Promise<boolean> {
  let p = cache.get(key)
  if (!p) {
    p = api<{ ok: boolean }>('/hosting/packs/' + encodeURIComponent(key) + '/check', { method: 'POST', body: JSON.stringify({ code: '' }) })
      .then((r) => !!(r && r.ok))
      .catch(() => false)
    cache.set(key, p)
  }
  return p
}

/** Купил — сбросить ответ, чтобы плитка и окно установки спросили заново. */
export const forgetPackAccess = (key: string) => void cache.delete(key)

/** true — ставится без кода, false — нужен код или покупка, null — ещё спрашиваем или сборка без кода. */
export function usePackAccess(pack: HostingPack | null): boolean | null {
  const need = !!pack && pack.requireKey && hasMillidaAccount()
  const [owned, setOwned] = useState<boolean | null>(null)
  useEffect(() => {
    if (!need || !pack) return
    let alive = true
    void checkPackAccess(pack.key).then((v) => alive && setOwned(v))
    return () => {
      alive = false
    }
  }, [need, pack?.key])
  if (!pack || !pack.requireKey) return true
  if (!hasMillidaAccount()) return false
  return owned
}

/** Где купить сборку: Arcania — её страница на сайте, остальные — страница сборки каталога. */
export function openPackPurchase(pack: Pick<HostingPack, 'key' | 'launcherSlug'>) {
  const slug = pack.launcherSlug || pack.key
  openExt(/^arcania/.test(slug) ? 'https://millida.net/partners/arcania-2/' : 'https://millida.net/modpacks/' + encodeURIComponent(slug))
}
