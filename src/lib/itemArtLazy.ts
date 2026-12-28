import { forgetWants, wantShot } from './shotQueue'
import { ART_FLAT, artKey, artMem, artDone, storedArt } from './itemArtStore'

/**
 * Рендер вещи для карточки магазина без three.js в экране: готовый кадр (память, IndexedDB) приходит
 * сразу, 3D-модуль грузится после простоя и только за недостающим. null — рендера нет (нет модели,
 * слабый ПК, сорванный WebGL): карточка остаётся с картинкой каталога.
 */
export { artNow } from './itemArtStore'

let warmed = false
/** Прогрев 3D заранее: модуль рендера, каталог и сцена собираются, пока видимые карточки показывают PNG. */
export function warmItemArt(): void {
  if (warmed) return
  warmed = true
  void import('./itemArt').then((m) => m.warmItemArt()).catch(() => { warmed = false })
}

/** Только dev-сервер (в собранном черновике папки нет): готовый рендер из папки render-kit (/dev-renders/<КОД>.png) идёт первым - так видно новые превью живьём. */
const devRender = (code: string): Promise<string | null> => {
  if (!import.meta.env.DEV || !import.meta.hot) return Promise.resolve(null)
  const url = '/dev-renders/' + encodeURIComponent(code.split('~')[0]!) + '.png'
  return fetch(url).then((r) => (r.ok && (r.headers.get('content-type') || '').includes('image/png') ? url : null), () => null)
}

/** Such a thing keeps the picture of the catalog. The head-mounted puppy breaks apart in the solo PET rig; its PNG matches the selected coat. */
export const neverShot = (code: string): boolean => {
  const base = code.split('~')[0]!
  return base === 'PUPPY' || ART_FLAT.has(base)
}

export function itemArt(code: string, el?: Element | null, mount?: 'head' | 'body' | 'solo' | null): Promise<string | null> {
  if (code.split('~')[0] === 'PUPPY') return Promise.resolve(null)
  const flat = ART_FLAT.has(code.split('~')[0]!)
  const key = artKey(code)
  const had = artMem.get(key)
  if (!artDone.has(key)) wantShot(key, el)
  if (had) return had
  // Готовый рендер (render-kit) берётся первым у любой вещи, даже из ART_FLAT. Свой снимок на сером манекене (голова и тело)
  // карточке не нужен: без готового рендера она остаётся с картинкой каталога, а не с серым кубом.
  const mannequin = mount === 'head' || mount === 'body'
  const run = devRender(code)
    .then((dev) => dev ?? (flat || mannequin ? null : storedArt(key).then((hit) => hit ?? import('./itemArt').then((m) => m.renderItemArt(code)))))
    .catch(() => null)
    .then((url) => {
      forgetWants(key)
      if (url) artDone.set(key, url)
      // Неудачу не держим: следующий заход попробует снова.
      if (!url) artMem.delete(key)
      return url
    })
  artMem.set(key, run)
  return run
}
