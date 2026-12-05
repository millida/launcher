// Windows: reads what the player app is playing through the system SMTC interface: title, artist, cover, position, the player's volume, the list of players, commands. Goes only to the local mod in the game, not to the internet.
use super::cover::{CoverCache, MAX_SOURCE_BYTES};
use super::mixer;
use super::protocol::{clip, source_ids, Command, Cover, NowPlaying, Source, MAX_SOURCES};
use super::{Control, Controller, Outlets, Reading};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

const TICKS_PER_MS: i64 = 10_000;
const UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000;
const RESCAN: Duration = Duration::from_secs(2);

enum Event {
    Control(Control),
    Session,
    Media,
    Playback,
}

pub(super) fn spawn(publish: Outlets) -> Option<Controller> {
    let (tx, rx) = channel();
    let events = tx.clone();
    std::thread::Builder::new()
        .name("millida-now-playing".into())
        .spawn(move || {
            // unsafe: COM init for the thread that polls Windows.
            let com = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            run(&events, rx, &publish);
            if com.is_ok() {
                unsafe { CoUninitialize() };
            }
        })
        .ok()?;
    Some(Box::new(move |control| {
        let _ = tx.send(Event::Control(control));
    }))
}

struct Media {
    title: String,
    artist: String,
    cover: Option<Arc<Cover>>,
}

struct Watched {
    session: Session,
    media: i64,
    playback: i64,
    timeline: i64,
}

impl Watched {
    fn attach(manager: &Manager, events: &Sender<Event>, pinned: Option<&str>, last: Option<&Session>) -> Option<Watched> {
        let session = preferred(manager, pinned, last)?;
        let media = session.MediaPropertiesChanged(&notify(events, || Event::Media)).ok()?;
        let playback = session.PlaybackInfoChanged(&notify(events, || Event::Playback)).unwrap_or_default();
        let timeline = session.TimelinePropertiesChanged(&notify(events, || Event::Playback)).unwrap_or_default();
        Some(Watched { session, media, playback, timeline })
    }

    fn detach(self) {
        let _ = self.session.RemoveMediaPropertiesChanged(self.media);
        let _ = self.session.RemovePlaybackInfoChanged(self.playback);
        let _ = self.session.RemoveTimelinePropertiesChanged(self.timeline);
    }
}

fn notify<S, A>(events: &Sender<Event>, event: fn() -> Event) -> TypedEventHandler<S, A>
where
    S: windows::core::RuntimeType + 'static,
    A: windows::core::RuntimeType + 'static,
{
    let events = events.clone();
    TypedEventHandler::new(move |_, _| {
        let _ = events.send(event());
        Ok(())
    })
}

fn is_playing(session: &Session) -> bool {
    session.GetPlaybackInfo().and_then(|p| p.PlaybackStatus()).is_ok_and(|s| s == Status::Playing)
}

const MESSENGERS: [&str; 6] = ["telegram", "discord", "whatsapp", "viber", "skype", "slack"];

fn is_messenger(id: &str) -> bool {
    let id = id.to_lowercase();
    MESSENGERS.iter().any(|name| id.contains(name))
}

fn is_media(session: &Session) -> bool {
    session.SourceAppUserModelId().map(|id| !is_messenger(&id.to_string())).unwrap_or(true)
}

fn media_sessions(manager: &Manager) -> Vec<Session> {
    let Ok(sessions) = manager.GetSessions() else { return Vec::new() };
    let count = sessions.Size().unwrap_or(0);
    (0..count).filter_map(|i| sessions.GetAt(i).ok()).filter(is_media).collect()
}

fn app_id(session: &Session) -> String {
    session.SourceAppUserModelId().map(|id| id.to_string()).unwrap_or_default()
}

/// Media sessions with the ids the `sources` line hands out; a `source` command is honoured only for these.
fn listed(manager: &Manager) -> Vec<(String, Session)> {
    let sessions = media_sessions(manager);
    let raw: Vec<String> = sessions.iter().map(app_id).collect();
    source_ids(raw.iter().map(String::as_str)).into_iter().zip(sessions).collect()
}

