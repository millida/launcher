import { hasTauri } from '../../ipc/tauri'
import { addLocalFile, installCatalogFile, listWorlds, pickContentFiles } from '../../ipc/commands'
import type { ContentInstall, DepNode } from '../../ipc/commands'
import { catalogInstallTracker, depsToast, resolveTargetBuild } from '../../lib/install'
import { keyContent } from '../../lib/installKeys'
import { LOADER_NAME, loaderId } from '../../lib/format'
import { apiErrorText } from '../../lib/apiError'
import { fileNotCame, offerAfterFailedDownload } from '../../lib/downloadFail'
import { trackTimed } from '../../lib/telemetry'
import { runInstall } from '../../state/installs'
import { useMods } from '../../state/mods'
import { useProfiles } from '../../state/profiles'
import { uiChoice, uiConfirm } from '../../state/confirm'
import { openExt } from '../../lib/api'
import { authorPageUrl, isAuthorOnly } from './authorPage'
import { showToast } from '../../state/ui'
import { loadItem } from './site'
import { paidVerdict, pickFile, previousFile, verdictText } from './paid'
import { requireMillida, usePaid } from './paidStore'
import { buildForMap, firstGuess, followMap, settleMap, type MapBuild } from './mapBuild'
import { t } from '../../i18n'
import { joinWithAuth, showLaunchError } from '../../lib/launch'

/*
 * Материал каталога Millida, у которого нет источника на Modrinth (его
 * загрузил автор на millida.net), ставится своим файлом: карточка материала →
 * файл под версию и загрузчик сборки → ядро берёт ссылку и кладёт файл в
 * папку сборки (`install_catalog_file`). Платный — после покупки: ссылку ядру
 * выдаст только аккаунт с доступом.
 */

const RU: Record<string, string> = {
  get mod() {
    return t('Мод')
  },
  get resourcepack() {
    return t('Ресурс-пак')
  },
  get shader() {
    return t('Шейдер')
  },
  get datapack() {
    return t('Дата-пак')
  },
  get world() {
    return t('Карта')
  },
}

export const MILLIDA_KINDS = new Set(Object.keys(RU))

export const millidaPid = (slug: string) => 'millida:' + slug

export const millidaKey = (build: string, kind: string, slug: string) => keyContent('millida', build, kind, slug)

/*
 * Карта — «Играть» (приказ владельца через штаб 06.12.2026): скачали мир и
 * сразу открыли игру в нём, без «заходи в одиночную игру и найди мир».
 * Папку мира помним по сборке и карте, чтобы второе «Играть» не качало мир заново.
 */
const WORLD_KEY = 'millida.mapWorld.'
export function rememberedWorld(build: string, slug: string): string | null {
  try {
    return localStorage.getItem(WORLD_KEY + build + '|' + slug)
  } catch {
    return null
  }
}
function rememberWorld(build: string, slug: string, folder: string) {
  try {
    localStorage.setItem(WORLD_KEY + build + '|' + slug, folder)
  } catch {
    /* без памяти — второе «Играть» поставит мир ещё раз */
  }
}
function forgetWorld(build: string, slug: string) {
  try {
    localStorage.removeItem(WORLD_KEY + build + '|' + slug)
  } catch {}
}
export function playWorld(build: string, folder: string) {
  joinWithAuth(build, folder, null).catch((e) => showLaunchError(e))
}

export async function playRememberedWorld(build: string, slug: string, folder: string): Promise<boolean> {
  const worlds = await listWorlds(build).catch(() => null)
  if (worlds && !worlds.some((w) => w.folder === folder)) {
    forgetWorld(build, slug)
    return false
  }
  playWorld(build, folder)
  return true
}

/*
 * Файл есть только на странице автора (сервер ответил 422): вместо ошибки —
 * кнопка «Открыть страницу», а потом «Выбрать файл»: скачанный файл ложится в сборку
 * тем же путём, что кнопка «Из файла» на странице сборки (`add_local_file`).
 */
