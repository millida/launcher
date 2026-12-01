import { api } from './api'
import type { ItemRef } from './rubies'

/** Письмо эльфам (01.12–25.12, одно на аккаунт): «хороший» или «плохиш», свой текст и до трёх вещей в «Хочу». */
export type ElfMood = 'good' | 'naughty'

export interface ElfLetter {
  open: boolean
  endsAt: string
  sent: null | { mood: ElfMood; wishes: string[]; item: ItemRef }
}

export const ELF_WISHES_MAX = 3
export const ELF_TEXT_MAX = 600

export const loadElfLetter = () => api<ElfLetter>('/launcher/elf-letter')
/** 409 ALREADY_SENT — письмо уже ушло, 409 CLOSED — окно закрыто. */
export const sendElfLetter = (mood: ElfMood, wishes: string[], text: string) =>
  api<{ item: ItemRef; wishlist: string[] }>('/launcher/elf-letter', {
    method: 'POST',
    body: JSON.stringify({ mood, wishes, ...(text.trim() ? { text } : {}) }),
  })
