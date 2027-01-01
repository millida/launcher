import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import type { ModFile, Profile } from '../../ipc/commands'
import { deleteContent, installDepItems } from '../../ipc/commands'
import { hasTauri } from '../../ipc/tauri'
import { loaderId } from '../../lib/format'
import { missingOpt, optFps, optLoaders, type OptMod } from '../../lib/optimizeMods'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import '../../styles/20-optimize.css'

const MR = 'https://api.modrinth.com/v2'

interface Found {
  mod: OptMod
  project: string
  version: string
  file: string
}

/** Свежая версия мода под версию игры и загрузчик сборки — тем же Modrinth, что и «Скачать моды». */
async function findOne(mod: OptMod, version: string, loader: string): Promise<Found | null> {
  const q = '?game_versions=' + encodeURIComponent(JSON.stringify([version])) + '&loaders=' + encodeURIComponent(JSON.stringify(optLoaders(loader)))
  const r = await fetch(MR + '/project/' + mod.slug + '/version' + q).catch(() => null)
  if (!r || !r.ok) return null
  const list = (await r.json()) as { id: string; project_id: string; version_type: string; files: { filename: string; primary: boolean }[] }[]
  const v = list.find((x) => x.version_type === 'release') || list[0]
  if (!v) return null
  return { mod, project: v.project_id, version: v.id, file: (v.files.find((f) => f.primary) || v.files[0])?.filename || '' }
}

/** Блок «Оптимизировать сборку»: ставит недостающие моды оптимизации одним пакетом. */
export function OptimizeBuild({ build, installed, onChanged }: { build: Profile; installed: ModFile[]; onChanged: () => void }) {
  const t = useT()
  const loader = loaderId(build)
  const missing = missingOpt(loader, build.version, installed.map((m) => m.name))
  const key = missing.map((m) => m.id).join(',')
  const [found, setFound] = useState<Found[] | null>(null)
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    const my = ++seq.current
    if (!missing.length) {
      setFound([])
      return
    }
    setFound(null)
    void Promise.all(missing.map((m) => findOne(m, build.version, loader))).then((r) => {
      if (my === seq.current) setFound(r.filter((x): x is Found => !!x))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, build.version, loader])

  if (!optLoaders(loader).length || (loader !== 'fabric' && loader !== 'quilt' && loader !== 'forge' && loader !== 'neoforge')) return null
  if (!missing.length) {
    return (
      <section className="opt is-done" aria-label={t('Ускорение сборки')}>
        <span className="mk-px-ring" aria-hidden="true" />
        <Icon id="i-check" />
        <div className="opt-txt">
          <b>{t('Сборка уже ускорена')}</b>
        </div>
      </section>
    )
  }
  if (found && !found.length) return null

  const fps = found ? optFps(found.map((f) => f.mod)) : null
  const busy = !!prog

  const run = async () => {
    if (!found || busy) return
    if (!hasTauri()) {
      showToast(t('Ставится из приложения'), 'error')
      return
    }
    const placed: Found[] = []
    const failed: string[] = []
    setProg({ done: 0, total: found.length })
    for (const f of found) {
      const r = await installDepItems(build.name, 'mod', [{ source: 'modrinth', project_id: f.project, version_id: f.version }]).catch((e) => ({ installed: [] as string[], failed: ['' + e] }))
      if (r.failed.length) failed.push(f.mod.title)
      else placed.push(f)
      setProg((p) => (p ? { ...p, done: p.done + 1 } : p))
    }
    setProg(null)
    onChanged()
    if (failed.length) showToast(t('Не встало: {list}', { list: failed.join('; ') }), 'error')
    if (placed.length)
      showToast(t('Поставлено модов: {n}', { n: placed.length }), 'ok', 'install', {
        label: t('Вернуть'),
        run: () => {
          void Promise.all(placed.map((f) => (f.file ? deleteContent(build.name, 'mod', f.file).catch(() => null) : null))).then(() => {
            onChanged()
            showToast(t('Убрано модов: {n}', { n: placed.length }), 'ok')
          })
        },
      })
  }

  return (
    <section className="opt" aria-label={t('Ускорение сборки')} aria-busy={busy}>
      <span className="mk-px-ring" aria-hidden="true" />
      <Icon id="i-zap" />
      <div className="opt-txt">
        <b>{fps ? t('Ускорить на ~+{n} FPS', { n: fps }) : t('Ускорить')}</b>
        <span>{t('Не хватает: {list}', { list: (found ? found.map((f) => f.mod) : missing).map((m) => m.title).join(', ') })}</span>
      </div>
      <button type="button" className="btn md secondary" disabled={!found || busy} data-track="optimize_build" onClick={() => void run()}>
        {busy ? t('Ставим: {done} из {total}', { done: prog!.done, total: prog!.total }) : t('Оптимизировать сборку')}
      </button>
      {busy ? (
        <span className="opt-bar" role="progressbar" aria-valuemin={0} aria-valuemax={prog!.total} aria-valuenow={prog!.done}>
          <i style={{ width: (prog!.done / prog!.total) * 100 + '%' }} />
        </span>
      ) : null}
    </section>
  )
}