fn pinned_session(manager: &Manager, pinned: Option<&str>) -> Option<Session> {
    let pinned = pinned?;
    listed(manager).into_iter().find(|(id, _)| id == pinned).map(|(_, session)| session)
}

fn sources(known: &[(String, Session)], watched: Option<&Watched>) -> Vec<Source> {
    known
        .iter()
        .take(MAX_SOURCES)
        .map(|(id, session)| Source {
            id: id.clone(),
            app: app_name(&app_id(session)),
            playing: is_playing(session),
            current: watched.is_some_and(|w| w.session == *session),
        })
        .collect()
}

fn current_media(manager: &Manager) -> Option<Session> {
    manager.GetCurrentSession().ok().filter(is_media)
}

fn playing_elsewhere(manager: &Manager) -> Option<Session> {
    media_sessions(manager).into_iter().find(is_playing)
}

fn preferred(manager: &Manager, pinned: Option<&str>, last: Option<&Session>) -> Option<Session> {
    if let Some(chosen) = pinned_session(manager, pinned) {
        return Some(chosen);
    }
    let current = current_media(manager);
    if current.as_ref().is_some_and(is_playing) {
        return current;
    }
    playing_elsewhere(manager).or_else(|| still_open(manager, last)).or(current)
}

fn still_open(manager: &Manager, last: Option<&Session>) -> Option<Session> {
    let last = last?;
    media_sessions(manager).into_iter().find(|s| s == last)
}

fn should_switch(manager: &Manager, watched: Option<&Watched>, pinned: Option<&str>) -> bool {
    if let Some(chosen) = pinned_session(manager, pinned) {
        return watched.is_none_or(|w| w.session != chosen);
    }
    if watched.is_some_and(|w| is_playing(&w.session)) {
        return false;
    }
    match playing_elsewhere(manager) {
        Some(candidate) => watched.is_none_or(|w| w.session != candidate),
        None => watched.is_none() && current_media(manager).is_some(),
    }
}

fn run(events: &Sender<Event>, rx: Receiver<Event>, publish: &Outlets) {
    let Ok(manager) = Manager::RequestAsync().and_then(|op| op.get()) else { return };
    let session_token = manager.CurrentSessionChanged(&notify(events, || Event::Session)).ok();
    let sessions_token = manager.SessionsChanged(&notify(events, || Event::Session)).ok();
    let mut covers = CoverCache::default();
    let mut pinned: Option<String> = None;
    let mut watched = Watched::attach(&manager, events, None, None);
    let mut media = watched.as_ref().and_then(|w| read_media(&w.session, &mut covers));
    publish.reading(read(watched.as_ref(), media.as_ref()));
    publish.sources(sources(&listed(&manager), watched.as_ref()));
    loop {
        let first = match rx.recv_timeout(RESCAN) {
            Ok(event) => Some(event),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => break,
        };
        let (mut session_changed, mut media_changed) = (false, false);
        // The rescan also catches what no event reports: a volume moved in the mixer, another player starting.
        if first.is_none() && should_switch(&manager, watched.as_ref(), pinned.as_deref()) {
            session_changed = true;
        }
        let mut next = first;
        while let Some(event) = next {
            match event {
                Event::Control(Control::Stop) => {
                    if let Some(w) = watched.take() {
                        w.detach();
                    }
                    if let Some(token) = session_token {
                        let _ = manager.RemoveCurrentSessionChanged(token);
                    }
                    if let Some(token) = sessions_token {
                        let _ = manager.RemoveSessionsChanged(token);
                    }
                    return;
                }
                Event::Control(Control::Command(Command::Source(id))) => {
                    if listed(&manager).iter().any(|(known, _)| *known == id) {
                        pinned = Some(id);
                        session_changed = true;
                    }
                }
                Event::Control(Control::Command(command)) => {
                    if let Some(w) = &watched {
                        send_command(&w.session, command);
                    }
                }
                Event::Session => session_changed = true,
                Event::Media => media_changed = true,
                Event::Playback => {}
            }
            next = rx.try_recv().ok();
        }
        let known = listed(&manager);
        if pinned.as_ref().is_some_and(|p| !known.iter().any(|(id, _)| id == p)) {
            pinned = None;
            session_changed = true;
        }
        if session_changed {
            let last = watched.take().map(|w| {
                let session = w.session.clone();
                w.detach();
                session
            });
            watched = Watched::attach(&manager, events, pinned.as_deref(), last.as_ref());
            media_changed = true;
        }
        if media_changed {
            media = watched.as_ref().and_then(|w| read_media(&w.session, &mut covers));
        }
        publish.reading(read(watched.as_ref(), media.as_ref()));
        publish.sources(sources(&known, watched.as_ref()));
    }
}

