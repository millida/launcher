/**
 * Темп дорожек радио: удары в минуту и секунда первого удара. Посчитан из самих файлов: пики громкости по сетке, до сотой
 * темпа и до 10 мс начала. Дорожка сама может назвать свой темп полем `beat`.
 */
export type Beat = readonly [bpm: number, first: number]

const RADIO: Record<string, Beat> = {
  '01-starlight-city': [115, 0.023],
  '02-chibi-ninja': [161.71, 0.123],
  '03-secret-base': [122, 0.253],
  '04-jumpshot': [182.8, 0.123],
  '05-level-2': [105.5, 0.273],
  '06-hhavok': [119.95, 0.043],
  '07-dizzy-spells': [100.96, 0.493],
  'm1-first-block': [128, 0.463],
  'm2-gold-hour': [120.02, 0.493],
  'm3-edge': [112, 0.523],
  'm4-bells': [149.98, 0.383],
  'm5-platformer': [156, 0.373],
  'm6-desktop': [108, 0.553],
  'm7-cursor': [125.98, 0.463],
}

/** Своя музыка игрока и ссылки: темпа не знаем, качается спокойно. */
const UNKNOWN: Beat = [104, 0]
/** Быстрее этого фигура танцует вполовину темпа: ноги не успевают. */
const FAST = 150

export function tempoOf(src: string, own?: Beat): { bpm: number; first: number; known: boolean } {
  const name = (src.split(/[?#]/)[0]!.split('/').pop() ?? '').replace(/\.\w+$/, '')
  const beat = own ?? RADIO[name]
  const [bpm, first] = beat ?? UNKNOWN
  return { bpm: bpm > FAST ? bpm / 2 : bpm, first, known: !!beat }
}
