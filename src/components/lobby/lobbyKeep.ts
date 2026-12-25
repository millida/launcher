import { create } from 'zustand'
import type { SkinViewEngine } from '../../vendor/mine3d'

/**
 * Где сейчас живёт 3D-сцена лобби (LobbyKeeper): узел портала, место в лобби (LobbyFigure;
 * null — лобби закрыто) и показана ли фигура. Отдельный модуль без React: его читает
 * стартовая заглушка, а сама сцена с three.js грузится своим чанком.
 */
export const keep = {
  host: null as HTMLDivElement | null,
  slot: null as HTMLElement | null,
  shown: false,
  onShown: null as (() => void) | null,
  subs: new Set<() => void>(),
  /** Живой движок сцены: первые шаги ставят на неё фигуры и портал (firstStepsStage). */
  engine: null as SkinViewEngine | null,
}

export type HeroSpot = { x: number; y: number; z: number; yaw: number }

/**
 * Первые шаги ведут героя сами: примеряют скин до сохранения и двигают его по сцене.
 * `skin.first` — первый скин, что стоит в центре до выбора.
 * `held` — лобби не играет эмоций и не ставит мест пати. Кадр от сдвига героя не зависит.
 */
export const useHeroStage = create<{ held: boolean; skin: { url: string; slim: boolean; first?: boolean } | null }>(() => ({ held: false, skin: null }))
/** Где стоит герой: меняется каждый кадр, поэтому не состояние. */
export const heroSpot = { at: null as HeroSpot | null }

export const notify = () => keep.subs.forEach((f) => f())

export const subscribe = (f: () => void) => {
  keep.subs.add(f)
  return () => void keep.subs.delete(f)
}

export const inLobby = () => !!keep.slot

export const hostEl = () => {
  if (!keep.host) {
    keep.host = document.createElement('div')
    // Узел не создаёт своей коробки: .lobby-char стоит относительно лобби, как и без портала.
    keep.host.style.display = 'contents'
  }
  return keep.host
}

/** Сцена показала фигуру: заглушка лобби уходит, а следующий заход её уже не покажет. */
export const markShown = () => {
  keep.shown = true
  keep.onShown?.()
}

/** Показанной фигуры больше нет (сцена пересобирается): лобби возвращает заглушку. */
export const markHidden = () => {
  if (!keep.shown) return
  keep.shown = false
  notify()
}
