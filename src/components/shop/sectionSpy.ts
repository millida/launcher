/**
 * Какой раздел ленты сейчас под полосой. `tops` — прокрутка, при которой раздел встаёт под полосу (по порядку),
 * `pos` — прокрутка сейчас, `max` — до упора, `slack` — на сколько раньше раздел считается открытым.
 * Последние разделы бывают короче экрана и до полосы не доезжают: они делят остаток ленты поровну, и у самого
 * низа горит последний.
 */
export function activeSection(tops: readonly number[], pos: number, max: number, slack: number): number {
  let at = 0
  let base = 0
  let far = 0
  while (far < tops.length && tops[far]! <= max + 1) far++
  for (let i = 0; i < far; i++) {
    const from = tops[i]! - slack
    base = Math.max(0, from)
    if (pos >= from) at = i
  }
  const rest = tops.length - far
  if (max < 1) return at
  for (let j = 1; j <= rest; j++) {
    const from = Math.min(tops[far + j - 1]! - slack, base + ((max - base) * j) / rest)
    if (pos >= from - 2) at = far + j - 1
  }
  return at
}

/** Раздел меняется, когда лента зашла за границу с запасом: дрожь тачпада на стыке не перекидывает кнопку туда-обратно. */
export function steadySection(tops: readonly number[], pos: number, max: number, slack: number, was: number, play = 24): number {
  const at = activeSection(tops, pos, max, slack)
  if (was < 0 || at === was || pos <= 1 || pos >= max - 2) return at
  const sure = activeSection(tops, pos + (at > was ? -play : play), max, slack)
  return at > was ? Math.max(was, sure) : Math.min(was, sure)
}