fn send_command(session: &Session, command: Command) {
    let _ = match command {
        Command::Play => session.TryPlayAsync(),
        Command::Pause => session.TryPauseAsync(),
        Command::Next => session.TrySkipNextAsync(),
        Command::Previous => session.TrySkipPreviousAsync(),
        Command::Seek(ms) => {
            let start = session.GetTimelineProperties().and_then(|t| t.StartTime()).map(|s| s.Duration).unwrap_or(0);
            session.TryChangePlaybackPositionAsync(seek_ticks(start, ms))
        }
        Command::Volume(level) => {
            mixer::set_level(&app_id(session), level);
            return;
        }
        Command::Source(_) => return,
    };
}

fn seek_ticks(start: i64, ms: u64) -> i64 {
    let offset = i64::try_from(ms).unwrap_or(i64::MAX).saturating_mul(TICKS_PER_MS);
    start.max(0).saturating_add(offset)
}

fn can_seek(session: &Session) -> bool {
    session
        .GetPlaybackInfo()
        .and_then(|p| p.Controls())
        .and_then(|c| c.IsPlaybackPositionEnabled())
        .unwrap_or(false)
}

fn read_media(session: &Session, covers: &mut CoverCache) -> Option<Media> {
    let properties = session.TryGetMediaPropertiesAsync().ok()?.get().ok()?;
    let title = properties.Title().map(|t| t.to_string()).unwrap_or_default();
    let artist = properties.Artist().map(|a| a.to_string()).unwrap_or_default();
    let cover = covers.get(thumbnail(&properties).as_deref());
    Some(Media { title, artist, cover })
}

fn thumbnail(
    properties: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties,
) -> Option<Vec<u8>> {
    let stream = properties.Thumbnail().ok()?.OpenReadAsync().ok()?.get().ok()?;
    let size = stream.Size().ok()?;
    if size == 0 || size > MAX_SOURCE_BYTES as u64 {
        return None;
    }
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    let loaded = reader.LoadAsync(size as u32).ok()?.get().ok()?;
    let mut bytes = vec![0u8; loaded as usize];
    reader.ReadBytes(&mut bytes).ok()?;
    Some(bytes)
}

fn read(watched: Option<&Watched>, media: Option<&Media>) -> Reading {
    let (watched, media) = (watched?, media?);
    if media.title.trim().is_empty() {
        return None;
    }
    let session = &watched.session;
    let playing = session
        .GetPlaybackInfo()
        .and_then(|p| p.PlaybackStatus())
        .is_ok_and(|s| s == Status::Playing);
    let (position_ms, duration_ms) = session
        .GetTimelineProperties()
        .ok()
        .and_then(|t| {
            Some(timeline(
                t.StartTime().ok()?.Duration,
                t.EndTime().ok()?.Duration,
                t.Position().ok()?.Duration,
                t.LastUpdatedTime().ok()?.UniversalTime,
                playing,
                now_ticks(),
            ))
        })
        .unwrap_or((0, 0));
    let id = app_id(session);
    Some(Arc::new(NowPlaying {
        title: clip(&media.title),
        artist: clip(&media.artist),
        app: app_name(&id),
        position_ms,
        duration_ms,
        playing,
        can_seek: duration_ms > 0 && can_seek(session),
        sampled: Instant::now(),
        cover: media.cover.clone(),
        volume: mixer::level(&id),
    }))
}