export async function offerAuthorPage(build: string, kind: string, title: string, page: string | null) {
  const first = await uiChoice(t('Автор раздаёт файл только у себя. Скачай его на его странице.'), {
    title: t('Файл только у автора'),
    confirmLabel: page ? t('Открыть страницу') : t('Выбрать файл'),
    altLabel: page ? t('Выбрать файл') : undefined,
    cancelLabel: t('Закрыть'),
    danger: false,
  })
  if (first === 'dismiss' || first === 'no') return
  if (first === 'yes' && page) {
    openExt(page)
    const next = await uiChoice(t('Скачал файл? Выбери его — он встанет в сборку «{build}».', { build }), {
      title: t('Файл скачан?'),
      confirmLabel: t('Выбрать файл'),
      cancelLabel: t('Закрыть'),
      danger: false,
    })
    if (next !== 'yes') return
  }
  try {
    const paths = await pickContentFiles(kind)
    if (!paths || !paths.length) return
    for (const path of paths) await addLocalFile(build, kind, path)
    void useMods.getState().refreshInstalled()
    showToast(t('«{title}» добавлен в сборку «{build}»', { title, build }), 'ok', 'install')
  } catch (e) {
    showToast(apiErrorText(e, t('Не удалось добавить файл')), 'error')
  }
}

/**
 * Зависимости материала из каталога Millida ставятся вместе с ним (владелец 15.12.2026): файл под ту же
 * версию и ядро, тихо, без окон. Не встала — просто не попадает в список «+N». Возвращает поставленное —
 * для тоста с «Отменить».
 */
async function installMillidaDeps(
  prof: string,
  kind: string,
  build: { version: string; loader: string } | null,
  requires: { kind: string; slug: string | null; title: string }[],
): Promise<DepNode[]> {
  const out: DepNode[] = []
  for (const r of requires) {
    if (!r.slug || r.kind !== kind) continue
    try {
      const it = await loadItem(r.slug)
      const pick = pickFile(it.files, build, kind)
      if (!pick || !pick.fits) continue
      const res = await installCatalogFile(prof, kind, r.slug, pick.file.id, r.title, pick.file.sha1)
      if (res.file)
        out.push({ source: 'millida', project_id: r.slug, version_id: pick.file.id, title: r.title, icon: '', version_number: pick.file.version, file_name: res.file, size: pick.file.size, relation: 'required', required_by: '', problem: '' })
    } catch {
      /* зависимость не встала — основной материал уже стоит, сбой не повод его откатывать */
    }
  }
  return out
}

/** Сборка, с которой карта начинает; null — версий на странице нет или их нет у нас, тогда выбирает игрок. */
async function mapStart(slug: string, title: string, fresh: boolean): Promise<MapBuild | null> {
  try {
    const item = await loadItem(slug, fresh)
    const pick = pickFile(item.files, null, 'world')
    const version = firstGuess(pick?.file.gameVersions ?? [])
    return version ? await buildForMap(title, version) : null
  } catch {
    return null
  }
}

