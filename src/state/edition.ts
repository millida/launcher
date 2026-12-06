import { create } from 'zustand'
import { editionOf, type Edition } from '../lib/edition'
import { readPref, writePref } from '../lib/prefs'

export const BEDROCK_PLATFORM = typeof navigator !== 'undefined' && /windows/i.test(navigator.userAgent)

export const useEdition = create<{ edition: Edition; set: (e: Edition) => void }>((set) => ({
  edition: editionOf(readPref('m-edition', 'java'), BEDROCK_PLATFORM),
  set: (edition) => {
    const next = editionOf(edition, BEDROCK_PLATFORM)
    writePref('m-edition', next)
    set({ edition: next })
  },
}))
