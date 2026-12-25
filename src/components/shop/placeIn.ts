/** Место узла внутри `.app` по вёрстке: ни прокрутка, ни выезд экрана на него не влияют. */
export function placeIn(el: HTMLElement, app: HTMLElement) {
  let x = 0
  let y = 0
  for (let node: HTMLElement | null = el; node && node !== app; node = node.offsetParent as HTMLElement | null) {
    x += node.offsetLeft
    y += node.offsetTop
  }
  return { x, y, w: el.offsetWidth }
}
