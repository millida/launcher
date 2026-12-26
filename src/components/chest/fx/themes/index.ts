import type { Theme as ThemeId } from '../../../daily/chestThemes'
import { banners, bannersActs } from './banners'
import { capes, capesActs } from './capes'
import { classicActs } from './classic'
import { cozy, cozyActs } from './cozy'
import { dark, darkActs } from './dark'
import { effects, effectsActs } from './effects'
import { emotes, emotesActs } from './emotes'
import { flame, flameActs } from './flame'
import { future, futureActs } from './future'
import { hats, hatsActs } from './hats'
import type { Acts, Kit, Theme } from './kit'
import { mythic, mythicActs } from './mythic'
import { newyear, newyearActs } from './newyear'
import { pets, petsActs } from './pets'
import { shards, shardsActs } from './shards'
import { starter, starterActs } from './starter'
import { wings, wingsActs } from './wings'

export const THEME: Record<ThemeId, Theme> = { flame, dark, mythic, future, wings, pets, emotes, starter, capes, hats, effects, shards, newyear, cozy, banners }
const ACTS: Record<ThemeId, (k: Kit) => Acts> = {
  flame: flameActs, dark: darkActs, mythic: mythicActs, future: futureActs, wings: wingsActs, pets: petsActs, emotes: emotesActs, starter: starterActs,
  capes: capesActs, hats: hatsActs, effects: effectsActs, shards: shardsActs, newyear: newyearActs, cozy: cozyActs, banners: bannersActs,
}
export const actsOf = (id: ThemeId | undefined, k: Kit): Acts => (id ? ACTS[id] : classicActs)(k)
export type { Acts, Kit, Pose, Theme } from './kit'
