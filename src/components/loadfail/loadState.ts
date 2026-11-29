export type LoadState = 'items' | 'failed' | 'empty'

export const loadState = (count: number, failed: boolean): LoadState => (count > 0 ? 'items' : failed ? 'failed' : 'empty')
