import type { CrashAction } from '../ipc/events'

export const CORE_CRASH_FIXES: readonly string[] = [
  'fix-plan',
  'install-dep',
  'install-deps',
  'set-mod-version',
  'disable-mod',
  'disable-added',
  'restore-good',
  'undo-restore-good',
  'use-opengl',
  'page-file',
  'switch-gpu',
  'update-loader',
  'set-ram',
  'add-mod',
  'install-java',
]

export const coreCrashFixes = (actions: readonly CrashAction[] | null | undefined): CrashAction[] =>
  (actions ?? []).filter((a) => CORE_CRASH_FIXES.includes(a.kind))
