import { PixelField } from '../lobby/PixelField'
import { backdropFlag, festiveLook } from './festiveBackdrop'

/** Тот же вид на всё время жизни экрана: объект стабилен, чтобы PixelField не перерисовывал фон зря. */
const look = festiveLook(backdropFlag())

/**
 * Фон лобби в новогоднюю тему: тот же PixelField (лучи, квадраты, волна, искры) в праздничных
 * красках (festiveBackdrop). Отдельным чанком только в сезон (screens/Play.tsx, lazy).
 */
export function WinterNight({ on }: { on: boolean }) {
  return <PixelField on={on} look={look} />
}
