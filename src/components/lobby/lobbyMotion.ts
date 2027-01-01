export function lobbyMotion(lite: boolean, playing: boolean, launching: boolean, animated: boolean) {
  const paused = lite && !launching && (playing || !animated)
  const cap = lite ? (launching ? 20 : 15) : Infinity
  return { paused, cap }
}
