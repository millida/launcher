/** Соседние карточки спрашивают одно и то же, а каждый вопрос о стиле заставляет браузер пересчитать страницу. */
const roots = new WeakMap<Element, HTMLElement>()

/**
 * Прокручиваемый предок элемента. Экраны лаунчера листаются внутри `.content`, а не окном, поэтому
 * IntersectionObserver без `root` и `<img loading="lazy">` запаса вокруг экрана не дают: предок режет элемент
 * раньше, чем браузер прибавит `rootMargin`. Картинка начинала грузиться, только когда карточка уже видна
 * (замер 23.12.2026: 705 из 897 карточек стояли пустыми дольше 0,3 с). Запас считается от этого предка.
 */
export function scrollRoot(el: Element): HTMLElement | null {
  const way: Element[] = []
  let root: HTMLElement | null = null
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const known = roots.get(node)
    if (known?.contains(node)) {
      root = known
      break
    }
    way.push(node)
    if (/(auto|scroll)/.test(getComputedStyle(node).overflowY)) {
      root = node
      break
    }
  }
  if (root) for (const node of way) roots.set(node, root)
  return root
}
