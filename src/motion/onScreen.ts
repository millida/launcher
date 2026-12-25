/** Видим ли элемент по-настоящему: спрятанная под страницей лента место в вёрстке хранит, но на экране её нет. */
export const onScreen = (el: HTMLElement): boolean => (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : !!el.offsetParent)
