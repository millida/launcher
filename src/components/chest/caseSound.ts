import { playSample, type SoundEvent } from '../../lib/sound'
import type { Rarity } from '../../lib/rubies'
import { rarityRank } from '../shop/rarity'
import { OWN, synth, type Own } from './caseSynth'

/**
 * Звуки открытия сундука (06.10.2026): события сцены → звуки Minecraft из
 * ассетов Mojang (src-tauri/src/engine/media/sounds.rs качает их при первом
 * запуске). Высота — playbackRate того же образца. Громкость и «выключено»
 * уважает playSample (общие настройки звука). Отображение событий — чистая
 * функция `cues`, её проверяет caseSound.test.ts.
 *
 *   rumble  — сундук появился и трясётся: низкий стук дерева трижды;
 *   hit     — удар: стук дерева, каждый выше; со второго — треск, последний — сильнее;
 *   burst   — крышка: взрыв фейерверка, скрип сундука, искра опыта;
 *   reveal  — награда: валюта звенит, вещь — по редкости (эпик — испытание,
 *             легенда и выше — новый уровень и золото);
 *   up      — сундук поднялся на редкость (как Starr Drops): звон, выше с каждой ступенью;
 *   flip    — карта ×10 перевернулась: короткий щелчок, редкие — звоном редкости;
 *   best    — лучшая карта ×10 открыта последней: фанфары;
 *   charge  — сундук приседает перед ударом: стук всё чаще и выше;
 *   piece   — кусок вещи встал на место: искра опыта, каждая на ноту выше;
 *   coin    — камень вылетел: та же лесенка, выше и тише на слух;
 *   crumble — повтор рассыпался в осколки: хруст и звон вниз;
 *   slam    — подарок упал: тяжёлый низкий удар и треск камня, с эпического — ещё и взрыв;
 *   остальные (Own) — голоса своих сундуков: огонь, гром, сердце, крылья, барабан, стекло… Их считает
 *             caseSynth.ts, образцы игры только поддерживают.
 */
export type CaseSound =
  | { t: 'rumble' }
  | { t: 'hit'; i: number; last: boolean }
  | { t: 'burst' }
  | { t: 'reveal'; kind: 'item' | 'cheap' | 'rubies' | 'shards' | 'fragments'; rarity?: Rarity }
  | { t: 'up'; rarity: Rarity }
  | { t: 'flip'; rarity?: Rarity }
  | { t: 'best'; rarity?: Rarity }
  | { t: 'charge'; ms: number }
  | { t: 'piece'; i: number }
  | { t: 'coin'; i: number }
  | { t: 'crumble' }
  | { t: 'slam'; rank: number }
  | Hand
  | Own

/** Сундук, который разбивает игрок: у каждого шага свой записанный слой (fx/bank.ts). */
export type Hand =
  | { t: 'fall' | 'drop'; ms: number }
  | { t: 'land' | 'last' | 'jump' | 'grab' | 'thud' }
  | { t: 'latch' | 'snap'; i: number }
  | { t: 'bolt'; i: number; of: number; rarity: Rarity }
  | { t: 'hush'; ms: number; rank: number }
  | { t: 'boom'; rank: number }
  /** Нарастание к вещи и её аккорд; `ms` — сколько до аккорда. */
  | { t: 'rise'; rarity: Rarity; ms: number }
  | { t: 'chord'; rarity: Rarity }
  | { t: 'gem' }

/** Один звук: образец, высота, задержка (мс). */
export interface Cue {
  ev: SoundEvent
  rate: number
  at: number
}

/** Ступени мажорной пентатоники: сколько ни сыграй подряд — звучит складно. */
const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]
export const note = (i: number) => 2 ** (STEPS[Math.min(STEPS.length - 1, Math.max(0, i))]! / 12)

const cue = (ev: SoundEvent, rate = 1, at = 0): Cue => ({ ev, rate, at })

