/// Куда лаунчер может отправить игрока платить или управлять подпиской: шлюзы
/// провайдеров (Antilopay, Enot) и сам сайт. Ссылку с другим хостом не
/// открываем — подменённый ответ или запись в localStorage не уведёт на фишинг
/// (аудит 24.09.2026).
// aurapay.tech — страница карты Aurapay (касса карт с 19.10.2026, службы: aurapay.service.ts isPayformUrl).
const PAY_DOMAINS = ['antilopay.com', 'enot.io', 'aurapay.tech', 'millida.net']

export function isPaymentUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    return PAY_DOMAINS.some((d) => host === d || host.endsWith('.' + d))
  } catch {
    return false
  }
}

/// Ссылка СБП для QR в окне оплаты: только НСПК. QR сканирует телефон игрока,
/// и подменённая ссылка увела бы его банк на чужие реквизиты.
export function isSbpQrUrl(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname.toLowerCase() === 'qr.nspk.ru'
  } catch {
    return false
  }
}
