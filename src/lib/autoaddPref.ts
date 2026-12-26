import { readPref, writePref } from './prefs'

const KEY = 'm-server-autoadd'

/** «Добавлять серверы в список игры»: one switch for every build, on until the player turns it off. */
export const autoAddOn = (): boolean => readPref(KEY, '1') !== '0'

export const writeAutoAdd = (on: boolean): void => writePref(KEY, on ? '1' : '0')
