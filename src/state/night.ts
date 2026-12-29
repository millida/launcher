import { useMemo } from 'react'
import { onRealtime } from '../lib/realtime'
import type { PendingChest } from '../lib/rubies'
import { nightChestOf } from '../components/daily/ChestOpen'
import { chestList, useDaily } from './daily'

/**
 * Сундук новогодней ночи. Кладёт его служба сама всем, кто в лаунчере с 23:00 до 01:00 по своим часам; здесь он — обычный
 * неоткрытый сундук со своей пометкой. Кнопка окна ничего не выдаёт, она только открывает.
 */
export function useNightChest(): PendingChest | null {
  const status = useDaily((s) => s.status)
  const pending = useDaily((s) => s.pending)
  return useMemo(() => nightChestOf(chestList({ status, pending })), [status, pending])
}

/** Служба раздаёт раз в минуту. Спрашиваем редко и вразнобой: в полночь кнопку жмут тысячи людей сразу. */
const ASK_MS = 15_000
export const GIVE_UP_MS = 150_000

/** Ждать сундук: сигнал службы или свой редкий вопрос. `late` — не пришёл за две с половиной минуты. */
export function awaitNight(late: () => void): () => void {
  const load = () => void useDaily.getState().load()
  let timer = 0
  const again = () => {
    timer = window.setTimeout(() => (load(), again()), ASK_MS * (0.7 + Math.random() * 0.6))
  }
  load()
  again()
  const off = onRealtime('account', load)
  const end = window.setTimeout(late, GIVE_UP_MS)
  return () => (window.clearTimeout(timer), window.clearTimeout(end), off())
}
