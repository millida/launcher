import { formatNumber, t } from '../i18n'
import { plural } from './format'
import { RARITY_TONE } from '../components/shop/rarity'
import { inkBox } from './snugArt'
import type { ItemRef } from './rubies'
import { serverName, type ProfileFlex } from './profileFlex'

/** Стоячая, во весь экран телефона. */
const SIZE = { w: 1080, h: 1920 }

export interface ShotData { nick: string; flex: ProfileFlex; tone: string; hero: string | null; tier: 'PLUS' | 'DIAMOND' | null; things: ItemRef[] }

const PANE = '#1a1e29'
const BACK = '#10131b'
const DIM = 'rgba(255,255,255,.66)'
const GREEN = '#5ec64d'
export const LOGO = 'M210.071 120.946H120.949V254.654H254.641L254.642 165.517H299.209V254.654H299.222V299.222H76.3809V120.946H76.3672V76.3774H210.071V120.946ZM210.071 210.084H165.503V165.516H210.071V210.084ZM299.209 120.947H254.656V165.515H210.088V120.947H254.641V76.3784H299.209V120.947Z'

export const load = (src: string | null | undefined) =>
  new Promise<HTMLImageElement | null>((ok) => {
    if (!src) return ok(null)
    const im = new Image()
    // Без разрешения на чтение картинка испортила бы холст: не отдали — рисуем без неё.
    if (!/^(data|blob):/i.test(src)) im.crossOrigin = 'anonymous'
    im.onload = () => ok(im)
    im.onerror = () => ok(null)
    im.src = src
  })

/** Прямоугольник со ступенькой на углах, как у всех подложек лаунчера. */
export function step(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, n: number, fill: string) {
  g.fillStyle = fill
  g.fillRect(x + n, y, w - n * 2, h)
  g.fillRect(x, y + n, w, h - n * 2)
}

/** Рисунок без прозрачных полей вписан в рамку и стоит на её нижнем крае. */
export function stand(g: CanvasRenderingContext2D, im: HTMLImageElement, x: number, y: number, w: number, h: number, middle = false) {
  const side = 96
  const probe = document.createElement('canvas')
  probe.width = probe.height = side
  const p = probe.getContext('2d', { willReadFrequently: true })
  let ink = { x: 0, y: 0, w: 1, h: 1 }
  try {
    p?.drawImage(im, 0, 0, side, side)
    ink = (p && inkBox(p.getImageData(0, 0, side, side).data, side)) || ink
  } catch {}
  const sw = ink.w * im.naturalWidth
  const sh = ink.h * im.naturalHeight
  const k = Math.min(w / sw, h / sh)
  g.imageSmoothingQuality = 'high'
  g.drawImage(im, ink.x * im.naturalWidth, ink.y * im.naturalHeight, sw, sh, x + (w - sw * k) / 2, middle ? y + (h - sh * k) / 2 : y + h - sh * k, sw * k, sh * k)
}

/** Цвета из темы приходят переменной (`var(--m-…)`): холст их не понимает. */
export function solid(color: string): string {
  const name = /^var\((--[\w-]+)\)$/.exec(color)?.[1]
  return name ? getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#2f9be0' : color
}

export function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, weight: number, fill: string, most = 1e9, align: CanvasTextAlign = 'left') {
  const family = getComputedStyle(document.body).fontFamily
  g.textAlign = align
  g.textBaseline = 'alphabetic'
  g.fillStyle = fill
  for (let px = size; ; px -= 2) {
    g.font = `${weight} ${px}px ${family}`
    if (px <= size * 0.5 || g.measureText(s).width <= most) break
  }
  g.fillText(s, x, y)
  return g.measureText(s).width
}

