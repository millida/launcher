import { create } from 'zustand'
import { checkUpdates, listContent, updateContent } from '../../ipc/commands'
import type { ModFile } from '../../ipc/commands'
import { hasTauri } from '../../ipc/tauri'
import { DEMO_USER } from '../../lib/demo'
import { DEMO_MODS } from '../../lib/demoMods'
import { catalogTargetBuild, useMods } from '../../state/mods'
import { useProfiles } from '../../state/profiles'
import { showToast } from '../../state/ui'
import { t } from '../../i18n'
import { displayName, peekHit } from './site'
import type { SiteCard } from './site'

/*
 * Метки на плитках каталога (владелец 15.12.2026): «Установлено» — материал уже в выбранной сборке,
 * «Обновить» — в сборке старая версия, обновление в один клик. Сборка та же, куда ставит «Установить»
 * (`catalogTargetBuild`). Совпадение — по номеру проекта, если он известен, иначе по названию.
 */

export interface CatalogMark {
  kind: 'installed' | 'update'
  /** Папка в сборке: mod, resourcepack, shader, datapack. */
  content: string
  /** Имя файла в сборке — его обновляют. */
  file: string
  /** Новая версия, если есть обновление. */
  next?: string
}

const KINDS = ['mod', 'resourcepack', 'shader', 'datapack'] as const
/** Обновления ищутся в сети — не чаще раза в 10 минут на сборку, установка и «Обновить» пересчитывают сразу. */
const UPDATES_TTL = 600_000

export const titleKey = (s: string): string => displayName(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

interface State {
  build: string
  byPid: Map<string, CatalogMark>
  byTitle: Map<string, CatalogMark>
  scanning: boolean
  scan: (force?: boolean) => Promise<void>
}

let lastUpdates = 0
let lastBuild = ''
let seq = 0

function demoFiles(kind: string): { files: ModFile[]; updates: Set<string> } {
  if (!DEMO_USER || kind !== 'mod') return { files: [], updates: new Set() }
  const files = DEMO_MODS
  return { files, updates: new Set(files.filter((f) => /^(Sodium|Iris Shaders)$/.test(f.title || '')).map((f) => f.name)) }
}

export const useCatalogMarks = create<State>((set, get) => ({
  build: '',
  byPid: new Map(),
  byTitle: new Map(),
  scanning: false,
  scan: async (force = false) => {
    const build = catalogTargetBuild()
    const my = ++seq
    if (!build) {
      set({ build: '', byPid: new Map(), byTitle: new Map() })
      return
    }
    const withUpdates = force || build !== lastBuild || Date.now() - lastUpdates > UPDATES_TTL
    set({ scanning: true })
    const byPid = new Map<string, CatalogMark>()
    const byTitle = new Map<string, CatalogMark>()
    const prev = get().build === build ? get() : null
    for (const kind of KINDS) {
      let files: ModFile[] = []
      let updates = new Set<string>()
      const nextOf = new Map<string, string>()
      if (hasTauri()) {
        if (useProfiles.getState().guarded.includes(build)) continue
        files = await listContent(build, kind).catch(() => [] as ModFile[])
        if (withUpdates && files.length) {
          const ups = await checkUpdates(build, kind).catch(() => [])
          for (const u of ups || []) nextOf.set(u.file_name, u.new_version_number)
          updates = new Set(nextOf.keys())
        }
      } else {
        const demo = demoFiles(kind)
        files = demo.files
        updates = demo.updates
      }
      for (const f of files) {
        const old = prev ? (f.project_id && prev.byPid.get(f.project_id)) || (f.title && prev.byTitle.get(titleKey(f.title))) : null
        const hasUpdate = withUpdates ? updates.has(f.name) : !!old && old.kind === 'update' && old.file === f.name
        const mark: CatalogMark = { kind: hasUpdate ? 'update' : 'installed', content: kind, file: f.name, next: nextOf.get(f.name) || (old && old.next) || undefined }
        if (f.project_id) byPid.set(f.project_id, mark)
        if (f.title) byTitle.set(titleKey(f.title), mark)
      }
    }
    if (my !== seq) return
    if (withUpdates) {
      lastUpdates = Date.now()
      lastBuild = build
    }
    set({ build, byPid, byTitle, scanning: false })
  },
}))

export function markOf(card: SiteCard, s: Pick<State, 'byPid' | 'byTitle'>): CatalogMark | null {
  const hit = peekHit(card)
  if (hit && hit.pid && s.byPid.has(hit.pid)) return s.byPid.get(hit.pid)!
  if (hit && hit.slug && s.byPid.has(hit.slug)) return s.byPid.get(hit.slug)!
  return s.byTitle.get(titleKey(card.title)) || null
}

export function useCatalogMark(card: SiteCard): CatalogMark | null {
  const byPid = useCatalogMarks((s) => s.byPid)
  const byTitle = useCatalogMarks((s) => s.byTitle)
  return markOf(card, { byPid, byTitle })
}

/** «Обновить» на плитке: новая версия файла в той же сборке, один клик. */
export async function updateMarked(mark: CatalogMark, title: string): Promise<void> {
  const build = useCatalogMarks.getState().build
  if (!hasTauri()) {
    showToast(t('Обновление доступно в приложении'))
    return
  }
  try {
    await updateContent(build, mark.content, mark.file)
    showToast(t('«{title}» обновлён в «{pack}»', { title, pack: build }), 'ok', 'install')
  } catch (e) {
    showToast(String(e), 'error')
  }
  void useMods.getState().refreshInstalled()
  void useCatalogMarks.getState().scan(true)
}

/** Пересчёт при смене сборки и после установок: подписка один раз на весь каталог. */
let wired = false
export function wireCatalogMarks(): void {
  if (wired) return
  wired = true
  void useCatalogMarks.getState().scan()
  useMods.subscribe((s, p) => {
    if (s.targetBuild !== p.targetBuild || s.installedIds !== p.installedIds) void useCatalogMarks.getState().scan()
  })
  useProfiles.subscribe((s, p) => {
    if (s.selected !== p.selected || s.profiles !== p.profiles) void useCatalogMarks.getState().scan()
  })
}
