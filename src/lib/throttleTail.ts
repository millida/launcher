/**
 * Не чаще раза в `ms`, и последний вызов всегда доходит (через `ms` после предыдущего).
 * Для дорогой подгонки под размер окна: пока тянут рамку, ResizeObserver зовёт её
 * каждый кадр, а пересборка холстов и WebGL на каждом шаге и даёт лаг (баг портала 30.11).
 */
export function throttleTail(fn: () => void, ms: number): { call: () => void; cancel: () => void } {
  let last = -Infinity
  let timer: ReturnType<typeof setTimeout> | 0 = 0
  const fire = () => {
    timer = 0
    last = Date.now()
    fn()
  }
  return {
    call() {
      if (timer) return
      const wait = last + ms - Date.now()
      if (wait <= 0) fire()
      else timer = setTimeout(fire, wait)
    },
    cancel() {
      if (timer) clearTimeout(timer)
      timer = 0
    },
  }
}
