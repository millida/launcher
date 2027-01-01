// Моды оптимизации: какие нужны под загрузчик сборки и каких в ней ещё нет.
// Список и оценки — по v7/speed-research.md и HANDOFF-MOD («Связка с лаунчером»).

export type OptId = 'sodium' | 'embeddium' | 'lithium' | 'ferritecore' | 'entityculling' | 'immediatelyfast' | 'modernfix'

export interface OptMod {
  id: OptId
  /** Slug на Modrinth. */
  slug: string
  title: string
  /** Имя файла сборки, по которому видно, что мод уже стоит. */
  has: RegExp
  /** Оценка прироста FPS. Данных в speed-research.md нет — пока без числа. */
  fps: number | null
}

/** One renderer per build: the loader refuses Sodium next to Embeddium, and the game does not start. */
const RENDERER = /^(?!.*(?:sodium|embeddium)[-_ ]?extra).*(?:sodium|embeddium|rubidium)/i

const MODS: Record<OptId, OptMod> = {
  sodium: { id: 'sodium', slug: 'sodium', title: 'Sodium', has: RENDERER, fps: null },
  embeddium: { id: 'embeddium', slug: 'embeddium', title: 'Embeddium', has: RENDERER, fps: null },
  lithium: { id: 'lithium', slug: 'lithium', title: 'Lithium', has: /lithium/i, fps: null },
  ferritecore: { id: 'ferritecore', slug: 'ferrite-core', title: 'FerriteCore', has: /ferrite[-_ ]?core/i, fps: null },
  entityculling: { id: 'entityculling', slug: 'entityculling', title: 'EntityCulling', has: /entity[-_ ]?culling/i, fps: null },
  immediatelyfast: { id: 'immediatelyfast', slug: 'immediatelyfast', title: 'ImmediatelyFast', has: /immediately[-_ ]?fast/i, fps: null },
  modernfix: { id: 'modernfix', slug: 'modernfix', title: 'ModernFix', has: /modern[-_ ]?fix/i, fps: null },
}

const FABRIC: OptId[] = ['sodium', 'lithium', 'ferritecore', 'entityculling', 'immediatelyfast', 'modernfix']
const FORGE: OptId[] = ['embeddium', 'ferritecore', 'entityculling', 'modernfix', 'immediatelyfast']
const NEOFORGE: OptId[] = ['sodium', ...FORGE.slice(1)]

/** Sodium for NeoForge starts with 1.21; 1.20.x has Embeddium only. */
const neoforgeMods = (version: string) => (/^1\.20(\.|$)/.test(version) ? FORGE : NEOFORGE)

/** Моды оптимизации для загрузчика; для остальных (ваниль, Legacy Fabric) пусто. */
export function optMods(loader: string, version: string): OptMod[] {
  const ids = loader === 'fabric' || loader === 'quilt' ? FABRIC : loader === 'forge' ? FORGE : loader === 'neoforge' ? neoforgeMods(version) : []
  return ids.map((i) => MODS[i])
}

/** Загрузчики, под которые искать файлы на Modrinth (Quilt ставит и fabric-моды). */
export const optLoaders = (loader: string): string[] => (loader === 'quilt' ? ['quilt', 'fabric'] : [loader])

/** Каких модов оптимизации нет среди файлов сборки. */
export function missingOpt(loader: string, version: string, files: string[]): OptMod[] {
  return optMods(loader, version).filter((m) => !files.some((f) => m.has.test(f)))
}

/** Сумма оценок; null, если ни у одного мода числа нет. */
export function optFps(mods: OptMod[]): number | null {
  const n = mods.filter((m) => m.fps != null)
  return n.length ? n.reduce((s, m) => s + (m.fps || 0), 0) : null
}
