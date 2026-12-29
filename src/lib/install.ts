import { hasTauri } from '../ipc/tauri'
import { noteInstallKind } from './recsSignals'
import { cfInstall, deleteContent, depPlan, installContent, installDepItems } from '../ipc/commands'
import type { ContentInstall, DepNode, DepPlan, DepReport, PlanItem } from '../ipc/commands'
import { askDepPlan } from '../state/depPlan'
import { useProfiles } from '../state/profiles'
import { useMods } from '../state/mods'
import { pickBuild } from '../state/buildPicker'
import { uiConfirm } from '../state/confirm'
import { showToast } from '../state/ui'
import { track, trackTimed } from './telemetry'
import { runInstall } from '../state/installs'
import { keyContent } from './installKeys'
import { LOADER_NAME, plural } from './format'
import { actionSource } from './uiTrack'
import { errorCode } from './telemetryPrivacy'
import { fileNotCame, offerAfterFailedDownload } from './downloadFail'
import { t } from '../i18n'

const ruKind = (): Record<string, string> => ({
  mod: t('мод'),
  resourcepack: t('ресурспак'),
  datapack: t('дата-пак'),
  shader: t('шейдер'),
  world: t('карту'),
})

/**
 * Успешная установка из каталога — для воронки «клик → установка».
 * Источник (catalog / foryou / recommend…) берётся в момент нажатия, поэтому
 * трекер создают сразу, а вызывают, когда установка закончилась: скачивание
 * бывает дольше 20 секунд, за которые клик-источник живёт.
 */
export function catalogInstallTracker(kind: string, id: string | number | undefined | null, section?: string) {
  const source = actionSource('catalog').source
  return () => {
    track('catalog_install', { kind, id: String(id ?? '').slice(0, 80), source, section: (section || kind).slice(0, 32) })
    noteInstallKind(kind)
  }
}

export async function resolveTargetBuild(kind: string): Promise<string | null> {
  const scoped = useMods.getState().targetBuild
  if (scoped && useProfiles.getState().profiles.some((p) => p.name === scoped)) return scoped
  const profiles = useProfiles.getState().profiles
  if (profiles.length === 1) return profiles[0].name
  return pickBuild(ruKind()[kind] || t('контент'))
}

interface Source {
  source: 'modrinth' | 'curseforge'
  slug?: string
  cfid?: number
}

function buildOf(name: string) {
  return useProfiles.getState().profiles.find((x) => x.name === name)
}

/// Content built for another game version starts, then crashes the game, so an
/// install that does not fit is confirmed by the user rather than assumed.
async function confirmMismatch(title: string, prof: string, mismatch: string): Promise<boolean> {
  const pr = buildOf(prof)
  return uiConfirm(
    t('«{name}» нет под {target} — есть только под {versions}. Такой файл обычно не даёт игре запуститься. Поставить всё равно?', {
      name: title,
      target: pr ? pr.version + ' · ' + LOADER_NAME(pr) : t('эту сборку'),
      versions: mismatch,
    }),
    { title: t('Версия не совпадает'), confirmLabel: t('Поставить'), danger: true },
  )
}

/// A version picked by hand goes through the same gate as an automatic pick:
/// the core answers with an empty `file` when the build cannot load it, and the
/// install only happens after the player confirms.
export function runPickedVersionInstall(o: {
  key: string
  title: string
  prof: string
  versionId: string
  run: (allowMismatch: boolean) => Promise<ContentInstall>
  onInstalled: (r: ContentInstall) => void
}): void {
  const start = (allowMismatch: boolean): void => {
    runInstall<ContentInstall>({
      key: o.key,
      title: o.title,
      running: allowMismatch ? t('Ставим всё равно…') : t('Скачивание…'),
      versionId: o.versionId,
      run: () => o.run(allowMismatch),
      keepOpen: (r) => !r.file,
      onDone: (r) => {
        if (!r.file) {
          void confirmMismatch(o.title, o.prof, r.mismatch).then((ok) => {
            if (ok) start(true)
          })
          return
        }
        o.onInstalled(r)
      },
      onError: (err) => showToast('' + err, 'error'),
    })
  }
  start(false)
}

/// The optional dependencies the user ticked. Hard ones are pulled in by the
/// core during the install itself, so a failure here never leaves the mod
/// without what it cannot run without.
export function installExtras(prof: string, kind: string, extras: PlanItem[], after?: () => void) {
  if (!extras.length) return
  runInstall<DepReport>({
    key: keyContent('mr', prof, kind, 'millida:deps'),
    title: t('Дополнения'),
    running: t('Ставим дополнительные моды…'),
    run: () => installDepItems(prof, kind, extras),
    onDone: (r) => {
      if (r.failed.length) showToast(t('Не встало: {list}', { list: r.failed.join('; ') }), 'error')
      else showToast(t('Дополнительно поставлено: {n}', { n: r.installed.length }), 'ok', 'install')
      if (after) after()
    },
    onError: (e) => showToast('' + e, 'error'),
  })
}

