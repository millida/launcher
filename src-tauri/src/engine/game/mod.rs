// Everything about starting and maintaining the game: Java, install, launch, crashes, worlds, server ping. This file only wires up the modules.
mod mcmeta;
mod java;
mod mic_sign;
mod install;
mod loaders;
mod loader_sums;
mod launch;
mod account_switch;
mod mod_changes;
mod launch_guard;
mod launch_perf;
mod launch_pre;
mod pipeline;
#[cfg(test)]
mod launch_snap;
mod gamewin;
mod launch_hooks;
mod earlyexit;
mod winfault;
mod ansi_path;
mod openal;
mod short_line;
mod switches;

/// Two window profiles of one PC are left as they are (window_carry.rs).
#[cfg(target_os = "windows")]
pub(crate) async fn window_profile_off() -> bool {
    switches::off(switches::WINDOW_PROFILE).await
}

/// The launcher's own update without the installer: closed until the server opens it.
pub(crate) async fn fast_update_off() -> bool {
    switches::off(switches::FAST_UPDATE).await
}
mod pack_keep;
mod pack_launch;
mod native_launch;
mod horizon;
mod horizon_mods;
mod game_invite;
mod ping;
mod worlds;
mod visuals_preset;
mod worldmgr;
mod world_packs;
mod linux_tools;
mod crashfix;
mod driveradvice;
mod resourcepack_guard;
mod lost_packs;
mod crashcause;
mod goodrun;
mod own_mod_trial;
pub(crate) mod nbt;
mod serversdat;
mod playtime;
mod gameserver;
mod session_kick;
mod empty_configs;
mod fps_cap;
mod fpsboost;
mod shaders;
mod presets;
mod perfpins;
mod common_share;
mod options_fit;
mod keys_back;
mod look;
mod tuning;
mod sysmem;
mod pack_heap;
mod repair;
mod gpu;
mod display;
mod legacy_dups;
mod early_window;
mod cds;
#[cfg_attr(not(any(windows, target_os = "linux")), allow(dead_code))]
mod now_playing;
mod lagwatch;
mod livelog;

pub(crate) use mcmeta::*;
pub(crate) use pipeline::lane_emit;
pub use pipeline::warm::{warm_in_background, warm_launch, WarmOutcome};
pub(crate) use crashcause::maven_range;
pub use java::*;
pub(crate) use mic_sign::grant_java_microphone;
pub use install::*;
pub use loaders::*;
pub use launch_hooks::{launch_hooks, set_launch_hooks, LaunchHooks};
pub(crate) use loader_sums::*;
pub use launch::*;
pub use account_switch::{last_launch, relaunch_as, LastLaunch};
pub use launch_guard::*;
pub use launch_perf::note_launch_prep;
pub(crate) use own_mod_trial::{forget_own_mod_trial, own_mod_trial_begins, own_mod_trial_due};
pub(crate) use earlyexit::*;
pub(crate) use ansi_path::{
    ansi_readable_as_is, ansi_safe_args, ansi_safe_path, jvm_opens, jvm_reads_long_name, repoint_args, survives_jar_url, GAME_ROOT_UNREADABLE,
    GAME_ROOT_WITH_BANG,
};
pub use pack_keep::*;
pub use pack_launch::*;
pub(crate) use native_launch::*;
pub use horizon::{horizon_java_once, horizon_state, horizon_state_for, set_horizon, HorizonState};
pub use horizon_mods::{horizon_mod_install, horizon_mod_remove, horizon_mods_state};
pub(crate) use horizon::{horizon_fits_account, horizon_wanted, launch_horizon, HorizonAsk};
pub use game_invite::*;
pub use ping::*;
pub use worlds::*;
pub use visuals_preset::write_visuals_preset;
pub use worldmgr::*;
pub use world_packs::*;
pub use linux_tools::{linux_tools_state, set_linux_tools, LinuxTools};
pub use crashfix::*;
pub use serversdat::*;
pub use playtime::*;
pub(crate) use gameserver::*;
pub use fpsboost::*;
pub use shaders::*;
pub use perfpins::pins_exist;
pub use presets::{apply_gfx_preset, choose_gfx_preset, gfx_preset_state, gfx_unchosen_builds, revert_gfx_preset, FpsRecord, GfxPresetState};
pub use common_share::*;
pub use tuning::*;
pub use pack_heap::refresh_pack_heap;
pub use repair::*;
pub use gpu::*;
pub(crate) use display::apply_display_backend;
pub use legacy_dups::*;
pub(crate) use early_window::{settle_early_window, EarlyWindow, EarlyWindowNotice};
pub use now_playing::{MediaLink, Notices};
pub use lagwatch::{post_game_notice, LagWatch};
pub use livelog::{live_log_snapshot, LiveLogSnapshot};
