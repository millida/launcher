import { useUi } from '../state/ui'
import { backdropOf, useWallpaper } from '../state/wallpaper'
import { after } from './play'
import { coverWave, mountWave } from './wave'

/**
 * Фон лаунчера — одна и та же волна на каждом экране (владелец 16.12 и 26.12.2026: «не должен фон меняться под сборку»).
 * Выбранная сборка, сервер, плитка под мышью и открытая страница его не трогают: ни картинкой, ни цветом. Их обложка живёт в своей карточке.
 * Одно исключение — картинка, которую человек сам поставил фоном лобби в настройках.
 */

/** Крупнее фон не бывает: снимок 4K держал десятки мегабайт. */
const MAX_W = 1600

let host: HTMLElement | null = null
let asked = ''

function fit(img: HTMLImageElement): HTMLElement {
  if (img.naturalWidth <= MAX_W) return img
  const c = document.createElement('canvas')
  c.width = MAX_W
  c.height = Math.max(1, Math.round((MAX_W * img.naturalHeight) / img.naturalWidth))
  const g = c.getContext('2d')
  if (!g) return img
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, c.width, c.height)
  return c
}

/** Свой фон лобби: только в лобби и только если человек его выбрал. Не скачался — остаётся волна. */
async function own() {
  const win = document.getElementById('win')
  if (win && host && host.parentElement !== win) win.insertBefore(host, win.firstChild)
  const src = (useUi.getState().screen === 'play' && backdropOf(useWallpaper.getState())) || ''
  if (!host || src === asked) return
  asked = src
  let pic: HTMLElement | null = null
  if (src) {
    const img = new Image()
    img.alt = ''
    img.draggable = false
    img.src = src
    pic = await img.decode().then(() => fit(img), () => null)
    // Пока картинка ехала, человек ушёл из лобби или выбрал другую.
    if (asked !== src) return
  }
  host.querySelector('.mo-own')?.remove()
  if (pic) {
    const box = document.createElement('div')
    box.className = 'mo-own'
    box.append(pic)
    host.append(box)
  }
  coverWave(!!pic)
}

export function initBackdrop() {
  host = document.createElement('div')
  host.id = 'mo-bg'
  host.setAttribute('aria-hidden', 'true')
  mountWave(host)
  const put = () => void own()
  put()
  // Окно приложения React ставит позже: слой переезжает в него.
  for (const ms of [300, 1200]) after(ms, put)
  useWallpaper.subscribe(put)
  useUi.subscribe((s, p) => {
    if (s.screen !== p.screen) put()
  })
}
