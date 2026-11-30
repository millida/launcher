import { useState } from 'react'
import { Icon } from './Icon'
import { BuildIcon } from './playhub/BuildIcon'
import { ContextMenu, type ContextItem } from './ContextMenu'
import { LOADER_NAME, fmtPlaytime, loaderId, whenText } from '../lib/format'
import { useGuarded, useProfiles } from '../state/profiles'
import { openBuildGraphics, openBuildSettings, openBuildShare, type InstanceTab } from '../state/instance'
import { realLaunch } from '../lib/launch'
import { GRAPHICS_PRESETS_PUBLIC } from '../lib/graphicsRelease'
import { useLobby } from '../state/lobbyMode'
import { useGame } from '../state/game'
import { uiConfirm } from '../state/confirm'
import { showToast } from '../state/ui'
import { hasTauri } from '../ipc/tauri'
import { deleteProfile, openProfileFolder, type PlayStats } from '../ipc/commands'
import { RustBadge } from './build/RustBadge'
import { useT } from '../i18n'

type Profile = ReturnType<typeof useProfiles.getState>['profiles'][number]

export function BuildCard({
  p,
  hours,
  withLast,
}: {
  p: Profile
  hours: PlayStats['builds'][number] | null
  withLast?: boolean
}) {
  const t = useT()
  const selected = useProfiles((s) => s.selected)
  const setSelected = useProfiles((s) => s.setSelected)
  const refresh = useProfiles((s) => s.refresh)
  const running = useGame((s) => s.list).includes(p.name)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  const go = (tab: InstanceTab, focusRename = false) => {
    setSelected(p.name)
    openBuildSettings(p.name, tab, focusRename)
  }

  const remove = () => {
    void uiConfirm(
      t('Сборка «{name}» удалится с модами, мирами и часами игры. Вернуть нельзя.', { name: p.name }),
      { title: t('Удаление сборки'), confirmLabel: t('Удалить') },
    ).then((ok) => {
      if (!ok) return
      if (!hasTauri()) {
        showToast(t('Доступно в приложении'), 'error')
        return
      }
      deleteProfile(p.name)
        .then(() => {
          if (useProfiles.getState().selected === p.name) setSelected(null)
          useLobby.getState().forgetBuild(p.name)
          void refresh()
          showToast(t('Сборка удалена'), 'ok', 'delete')
        })
        .catch((e) => {
          void refresh()
          console.error('[build-delete]', e)
          showToast(t('Не удалось удалить сборку'), 'error', false, { label: t('Повторить'), run: remove })
        })
    })
  }

  // Запуск сборки — тоже выбор режима: лобби вернёт в неё, как Fortnite
  // возвращает в последний режим.
  const play = () => {
    useLobby.getState().pick({ kind: 'build', name: p.name })
    realLaunch(p.name)
  }

  const guarded = useGuarded(p.name)
  const allItems: ContextItem[] = [
    { id: 'play', label: running ? t('Запустить ещё копию') : t('Играть'), icon: 'i-play', onPick: () => play() },
    ...(GRAPHICS_PRESETS_PUBLIC
      ? [
          {
            id: 'graphics',
            label: t('Графика'),
            icon: 'i-settings',
            onPick: () => {
              setSelected(p.name)
              openBuildGraphics(p.name)
            },
          },
        ]
      : []),
    { id: 'rename', label: t('Переименовать'), icon: 'i-edit', separated: true, onPick: () => go('opts', true) },
    {
      id: 'share',
      label: t('Поделиться'),
      icon: 'i-link',
      onPick: () => {
        setSelected(p.name)
        openBuildShare(p.name)
      },
    },
    { id: 'content', label: t('Контент'), icon: 'i-blocks', onPick: () => go('content') },
    { id: 'worlds', label: t('Миры и серверы'), icon: 'i-server', onPick: () => go('worlds') },
    { id: 'shots', label: t('Скриншоты'), icon: 'i-image', onPick: () => go('shots') },
    { id: 'logs', label: t('Логи'), icon: 'i-list', onPick: () => go('logs') },
    { id: 'opts', label: t('Параметры'), icon: 'i-settings', onPick: () => go('opts') },
    {
      id: 'folder',
      label: t('Папка сборки'),
      icon: 'i-folder',
      separated: true,
      onPick: () => {
        if (!hasTauri()) {
          showToast(t('Доступно в приложении'), 'error')
          return
        }
        openProfileFolder(p.name).catch((e) => {
          console.error('[build-folder]', e)
          showToast(t('Не удалось открыть папку'), 'error')
        })
      },
    },
    { id: 'delete', label: t('Удалить сборку'), icon: 'i-trash', danger: true, separated: true, onPick: remove },
  ]
  const items = guarded ? allItems.filter((i) => i.id !== 'folder') : allItems

  return (
    <>
      <button
        className={'card hoverable build-card' + (p.name === selected ? ' selected' : '') + (running ? ' running' : '')}
        data-prof={p.name}
        data-sound="open"
        data-track="build_card"
        data-kind="build"
        data-id={p.name}
        data-src="hub_card"
        data-private
        onClick={(e) => {
          setSelected(p.name)
          if ((e.target as HTMLElement).closest('.build-gfx')) {
            openBuildGraphics(p.name)
            return
          }
          if ((e.target as HTMLElement).closest('.build-cover')) {
            void refresh()
            play()
            return
          }
          openBuildSettings(p.name)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setSelected(p.name)
          setMenu({ x: e.clientX, y: e.clientY })
        }}
      >
        <span className="build-cover" data-nosound aria-label={running ? t('Запустить ещё одну копию') : t('Играть')}>
          <BuildIcon icon={p.icon} name={p.name} size={56} />
          {running ? (
            <span className="build-run">
              <span className="run-dot"></span>
              {t('Запущено')}
            </span>
          ) : null}
          <span className="mini-play" aria-hidden="true">
            <Icon id="i-play" />
          </span>
        </span>
        <span className="build-body">
          <b>{p.name}</b>
          <span className="meta">
            {LOADER_NAME(p) + ' · ' + p.version}
            <RustBadge profile={p.name} version={p.version} loader={loaderId(p)} />
          </span>
          {/* Рядом с «Играть» на обложке: сразу к пресетам графики сборки. */}
          {GRAPHICS_PRESETS_PUBLIC ? (
            <span className="build-gfx" data-nosound aria-label={t('Графика')}>
              <Icon id="i-settings" />
              {t('Графика')}
            </span>
          ) : null}
          {hours ? (
            <span className="meta build-hours">
              <Icon id="i-clock" />
              {fmtPlaytime(hours.seconds) + (withLast && hours.last ? ' · ' + whenText(hours.last) : '')}
            </span>
          ) : null}
        </span>
      </button>
      {menu ? <ContextMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} /> : null}
    </>
  )
}
