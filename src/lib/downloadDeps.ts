// What a catalogue item needs besides itself, for «Добавить моды» on the build page.

const KIND: Record<string, string> = { mods: 'mod', 'texture-packs': 'resourcepack', shaders: 'shader', 'data-packs': 'datapack' }

/** The kind of content a catalogue section holds; `null` — the launcher does not put it into a build. */
export const kindOfSection = (section: string | null | undefined): string | null => (section && KIND[section]) || null

/** Modrinth's `project_type` of a dependency; anything unknown is looked for among the mods, as before. */
export const kindOfProject = (type: string | null | undefined): string => (type === 'resourcepack' || type === 'shader' ? type : 'mod')

export interface CatalogReq {
  slug: string
  title: string
  kind: string
}

/**
 * The required neighbours of a catalogue item, each with a kind of its own. A resource pack mostly needs mods:
 * they were looked for and installed as resource packs, and every one ended in «Файл такого типа в сборку не
 * добавить». Optional ones are the author's advice, not a need, and are not put into the build unasked.
 */
export function catalogReqs(requires: readonly { kind: string; slug: string | null; section: string | null; title: string }[] | null | undefined): CatalogReq[] {
  return (requires || []).flatMap((d) => {
    const kind = kindOfSection(d.section)
    return d.kind === 'REQUIRED' && d.slug && kind ? [{ slug: d.slug, title: d.title, kind }] : []
  })
}

/** The items of one install by their kind: the core puts a whole call into the folder of the kind it was given. */
export function byKind<T extends { kind: string }>(items: readonly T[]): [string, T[]][] {
  const out = new Map<string, T[]>()
  for (const it of items) out.set(it.kind, [...(out.get(it.kind) ?? []), it])
  return [...out]
}
