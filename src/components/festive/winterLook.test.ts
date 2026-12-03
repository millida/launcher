import { expect, test } from 'bun:test'
import { festiveLook, winterLook } from './festiveBackdrop'

test('новогодняя тема: свой фон игрока остаётся, праздничные краски — только вместо сцены по умолчанию', () => {
  const festive = festiveLook('b')
  expect(winterLook('asset://localhost/wallpaper/wp_1.webp', festive), 'загруженная картинка не заменяется праздничными лучами').toBeUndefined()
  expect(winterLook('/bg/bg4-wide.webp', festive), 'картинка из галереи — тоже выбор игрока').toBeUndefined()
  expect(winterLook(null, festive), 'без своего фона — праздничная сцена').toBe(festive)
})
