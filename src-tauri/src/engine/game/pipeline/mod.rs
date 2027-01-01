// The Play button as a pipeline: Plan → Prepare → Start → Watch.
//
// Plan reads the build, its settings and the version descriptions and decides what the launch
// needs (plan.rs, no disk writes, no network). Prepare is a graph of tasks (graph.rs): the
// account's session, Java, the client, the libraries, the natives, the assets, the loader and the
// network checks of the launch run side by side, a Forge/NeoForge installer waits for Java, the
// client and the libraries, and the mods of the build (our mod, the skin mod, missing
// dependencies) are put in place next to all that. Start builds the command line from the plan
// and starts Java (launch.rs, `start_game`); Watch follows the game until it exits (`watch_game`).
// Before, all of it was one function and every step waited for the one before it.
pub(crate) mod graph;
pub(crate) mod plan;
pub(crate) mod progress;
pub(crate) mod warm;

use self::graph::{work_begins, Graph, Node, Standstill};
use self::plan::*;
use super::launch::{offline_keeping_uuid, server_join_target, start_game, QuickTarget, StartSpec};
use super::launch_perf::{GraphFacts, LaunchPerf};
use super::look::First;
use super::launch_pre::{gate_verdict, pack_mod_answer, prepare_skin_server, Preflight, SkinJob, Ygg};
use crate::engine::*;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use tauri::AppHandle;

pub(crate) use self::progress::lane_emit;

/// Where the account of a launch comes from.
pub(crate) enum AuthSource {
    /// Credentials already made (the autotest, a caller inside the core).
    Ready(Auth),
    /// The account the window named. Its session is issued next to the install, not before it.
    Account(Option<AuthArgs>),
}

impl AuthSource {
    /// The skin server this account will have if its session comes: the description is asked for
    /// at once and thrown away if it does not.
    fn expected_yggdrasil(&self) -> String {
        match self {
            AuthSource::Ready(a) => a.yggdrasil.clone(),
            AuthSource::Account(Some(args)) if args.kind.as_deref() == Some("millida") => millida_yggdrasil(),
            AuthSource::Account(_) => String::new(),
        }
    }

    fn pending(&self) -> bool {
        matches!(self, AuthSource::Account(Some(args)) if args.kind.as_deref() == Some("millida"))
    }

    /// Kind and id of the account the game will run as (what the game's account list marks as current).
    fn who_is(&self) -> (String, String) {
        match self {
            AuthSource::Account(Some(args)) => (
                args.kind.clone().filter(|k| !k.is_empty()).unwrap_or_else(|| "offline".into()),
                args.account_id.clone().unwrap_or_default(),
            ),
            _ => ("offline".into(), String::new()),
        }
    }
}

/// Who plays: the session and the nick the game starts with.
struct Who {
    auth: Auth,
    nick: String,
}

async fn sign_in(app: AppHandle, source: AuthSource, nick: String) -> Result<Arc<Who>, String> {
    let (auth, nick) = match source {
        AuthSource::Ready(auth) => (auth, nick),
        AuthSource::Account(args) => {
            let r = resolve_launch_auth(&app, args).await;
            (r.auth, r.nick.unwrap_or(nick))
        }
    };
    // the nick lands on the command line and in an argfile
    Ok(Arc::new(Who { auth, nick: launch_nick(&nick) }))
}

/// What the skin server came to: the session the game starts with (offline if the server did not
/// answer) and the authlib-injector agent with the description handed to it.
struct Skin {
    auth: Auth,
    agent: Option<String>,
    prefetched: Option<String>,
    held: Option<Arc<GameAgent>>,
}

// authlib-injector redirects Yggdrasil to a custom auth server. Without the
// agent the game would authenticate against Mojang with a non-Mojang token
// and fail session checks, so a failure here falls back to offline mode.
// Метаданные сервера входа лаунчер берёт сам и отдаёт агенту готовыми:
// иначе authlib-injector качает их из игры при старте, и сбой DNS у игрока
// или 502 на выкатке роняет игру до окна (2.0.122, 25.09.2026: 13 игроков
// за 6 часов). Сети нет даже у лаунчера — игра идёт офлайн, а не падает.
async fn skin_server(app: AppHandle, who: Node<Arc<Who>>, started: Option<SkinJob>) -> Result<Arc<Skin>, String> {
    let w = who.get().await?;
    work_begins();
    let mut auth = w.auth.clone();
    let none = |auth: Auth| Arc::new(Skin { auth, agent: None, prefetched: None, held: None });
    if auth.yggdrasil.is_empty() {
        return Ok(none(auth));
    }
    let ygg = match started {
        Some((url, job)) if url == auth.yggdrasil => match job.answer().await {
            Some(done) => done,
            None => prepare_skin_server(url).await,
        },
        _ => prepare_skin_server(auth.yggdrasil.clone()).await,
    };
    match ygg {
        Ygg::Ready(jar, meta) => {
            use base64::Engine as _;
            let prefetched = format!(
                "-Dauthlibinjector.yggdrasil.prefetched={}",
                base64::engine::general_purpose::STANDARD.encode(meta.to_string())
            );
            let agent = format!("-javaagent:{}={}", jar.path.to_string_lossy(), auth.yggdrasil);
            Ok(Arc::new(Skin { auth, agent: Some(agent), prefetched: Some(prefetched), held: Some(Arc::new(jar)) }))
        }
        Ygg::NoReply(e) => {
            warn(&app, &format!("Сервер скинов Millida не ответил ({}) — запускаем в офлайн-режиме", e));
            auth = offline_keeping_uuid(&auth);
            Ok(none(auth))
        }
        Ygg::NoAgent(e) => {
            warn(&app, &format!("Скины Millida недоступны ({}) — запускаем в офлайн-режиме", e));
            auth = offline_keeping_uuid(&auth);
            Ok(none(auth))
        }
    }
}

