import { formatNumber, t } from '../i18n'
import { volFor } from '../components/px3d/px3d'
import { RARITY_PALETTE } from './rarityPalette'
import type { Share } from './collection'
import { plural } from './format'
import type { ProfileFlex } from './profileFlex'
import type { Rarity } from './rubies'
import { load, stand, step, text } from './profileShot'

/**
 * Карточка игрока для чужих глаз: он сам, самая редкая вещь с долей, серия и сколько собрал. Одна и та же, где бы его ни увидели, поэтому
 * мелкая и в ширину: 384 × 128 точек. `scale` — во сколько раз крупнее рисовать.
 */
export const CARD_SIZE = { w: 384, h: 128 }
export interface PlayerCard { nick: string; hero: string | null; best: { rarity: Rarity; /** Картинка вещи, уже осветлённая и в своём цвете. */ art: string | null; share: Share | null } | null; /** Сколько вещей собрал; 0 — не знаем. */ things: number; flex: Pick<ProfileFlex, 'kills' | 'streak'> }

const PANE = '#242b37'
const DARK = '#14161a'
const DIM = 'rgba(255,255,255,.7)'
const GOLD = '#ffc93f'
/** Череп серии: золотой с того же рекорда, что и на полке. */
const GOLD_KILLS = 10

/** Приглушённый тон редкости — тот же, что у карточки вещи в магазине (28 % на тёмном). */
function hush(tone: string) {
  const [a, b] = [tone, DARK].map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)))
  return `rgb(${a!.map((v, i) => Math.round(v * 0.28 + b![i]! * 0.72)).join()})`
}

/** Объёмный значок лаунчера: `k` — сторона его клетки. */
function icon(g: CanvasRenderingContext2D, id: string, x: number, foot: number, k: number): number {
  const v = volFor(id)
  if (!v) return 0
  g.save()
  g.translate(x, foot - v.h * k)
  g.scale(k, k)
  for (const p of v.paths) (g.fillStyle = p.fill), g.fill(new Path2D(p.d))
  g.restore()
  return v.w * k
}

/** Картинки из сборки рисуем точка в точку. */
function sprite(g: CanvasRenderingContext2D, im: HTMLImageElement, x: number, foot: number, k: number) {
  g.imageSmoothingEnabled = false
  g.drawImage(im, x, foot - im.naturalHeight * k, im.naturalWidth * k, im.naturalHeight * k)
  g.imageSmoothingEnabled = true
}

export async function playerCard(d: PlayerCard, scale = 3): Promise<HTMLCanvasElement> {
  const { w, h } = CARD_SIZE
  const kills = d.flex.kills
  const gold = !!kills && (kills.best > GOLD_KILLS || kills.again)
  const [hero, item, skull] = await Promise.all([load(d.hero), load(d.best?.art), kills ? load(gold ? '/profile/skull-gold.png' : '/profile/skull.png') : null])
  await document.fonts?.ready
  const c = document.createElement('canvas')
  c.width = w * scale
  c.height = h * scale
  const g = c.getContext('2d')!
  g.scale(scale, scale)
  const tone = d.best ? RARITY_PALETTE[d.best.rarity].tone : '#5b6675'
  step(g, 0, 0, w, h, 6, PANE)

  // Герой на тихом тоне своей редкости — той же ступенькой, что и подложка.
  g.save()
  g.beginPath()
  g.rect(6, 0, 108, h)
  g.rect(0, 6, 114, h - 12)
  g.clip()
  g.fillStyle = hush(tone)
  g.fillRect(0, 0, 114, h)
  if (hero) stand(g, hero, 8, 8, 98, h - 8)
  g.restore()

  const tile = 104
  const x = 130
  const room = (d.best ? w - tile - 12 : w) - x - 12
  const days = d.flex.streak?.cur ?? 0
  const row = !!kills || days > 0
  // Ник, серия, вещи: строк бывает от одной до трёх, стоят они по середине.
  const foot = row && d.things ? 85 : 100
  text(g, d.nick, x, row && d.things ? 37 : row || d.things ? 50 : 74, 26, 900, '#fff', room)
  if (d.things) text(g, plural(d.things, t('{n} вещь', { n: formatNumber(d.things) }), t('{n} вещи', { n: formatNumber(d.things) }), t('{n} вещей', { n: formatNumber(d.things) })), x, row ? 110 : 80, 16, 800, '#fff', room)
  if (kills) {
    const k = 0.5
    if (skull) sprite(g, skull, x, foot - 1, k)
    const left = x + (skull ? skull.naturalWidth * k + 8 : 0)
    text(g, formatNumber(kills.best), left, foot - 16, 24, 900, gold ? GOLD : '#fff', room)
    text(g, plural(kills.best, t('победа подряд'), t('победы подряд'), t('побед подряд')), left, foot, 11, 700, DIM, x + room - left)
  } else if (days) {
    const left = x + icon(g, 'i-flame', x, foot, 3) + 8
    text(g, formatNumber(days), left, foot - 16, 24, 900, '#fff', room)
    text(g, plural(days, t('день подряд'), t('дня подряд'), t('дней подряд')), left, foot, 11, 700, DIM, x + room - left)
  }

  if (d.best) {
    const ix = w - tile - 12
    step(g, ix, 12, tile, tile, 5, tone)
    step(g, ix + 2, 14, tile - 4, tile - 4, 5, hush(tone))
    const s = d.best.share
    const say = !s ? '' : 'one' in s ? t('1 из {n}', { n: s.one }) : t('{p} игроков', { p: s.pct })
    if (item) stand(g, item, ix + 12, 20, tile - 24, say ? 66 : 88, true)
    if (say) text(g, say, ix + tile / 2, 106, 13, 900, '#fff', tile - 12, 'center')
  }
  return c
}
