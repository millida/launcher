import './motion.css'
import { initBackdrop } from './backdrop'
import { bus } from './bus'
import { initFocus } from './focus'
import { initIndicator } from './indicator'
import { initLevel } from './level'
import { initMeter } from './meter'
import { fold, initPage, land } from './page'
import { enter, leave } from './section'

/** Слой движения: кривые, рамка выбора, раскрытие плитки, смена раздела, фон. Уровни — level.ts, правила — docs/MOTION.md. */
export function initMotion() {
  initLevel()
  initBackdrop()
  initFocus()
  initPage()
  initIndicator()
  initMeter()
  Object.assign(bus, {
    leave,
    enter,
    land,
    fold,
  })
}