fn now_ticks() -> i64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    UNIX_EPOCH_TICKS + (since.as_nanos() / 100) as i64
}

/// SMTC reports the position as of its last update, so a playing track has moved on since.
fn timeline(start: i64, end: i64, position: i64, updated: i64, playing: bool, now: i64) -> (u64, u64) {
    let duration = (end - start).max(0) / TICKS_PER_MS;
    let mut at = (position - start).max(0) / TICKS_PER_MS;
    if playing && updated > 0 {
        at += (now - updated).max(0) / TICKS_PER_MS;
    }
    if duration > 0 {
        at = at.min(duration);
    }
    (at as u64, duration as u64)
}

fn app_name(id: &str) -> String {
    let tail = id.rsplit(['\\', '/', '!']).next().unwrap_or(id);
    let name = tail.strip_suffix(".exe").or_else(|| tail.strip_suffix(".EXE")).unwrap_or(tail);
    clip(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timeline_verdicts() {
        let s = 10_000_000;
        let cases = [
            ((0, 200 * s, 72 * s, 1000, true, 1000 + 3 * s), (75_000, 200_000), "playing runs on from the last update"),
            ((0, 200 * s, 72 * s, 1000, false, 1000 + 3 * s), (72_000, 200_000), "paused stays put"),
            ((0, 200 * s, 199 * s, 1000, true, 1000 + 30 * s), (200_000, 200_000), "never past the end"),
            ((0, 200 * s, 72 * s, 1000, true, 0), (72_000, 200_000), "a clock behind the update adds nothing"),
            ((0, 0, 5 * s, 0, true, 50 * s), (5_000, 0), "a live stream without length keeps its position"),
        ];
        for ((start, end, position, updated, playing, now), expected, why) in cases {
            assert_eq!(timeline(start, end, position, updated, playing, now), expected, "{}", why);
        }
    }

    #[test]
    fn seek_ticks_verdicts() {
        let cases = [
            ((0, 72_000), 720_000_000, "a timeline from zero seeks to the target in 100 ns ticks"),
            ((5_000_000, 1_000), 15_000_000, "SMTC positions are on the session timeline, so its start is added"),
            ((-10, 1), 10_000, "a broken negative start is not trusted"),
            ((0, u64::MAX), i64::MAX, "an absurd target saturates instead of wrapping to a negative position"),
        ];
        for ((start, ms), expected, why) in cases {
            assert_eq!(seek_ticks(start, ms), expected, "{}", why);
        }
    }

    #[test]
    fn messengers_never_reach_the_island() {
        let cases = [
            ("TelegramDesktop.TelegramDesktop_t4vj0pshhgkwm!Telegram.TelegramDesktop.Store", true, "a paused voice message is not music"),
            ("C:\\Users\\me\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe", true, "the plain Telegram build too"),
            ("com.squirrel.Discord.Discord", true, "a call or a clip in Discord is not music"),
            ("Spotify.exe", false, "Spotify stays"),
            ("Chrome", false, "a browser can play YouTube Music"),
        ];
        for (id, expected, why) in cases {
            assert_eq!(is_messenger(id), expected, "{}: {}", why, id);
        }
    }

    #[test]
    fn app_names() {
        let cases = [
            ("Spotify.exe", "Spotify"),
            ("C:\\Program Files\\Yandex\\browser.exe", "browser"),
            ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Spotify"),
            ("Chrome", "Chrome"),
        ];
        for (id, expected) in cases {
            assert_eq!(app_name(id), expected, "the island shows the player's name, not its path: {}", id);
        }
    }
}