/// Our mod and what goes with it, as the mods step left the build.
#[derive(Default)]
struct ModsOut {
    own_mod: bool,
    /// Which file of our mod went in: if it brings the build down, that file is quarantined.
    own_mod_jar: String,
    /// Why our mod is not in the build, for the launch's statistics.
    no_mod: &'static str,
    /// The jar is still coming down: said only if it is not there by the start either.
    fetch_later: bool,
    /// What each step of this node took, for the launch's statistics.
    laps: Vec<(&'static str, u64)>,
}

struct ModsAsk {
    profile: String,
    loader: String,
    game_version: String,
    game_dir: PathBuf,
    pack_slug: Option<String>,
}

/// The mod did not come in time, but may have since. One that is switched off, quarantined or not made for this game
/// will not appear while the files come down.
fn worth_second_look(mods: &ModsOut) -> bool {
    !mods.own_mod && matches!(mods.no_mod, "error" | "fabric_api")
}

/// The first launch of a new build takes minutes to download, and our jar gave up after twenty silent seconds of it:
/// 676 of 944 computers that played without the mod had made the build less than ten minutes before (23.12.2026). The
/// download goes on in the background, so by the start the jar is often there.
async fn second_look(app: &AppHandle, profile: &str, who: &Who, skin: &Skin, mods: Arc<ModsOut>) -> Arc<ModsOut> {
    if !worth_second_look(&mods) {
        return mods;
    }
    if mods.fetch_later {
        last_call_for_first_jar(app, profile).await;
    }
    if millida_mod_landed(profile).await {
        let licensed = !skin.auth.token.is_empty() && skin.auth.yggdrasil.is_empty();
        let mut laps = ModLaps::start();
        if let Ok(ModPlaced::Jar(jar)) = ensure_millida_mod_with(app, profile, &who.nick, licensed, KillPrefetch::none(), &mut laps).await {
            forget_no_mod_notice(profile);
            return Arc::new(ModsOut { own_mod: true, own_mod_jar: jar, laps: mods.laps.clone(), ..Default::default() });
        }
    }
    if mods.fetch_later {
        warn(app, FETCH_LATER);
    }
    mods
}

/// The mods of the build before the game reads them: our cosmetics mod (or the skin mod where ours
/// has no build), a Forge mod that is in the build twice. Needs the account: our mod is signed in
/// with it and the skin mod follows the skin server.
#[allow(clippy::too_many_arguments)]
async fn mods_step(
    app: AppHandle,
    ask: ModsAsk,
    who: Node<Arc<Who>>,
    skin: Node<Arc<Skin>>,
    access: Node<()>,
    pack_mod: Option<super::launch_pre::Job<(bool, bool)>>,
    kill: KillPrefetch,
) -> Result<Arc<ModsOut>, String> {
    let ModsAsk { profile, loader, game_version, game_dir, pack_slug } = ask;
    // Nothing in the build changes before the build may be played: the access check and a paid
    // pack's key come first, as they always did.
    access.get().await?;
    std::fs::create_dir_all(game_dir.join("mods")).ok();
    if loader == "fabric" && !running_games().iter().any(|p| p == &profile) {
        let dir = game_dir.clone();
        let _ = spawn_blocking_held(move |_| drop_broken_remap_cache(&dir)).await;
    }
    let w = who.get().await?;
    let s = skin.get().await?;
    work_begins();
    let mut laps = ModLaps::start();
    let auth = &s.auth;
    // CustomSkinLoader is a client mod, so it can only be installed on modded
    // profiles; vanilla has no way to load custom skins without Yggdrasil.
    // Only our server has the CustomSkinAPI next to Yggdrasil.
    let root = if s.agent.is_some() && auth.yggdrasil == millida_yggdrasil() {
        Some(format!("{}/csl/", auth.yggdrasil.trim_end_matches('/')))
    } else {
        None
    };
    let want_skin = want_in_game_skins(root.as_deref());
    /*
     * A protected pack checks its own files, and its content lives in signed
     * libraries rather than in `mods/`. Dropping our skin mod into that folder
     * either changes what the pack verifies or simply never loads — either way
     * it is a change to someone else's build made behind their back.
     */
    // Our own cosmetics mod is the one exception, and only for a pack our card
    // opted in: the archive cannot ask for it itself.
    let touch_mods = pack_slug.is_none();
    let (pack_mod, pack_mod_before) = match &pack_slug {
        Some(slug) => pack_mod_answer(pack_mod, &profile, slug).await,
        None => (false, false),
    };
    let modded = matches!(loader.as_str(), "fabric" | "quilt" | "forge" | "neoforge");
    let mut out = ModsOut::default();
    // Наш мод умеет всё, что умел CustomSkinLoader, и сверх того косметику,
    // поэтому сначала пробуем его. Под связку, которой у мода ещё нет варианта,
    // остаётся прежний путь: игроку нужен скин и на такой сборке.
    match own_mod_action(pack_slug.is_some(), pack_mod, pack_mod_before, millida_mod_wanted(&profile)) {
        OwnMod::Place if modded => {
            let licensed = !auth.token.is_empty() && auth.yggdrasil.is_empty();
            match ensure_millida_mod_with(&app, &profile, &w.nick, licensed, kill, &mut laps).await {
                Ok(ModPlaced::Jar(jar)) => {
                    if take_quarantine_returning(&profile) {
                        // Without a Millida login nothing was missing without the mod.
                        let told = serde_json::json!({ "profile": profile, "version": own_mod_version(&jar), "tell": millida_token().is_some() });
                        crate::background::emit_main(&app, "own-mod-returned", told);
                    }
                    out.own_mod = true;
                    // Какой именно файл поехал в сборку: если он её и уронит, под
                    // карантин пойдёт он, а не «мод вообще».
                    out.own_mod_jar = jar;
                    forget_no_mod_notice(&profile);
                }
                Ok(ModPlaced::Absent(why)) => {
                    out.no_mod = why.telemetry_code();
                    // Without a Millida login there are no purchases to miss, but a trial changes
                    // the menu of the game for everyone.
                    if millida_token().is_some() || why == NoMod::Trial {
                        if let Some(text) = take_no_mod_notice(&profile, why) {
                            if why == NoMod::Quarantine {
                                warn_own_mod_off(&app, &profile, text);
                            } else {
                                warn(&app, text);
                            }
                        }
                    }
                }
                Err(e) => {
                    out.no_mod = "error";
                    if e == FETCH_LATER {
                        out.fetch_later = true;
                    } else {
                        warn(&app, &format!("Мод Millida не поставлен: {}", e));
                    }
                }
            }
        }
        OwnMod::Remove => {
            remove_millida_mod(&profile);
            out.no_mod = NoMod::Off.code();
        }
        OwnMod::Place => out.no_mod = "vanilla",
        OwnMod::Leave => out.no_mod = "pack",
    }
    // The trial launch differs from the crashed one by our mod alone, so no skin mod takes its place.
    let trial = out.no_mod == NoMod::Trial.code();
    if touch_mods && modded && !out.own_mod && !trial {
        let licensed = !auth.token.is_empty() && auth.yggdrasil.is_empty();
        if want_skin && !csl_fits_game(&game_version) {
            drop_unfit_csl(&profile);
        } else if want_skin {
            match ensure_custom_skin_loader(&profile, &loader, root.as_deref(), &w.nick, licensed).await {
                Err(e) => warn(&app, &format!("Мод скинов не поставлен: {}", e)),
                Ok(off) if !off.is_empty() => warn(
                    &app,
                    &format!(
                        "Выключили мод скинов другого лаунчера ({}) — он показывал скин с его сервера. Теперь скин берётся из Millida",
                        off.join(", ")
                    ),
                ),
                Ok(_) => {}
            }
        }
    } else if touch_mods && !out.own_mod && !trial {
        if let Some(why) = in_game_skin_blocker(&loader, !auth.token.is_empty(), want_skin) {
            warn(&app, why);
        }
    }
    laps.lap("skinMod");
    if touch_mods && modded {
        let gone = take_back_broken_boost_mods(&profile);
        if !gone.is_empty() {
            warn(&app, &format!("Буст FPS убрал из сборки мод, с которым игра не запускается: {}", gone.join("; ")));
        }
    }
    // A mod with its own loading screen asks, in a window macOS never shows, to be named in
    // fml.toml and exits the game when told yes: the build hangs before its window. One such mod
    // is named here; with several only the player knows which to keep.
    if touch_mods && matches!(loader.as_str(), "forge" | "neoforge") {
        let dir = game_dir.clone();
        if let Ok(EarlyWindow::Manual { jars }) = spawn_blocking_held(move |_| settle_early_window(&dir)).await {
            warn_early_window(&app, &EarlyWindowNotice { profile: profile.clone(), mods: jars });
        }
    }
    if loader == "forge" {
        let off = resolve_legacy_duplicates(&profile, &game_version).await;
        if !off.is_empty() {
            warn(
                &app,
                &format!(
                    "Выключили лишнюю копию мода: {}. Этот мод уже есть в сборке внутри другого файла, а с двумя копиями Forge не запускается",
                    off.join(", ")
                ),
            );
        }
    }
    // A resource pack made for newer versions stops this game while it loads (FreshLX in Avaloria,
    // 20.12.2026): switched off in options.txt once, and the player is told which one.
    if !running_games().iter().any(|p| p == &profile) {
        let (who_plays, dir, version) = (profile.clone(), game_dir.clone(), game_version.clone());
        if let Ok(off) = spawn_blocking_held(move |_| super::resourcepack_guard::switch_off_unreadable(&who_plays, &dir, &version)).await {
            if !off.is_empty() {
                warn(&app, &super::resourcepack_guard::switched_off_notice(&off));
            }
        }
    }
    laps.lap("rest");
    out.laps = laps.list;
    Ok(Arc::new(out))
}

/// Longest the launch looks for the mods the build is missing before it starts without them.
const DEPS_BUDGET: std::time::Duration = std::time::Duration::from_secs(30);

/// Missing dependencies of the build's mods, put in before the game: a mod that requires another
/// one the build does not have stops the loader before the window (17.5 % of all crashes).
async fn deps_step(app: AppHandle, profile: String, mods: Node<Arc<ModsOut>>) -> Result<u32, String> {
    mods.get().await?;
    work_begins();
    undo_asked(&profile);
    begin_swaps(&profile);
    match tokio::time::timeout(DEPS_BUDGET, settle_launch_deps(&app, &profile, true)).await {
        Ok(found) if !found.removed_required.is_empty() => {
            end_swaps(&profile);
            let details = found.removed_required.iter()
                .map(|(id, by)| format!("«{}» нужен моду «{}»", id, by))
                .collect::<Vec<_>>().join("; ");
            Err(format!("Нельзя запустить сборку после удаления мода: {}. Отключи зависящий мод или установи удалённый снова.", details))
        }
        Ok(mut found) => {
            // A mod built for another game is moved to its version for this one before the start, and
            // what was put right goes to the player in one notice. What is left the loader will refuse:
            // the window offers to find the mod or switch it off. Asked once; Play again starts it as it is.
            let mut refits = refit_wrong_game(&profile, found.problems()).await;
            settle_after_refit(&app, &profile, true, &mut found, &mut refits).await;
            report_dep_steps(&app, &found.steps);
            let healed = BuildHealed::of(&profile, &found, refits, end_swaps(&profile));
            if healed.changed() || healed.problems.iter().any(|p| p.guess) {
                tell_build_healed(&app, &healed);
            }
            // Only what the loader itself will refuse stops the start: our own knowledge of a mod may be wrong.
            let problems: Vec<_> = healed.problems.into_iter().filter(|p| !p.guess).collect();
            if !problems.is_empty() && problems_first_time(&profile, &problems) {
                let game_version = load_profiles().into_iter().find(|p| p.name == profile).map(|p| p.version).unwrap_or_default();
                // The window asks, the launch card closes without a word: in a log this stop looked like a
                // launch that never ended.
                eprintln!(
                    "[launch] {} stopped before the start, the window asks about: {}",
                    profile,
                    problems.iter().map(|p| format!("{} {} ({})", p.kind, p.file, p.need)).collect::<Vec<_>>().join("; ")
                );
                warn_mod_problems(&app, &ModProblemsNotice { profile: profile.clone(), game_version, problems });
                return Err("Запуск отменён: в сборке есть моды, с которыми игра не запустится".into());
            }
            Ok(found.installed.len() as u32)
        }
        Err(_) => {
            // A mod may have been moved before the time ran out: that is told and can be undone as well.
            let swaps = end_swaps(&profile);
            if !swaps.is_empty() {
                tell_build_healed(&app, &BuildHealed { profile: profile.clone(), moved: swaps.iter().map(|s| s.title.clone()).collect(), swaps, ..Default::default() });
            }
            // Out of time: what was written ahead of the network is good for two minutes, so the next
            // Play looks again instead of waiting a day.
            retry_soon(&profile);
            report_dep_steps(&app, &[DepStep { id: String::new(), result: "timeout", source: "none", ms: DEPS_BUDGET.as_millis() as u64 }]);
            Ok(0)
        }
    }
}


/// What Start needs from Prepare.
struct Ready {
    v: Value,
    main_class: String,
    classpath: Vec<PathBuf>,
    java: PathBuf,
    assets_root: PathBuf,
    natives_dir: PathBuf,
    libraries_dir: PathBuf,
}

impl Ready {
    fn of_version(i: &InstalledVersion) -> Ready {
        Ready {
            v: i.merged.v.clone(),
            main_class: i.merged.main_class.clone(),
            classpath: i.merged.classpath.clone(),
            java: i.java.clone(),
            assets_root: game_root().join("assets"),
            natives_dir: i.natives_dir.clone(),
            libraries_dir: i.root.join("libraries"),
        }
    }
}

/// The files of a catalogue pack that brings its own game, read from its folder.
#[derive(Clone)]
struct PackFiles {
    classpath: Vec<PathBuf>,
    module_args: Vec<String>,
    lwjgl: Option<String>,
}

/*
 * A catalogue pack that brought its own game is launched by its own
 * description: it ships libraries, minecraft.jar, assets and natives, and
 * its content is loaded out of those libraries rather than out of `mods/`.
 * Assembling such a build from parts gives a folder that starts without
 * most of what the player paid for.
 */
/// Returns the pack in place and the verdict of its launch key: nothing else of the pack is fetched
/// or changed before the key came (a pack whose access was taken away is removed by that step).
fn prepare_pack(
    g: &mut Graph,
    app: &AppHandle,
    profile: &str,
    spec: &PackLaunch,
    token_job: Option<super::launch_pre::Job<Result<Vec<String>, KeyRefusal>>>,
    java_pick: Node<Option<PathBuf>>,
) -> (Node<Arc<Ready>>, Node<()>) {
    let game_dir = profile_dir(profile);
    let token: Node<Vec<String>> = if spec.needs_token {
        let (app, profile, slug) = (app.clone(), profile.to_string(), spec.slug.clone());
        g.spawn("pack-token", "pack", None, async move {
            let installed = || installed_pack_body(&profile_settings(&profile), &slug);
            let got = match token_job {
                Some(job) => match job.answer().await {
                    Some(done) => done,
                    None => pack_launch_token(&slug, installed()).await,
                },
                None => pack_launch_token(&slug, installed()).await,
            };
            match got {
                Ok(t) => Ok(t),
                Err(refusal) if refusal.outage => Err(refusal.text),
                Err(refusal) => {
                    if let Some(PackAccess::Lost(reason)) = pack_access_for_launch(&slug).await {
                        return Err(forfeit_pack(&app, &profile, &slug, &reason).await);
                    }
                    Err(refusal.text)
                }
            }
        })
    } else {
        Node::ready(Vec::new())
    };
    let keyed = {
        let token = token.clone();
        Node::<()>::from_future(async move { token.get().await.map(|_| ()) })
    };
    let java: Node<PathBuf> = {
        let (app, need, keyed) = (app.clone(), spec.java_major, keyed.clone());
        g.spawn("java", "java", Some((0.0, 60.0)), async move {
            keyed.get().await?;
            /*
             * A pack names the Java it was built for, and a player's own Java
             * older than that never starts it: Java 8 does not even read the
             * argument file, so a 1.20.1 pack dies with «Could not find or load
             * main class @…millida-args.txt». Such a pick is set aside for this
             * pack only; a newer Java than required is still the player's call.
             */
            let pick = java_pick.get().await?;
            work_begins();
            let pick = pick.filter(|p| match java_major_at(p) {
                Some(m) if u64::from(m) >= need => true,
                found => {
                    warn(
                        &app,
                        &format!(
                            "Выбранная Java {} не подходит сборке — ей нужна Java {}. Запускаем на своей",
                            found.map(|m| m.to_string()).unwrap_or_else(|| "неизвестной версии".into()),
                            need
                        ),
                    );
                    false
                }
            });
            match pick {
                Some(p) => Ok(p),
                None => ensure_java(&app, need).await,
            }
        })
    };
    let files: Node<PackFiles> = {
        let (profile, spec_cp, natives, keyed) = (profile.to_string(), spec.clone(), game_dir.join(&spec.natives_dir), keyed.clone());
        g.spawn("pack-files", "pack", None, async move {
            keyed.get().await?;
            work_begins();
            spawn_blocking_held(move |_| {
                let classpath = pack_classpath(&profile, &spec_cp)?;
                let module_args = module_path_args(&pack_module_path(&profile, &spec_cp)?);
                let lwjgl = lwjgl_library_path_arg(&nested_native_dirs(&natives));
                Ok(PackFiles { classpath, module_args, lwjgl })
            })
            .await
            .map_err(|e| e.to_string())?
        })
    };
    /*
     * A pack built on a vanilla version may leave the sounds and
     * languages out and name the version instead: the objects are the
     * same for every pack of that version, so they live once in the
     * shared store rather than inside each archive.
     */
    let assets: Node<(PathBuf, Option<PathBuf>, Option<Value>)> = if spec.vanilla_assets.is_empty() {
        Node::ready((game_dir.join(&spec.assets_dir), None, None))
    } else {
        let (app, vanilla, keyed) = (app.clone(), spec.vanilla_assets.clone(), keyed.clone());
        g.spawn_watched("assets", "assets", Some((55.0, 86.0)), Standstill::of("assets"), async move {
            keyed.get().await?;
            work_begins();
            let root = game_root_ready()?;
            let (vid, vjson) = vanilla_meta(&app, &root, &vanilla).await?;
            let dir = ensure_assets(&app, &root, &vjson, &vid).await?;
            Ok((root.join("assets"), dir, Some(vjson["assetIndex"]["id"].clone())))
        })
    };
    let spec = spec.clone();
    let profile_id = profile.to_string();
    let ready = Node::from_future(async move {
        let (token, java, files, (assets_root, laid_out, index_id)) = futures::try_join!(token.get(), java.get(), files.get(), assets.get())?;
        // Пока качались Java и файлы, одноразовый билет продавца мог истечь. Новый ключ
        // просится с той же версией сборки: правило «только последняя» держится и тут.
        let token = if spec.needs_token {
            let installed = installed_pack_body(&profile_settings(&profile_id), &spec.slug);
            fresh_launch_token(&spec.slug, token, installed).await
        } else {
            token
        };
        let mut extra_jvm = token;
        extra_jvm.extend(files.module_args.iter().cloned());
        if let Some(arg) = &files.lwjgl {
            extra_jvm.push(arg.clone());
        }
        let mut v = pack_version_json(&spec, &extra_jvm);
        if let Some(dir) = laid_out {
            v["millidaGameAssets"] = Value::String(dir.to_string_lossy().to_string());
        }
        if let Some(id) = index_id.filter(|_| spec.asset_index.is_empty()) {
            v["assetIndex"]["id"] = id;
        }
        Ok(Arc::new(Ready {
            v,
            main_class: spec.main_class.clone(),
            classpath: files.classpath.clone(),
            java,
            assets_root,
            natives_dir: game_dir.join(&spec.natives_dir),
            libraries_dir: game_dir.join("libraries"),
        }))
    });
    (ready, keyed)
}

/// Resolves with the launch's cancel: the graph is waited for next to it, so a cancel ends the wait
/// even while a step that never checks the flag (a session request) is still out.
async fn until_cancelled() -> String {
    loop {
        if cancelled() {
            return LAUNCH_CANCELLED.to_string();
        }
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
}

/// One launch, from the click to the game watched until it exits.
pub(crate) struct LaunchAsk {
    pub version_id: String,
    pub nick: String,
    pub with_fabric: bool,
    pub ram_mb: u32,
    pub profile: String,
    pub auth: AuthSource,
    pub quick: QuickTarget,
}

pub(crate) async fn launch(app: AppHandle, ask: LaunchAsk, perf: LaunchPerf) -> Result<String, String> {
    let LaunchAsk { version_id, nick, with_fabric, ram_mb, profile, auth: auth_source, quick } = ask;
    let (account_kind, account_id) = auth_source.who_is();
    check_cancel()?;
    let _slot = match claim_profile_start(&profile, || emit(&app, "files", 2.0, "Останавливаем прошлый запуск этой сборки…")).await {
        Ok(slot) => slot,
        // The first start of this build is still under way: there is no window to raise yet.
        Err(e) if e == ALREADY_STARTING => return Ok(OUTCOME_STARTING.into()),
        Err(e) => return Err(e),
    };
    if let Some(outcome) = super::launch::bring_forward_or_adopt(&app, &profile) {
        return Ok(outcome);
    }
    // The broken list goes first: with it the mod that comes back would crash the same way.
    let mended = match repair_server_file(&profile_dir(&profile).join("servers.dat")) {
        Ok(()) => super::launch::return_wrongly_quarantined_mod(&profile).await,
        Err(e) => Err(e),
    };
    if let Err(e) = mended {
        eprintln!("[servers] {}: {}", profile, e);
    }
    // What the in-game mod manager queued goes in before anything reads mods/.
    let queued_for = profile.clone();
    if let Err(e) = tokio::task::spawn_blocking(move || super::mod_changes::apply_queued_mod_changes(&queued_for)).await {
        eprintln!("[mod-changes] apply before launch: {}", e);
    }

    // ── Plan ────────────────────────────────────────────────────────────────────────────────
    let planned_at = Instant::now();
    let prof = load_profiles().into_iter().find(|p| p.name == profile);
    // The window may still hold the loader id the build was imported with
    // ("neoforge-21.1.233"); the stored build already has the game version.
    let version_id = match &prof {
        Some(p) if split_loader_version_id(&version_id).is_some() => p.version.clone(),
        _ => version_id,
    };
    let loader_id = prof.as_ref().map(|p| p.loader_id()).unwrap_or_else(|| if with_fabric { "fabric".into() } else { "vanilla".into() });
    let loader_ver = prof.as_ref().and_then(|p| p.loader_version.clone());
    let game_version = prof.as_ref().map(|p| p.version.clone()).unwrap_or_else(|| version_id.clone());
    // Settings are read before install so a user-provided Java path can skip the
    // bundled JRE download instead of replacing it afterwards.
    let settings: Value = std::fs::read(profile_dir(&profile).join("millida-settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(Value::Null);
    // Ahead of the Java pick: a pinned Java would otherwise be downloaded for
    // a game that never runs on it.
    if let Some(native) = trusted_native_launch(&profile) {
        let who = sign_in(app.clone(), auth_source, nick).await?;
        return launch_native(app, profile, who.nick.clone(), who.auth.clone(), &settings, native?).await;
    }
    let horizon = if horizon_fits_account(&auth_source.expected_yggdrasil()) {
        horizon_wanted(&profile, &game_version, &loader_id)
    } else {
        None
    };
    if let Some(wanted) = horizon {
        let asset = wanted?;
        let who = sign_in(app.clone(), auth_source, nick).await?;
        let ask = HorizonAsk { profile, nick: who.nick.clone(), auth: who.auth.clone(), settings, asset };
        return launch_horizon(app, ask, perf).await;
    }
    if !survives_jar_url(&game_root()) {
        return Err(GAME_ROOT_WITH_BANG.into());
    }
    if super::lost_packs::switch_on_lost_packs(&profile) {
        perf.fix("packs");
    }
    // Asked before anything is written: afterwards a new build looks like one that was played.
    let first = super::look::first_start(&profile);
    let settled = first == First::Author || super::common_share::settings_wait_for(&profile);
    if super::keys_back::bring_back(&profile) {
        perf.fix("keys-back");
    }
    share_common_before_launch(&profile);
    if first == First::Own && super::look::shaders_into_new(&app, &profile).await {
        perf.fix("shaders");
    }
    if super::fps_cap::lift_mod_cap(&profile) {
        perf.fix("mod-fps-cap");
    }
    if super::fps_cap::fit_fps_cap(&profile) {
        perf.fix("fps-cap");
    }
    if super::empty_configs::drop_empty_configs(&profile, &loader_id) {
        perf.fix("empty-config");
    }
    fit_lang_to_version(&profile, &game_version);
    let game_dir = profile_dir(&profile);
    // the descriptor is a file in the profile folder: it is honoured only for
    // a build the core itself installed from the catalogue
    let pack = trusted_pack_launch_spec(&profile);
    // The network checks of this launch start now and run next to the install; each is awaited
    // where its answer is needed. A refusal from the access check still stops the launch.
    let mut pre = Preflight::start(&profile, &settings, pack.as_ref(), &auth_source.expected_yggdrasil(), &loader_id);
    let modded = matches!(loader_id.as_str(), "fabric" | "quilt" | "forge" | "neoforge");
    // The lobby may have prepared this very build a moment ago (warm.rs): then nothing is fetched
    // or checked again and Play is the start.
    let prepared = if pack.is_none() { warm::take(&profile, &version_id, &loader_id, loader_ver.as_deref()) } else { None };
    let route = match (&pack, &prepared) {
        (Some(_), _) => Route::Pack,
        (None, Some(_)) => Route::Prepared,
        (None, None) => Route::Version,
    };
    let shape = prepare_graph(&PlanInput {
        route,
        loader: &loader_id,
        needs_installer: false,
        checks: &pre.planned,
        auth_pending: auth_source.pending(),
        deps: pack.is_none() && modded && !catalog_pack_settings(&settings),
        log4j: needs_log4j_config(&game_version),
        natives: true,
    });
    let plan_ms = planned_at.elapsed().as_millis() as u64;

    // ── Prepare ─────────────────────────────────────────────────────────────────────────────
    perf.pause();
    if pack.is_some() {
        emit(&app, "launch", 20.0, "Готовим сборку…");
    }
    let mut g = Graph::new(Some(launch_board(&app)), Some(perf.clone()));
    let pending = auth_source.pending();
    let who: Node<Arc<Who>> = if pending {
        g.spawn("auth", "auth", None, sign_in(app.clone(), auth_source, nick))
    } else {
        Node::from_future(sign_in(app.clone(), auth_source, nick))
    };
    let gate: Node<()> = match pre.take_gate() {
        Some(job) => g.spawn("gate", "net", None, gate_verdict(job)),
        None => Node::ready(()),
    };
    let skin: Node<Arc<Skin>> = g.spawn("skin-server", "net", None, skin_server(app.clone(), who.clone(), pre.take_skin()));
    let java_pick = |g: &mut Graph| -> Node<Option<PathBuf>> {
        let (app, profile) = (app.clone(), profile.clone());
        g.spawn("java-pick", "java", Some((0.0, 60.0)), async move { resolve_profile_java(&app, &profile).await })
    };
    let warm = prepared.is_some();
    let (ready, keyed): (Node<Arc<Ready>>, Node<()>) = match (&pack, prepared) {
        (Some(spec), _) => {
            let pick = java_pick(&mut g);
            prepare_pack(&mut g, &app, &profile, spec, pre.take_token(), pick)
        }
        (None, Some(version)) => (Node::ready(Arc::new(Ready::of_version(&version))), Node::ready(())),
        (None, None) => {
            let pick = java_pick(&mut g);
            let ask = VersionAsk { version_id: version_id.clone(), loader: loader_id.clone(), loader_version: loader_ver.clone(), mode: Mode::Fetch };
            let installed = prepare_version(&mut g, &app, ask, pick);
            (Node::from_future(async move { Ok(Arc::new(Ready::of_version(&*installed.get().await?))) }), Node::ready(()))
        }
    };
    // The build may be played: the access check said nothing against it and a paid pack has its key.
    let access: Node<()> = {
        let (gate, keyed) = (gate.clone(), keyed.clone());
        Node::from_future(async move {
            gate.get().await?;
            keyed.get().await
        })
    };
    let mods: Node<Arc<ModsOut>> = {
        let ask = ModsAsk {
            profile: profile.clone(),
            loader: loader_id.clone(),
            game_version: game_version.clone(),
            game_dir: game_dir.clone(),
            pack_slug: pack.as_ref().map(|p| p.slug.clone()),
        };
        // No lane of the bar: our mod is usually in place already, and a lane that says nothing
        // would hold the bar back while the files are long done.
        g.spawn("mods", "mods", None, mods_step(app.clone(), ask, who.clone(), skin.clone(), access, pre.take_pack_mod(), pre.take_kill_prefetch()))
    };
    let deps: Node<u32> = if shape.iter().any(|n| n.name == "deps") {
        g.spawn("deps", "mods", None, deps_step(app.clone(), profile.clone(), mods.clone()))
    } else {
        Node::ready(0)
    };
    // Everything the start needs; the first failure ends the launch and stops the rest, and so does
    // a cancel.
    let all = async { futures::try_join!(ready.get(), mods.get(), deps.get(), gate.get(), skin.get(), who.get()) };
    let (ready, mods, deps, (), skin, who) = tokio::select! {
        done = all => done?,
        stop = until_cancelled() => return Err(stop),
    };
    let mods = second_look(&app, &profile, &who, &skin, mods).await;
    let done = g.done();
    let own_ms = |name: &str| done.iter().find(|d| d.name == name).map(|d| d.ended_ms.saturating_sub(d.began_ms));
    if super::openal::swapped_in(&ready.classpath, &game_version) {
        perf.fix("openal");
    }
    perf.graph(GraphFacts {
        plan_ms,
        prep_ms: g.elapsed().as_millis() as u64,
        crit: done.last().map(|d| d.name).unwrap_or(""),
        nodes: done.len() as u32,
        warm,
        deps,
        auth_ms: own_ms("auth"),
        no_mod: mods.no_mod,
        own_mod: own_mod_version(&mods.own_mod_jar),
        mod_token: "",
        mods_ms: own_ms("mods"),
        deps_ms: own_ms("deps"),
        mods_laps: mods.laps.clone(),
    });
    drop(g);

    // ── Start ───────────────────────────────────────────────────────────────────────────────
    super::launch_perf::enter("spawn");
    check_cancel()?;
    emit(&app, "launch", 92.0, "Запускаем игру…");
    let heap = HeapAsk::of(&profile, ram_mb);
    let machine = Machine::now();
    let ram = launch_heap(&heap, &machine, pack.as_ref().map(|s| (s.min_ram_mb, s.max_ram_mb)));
    let chosen = heap_for(&heap, &machine);
    if pack.is_none() && ram < chosen {
        eprintln!("[launch] heap {chosen}M cut to {ram}M: the system keeps its share of the memory");
    }
    if let Some(bad) = settings["jvmArgs"].as_str().and_then(rejected_jvm_arg) {
        // Second line of defence: the setting may have been written by a build
        // that stored the value unchecked.
        warn(&app, &format!("Аргумент JVM «{}» пропущен — такие лаунчер не передаёт", bad));
    }
    let platform = Platform::host();
    let quick_server = quick.server.clone();
    let java_major = runtime_major(&ready.java);
    let runtime = if skin.agent.is_some() || java_major.is_some_and(|m| m <= 8) {
        let bin = ready.java.clone();
        tokio::task::spawn_blocking(move || runtime_for_agent(&bin, java_major)).await.map_err(|e| e.to_string()).and_then(|made| made)
    } else {
        Ok(ready.java.clone())
    };
    // Java 8 takes the agent only from a plain ASCII path (authlib.rs, needs_ascii_agent).
    let java8_copy = match skin.held.as_ref().filter(|h| skin.agent.is_some() && needs_ascii_agent(&h.path, java_major)) {
        Some(h) => {
            let jar = h.path.clone();
            Some(tokio::task::spawn_blocking(move || ascii_agent_for_java8(&jar)).await.map_err(|e| e.to_string()).and_then(|made| made))
        }
        None => None,
    };
    let mut held = skin.held.clone();
    let (java8_agent, java8_failed) = match java8_copy {
        Some(Ok(copy)) => {
            let arg = format!("-javaagent:{}={}", copy.path.to_string_lossy(), skin.auth.yggdrasil);
            held = Some(Arc::new(copy));
            (Some(arg), None)
        }
        Some(Err(e)) => (None, Some(e)),
        None => (None, None),
    };
    let runtime = match java8_failed {
        Some(e) => Err(e),
        None => runtime,
    };
    let (java, auth, agent, prefetched) = match runtime {
        Ok(java) => (java, skin.auth.clone(), java8_agent.as_deref().or(skin.agent.as_deref()), skin.prefetched.as_deref()),
        Err(e) => {
            warn(&app, &format!("Скины Millida недоступны ({}) — запускаем в офлайн-режиме", e));
            (ready.java.clone(), offline_keeping_uuid(&skin.auth), None, None)
        }
    };
    let join_target = match quick.server.as_deref() {
        Some(sv) => Some(server_join_target(&game_version, sv).await),
        None => None,
    };
    let natives_dir = if ready.natives_dir == game_dir {
        ready.natives_dir.clone()
    } else {
        let laid_out = ready.natives_dir.clone();
        match tokio::task::spawn_blocking(move || natives_for_java(&laid_out, java_major)).await.map_err(|e| e.to_string()).and_then(|made| made) {
            Ok(dir) => dir,
            Err(e) => {
                eprintln!("[launch] {e}");
                warn(&app, GAME_ROOT_UNREADABLE);
                ready.natives_dir.clone()
            }
        }
    };
    if ![game_dir.clone(), game_root()].iter().all(|dir| jvm_opens(dir, java_major)) {
        warn(&app, GAME_ROOT_UNREADABLE);
    }
    let mut args = jvm_args(&ArgsInput {
        v: &ready.v,
        main_class: &ready.main_class,
        classpath: &ready.classpath,
        nick: &who.nick,
        game_dir: &game_dir,
        assets_root: &ready.assets_root,
        natives_dir: &natives_dir,
        libraries_dir: &ready.libraries_dir,
        auth: &auth,
        agent,
        prefetched,
        ram_mb: ram,
        settings: &settings,
        boost_on: pack.is_none() && settings["fpsBoost"].as_bool().unwrap_or(false),
        auto_tune: heap.auto_tune,
        world: quick.world.as_deref(),
        server: join_target.as_deref().map(|sv| (game_version.as_str(), sv)),
        java_major,
        platform: &platform,
    });
    if natives_dir != ready.natives_dir {
        repoint_args(&mut args, &ready.natives_dir, &natives_dir);
    }
    // The class archive of the JVM (Java 19+): the game reads it on every start after the first.
    // A catalogue pack keeps its own arguments and is left alone.
    if pack.is_none()
        && !super::cds::blocked_by_agent(&args)
        && super::cds::wanted(&settings, java_major, settings["jvmArgs"].as_str().unwrap_or(""))
    {
        if let (Some(major), Some(dir)) = (java_major, super::cds::folder()) {
            super::cds::add_to(&mut args, &super::cds::archive_path(&dir, &profile, &game_version, &loader_id, major));
        }
    }
    // Токен для мода — узкий, из /launcher/mod-session; нет его — мод без входа.
    // Millida mod token: short, separate from the Microsoft account token, taken from the Millida API (/launcher/mod-session).
    let mod_token = if mods.own_mod {
        let got = pre.mod_token(pending && who.auth.token.is_empty()).await;
        perf.mod_token(got.code());
        note_mod_token(&profile, got.code());
        if got == ModToken::Failed {
            warn(&app, "Не удалось подтвердить вход Millida для мода: купленные вещи в этом запуске не видны. Перезапусти игру");
        }
        got.into_token()
    } else {
        None
    };
    check_cancel()?;
    let party = mod_token.as_ref().and_then(|_| crate::engine::party_voice::bound_party());
    if mods.own_mod {
        crate::engine::carry_game_menu(&profile, &game_dir);
        if settled {
            crate::engine::skip_first_setup(&profile, &game_dir);
        }
        // The launcher carries the settings itself. The mod's own copy of them (1.21.11 only) is older than what
        // the other versions changed since, and works with the switch of the launcher turned off.
        super::cds::first_flag(&mut args, "-Dmillida.sync=off");
    }
    if first == First::Own && super::look::packs_into_new(&profile, &game_version) > 0 {
        perf.fix("packs-new");
    }
    // Our mod is the one reader of the account list; a game without it gets no channel back.
    let bridge = if mods.own_mod { AccountBridge::start(&app, &profile, &account_kind, &account_id) } else { None };
    let mut env = game_env(mod_token.as_deref(), party.as_deref(), game_telemetry_enabled(), bridge.as_ref().map(|b| b.link()));
    // The mod's own report of frames carries the same fingerprint as the launch event.
    if mods.own_mod && game_telemetry_enabled() {
        env.push(("MILLIDA_MODS_SET", crate::engine::mods_set(&profile).set));
    }
    // ── Start, then Watch (launch.rs) ───────────────────────────────────────────────────────
    start_game(
        app,
        StartSpec {
            profile,
            nick: who.nick.clone(),
            game_dir,
            args,
            env,
            java,
            java_major,
            settings,
            own_mod: mods.own_mod,
            own_mod_jar: mods.own_mod_jar.clone(),
            own_mod_trial: mods.no_mod == NoMod::Trial.code(),
            quick_server,
            pack_watch: pack.filter(|s| s.needs_token && !s.slug.is_empty()).map(|s| s.slug),
            agent: held,
            bridge,
        },
        &perf,
    )
    .await
}

#[cfg(test)]
mod mod_tests {
    use super::{worth_second_look, ModsOut};

    #[test]
    fn only_a_late_mod_gets_a_second_look_before_the_start() {
        let cases = [
            ("error", false, true, "the jar was still coming down"),
            ("fabric_api", false, true, "Fabric API was still coming down"),
            ("off", false, false, "the player switched it off"),
            ("quarantine", false, false, "it brought this build down"),
            ("no_variant", false, false, "there is no jar for this game to wait for"),
            ("pack", false, false, "someone else's build is not touched"),
            ("", true, false, "the mod is already in the build"),
        ];
        for (no_mod, own_mod, want, why) in cases {
            assert_eq!(worth_second_look(&ModsOut { no_mod, own_mod, ..Default::default() }), want, "{no_mod}: {why}");
        }
    }
}
