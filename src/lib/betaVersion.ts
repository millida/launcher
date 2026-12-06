const RELEASE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:[-+][0-9A-Za-z.+-]*)?$/

export function isBetaVersion(version: string): boolean {
  const parts = RELEASE.exec(version.trim())
  return parts !== null && Number(parts[3]) > 0
}
