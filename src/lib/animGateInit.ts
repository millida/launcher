import { usePromo } from '../state/promo'
import { keepAnimations, releaseAnimations } from './animGate'

const kept = () => {
  try {
    return localStorage.getItem('m-keep-anim') === '1'
  } catch {
    return false
  }
}

/** Соединяет отпускание движений (animGate) с выключателем: с сервера — сразу и всем, ключом — на одном ПК. */
export function initAnimGate() {
  const tell = () => keepAnimations(kept() || usePromo.getState().promo.keepAnimations)
  tell()
  usePromo.subscribe(tell)
  releaseAnimations()
}