export function cues(s: CaseSound): Cue[] {
  switch (s.t) {
    case 'rumble':
      return [cue('chest_hit', 0.5), cue('chest_hit', 0.56, 90), cue('chest_hit', 0.5, 180)]
    case 'hit': {
      const out = [cue('chest_hit', 0.85 + s.i * 0.12)]
      if (s.i >= 1) out.push(cue('chest_crack', 1.1 + s.i * 0.05, 40))
      if (s.last) out.push(cue('chest_crack', 0.8, 110))
      return out
    }
    case 'burst':
      return [cue('case_burst'), cue('chest_open', 1, 40), cue('chest_card', 1.3, 200)]
    case 'reveal': {
      if (s.kind === 'rubies') return [cue('chest_card', 1.5), cue('chest_gold', 1.15, 70), cue('chest_gold', 1.3, 160)]
      if (s.kind === 'shards') return [cue('chest_rare', 1.2), cue('chest_card', 1.6, 90)]
      const r = rarityRank(s.rarity)
      if (r >= rarityRank('LEGENDARY')) return [cue('achievement'), cue('chest_epic', 1, 120), cue('chest_gold', 1, 260)]
      if (r >= rarityRank('EPIC')) return [cue('chest_epic'), cue('chest_rare', 1.1, 120)]
      if (r >= rarityRank('RARE')) return [cue('chest_rare', 1.1)]
      return [cue('chest_card', 1 + Math.max(0, r) * 0.15)]
    }
    case 'up': {
      const r = Math.max(0, rarityRank(s.rarity))
      const out = [cue('chest_rare', 0.9 + r * 0.1), cue('chest_crack', 1.2 + r * 0.05, 30)]
      if (r >= rarityRank('EPIC')) out.push(cue('chest_epic', 0.9 + r * 0.05, 90))
      return out
    }
    case 'flip': {
      const r = Math.max(0, rarityRank(s.rarity))
      if (r >= rarityRank('EPIC')) return [cue('chest_card', 1.3), cue('chest_epic', 1, 60)]
      if (r >= rarityRank('RARE')) return [cue('chest_card', 1.3), cue('chest_rare', 1.1, 50)]
      return [cue('chest_card', 1.1 + r * 0.1)]
    }
    case 'best':
      return [cue('case_burst'), cue('achievement', 1, 80), cue('chest_epic', 1, 200), cue('chest_gold', 1, 340), cue('chest_gold', 1.25, 460)]
    case 'charge': {
      const n = Math.max(2, Math.round(s.ms / 85))
      // Промежутки сжимаются к удару.
      return Array.from({ length: n }, (_, i) => cue('chest_hit', 0.7 + (i / n) * 0.7, Math.round(s.ms * (1 - (1 - i / n) ** 1.6))))
    }
    case 'piece':
      return [cue('chest_card', 0.8 * note(s.i)), cue('chest_hit', 1.3, 10)]
    case 'coin':
      return [cue('chest_card', note(s.i))]
    case 'slam': {
      const out = [cue('chest_hit', 0.42), cue('chest_crack', 0.6), cue('chest_hit', 0.5, 45), cue('chest_open', 1.1, 190)]
      if (s.rank >= 2) out.push(cue('case_burst', 0.75, 20))
      if (s.rank >= 1) out.push(cue('chest_rare', 0.9 + s.rank * 0.1, 230))
      return out
    }
    case 'fire':
      return s.k > 0.8 ? [cue('chest_crack', 0.7, 60)] : []
    case 'thunder':
      return [cue('chest_crack', 0.55 + s.k * 0.1, 20)]
    case 'heart':
      return [cue('chest_hit', 0.36), cue('chest_hit', 0.32, 170)]
    case 'void':
      return s.up ? [cue('chest_open', 0.55, 180)] : []
    case 'drum':
      return [cue('chest_hit', 0.5)]
    case 'glass':
      return [cue('chest_crack', 1.35)]
    case 'slash':
      return s.k > 0.8 ? [cue('chest_crack', 1.6, 40)] : []
    case 'scratch':
      return [cue('chest_hit', 1.5, 20), cue('chest_hit', 1.65, 110)]
    case 'bells':
      return [cue('chest_card', 1.9)]
    case 'pop':
      return [cue('chest_hit', 1.1 * s.k)]
    case 'fall':
    case 'drop':
    case 'land':
    case 'last':
    case 'jump':
    case 'grab':
    case 'thud':
    case 'latch':
    case 'snap':
    case 'bolt':
    case 'hush':
    case 'boom':
    case 'rise':
    case 'chord':
    case 'gem':
    case 'gust':
    case 'scan':
    case 'beat':
    case 'poof':
      return []
    case 'crumble':
      return [cue('chest_crack', 0.9), cue('chest_rare', 1, 60), cue('chest_rare', 0.84, 170), cue('chest_rare', 0.7, 290)]
  }
}

/** Только DEV: звуки Mojang в браузер не попадают (их качает ядро), страница показа играет свои копии. */
export const devVoice: { play: ((ev: SoundEvent, rate: number) => void) | null; mute: boolean } = { play: null, mute: false }
const voice = (c: Cue) => (import.meta.env.DEV && devVoice.play ? devVoice.play(c.ev, c.rate) : playSample(c.ev, c.rate))

/** Проиграть событие сцены. Таймеры отложенных звуков — в `timers` (снимаются при закрытии). */
export function playCase(s: CaseSound, timers?: number[]) {
  if (OWN.has(s.t) && (!import.meta.env.DEV || !devVoice.mute)) synth(s as Own)
  for (const c of cues(s)) {
    if (!c.at) voice(c)
    else timers?.push(window.setTimeout(() => voice(c), c.at))
  }
}
