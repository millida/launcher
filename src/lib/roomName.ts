// Room names are public: they stand in the rooms list for everyone. A name passes only without swearing,
// including the usual ways around a filter — Latin look-alikes (xyй), digits (6ля, 3аебал), transliteration
// (blyat, pizdec) and letters split by spaces or dots (х у й, с.у.к.а).
import { isProfane } from './chatProfanity'

/** Transliterated Russian swearing: a chat filter reads Cyrillic only. */
const TRANSLIT = /(?:^|[^a-z])(?:hu[iyj]|xu[iyj]|pi[zs]d|pezd|eba[tln]|yeba|ebal|bl[yj]a(?:t|d|$)|pid[oa]?r|suk[ai](?:$|[^a-z])|mudak|zalup|shl[yj]?uh)/

/** `6ля` and `4мо` are swearing with a digit for a letter; the chat filter folds only 0 and 3. */
const DIGITS: Record<string, string> = { '6': 'б', '4': 'ч', '1': 'и' }

const words = (s: string) => s.split(/[^\p{L}\p{N}@]+/u).filter(Boolean)

/** Letters split by spaces, dots or dashes («х у й», «с.у.к.а») read as the word they spell. */
function spelled(s: string): string[] {
  const out: string[] = []
  let run = ''
  for (const w of words(s)) {
    if ([...w].length === 1) run += w
    else {
      if (run.length >= 3) out.push(run)
      run = ''
    }
  }
  if (run.length >= 3) out.push(run)
  return out
}

export function roomNameProfane(name: string): boolean {
  const lower = name.toLowerCase()
  const latin = lower.replace(/[^a-z\s]/g, ' ')
  if (TRANSLIT.test(latin) || words(latin).some((w) => TRANSLIT.test(w))) return true
  const candidates = [...words(lower), ...spelled(lower)]
  return candidates.some((w) => isProfane(w) || isProfane([...w].map((ch) => DIGITS[ch] ?? ch).join('')))
}
