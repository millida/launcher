// What a room plays: the tiles of the «Во что играем» step. Every tile is something a new hosting server
// can actually be set up with, from the same catalogue the hosting wizard installs from
// (`/catalog/listing?hostable=1`, `sort=hosting`):
//   survival — a plain world;
//   modes    — server modes run by plugins or a mode map: OneBlock, SkyBlock, BedWars, anarchy, lifesteal;
//   mini     — mini-game maps: SkyWars, hunger games, hide and seek, murder, build battle, spleef;
//   maps     — adventure, parkour and other ready worlds;
//   pack     — modpacks only (Modrinth / CurseForge / Millida), never a mode that ships as a pack.
// 09.12.2026: OneBlock came from the Millida pack shelf and stood under «Сборки»; packs also carried
// test uploads of players. The shelf is gone from here, packs come from the hostable catalogue.
import { api } from './api'
import { withCatalogLang } from '../components/catalog/catalogLang'
import type { SiteCard } from '../components/catalog/site'

export type PlayKind = 'survival' | 'modes' | 'mini' | 'maps' | 'pack'
export type CatalogSection = 'maps' | 'modpacks' | 'plugins'

export interface PlayChoice {
  kind: PlayKind
  id: string
  title: string
  /** One line «what is it». */
  line: string
  cover: string | null
  /** Mode art code (`roomModeIcon`) when there is no cover worth showing. */
  art?: string
  /** Versions it runs on; null — any. */
  versions: string[] | null
  /** What goes onto the new server right after it is created. */
  target?: { section: CatalogSection; slug: string; hostingPack?: string | null }
  downloads?: number
}

/** Server modes: each resolves to the best hostable catalogue entry for its query. */
/** Titles and lines here are fallbacks: the wizard shows translated ones by id (RoomPick). */
export const MODES: { id: string; title: string; line: string; section: CatalogSection; q: string }[] = [
  { id: 'oneblock', title: 'OneBlock', line: 'Один блок под ногами — из него весь мир', section: 'plugins', q: 'oneblock' },
  { id: 'skyblock', title: 'SkyBlock', line: 'Остров в пустоте и ресурсы по крупице', section: 'maps', q: 'skyblock' },
  { id: 'bedwars', title: 'BedWars', line: 'Защити кровать, сломай чужие', section: 'plugins', q: 'bedwars' },
  { id: 'anarchy', title: 'Анархия', line: 'Без правил, привата и админов', section: 'plugins', q: 'anarchy' },
  { id: 'lifesteal', title: 'Lifesteal', line: 'Убил — забрал сердце, умер — потерял', section: 'plugins', q: 'lifesteal' },
]


/** Words that make a card a mode or a mini-game, not a map or a pack. */
const MODE_WORDS = /one ?block|sky ?block|ван ?блок|скай ?блок|bed ?wars|бед ?варс|anarch|анарх|lifesteal/i
const MINI_WORDS = /parkour|паркур|bed ?wars|бед ?варс|sky ?wars|hunger ?games|голодные игры|hide ?(and|&|n) ?seek|прятки|murder|build ?battle|spleef|tnt ?run|manhunt/i
/** Benchmarks, FPS tests and bare datapacks are not something to play with friends. */
const TECH = /benchmark|stress|fps|\btest(er)?\b|тест|data.?pack|датапак/i
const RELEASE = /^\d+\.\d+(\.\d+)?$/

/** Catalogue category of mini-game maps (BedWars, SkyWars, parkour races, hide and seek…). */
export const MINI_CATEGORY = 'мини-игры'
/** A world map of a server mode: OneBlock and SkyBlock maps are modes, not just maps. */
const MODE_MAP = /one ?block|sky ?block|ван ?блок|скай ?блок/i

export function classify(section: CatalogSection, title: string, categories: string[] = []): PlayKind | null {
  if (TECH.test(title)) return null
  if (section === 'modpacks') return MODE_WORDS.test(title) ? null : 'pack'
  if (section === 'plugins') return MODE_WORDS.test(title) ? 'modes' : null
  if (MODE_MAP.test(title)) return 'modes'
  return categories.some((c) => c.toLowerCase() === MINI_CATEGORY) || MINI_WORDS.test(title) ? 'mini' : 'maps'
}