export async function installMillidaItem(o: { slug: string; title: string; kind: string; paid: boolean; play?: boolean }): Promise<boolean> {
  if (!MILLIDA_KINDS.has(o.kind)) return false
  if (!hasTauri()) {
    showToast(t('Установка доступна в приложении'))
    return false
  }
  if (o.paid && !(await requireMillida())) return false
  // «Играть» у карты сборку не спрашивает: её версию решает сам мир карты.
  const played = o.kind === 'world' && o.play ? await mapStart(o.slug, o.title, o.paid) : null
  const prof = played ? played.name : await resolveTargetBuild(o.kind)
  if (!prof) return false
  const pr = useProfiles.getState().profiles.find((p) => p.name === prof)
  const build = pr ? { version: pr.version || '', loader: loaderId(pr) } : null
  let files
  let item: Awaited<ReturnType<typeof loadItem>> | null = null
  try {
    // После покупки — мимо кэша: до неё сервер мог не показать файлы.
    item = await loadItem(o.slug, o.paid)
    files = item.files
  } catch (e) {
    showToast(apiErrorText(e, t('Каталог не ответил — повтори')), 'error')
    return false
  }
  const pick = pickFile(files, build, o.kind)
  if (!pick) {
    showToast(t('У материала пока нет файла'), 'error')
    return false
  }
  if (!pick.fits && pr) {
    const ok = await uiConfirm(
      pick.versions.length
        ? t('«{title}» нет под {version} · {loader} — есть под {list}. Поставить всё равно?', { title: o.title, version: pr.version, loader: LOADER_NAME(pr), list: pick.versions.join(', ') })
        : t('«{title}» нет под {version} · {loader}. Поставить всё равно?', { title: o.title, version: pr.version, loader: LOADER_NAME(pr) }),
      { title: t('Версия не совпадает'), confirmLabel: t('Поставить'), danger: true },
    )
    if (!ok) return false
  }
  const done = catalogInstallTracker(o.kind, o.slug)
  const start = (file: typeof pick.file): boolean => {
    const startedAt = performance.now()
    return runInstall<ContentInstall>({
      key: millidaKey(prof, o.kind, o.slug),
      title: o.title,
      running: t('Скачивание…'),
      run: () => installCatalogFile(prof, o.kind, o.slug, file.id, o.title, file.sha1),
      onDone: (r) => {
        trackTimed('content_install', startedAt, { name: o.title, kind: o.kind, mc: build?.version || '', loader: build?.loader || '', source: 'millida' })
        done()
        void useMods.getState().refreshInstalled()
        if (played) {
          const map = { slug: o.slug, title: o.title, fileId: file.id, sha1: file.sha1 }
          void settleMap(map, played, r.file).then((at) => {
            rememberWorld(at.build, o.slug, at.folder)
            followMap(at.build)
            playWorld(at.build, at.folder)
          })
          return
        }
        if (o.kind === 'world') rememberWorld(prof, o.slug, r.file)
        if (o.kind === 'world' && o.play) {
          playWorld(prof, r.file)
          return
        }
        const main =
          o.kind === 'world'
            ? t('Карта «{map}» → «{pack}»: заходи в одиночную игру', { map: r.file, pack: prof })
            : t('{kind} → «{pack}»: {file}', { kind: RU[o.kind] || t('Файл'), pack: prof, file: r.file })
        const requires = (item && item.dependencies && item.dependencies.requires) || []
        if (o.kind === 'world' || !requires.length) {
          showToast(main, 'ok', 'install')
          return
        }
        void installMillidaDeps(prof, o.kind, build, requires).then((deps) => {
          if (deps.length) void useMods.getState().refreshInstalled()
          depsToast(prof, o.kind, deps, main)
        })
      },
      onError: (e) => {
        if (isAuthorOnly(e)) {
          void offerAuthorPage(prof, o.kind, o.title, authorPageUrl(item))
          return
        }
        const v = paidVerdict(e)
        if (v.kind === 'no-access') usePaid.setState((s) => ({ access: { ...s.access, [o.slug]: 'locked' } }))
        if (v.kind === 'login') {
          void requireMillida()
          return
        }
        if (fileNotCame(e)) {
          const older = previousFile(files, file.id, build, o.kind)
          void offerAfterFailedDownload(e, {
            kind: o.kind,
            title: o.title,
            retry: () => start(file),
            previous: older && { version: older.version, install: () => start(older) },
            play: o.kind === 'world' ? null : prof,
          })
          return
        }
        showToast(verdictText(v) || apiErrorText(e, t('Не удалось поставить')), 'error')
      },
    })
  }
  return start(pick.file)
}
