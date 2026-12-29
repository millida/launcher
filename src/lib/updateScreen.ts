import { t } from '../i18n'

const WORD_KEY = 'm-upd-word'

/** The next copy draws its first frame before any translation is loaded: the word waits for it here. */
export function keepUpdateWord() {
  try {
    localStorage.setItem(WORD_KEY, t('Обновляем…'))
  } catch (e) {
    console.warn('[updater] the word of the update screen was not kept', e)
  }
}

/** The whole window says «Обновляем…» until this copy is closed; the copy opened after it begins with the same picture (public/boot.js). */
export function updateScreen(on: boolean) {
  if (on) keepUpdateWord()
  ;(globalThis as { __updScreen?: (on: boolean) => void }).__updScreen?.(on)
}