/** One line, cut on a word, without the «Это карта для Minecraft — это…» filler of generated summaries. */
export function oneLine(text: string | null | undefined, max = 70, title = ''): string {
  let s = (text || '').replace(/\s+/g, ' ').trim()
  // «Cave Horror Project 1 — это хоррор-сборка…»: название уже стоит над строкой.
  const head = title.split(/\s+[-—:|(]\s*|\s+\d/)[0]!.trim()
  if (head.length >= 3) {
    const esc = head.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    s = s.replace(new RegExp('^(сборка\\s+|карта\\s+|мир\\s+)?[«"]?' + esc + '[^—:,]{0,40}?[»"]?\\s*(—|-|:)\\s*(это\\s+)?', 'i'), '')
  }
  s = s.replace(/^(эт(а|о|от)|this)\s+(карта|сборка|мир|плагин|файл|материал|map|modpack|world)[^—:]*?(\s—\s|\s-\s|:\s|\sэто\s|\sis\s)\s*(это\s+|is\s+)?/i, '')
  // «Это карта мини-игры X, созданная Y…» → «Карта мини-игры X»: автор и «это» строке не нужны.
  s = s.replace(/^(это|эта|этот)\s+/i, '').replace(/,\s*(созданн|сделанн|разработанн|от автора|автор|by\s)[\s\S]*$/i, '')
  s = s.charAt(0).toUpperCase() + s.slice(1)
  const end = s.search(/[.!?](\s|$)/)
  if (end > 0 && end < max) s = s.slice(0, end)
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 12)).replace(/[,;:—-]\s*$/, '') + '…'
}

const coverOf = (c: SiteCard & { bannerUrl?: string | null }) => c.bannerUrl || c.cover || c.icon || null
const priced = (c: SiteCard) => {
  const x = c as unknown as { priceKopecks?: number | null; packCode?: string | null }
  return (x.priceKopecks || 0) > 0 || !!x.packCode
}

export function toChoice(c: SiteCard, section: CatalogSection, as?: PlayKind): PlayChoice | null {
  const kind = as ?? classify(section, c.title, (c as unknown as { categories?: string[] }).categories || [])
  if (!kind || priced(c)) return null
  const x = c as unknown as { versions?: string[]; downloads?: number | null }
  return {
    kind,
    id: section + '/' + c.slug,
    title: c.title,
    line: oneLine(c.summary, 70, c.title),
    cover: coverOf(c),
    versions: (x.versions || []).filter((v) => RELEASE.test(v)),
    target: { section, slug: c.slug, hostingPack: c.hostingPack || null },
    downloads: x.downloads || 0,
  }
}

export interface Page {
  items: PlayChoice[]
  more: boolean
}

export async function listing(section: CatalogSection, q: string, page: number, perPage = 12, category = ''): Promise<{ cards: SiteCard[]; more: boolean }> {
  const sp = new URLSearchParams({ section, sort: 'hosting', perPage: String(perPage), page: String(page), hostable: '1' })
  if (q) sp.set('q', q)
  if (category) sp.set('category', category)
  if (section !== 'modpacks') sp.set('edition', 'java')
  const r = await api<{ items?: SiteCard[]; page?: number; pages?: number }>(withCatalogLang('/catalog/listing?' + sp.toString()))
  return { cards: Array.isArray(r?.items) ? r.items : [], more: (r?.page || page) < (r?.pages || 0) }
}

/** A busy moment of the API (backoff, 429) must not leave a whole kind empty: two more tries with a pause. */
export async function retry<T>(run: () => Promise<T>, pauses = [700, 1600]): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run()
    } catch (e) {
      if (i >= pauses.length) throw e
      await new Promise((r) => setTimeout(r, pauses[i]))
    }
  }
}

