import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { NEWEST, coverScene, versionScene, type Scene } from '../lib/sceneArt'
import type { ScreenId } from '../state/ui'

/** Сцена каждого экрана. Экран остаётся в документе скрытым, поэтому его сцена ждёт возвращения. */
export const useScenes = create<{
  by: Partial<Record<ScreenId, Scene | null>>
  /** Открытая поверх экрана страница сборки: пока она открыта, на окне её сцена. */
  page: Scene | null
  /** Открытые страницы снизу вверх. */
  order: object[]
  /** Экраны, где сейчас список без сцены (каталог): арт под ними сразу в тени. */
  shade: Partial<Record<ScreenId, boolean>>
}>(() => ({ by: {}, page: null, order: [], shade: {} }))

/** Страница без картинки: за ней волна лаунчера, а экран под ней погашен, как под любой страницей. */
export const WAVE: Scene = { src: '', at: '' }

/** Открытые страницы снизу вверх: сервер могли открыть со страницы сборки, и под ним она остаётся. */
const pages: { id: object; scene: Scene }[] = []

const publish = () => {
  useScenes.setState({ page: pages[pages.length - 1]?.scene ?? null, order: pages.map((p) => p.id) })
  document.documentElement.toggleAttribute('data-stage-page', pages.length > 0)
}

/**
 * Сцена страницы, открытой поверх экрана. Сам экран на это время уходит (html[data-stage-page]).
 * `top` — страница верхняя: нижние прячутся, подложек у страниц нет. `depth` — какая она снизу.
 */
export function usePageScene(scene: Scene | null): { top: boolean; depth: number } {
  const me = useRef({}).current
  useLayoutEffect(() => {
    const at = pages.findIndex((p) => p.id === me)
    if (scene && at >= 0) pages[at]!.scene = scene
    else if (scene) pages.push({ id: me, scene })
    else if (at >= 0) pages.splice(at, 1)
    else return
    publish()
  }, [scene?.src, scene?.dim, scene?.soft])
  useLayoutEffect(
    () => () => {
      const at = pages.findIndex((p) => p.id === me)
      if (at < 0) return
      pages.splice(at, 1)
      publish()
    },
    [],
  )
  const order = useScenes((s) => s.order)
  const at = order.indexOf(me)
  return { top: at < 0 || at === order.length - 1, depth: Math.max(0, at) }
}

export function useScene(screen: ScreenId, scene: Scene | null | undefined) {
  useEffect(() => {
    // Ещё не знаем, что показать, — на окне остаётся прежняя сцена, а не пустота.
    if (scene === undefined) return
    useScenes.setState((s) => ({ by: { ...s.by, [screen]: scene } }))
  }, [screen, scene?.src, scene?.at, scene?.dim, scene?.soft])
}

/** Список вместо сцены: фон под ним тёмный с первого экрана, как под прокрученной лентой, — иначе яркий арт виден между карточками и мешает читать. */
export function useListShade(screen: ScreenId, on: boolean) {
  useLayoutEffect(() => {
    if (!on) return
    useScenes.setState((s) => ({ shade: { ...s.shade, [screen]: true } }))
    return () => useScenes.setState((s) => ({ shade: { ...s.shade, [screen]: false } }))
  }, [screen, on])
}

/** Обложка сборки: на ней логотип крупными буквами — оставляем от неё цвет. Кадр из игры и арт версии идут как есть. */
export const softCover = <T extends Scene | undefined>(scene: T, cover: string | null | undefined): T => (scene && cover && scene.src === cover ? { ...scene, soft: true } : scene)

/** Мельче этого обложка во весь экран — мыло. */
const WIDE_PX = 860
const wide = new Map<string, boolean>()
const WAIT_MS = 700

/**
 * Сцена вещи с чужого сервера: сразу арт её версии игры — он в сборке, — а обложка проявляется поверх, когда скачалась
 * и хватает размера. Пустого фона на странице не бывает.
 */
export function useCoverScene(cover: string | null | undefined, version?: string | null): Scene
/** `wait` — сцена, где выбирают одну вещь за другой: пока обложка едет, undefined, и на окне прежний фон. Арт версии на миг между двумя обложками — мигание; на медленной связи через WAIT_MS он всё же встаёт. */
export function useCoverScene(cover: string | null | undefined, version: string | null | undefined, wait: true): Scene | undefined
export function useCoverScene(cover: string | null | undefined, version?: string | null, wait?: true): Scene | undefined {
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!cover || wide.has(cover)) return
    let alive = true
    const img = new Image()
    const put = (ok: boolean) => {
      wide.set(cover, ok)
      if (alive) redraw((n) => n + 1)
    }
    img.onload = () => put(img.naturalWidth >= WIDE_PX && img.naturalWidth > img.naturalHeight * 1.2)
    img.onerror = () => alive && put(false)
    img.src = cover
    return () => {
      alive = false
    }
  }, [cover])
  const ok = !!cover && wide.get(cover) === true
  const [late, setLate] = useState<string | null>(null)
  const early = !!wait && !!cover && !wide.has(cover) && late !== cover
  useEffect(() => {
    if (!early) return
    const id = window.setTimeout(() => setLate(cover!), WAIT_MS)
    return () => window.clearTimeout(id)
  }, [early, cover])
  return useMemo(() => (early ? undefined : ok ? coverScene(cover!) : versionScene(version || NEWEST)), [early, ok, cover, version])
}
