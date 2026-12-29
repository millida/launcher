import { hasTauri } from '../ipc/tauri'
import { msProfile, msSetCape, setLocalSkin } from '../ipc/commands'
import { ensureMsAuth } from '../state/msLogin'
import { getAccount } from '../state/accounts'
import { hasMillidaAccount } from './api'
import { applyCatalogCape, applyWardrobeItem, loadMojangCapes, loadWardrobe, uploadTexture } from './gameProfile'

/** Картинка плаща строкой: своего плаща нет ни в гардеробе, ни в каталоге — вернуть его можно только самой картинкой. */
async function pictureOf(url: string): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
  let text = ''
  for (const b of bytes) text += String.fromCharCode(b)
  return btoa(text)
}

/**
 * Снять плащ везде, откуда его берёт игра: с аккаунта Millida, с лицензии Mojang и из копии для сборок. Раньше у лицензии он
 * оставался, игра брала его из сессии, и он возвращался. Ответ — как вернуть (кнопка «Вернуть»).
 */
export async function takeOffCape(): Promise<() => Promise<void>> {
  const was = hasMillidaAccount() ? await loadWardrobe().catch(() => null) : null
  const url = was?.active.capeUrl || ''
  const slim = was?.active.model === 'slim'
  const back: (() => Promise<unknown>)[] = []

  if (hasMillidaAccount()) {
    // Картинку берём до того, как снять: после её может уже не быть.
    const own = url ? was!.items.find((i) => i.kind === 'cape' && i.url === url) : undefined
    const shelf = url && !own ? await loadMojangCapes().then((l) => (l.items || []).find((c) => c.url === url), () => undefined) : undefined
    const picture = url && !own && !shelf ? await pictureOf(url).catch(() => '') : ''
    await uploadTexture('cape', null)
    if (own) back.push(() => applyWardrobeItem(own.id))
    else if (shelf) back.push(() => applyCatalogCape(shelf.id))
    else if (picture) back.push(() => uploadTexture('cape', picture, slim))
  }

  const acc = getAccount()
  if (acc?.kind === 'microsoft' && hasTauri()) {
    const ms = await ensureMsAuth(acc)
    const now = ms ? await msProfile(ms.id).then((p) => p.capes.find((c) => c.active), () => undefined) : undefined
    if (ms && now) {
      await msSetCape(ms.id, '')
      back.push(() => msSetCape(ms.id, now.id))
    }
  }
  // Копия для сборок: без этого игра без сети показывала бы снятый плащ.
  if (hasTauri()) await setLocalSkin(null, '', slim).catch(() => {})
  return async () => {
    await Promise.all(back.map((f) => f()))
  }
}
