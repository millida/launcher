// Which picture the viewer shows. It lives apart from the viewer (ImageLightbox.tsx), which is a lazy chunk:
// any screen may open a picture, but the viewer's code is needed only once one is opened.
import { create } from 'zustand'
import type { PictureRef } from '../ipc/commands'

export interface Picture {
  src: string
  ref?: PictureRef
}

interface LightboxState {
  src: string
  ref: PictureRef
  /** Соседние кадры той же галереи: их листают стрелками. Одиночная картинка — список из неё одной. */
  set: Picture[]
  at: number
  open: (src: string, ref?: PictureRef, set?: readonly (string | Picture)[]) => void
  turn: (step: number) => void
  close: () => void
}

const refOf = (p: Picture): PictureRef => p.ref ?? { url: p.src }

export const useLightbox = create<LightboxState>((set, get) => ({
  src: '',
  ref: {},
  set: [],
  at: 0,
  open: (src, ref, group) => {
    const pics = (group ?? []).map((p) => (typeof p === 'string' ? { src: p } : p))
    const at = pics.findIndex((p) => p.src === src)
    set({ src, ref: ref || { url: src }, set: at < 0 ? [{ src, ref }] : pics, at: Math.max(0, at) })
  },
  turn: (step) => {
    const s = get()
    const at = s.at + step
    const next = s.set[at]
    if (s.src && next) set({ src: next.src, ref: refOf(next), at })
  },
  close: () => set({ src: '', ref: {}, set: [], at: 0 }),
}))

export const openImage = (src: string, ref?: PictureRef, set?: readonly (string | Picture)[]) => useLightbox.getState().open(src, ref, set)