/** A page of one section. Maps keep both kinds: a BedWars map found by search is a mini-game, not lost. */
export async function sectionPage(section: 'maps' | 'modpacks', kind: PlayKind, q: string, page: number): Promise<Page> {
  const { cards, more } = await retry(() => listing(section, q, page, 16))
  const keep = (c: PlayChoice | null): c is PlayChoice => !!c && (c.kind === kind || (section === 'maps' && c.kind === 'mini'))
  return { items: cards.map((c) => toChoice(c, section)).filter(keep), more }
}

/** Mini-games: the catalogue's mini-game maps — one paged list, searched as a whole. */
export async function miniPage(q: string, page: number): Promise<Page> {
  const { cards, more } = await retry(() => listing('maps', q, page, 16, MINI_CATEGORY))
  return { items: cards.map((c) => toChoice(c, 'maps', MODE_MAP.test(c.title) ? undefined : 'mini')).filter((c): c is PlayChoice => !!c && c.kind === 'mini'), more }
}

/** Every mode resolved to its best catalogue entry; a mode the catalogue has nothing for is left out. */
export async function loadModes(): Promise<PlayChoice[]> {
  const found = await Promise.all(
    MODES.map(async (m): Promise<PlayChoice | null> => {
      const { cards } = await retry(() => listing(m.section, m.q, 1, 6)).catch(() => ({ cards: [] as SiteCard[] }))
      const best = cards.find((c) => !priced(c) && (c.cover || c.icon)) || cards.find((c) => !priced(c))
      if (!best) return null
      const x = best as unknown as { versions?: string[] }
      const versions = (x.versions || []).filter((v) => RELEASE.test(v))
      return { kind: 'modes', id: 'mode/' + m.id, title: m.title, line: m.line, cover: null, art: m.title, versions: m.section === 'maps' && versions.length ? versions : null, target: { section: m.section, slug: best.slug } }
    }),
  )
  return found.filter((c): c is PlayChoice => !!c)
}

export function dedupe(old: PlayChoice[], add: PlayChoice[]): PlayChoice[] {
  const seen = new Set(old.map((c) => c.id))
  return [...old, ...add.filter((c) => !seen.has(c.id) && !!seen.add(c.id))]
}

/** «Parkour Paradise 2», «Parkour Spiral 3»… — one series is one family. */
function family(title: string): string {
  const genre = title.match(MINI_WORDS)?.[0]
  if (genre) return genre.toLowerCase().replace(/\s/g, '')
  const words = title.toLowerCase().match(/[\p{L}]+/gu) || []
  return words.find((w) => w.length > 2 && !['the', 'minecraft', 'map', 'карта', 'мир'].includes(w)) || title.toLowerCase()
}

/** One of each family first, the repeats after: twenty parkour maps in a row read as «there is only parkour». */
export function diversify(list: PlayChoice[]): PlayChoice[] {
  const seen = new Set<string>()
  const first: PlayChoice[] = []
  const rest: PlayChoice[] = []
  for (const c of list) {
    const f = family(c.title)
    if (seen.has(f)) rest.push(c)
    else {
      seen.add(f)
      first.push(c)
    }
  }
  return [...first, ...rest]
}

/** The «Все» feed: modes first, then packs, maps and mini-games in turn so no kind buries the others. */
export function interleave(lists: PlayChoice[][]): PlayChoice[] {
  const out: PlayChoice[] = []
  const at = lists.map(() => 0)
  for (let left = true; left; ) {
    left = false
    lists.forEach((l, i) => {
      if (at[i]! < l.length) {
        out.push(l[at[i]!]!)
        at[i]!++
        left = true
      }
    })
  }
  return out
}

/** Install request for the chosen target on a just-created server (same routes as the hosting wizard). */
export function installRequest(t: NonNullable<PlayChoice['target']>): { path: string; body: Record<string, unknown> } {
  if (t.section === 'modpacks' && t.hostingPack) return { path: '/installs/partner', body: { packKey: t.hostingPack } }
  return { path: '/install-catalog', body: { section: t.section, slug: t.slug, ...(t.section === 'plugins' ? {} : { replaceWorld: true }) } }
}
