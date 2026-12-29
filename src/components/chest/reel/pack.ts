/**
 * Запись сундука: один mp4 и рядом указатель. Куски в mp4 начинаются с ключевого кадра, поэтому любой можно пустить сразу.
 * Указатель говорит, где в файле лежит каждый кадр, что когда звучит и как стоит живой герой.
 */
export interface Seg {
  name: string
  from: number
  count: number
  loop: boolean
}
/** Кусок звуковой дорожки: с какого отсчёта файла, сколько, с какой секунды своего куска ролика. */
export interface SoundPart {
  seg: string
  t: number
  off: number
  len: number
  gain: number
  /** Ровный фон: играет по кругу до ближайшей тишины. */
  loop?: boolean
  /** Музыка с ритмом: с какой секунды петли начать, чтобы доли попали в картинку. */
  phase?: number
}
export interface CueAt {
  seg: string
  /** Секунды от начала куска. */
  t: number
  do: 'play' | 'quiet'
  f?: string
  gain?: number
  rate?: number
  from?: number
  pan?: number
  loop?: boolean
  ms?: number
}
export interface Track {
  /** Кадр записи, с которого герой виден, и сколько строк приходится на секунду. */
  from: number
  rate: number
  rows: number[][]
  /** Герой играет весь ролик: в строке — его поворот кватернионом, части тела и раскрытие крыльев (reel/live.ts, Limbs). */
  body?: boolean
  /** Ролик с игрой: через столько секунд на герое появляется вещь — к этому мигу приз обязан быть известен. */
  until?: number
  lights: { kind: string; decay: number; dist: number }[]
}
export interface Cut {
  src: string
  w: number
  h: number
  codec: string
  /** Настройки декодера из mp4, base64. */
  desc: string
  /** Место, размер и порядок показа каждого кадра; ключевые — отдельным списком. */
  off: number[]
  len: number[]
  pts: number[]
  keys: number[]
}
export interface Pack {
  v: 2
  id: string
  fps: number
  segs: Seg[]
  /** Из чего сведена дорожка: плееру не нужно, нужно `scripts/chest-sound/reel.py`. */
  cues?: CueAt[]
  sound: { src: string; rate: number; parts: SoundPart[]; quiet: { seg: string; t: number; ms: number }[] }
  /** Куда смотрит кадр, 0…1 по ширине, каждый четвёртый кадр: по нему режется узкий экран. */
  focus: number[]
  track: Track
  tall: number
  /** Момент имени: секунды от начала куска `boom`. */
  named: number
  /** Герой не доехал — секунды от начала `boom`, когда кадр уже пуст. */
  cuts: Cut[]
  /** Что летает перед героем: искры цвета сцены; `bolt` — молния в миг, когда вещь загорается. */
  front?: { spark: string; bolt?: boolean }
  poster: string
}

export const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

/** Где в файле кончается кусок вместе со всем, что идёт за ним само, — до ближайшей петли. */
export const endOf = (p: Pack, c: Cut, name: string): number => {
  const i = p.segs.findIndex((s) => s.name === name), s = p.segs.slice(i).find((x) => x.loop) ?? p.segs[p.segs.length - 1]!, k = s.from + s.count - 1
  return c.off[k]! + c.len[k]!
}
/** Где кусок начинается. */
export const startOf = (p: Pack, c: Cut, name: string): number => c.off[p.segs.find((s) => s.name === name)!.from]!
/** The segment where the prize comes out. A film without hits is all prize, from its first frame. */
export const burstOf = (p: Pack): Seg => p.segs.find((s) => s.name === 'boom') ?? p.segs[0]!
