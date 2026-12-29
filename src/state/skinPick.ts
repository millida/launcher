import { create } from 'zustand'

/** Окно «Твой скин»: кто без своего скина, выбирает его в одно нажатие. */
export const useSkinPick = create<{ open: boolean }>(() => ({ open: false }))

export const openSkinPick = () => useSkinPick.setState({ open: true })
export const closeSkinPick = () => useSkinPick.setState({ open: false })