/** Картинка профиля: герой, ник, уровень, часы, серия, серверы и вещи. */
export async function profileShot(d: ShotData): Promise<HTMLCanvasElement> {
  const { w, h } = SIZE
  const servers = d.flex.servers.slice(0, 3)
  const things = d.things.slice(0, 4)
  const [hero, icons, items] = await Promise.all([load(d.hero), Promise.all(servers.map((s) => load(s.icon))), Promise.all(things.map((i) => load(i.preview)))])
  await document.fonts?.ready
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  const tone = solid(d.tone)
  g.fillStyle = BACK
  g.fillRect(0, 0, w, h)
  const spot = { x: w / 2, y: 540, r: 720 }
  const light = g.createRadialGradient(spot.x, spot.y, 0, spot.x, spot.y, spot.r)
  light.addColorStop(0, tone)
  light.addColorStop(1, 'rgba(0,0,0,0)')
  g.globalAlpha = 0.5
  g.fillStyle = light
  g.fillRect(0, 0, w, h)
  g.globalAlpha = 1

  if (hero) stand(g, hero, 90, 90, w - 180, 860)

  const x = 80
  const width = w - 160
  let y = 1080
  const nickSize = 116
  const mark = d.tier ? nickSize * 0.8 : 0
  const nw = text(g, d.nick, x, y, nickSize, 900, '#fff', width - (mark ? mark + 24 : 0))
  if (d.tier) {
    g.save()
    g.translate(x + nw + 24, y - mark * 0.86)
    g.scale(mark / 376, mark / 376)
    g.fillStyle = d.tier === 'DIAMOND' ? '#5ab8ff' : '#f5bd2c'
    g.fill(new Path2D(LOGO))
    g.restore()
  }

  // Уровень толстой полосой.
  const bar = 52
  y += 44
  const lv = t('Уровень {n}', { n: d.flex.level.level })
  step(g, x, y, width, bar, 6, '#080a10')
  step(g, x, y, Math.max(bar, width * Math.max(0.04, d.flex.level.progress)), bar, 6, GREEN)
  text(g, lv, x + 18, y + bar * 0.7, bar * 0.56, 900, '#fff')
  y += bar + 28

  // Часы и серия.
  const cards: [string, string][] = []
  const hours = Math.floor(d.flex.hours)
  const days = d.flex.streak?.cur ?? 0
  if (hours) cards.push([formatNumber(hours), plural(hours, t('час в игре'), t('часа в игре'), t('часов в игре'))])
  if (days) cards.push([formatNumber(days), plural(days, t('день подряд'), t('дня подряд'), t('дней подряд'))])
  const gap = 24
  const ch = 170
  cards.forEach(([big, small], i) => {
    const cw = (width - gap * (cards.length - 1)) / cards.length
    const cx = x + i * (cw + gap)
    step(g, cx, y, cw, ch, 10, PANE)
    text(g, big, cx + 28, y + ch * 0.56, ch * 0.46, 900, '#fff', cw - 56)
    text(g, small, cx + 28, y + ch * 0.84, ch * 0.2, 700, DIM, cw - 56)
  })
  if (cards.length) y += ch + gap

  // Любимый сервер и вещи одной строкой.
  const foot = 1740
  const room = foot - y
  if (servers[0] && room > 60) {
    const sh = Math.min(120, room)
    step(g, x, y, width, sh, 10, PANE)
    const s = servers[0]
    const ic = icons[0]
    if (ic) g.drawImage(ic, x + 18, y + (sh - sh * 0.62) / 2, sh * 0.62, sh * 0.62)
    const tx = x + (ic ? sh * 0.62 + 40 : 28)
    const hr = Math.max(1, Math.floor(s.hours))
    const right = s.rank && s.of ? t('{n}-й', { n: formatNumber(s.rank) }) + ' ' + t('из {n}', { n: formatNumber(s.of) }) : formatNumber(hr) + ' ' + plural(hr, t('час'), t('часа'), t('часов'))
    const rw = text(g, right, x + width - 26, y + sh * 0.62, sh * 0.32, 800, '#ffc93f', width / 2, 'right')
    text(g, serverName(s.name), tx, y + sh * 0.64, sh * 0.4, 800, '#fff', x + width - 60 - rw - tx)
    y += sh + gap
  }
  if (things.length && foot - y > 130) {
    const side = Math.min((width - gap * (things.length - 1)) / things.length, foot - y)
    things.forEach((it, i) => {
      const im = items[i]
      const ix = x + i * (side + gap)
      const rare = solid(RARITY_TONE[it.rarity])
      step(g, ix, y, side, side, 10, rare)
      step(g, ix + 4, y + 4, side - 8, side - 8, 8, '#171a22')
      g.globalAlpha = 0.3
      step(g, ix + 4, y + 4, side - 8, side - 8, 8, rare)
      g.globalAlpha = 1
      if (im) stand(g, im, ix + side * 0.14, y + side * 0.14, side * 0.72, side * 0.72, true)
    })
  }

  // Подпись: знак и адрес страницы.
  const fy = h - 90
  const m = 56
  g.save()
  g.translate(x, fy - m * 0.8)
  g.scale(m / 376, m / 376)
  g.fillStyle = GREEN
  g.fillRect(24, 0, 328, 376)
  g.fillRect(0, 24, 376, 328)
  g.translate(0, -8)
  g.fillStyle = '#fff'
  g.fill(new Path2D(LOGO))
  g.restore()
  text(g, 'millida.net/u/' + d.nick.toLowerCase(), x + m + 18, fy, 40, 800, '#fff', width - m - 18)
  return c
}
