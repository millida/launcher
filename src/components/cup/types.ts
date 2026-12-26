export type House = 0 | 1 | 2 | 3
// The dearest branch position: it is not kept after a purchase and changes with the next list.
export const FINAL_SLOT = 'LEGENDARY:0'
export type Tab = 'home' | 'tasks' | 'houses' | 'rank' | 'rewards' | 'shop' | 'rules' | 'join' | 'reveal' | 'switch'
export type Product = {
  code: string; price: number; left: number; limit: number; quantity: number
  // rubies: the item's price in the main shop, shown as the saving goal.
  cosmetic?: { slot: string; preview: string; names: Record<string, string>; rarity?: string; rubies?: number }
  // A main-shop item offered for Cup coins in the branch; the list changes only when the player pays for a new draw.
  rotation?: boolean
  // Rotation position (`RARITY:index`); a bought position is `locked` and keeps its item until the event ends.
  slot?: string; locked?: boolean
}
export type Quest = {
  id: string; group: 'daily' | 'weekly' | 'season' | 'launcher'; period: 'day' | 'round' | 'season'
  points: number; target: number; progress: number; repeat?: boolean; minutes?: boolean; pending?: boolean
}
export type Standing = { house: House; members: number; active: number; points: number; distribution: number[] }
export type Player = { nick: string; house: House; place: number; points: number; me?: boolean }
// The event's rules as the service runs them; the launcher only draws them. Prize ids name the artwork in Rewards.tsx.
export type Season = {
  id: string
  // Calendar month of the season, `YYYY-MM`, for titles.
  month: string
  // Round windows (ms) and the prize of each round, in order.
  rounds: { start: number; end: number; prize: string }[]
  // The monthly prize of the winning house.
  champion: string
  banner: { prize: string; points: number }
}
export function chestTier(code: string) {
  return code === 'common' ? 'COMMON' : code === 'rare' ? 'RARE' : code === 'epic' ? 'EPIC' : undefined
}

export type Snapshot = {
  season: Season
  revision: number; now: number; round: number; reset: number; ends: number; seasonEnd: number; shopEnd: number
  house: House | null; points: number; week: number; coins: number; finished: boolean; closed: boolean
  tasks: Quest[]; shop: Product[]; weekly: Standing[]; monthly: Standing[]; ranking: Player[]
  // switchPrices: rubies for moving into each house (by house index), lower for a less populated house; once a season,
  // switched: the move is already used.
  switchPrices: number[]; switched: boolean
  draw: number; rerollPrice: number; inventory: Record<string, number>; prizes: string[]; winners: (House | null)[]; champion: House | null
}
export type PurchaseError = 'funds' | 'limit' | 'closed' | 'wallet' | 'network' | 'changed'
export interface CupService {
  read(): Promise<Snapshot>
  join(): Promise<Snapshot>
  // Reconcile an unknown result without initiating a second purchase.
  receipt(requestId: string): Promise<Snapshot | null>
  buy(request: { code: string; price: number; requestId: string }): Promise<Snapshot>
  // A new branch list for `price` coins; kept positions stay.
  reroll(request: { price: number; requestId: string }): Promise<Snapshot>
  // Moves the player to `house` for `price` rubies from the Millida wallet; points already earned stay with the old house.
  switchHouse(request: { house: House; price: number; requestId: string }): Promise<Snapshot>
}
export type Panel = { data: Snapshot; go: (tab: Tab) => void }
