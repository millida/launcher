export const FIT_MIN_PX = 10

const overflows = (el: HTMLElement) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1

export function fitText(el: HTMLElement, minPx = FIT_MIN_PX): number {
  el.style.fontSize = ''
  let size = parseFloat(getComputedStyle(el).fontSize)
  while (overflows(el) && size > minPx) {
    size = Math.max(minPx, size - 1)
    el.style.fontSize = size + 'px'
  }
  return size
}
