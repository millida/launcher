// The site's file resolver answers 422 «Этот файл автор раздаёт только со своей страницы: <host>»
// when a file exists only on the author's page (Modrinth, CurseForge). The text carries no address,
// so the page comes from the item card (`sourceUrl`, `curseforgeId`).

const AUTHOR_ONLY = /автор раздаёт только со своей страницы/i

/** The refusal of a file that the mirror does not hold. */
export function isAuthorOnly(e: unknown): boolean {
  return AUTHOR_ONLY.test(String((e as { message?: string } | null)?.message ?? e ?? ''))
}

const OWN_HOSTS = /(^|\.)(modrinth\.com|curseforge\.com)$/i

/** The author's page for an item: its source link when it is a known site, else the CurseForge project by id. */
export function authorPageUrl(item: { sourceUrl?: string | null; curseforgeId?: number | null } | null | undefined): string | null {
  if (!item) return null
  try {
    if (item.sourceUrl) {
      const u = new URL(item.sourceUrl)
      if (u.protocol === 'https:' && OWN_HOSTS.test(u.hostname)) return u.toString()
    }
  } catch {
    /* a broken address falls through to the id */
  }
  return item.curseforgeId && item.curseforgeId > 0 ? `https://www.curseforge.com/projects/${item.curseforgeId}` : null
}
