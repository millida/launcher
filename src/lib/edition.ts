export type Edition = 'java' | 'bedrock'

export function editionOf(raw: string | null, windows: boolean): Edition {
  return windows && raw === 'bedrock' ? 'bedrock' : 'java'
}
