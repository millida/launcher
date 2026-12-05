import { PixelField } from '../lobby/PixelField'
import { backdropOf, useWallpaper } from '../../state/wallpaper'
import { backdropFlag, festiveLook, winterLook } from './festiveBackdrop'

/** Тот же вид на всё время жизни экрана: объект стабилен, чтобы PixelField не перерисовывал фон зря. */
const look = festiveLook(backdropFlag())

/**
 * Фон лобби в новогоднюю тему: тот же PixelField (лучи, квадраты, волна, искры) в праздничных
 * красках (festiveBackdrop). Свой фон игрока остаётся — праздничные краски только вместо сцены
 * по умолчанию, снег и гирлянда рисуются поверх (FestiveLayer). Отдельным чанком только в сезон
 * (screens/Play.tsx, lazy).
 */
export function WinterNight({ on }: { on: boolean }) {
  const picture = useWallpaper(backdropOf)
  return <PixelField on={on} look={winterLook(picture, look)} />
}
