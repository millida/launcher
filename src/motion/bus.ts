import type { ScreenId } from '../state/ui'

/** Сколько идёт смена экрана вместе с последним рядом: тяжёлая разовая работа ждёт её конца (lib/screenSettle). */
export const SCREEN_MS = 290

/**
 * Точки движения, которые знает стартовый код. Сам слой (index.ts) грузится отдельным чанком и вписывает себя сюда:
 * пока его нет, экраны просто сменяются — нажатие не ждёт анимацию.
 */
export interface MotionBus {
  /** Нажали: старый экран уходит в тот же кадр, до того как React начнёт рисовать новый. */
  leave(next: ScreenId, prev: ScreenId): void
  /** Новый экран уже в документе, но ещё не нарисован. */
  enter(screen: ScreenId): void
  /** Шапка страницы (сборка, мод, карта) встала на место: обложка летит в неё из нажатой плитки. */
  land(hero: HTMLElement): void
  /** Шапку сейчас снимут: страница складывается обратно в плитку. */
  fold(hero: HTMLElement): void
}

export const bus: Partial<MotionBus> = {}
