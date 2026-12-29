const two = (n: number) => String(n).padStart(2, '0')
/** «02:05:09» до начала ночи. */
export const clockText = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return two(Math.floor(s / 3600)) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60)
}
