import { sounding, useMusic } from '../../state/music'

let heard = false
/**
 * Что слышно сейчас и на какой секунде: под это танцует герой лобби. Выключена или без звука — null.
 * Тишина между дорожками включённой музыки — дорожка без имени: герой под неё только качается.
 */
export function musicClock(): { src: string; at: number } | null {
  const { playing, muted, level, tracks, index } = useMusic.getState()
  const cur = tracks[index]
  if (!playing || muted || level <= 0 || !cur) return null
  const { audio, season } = sounding()
  if (season) return { src: cur.src, at: season.at() }
  if (cur.link) return { src: cur.link.key, at: performance.now() / 1000 }
  if (audio && !audio.paused) {
    heard = true
    return { src: cur.src, at: audio.currentTime }
  }
  return heard ? { src: '', at: performance.now() / 1000 } : null
}
