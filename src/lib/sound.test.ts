import { expect, test } from 'bun:test'
import { isPrimaryPress, soundAllowed } from './sound'
import type { SoundEvent, SoundMode } from './sound'

const cases: Array<[string, SoundEvent, SoundMode, boolean]> = [
  ['сообщение друга звучит в режиме уведомлений', 'notify', 'notify', true],
  ['сообщение друга звучит и в режиме "все звуки"', 'notify', 'all', true],
  ['выключенный звук молчит везде', 'notify', 'off', false],
  ['щелчок играет uiSound, второй раз отсюда он не звучит', 'click', 'all', false],
  ['падение игры зовёт к лаунчеру и в режиме уведомлений', 'crash', 'notify', true],
  ['удачное действие в режиме уведомлений молчит', 'success', 'notify', false],
  ['сундук в режиме уведомлений молчит', 'chest_open', 'notify', false],
  ['эффекты звучат в режиме "все звуки"', 'chest_open', 'all', true],
]

for (const [name, ev, mode, want] of cases) {
  test(name, () => {
    expect(soundAllowed(ev, mode)).toBe(want)
  })
}

// Кнопки лаунчера работают по нажатию левой кнопкой: остальные не запускают
// действие, поэтому не должны ни звучать, ни рисовать нажатие.
const pressCases: Array<[string, number, boolean, boolean]> = [
  ['левая кнопка нажимает', 0, true, true],
  ['правая кнопка не нажимает', 2, true, false],
  ['средняя кнопка не нажимает', 1, true, false],
  ['кнопка «назад» не нажимает', 3, true, false],
  ['кнопка «вперёд» не нажимает', 4, true, false],
  ['второе касание мультитача не нажимает', 0, false, false],
]

for (const [name, button, isPrimary, want] of pressCases) {
  test(name, () => {
    expect(isPrimaryPress({ button, isPrimary })).toBe(want)
  })
}
