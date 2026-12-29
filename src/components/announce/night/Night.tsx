import type { Announcement } from '../../../lib/announce'
import { NightPlate } from './NightPlate'
import { NightWindow } from './NightWindow'

/** Всё новогоднее одной ленивой частью: окно ночи и плашка в лобби. */
export default function Night({ open, shut }: { /** Объявление, которое сейчас показывают. */ open: Announcement | null; /** Окно ночи на экране или ждёт очереди. */ shut: boolean }) {
  return (
    <>
      {open ? <NightWindow key={open.id} a={open} /> : null}
      <NightPlate shut={shut} />
    </>
  )
}
