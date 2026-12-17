const REMOVED_IN_SNAPSHOT = 2433

export function hasLegacySpawnProperties(version: string | null | undefined, core?: string | null): boolean {
  if ((core ?? '').toLowerCase() === 'bedrock') return true
  const v = (version ?? '').trim().toLowerCase()
  if (!v) return true
  if (v === 'latest') return false
  const snapshot = /^(\d{2})w(\d{2})/.exec(v)
  if (snapshot) return Number(snapshot[1]) * 100 + Number(snapshot[2]) < REMOVED_IN_SNAPSHOT
  const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(v)
  if (!m) return true
  const major = Number(m[1])
  const minor = Number(m[2])
  const patch = Number(m[3] ?? 0)
  if (major !== 1) return major < 1
  if (minor !== 21) return minor < 21
  return patch < 2
}
