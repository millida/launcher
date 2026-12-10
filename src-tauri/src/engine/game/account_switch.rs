// Switching the account from inside the game: the build that runs is closed and the same build starts again
// under the other account, with the same version, loader, memory and the server or world it was opened into.
// The account list and the checks live in accounts/bridge.rs; this is only the game side of it.
use super::launch::{ask_game_to_close, install_and_launch_into, running_games, stop_game, QuickTarget};
use super::pipeline::AuthSource;
use crate::engine::AuthArgs;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::AppHandle;

/// What a launch of one build was asked for, enough to ask for it again.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LastLaunch {
    pub version_id: String,
    pub with_fabric: bool,
    pub ram_mb: u32,
    pub world: Option<String>,
    pub server: Option<String>,
}

static LAST: Mutex<Option<HashMap<String, LastLaunch>>> = Mutex::new(None);

pub(super) fn remember(profile: &str, version_id: &str, with_fabric: bool, ram_mb: u32, quick: &QuickTarget) {
    let mut guard = LAST.lock().unwrap_or_else(|e| e.into_inner());
    guard.get_or_insert_with(HashMap::new).insert(
        profile.to_string(),
        LastLaunch { version_id: version_id.to_string(), with_fabric, ram_mb, world: quick.world.clone(), server: quick.server.clone() },
    );
}

pub fn last_launch(profile: &str) -> Option<LastLaunch> {
    LAST.lock().unwrap_or_else(|e| e.into_inner()).as_ref().and_then(|m| m.get(profile).cloned())
}

/// Not a text for the player: the window words it (state/accountsBridge.ts).
pub const NOT_CLOSED: &str = "game-not-closed";

const CLOSE_WAIT: Duration = Duration::from_secs(25);
const KILL_WAIT: Duration = Duration::from_secs(8);

fn gone(profile: &str) -> bool {
    !running_games().iter().any(|p| p == profile)
}

async fn wait_gone(profile: &str, limit: Duration) -> bool {
    let until = Instant::now() + limit;
    while Instant::now() < until {
        if gone(profile) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    gone(profile)
}

/// Closes the running build (the way the player would, so the world is saved) and starts it again as `auth`.
pub async fn relaunch_as(app: AppHandle, profile: String, last: LastLaunch, nick: String, auth: AuthArgs) -> Result<String, String> {
    let _ = ask_game_to_close(&profile);
    if !wait_gone(&profile, CLOSE_WAIT).await {
        let _ = stop_game(Some(&profile));
        if !wait_gone(&profile, KILL_WAIT).await {
            return Err(NOT_CLOSED.into());
        }
    }
    let quick = QuickTarget { world: last.world, server: last.server };
    install_and_launch_into(app, last.version_id, nick, last.with_fabric, last.ram_mb, profile, AuthSource::Account(Some(auth)), quick).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_launch_of_a_build_is_remembered_and_replaced() {
        let quick = QuickTarget { world: None, server: Some("play.example.net".into()) };
        remember("switch-test", "1.20.1", true, 4096, &quick);
        let got = last_launch("switch-test").expect("remembered");
        assert_eq!(got.version_id, "1.20.1");
        assert_eq!(got.server.as_deref(), Some("play.example.net"));
        remember("switch-test", "1.21", false, 0, &QuickTarget::default());
        assert_eq!(last_launch("switch-test").unwrap().version_id, "1.21");
        assert!(last_launch("never-launched").is_none());
    }
}
