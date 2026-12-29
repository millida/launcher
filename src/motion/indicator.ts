import { motionLevel } from './level'
import { after, glide } from './play'
import { Plate, rectOf, type Rect } from './plate'

/**
 * Подложка выбранного пункта переезжает: у вкладок, переключателей и верхнего меню. В покое ничего лишнего нет — фон рисует
 * сама выбранная кнопка; на время пути её фон прячется, и вместо него едет плита той же формы и цвета.
 */
const BOX = '.segs, .tb-tabs, .bpg-kinds, [data-slide]'
const ON = ':scope > .on, :scope > [aria-selected="true"], :scope > [aria-current="page"]'
const MS = 180

const plates = new WeakMap<HTMLElement, { plate: Plate; stop: () => void }>()

function within(el: HTMLElement, box: HTMLElement): Rect {
  const a = rectOf(el)
  const b = rectOf(box)
  return { x: a.x - b.x - box.clientLeft + box.scrollLeft, y: a.y - b.y - box.clientTop + box.scrollTop, w: a.w, h: a.h }
}

function slide(box: HTMLElement, from: Rect, on: HTMLElement) {
  const old = plates.get(box)
  const start = old ? null : from
  old?.stop()
  const plate = old?.plate ?? new Plate('mo-slide', 5)
  plate.el.style.color = getComputedStyle(on).backgroundColor
  if (!plate.el.isConnected) box.prepend(plate.el)
  box.setAttribute('data-mo-slide', '')
  void plate.fly(within(on, box), { ms: MS, from: start ?? undefined })
  void glide(on, {}, { ms: 0 })
  const stop = after(MS, () => {
    plates.delete(box)
    box.removeAttribute('data-mo-slide')
    plate.el.remove()
  })
  plates.set(box, { plate, stop })
}

export function initIndicator() {
  document.addEventListener(
    'click',
    (e) => {
      if (motionLevel() === 'off' || !(e.target instanceof Element)) return
      const box = e.target.closest<HTMLElement>(BOX)
      const was = box?.querySelector<HTMLElement>(ON)
      if (!box || !was || was.contains(e.target)) return
      const from = within(was, box)
      // Состояние меняет React на этом же нажатии; кадр ещё не нарисован.
      requestAnimationFrame(() => {
        const on = box.isConnected ? box.querySelector<HTMLElement>(ON) : null
        if (on && on !== was) slide(box, from, on)
      })
    },
    true,
  )
}
