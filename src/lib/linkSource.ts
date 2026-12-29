const SITE = /^https:\/\/(?:www\.)?millida\.net(?=[/?#]|$)/i
/// The sign-in page takes a one-time code in its address: nothing is added there.
const LEFT_ALONE = /^https:\/\/[^/?#]+(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/(?:auth|login)(?=[/?#]|$)/i

/**
 * A link to millida.net says it was opened from the launcher and from which screen, so the site can count these
 * visits. The rest of the address stays byte for byte; marks the caller has set itself win.
 */
export function withLauncherSource(url: string, screen: string): string {
  if (!SITE.test(url) || LEFT_ALONE.test(url)) return url
  const at = url.indexOf('#')
  const page = at < 0 ? url : url.slice(0, at)
  const has = (key: string) => new RegExp(`[?&]${key}=`).test(page)
  const marks: string[] = []
  if (!has('utm_source')) marks.push('utm_source=launcher')
  if (!has('utm_campaign') && screen) marks.push('utm_campaign=' + encodeURIComponent(screen))
  if (!marks.length) return url
  const glue = !page.includes('?') ? '?' : /[?&]$/.test(page) ? '' : '&'
  return page + glue + marks.join('&') + (at < 0 ? '' : url.slice(at))
}
