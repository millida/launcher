import { create } from 'zustand'
import { useEffect, type ReactNode } from 'react'
import type { Scene } from '../lib/sceneArt'

/** Что показать во весь экран про плитку, на которой стоит рамка. */
export interface StageItem {
  title: string
  meta?: ReactNode
  /** Что это за вещь — до двух строк, когда по названию не понятно (моды, сборки каталога). */
  text?: string
  /** undefined — картинка ещё едет: на окне остаётся прежняя. */
  scene: Scene | null | undefined
  /** Крупный предмет среднего плана: значок сборки, у которой нет своей обложки. */
  object?: ReactNode
  /** Нажали на саму сцену — туда же, куда ведёт плитка. */
  enter?: () => void
  /** Кнопка на сцене: «Играть» у серверов и своих серверов, «Создать» — пока своих сборок нет. */
  play?: { label: string; run: () => void; track: string; icon?: string }
}

interface StageState {
  items: Record<string, StageItem>
  /** Плитка на сцене; `tile` — плитка без своей записи: заголовок и обложка взяты с неё самой. */
  cur: string | null
  tile: StageItem | null
}

export const useStage = create<StageState>(() => ({ items: {}, cur: null, tile: null }))

/** Запись плитки на время её жизни. Возвращает атрибут для корневого элемента плитки. */
export function useStageItem(key: string | null, item: StageItem | null, deps: unknown[]): { 'data-stage'?: string } {
  useEffect(() => {
    if (!key || !item) return
    useStage.setState((s) => ({ items: { ...s.items, [key]: item } }))
    return () =>
      useStage.setState((s) => {
        const { [key]: _, ...rest } = s.items
        return { items: rest }
      })
  }, [key, ...deps])
  return key ? { 'data-stage': key } : {}
}

export const putStage = (cur: string | null, tile: StageItem | null = null) => {
  const s = useStage.getState()
  if (s.cur !== cur || s.tile !== tile) useStage.setState({ cur, tile })
}
