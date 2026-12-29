export const DEMO_WALLET_CHANGED = 'm-demo-wallet-changed'

/** Wallet values are whole units; missing/malformed data is not a zero balance. */
export const balanceAmount = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null

/** An explicit demo query value may be 0; a missing or invalid override uses the scenario default. */
export const demoRubyBalance = (override: string | null, showcase: boolean): number =>
  (override && /^\d+$/.test(override) ? balanceAmount(Number(override)) : null) ?? (showcase ? 1_000_000 : 2_340)
