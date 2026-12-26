type Day = { hours: number; friend?: boolean; opened?: number } | null
export const full: number
export function profile(counts: number[], hours: number, friend?: boolean): Day[]
export function season(days: Day[], extras?: boolean): { points: number; hours: number; bonus: number; coins: number }
