import { create } from 'zustand'
import { openModal } from './ui'

/// Tab of the build page. Matches the identifiers used in InstancePage.
export type InstanceTab = 'content' | 'worlds' | 'shots' | 'logs' | 'opts'

interface InstanceState {
  profile: string | null
  /// Which tab to open on: quick actions lead straight to the right section.
  tab: InstanceTab
  /// Put the caret into the rename field: the "Rename" action opens the same
  /// Settings tab, and without focus people have to hunt for the input.
  focusRename: boolean
  /// Open the share window immediately: the quick action leads to the code
  /// itself, not to "the tab that has the button".
  share: boolean
  /// Scroll the Parameters tab to the graphics presets: the "Graphics" button
  /// on the build card and the build page header lead straight there.
  focusGfx: boolean
  /// Open the game version and loader editor: the lobby's "Version" button.
  focusCore: boolean
  /// Open the mod browser at once: the lobby's "Mods" button.
  focusAdd: boolean
  setProfile: (p: string | null) => void
  set: (patch: Partial<InstanceState>) => void
}

export const useInstance = create<InstanceState>((set) => ({
  profile: null,
  tab: 'content',
  focusRename: false,
  share: false,
  focusGfx: false,
  focusCore: false,
  focusAdd: false,
  setProfile: (p) => set({ profile: p }),
  set: (patch) => set(patch),
}))

export function openBuildSettings(profile: string, tab: InstanceTab = 'content', focusRename = false) {
  useInstance.getState().set({ profile, tab, focusRename, share: false })
  openModal('bsModal')
}

/** Build page on the Parameters tab, scrolled to the graphics presets. */
export function openBuildGraphics(profile: string) {
  useInstance.getState().set({ profile, tab: 'opts', focusRename: false, share: false, focusGfx: true })
  openModal('bsModal')
}

export function openBuildShare(profile: string) {
  useInstance.getState().set({ profile, tab: 'content', focusRename: false, share: true })
  openModal('bsModal')
}

/** Build page with the version and loader editor already open. */
export function openBuildVersion(profile: string) {
  useInstance.getState().set({ profile, tab: 'opts', focusRename: false, share: false, focusCore: true })
  openModal('bsModal')
}

/** Build page with the mod browser already open. */
export function openBuildMods(profile: string) {
  useInstance.getState().set({ profile, tab: 'content', focusRename: false, share: false, focusAdd: true })
  openModal('bsModal')
}