/// Same question for a hand-picked version: the file is fixed, but what it drags
/// in is not. Returns the optional extras to install alongside, or null when the
/// user backed out.
export async function askPlanForVersion(
  prof: string,
  kind: string,
  source: 'modrinth' | 'curseforge',
  project: string,
  versionId: string,
): Promise<PlanItem[] | null> {
  if (kind !== 'mod') return []
  const plan = await depPlan(prof, kind, source, project, versionId).catch(() => null)
  if (!depsNeedDecision(plan)) return []
  const decision = await askDepPlan(plan!)
  return decision.go ? decision.extras : null
}

/// Зависимости ставятся сами (владелец 15.12.2026): окно плана открывается, только когда есть что решать —
/// чего-то не нашлось или моды конфликтуют. Обязательные тянет ядро при установке, после неё — тост
/// «+N зависимости · Отменить»: отмена убирает именно то, что пришло вместе с модом.
export function depsNeedDecision(p: DepPlan | null): boolean {
  if (!p || p.mismatch) return false
  return !!(p.missing.length || p.conflicts.length)
}

export function depsToast(prof: string, kind: string, deps: DepNode[], main: string): void {
  if (!deps.length) {
    showToast(main, 'ok', 'install')
    return
  }
  const n = deps.length
  showToast(
    main + ' · +' + n + ' ' + plural(n, t('зависимость'), t('зависимости'), t('зависимостей')),
    'ok',
    'install',
    {
      label: t('Отменить'),
      run: () => {
        void Promise.allSettled(deps.filter((d) => d.file_name).map((d) => deleteContent(prof, kind, d.file_name))).then((rs) => {
          void useMods.getState().refreshInstalled()
          const failed = rs.filter((r) => r.status === 'rejected').length
          showToast(failed ? t('Не удалось убрать: {n}', { n: failed }) : t('Зависимости убраны'), failed ? 'error' : 'ok')
        })
      },
    },
    8000,
  )
}

export async function installContentFlow(src: Source, kind: string, title?: string, profile?: string): Promise<boolean> {
  const done = catalogInstallTracker(kind, src.source === 'curseforge' ? src.cfid : src.slug)
  if (!hasTauri()) {
    showToast(t('Установка доступна в приложении'))
    return false
  }
  // A website screen names the build in its own picker; it is used only while that build still exists.
  const prof = profile && buildOf(profile) ? profile : await resolveTargetBuild(kind)
  if (!prof) return false
  // A build that only needs the mod itself must stay one click, so the window
  // opens only when the plan actually has something to decide or to warn about.
  let extras: PlanItem[] = []
  let deps: DepNode[] = []
  if (kind === 'mod') {
    const plan = await depPlan(
      prof,
      kind,
      src.source,
      src.source === 'curseforge' ? String(src.cfid) : src.slug!,
    ).catch(() => null)
    if (depsNeedDecision(plan)) {
      const decision = await askDepPlan(plan!)
      if (!decision.go) return false
      extras = decision.extras
    }
    deps = plan ? plan.required : []
  }
  const pr = buildOf(prof)
  const gv = (pr && pr.version) || ''
  const loader = (pr && (pr.loader || (pr.fabric ? 'fabric' : 'vanilla'))) || 'vanilla'
  const label = title || src.slug || String(src.cfid)
  const key =
    src.source === 'curseforge'
      ? keyContent('cf', prof, kind, src.cfid!)
      : keyContent('mr', prof, kind, src.slug!)

  const start = (allowMismatch: boolean): boolean => {
    const startedAt = performance.now()
    return runInstall<ContentInstall>({
      key,
      title: label,
      running: allowMismatch ? t('Ставим всё равно…') : t('Скачивание…'),
      run: () =>
        src.source === 'curseforge'
          ? cfInstall(src.cfid!, gv, prof, kind, undefined, allowMismatch)
          : installContent(src.slug!, gv, prof, kind, allowMismatch),
      keepOpen: (r) => !r.file,
      onDone: (r) => {
        if (!r.file) {
          void confirmMismatch(label, prof, r.mismatch).then((ok) => {
            if (ok) start(true)
          })
          return
        }
        trackTimed('content_install', startedAt, { name: label, kind, mc: gv, loader, source: src.source })
        done()
        void useMods.getState().refreshInstalled()
        installExtras(prof, kind, extras)
        depsToast(prof, kind, deps, t('{kind} → «{pack}»: {file}', { kind: ruKind()[kind] || t('Контент'), pack: prof, file: r.file }) + (r.warning ? ' · ' + r.warning : ''))
      },
      onError: (err) => {
        trackTimed(
          'content_install',
          startedAt,
          { name: label, kind, mc: gv, loader, source: src.source, code: errorCode(err) },
          false,
        )
        // Событие error шлёт сам runInstall (trackFailure, where=content_install).
        if (!fileNotCame(err)) {
          showToast('' + err, 'error')
          return
        }
        void offerAfterFailedDownload(err, { kind, title: label, retry: () => start(allowMismatch), play: kind === 'world' ? null : prof })
      },
    })
  }

  return start(false)
}
