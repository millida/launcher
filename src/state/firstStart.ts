import { startFirstDay } from '../lib/firstDay'
import { noted } from '../lib/noted'
import { writePref } from '../lib/prefs'

/**
 * Первый запуск без единого экрана (владелец 29.12.2026: «зашёл — и сразу в игре, сразу на главной»): новичок после входа
 * стоит в обычном лобби, на «Играть» уже обычный Minecraft (screens/Play, isDayZero). Чужие сборки ждут в «Сборках»
 * (state/foundBuilds), код друга — в «Друзьях», код автора — в магазине.
 */
const DONE = 'm-onb-done'

let startedNow = false
/** Первый запуск был в этом же сеансе: второго захода ещё не было. */
export const firstVisit = (): boolean => startedNow

/** Не новичок: метки «пройден» нет, а играл. */
export const passFirstStart = (): void => writePref(DONE, '1')

/** О чём раньше спрашивали экранами: запуск с системой и код друга из ссылки. Любой отказ молча. */
export function firstStart(): void {
  startedNow = true
  startFirstDay()
  passFirstStart()
  void import('../lib/autostart').then((m) => m.autostartForNewcomer()).catch(noted('first-autostart'))
  void import('./firstFriend').then((m) => m.settleFirstFriend()).catch(noted('first-friend'))
}
