/**
 * Скин по нику лежит по одному адресу всегда: сменил скин — адрес прежний. Снимки «ты в наборе» и «ты в эффекте» живут на диске
 * по адресу скина и оставались с прежним лицом (владелец 26.12.2026: «почему какой-то типок, а не мой скин?»). К такому адресу
 * дописываем метку самого файла: `…/heads/skin/ник#1x8k2p`. Загрузке она не мешает: всё после `#` браузер на сервер не шлёт.
 */
const BY_NICK = /\/heads\/skin\/[^/?#]+$/

export function fileMark(bytes: Uint8Array): string {
  let h = 2166136261
  for (const b of bytes) h = Math.imul(h ^ b, 16777619)
  return (h >>> 0).toString(36)
}

export async function stampSkin(url: string, get: typeof fetch = fetch): Promise<string> {
  if (!BY_NICK.test(url)) return url
  try {
    const r = await get(url)
    return r.ok ? url + '#' + fileMark(new Uint8Array(await r.arrayBuffer())) : url
  } catch {
    // Нет связи — берём адрес как есть: снимки прежние, но вещи на карточках видны.
    return url
  }
}
