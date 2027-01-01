// App assembly: wires up the Tauri plugins, registers the commands for the UI and opens the windows.
// No network of its own. Plugins: auto-update, autostart, global hotkey for clips, clipboard, millida:// links. Which files the window may read is written at asset_dirs().
use tauri::Manager;

pub mod engine;
mod app_icon;
#[cfg(target_os = "macos")]
mod autostart_mac;
mod discord;
mod secrets;
mod commands;
pub mod tray;
mod background;
mod realtime_core;
mod call_ring;
mod notify;
mod overlay;
mod mic;
mod packdrop;
mod display;
mod window_state;
mod webview_health;
mod linux_window;
#[cfg(any(target_os = "windows", test))]
mod window_carry;
mod uiwatch;
mod navguard;
mod cli;
mod update_start;

/// Directories the webview may read through `asset://`: the media files it
/// plays and shows, nothing else. The token
/// vault (`secrets.bin`, `device.key`) sits directly under `data_dir()` and
/// imported files land in `game_root()/profiles/...`, so neither root may ever
/// be granted — an XSS would read the vault and any copied file straight out of
/// the scope. Skins, capes and head avatars need no grant at all: they reach
/// the UI as data URLs. Screenshots are granted per file when the webview asks
/// for the list (see `commands::profiles::list_screenshots`).
pub fn asset_dirs() -> Vec<std::path::PathBuf> {
    let data = engine::data_dir();
    vec![data.join("wallpaper"), data.join("music"), data.join("sounds-v2"), data.join("media")]
}

/// Выход начат: цикл событий вот-вот закроется. После этого ни одно окно не
/// создаётся и не трогается, и в главный поток ничего не отправляется — tao на
/// Windows падает «cannot move state from Destroyed», получив событие после
/// разрушения цикла (1105 отчётов), и «subclass_result.as_bool()», создавая окно
/// на выходе (22).
static EXITING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn exiting() -> bool {
    EXITING.load(std::sync::atomic::Ordering::SeqCst)
}

pub(crate) fn mark_exiting() {
    EXITING.store(true, std::sync::atomic::Ordering::SeqCst);
}

/// Second start while this copy was shutting down: the copy that ends starts a fresh one on its way out.
static RELAUNCH_ON_EXIT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Ends this copy the ordinary way and starts a fresh one that opens its window.
pub(crate) fn restart(app: &tauri::AppHandle) {
    RELAUNCH_ON_EXIT.store(true, std::sync::atomic::Ordering::SeqCst);
    app.exit(0);
}

fn on_run_event(app: &tauri::AppHandle, event: &tauri::RunEvent) {
    match event {
        // The last window went away because the launcher unloaded it into the
        // tray (background.rs): the core keeps running without one.
        tauri::RunEvent::ExitRequested { code: None, api, .. } if background::unloaded() && !exiting() => {
            api.prevent_exit();
        }
        tauri::RunEvent::ExitRequested { .. } => mark_exiting(),
        tauri::RunEvent::Exit => {
            mark_exiting();
            #[cfg(target_os = "linux")]
            linux_window::forget();
            // An update installing on the way out restarts the launcher itself if asked; a copy of ours
            // would hold the old exe and break the install.
            if RELAUNCH_ON_EXIT.swap(false, std::sync::atomic::Ordering::SeqCst) && !engine::update_takes_over() {
                engine::relaunch_after_exit();
            }
        }
        // macOS never starts a second copy on a Dock or Finder click: it only
        // tells the running one to reopen. has_visible_windows is not checked
        // because the overlay counts as visible while the launcher is in the tray.
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => tray::show_main(app),
        // On macOS a millida:// link arrives as an Apple event to the running copy, not as a second
        // start (cli.rs sees only that). The deep-link plugin hands it to the windows, and an
        // unloaded launcher has none: the link is kept for the page that comes back, and the
        // window is built.
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Opened { urls } => {
            let links: Vec<String> = urls.iter().map(|u| u.to_string()).collect();
            if background::unloaded() && links.iter().any(|l| l.starts_with("millida:")) {
                background::keep_links(&links);
                tray::show_main(app);
            }
        }
        // Главное окно закрыто, а скрытый оверлей ещё жив: Tauri не считает это
        // «все окна закрыты», и процесс оставался висеть без окна. Значок в трее
        // и второй запуск (single-instance) звали show_main у окна, которого нет,
        // — лаунчер «не открывался» до перезагрузки.
        tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. }
            if label == "main" && !exiting() && !background::unloaded() =>
        {
            mark_exiting();
            app.exit(0);
        }
        _ => {}
    }
}

/// Everything that hangs on the main window itself; runs for the first one and
/// for every window rebuilt after an unload.
pub(crate) fn attach_main(app: &tauri::AppHandle, w: &tauri::WebviewWindow) {
    mic::allow_microphone(w);
    window_state::restore(w);
    window_state::watch(app, w);
    webview_health::watch(w);
    packdrop::watch(app);
    display::watch(app);
}

pub fn allow_assets(app: &tauri::AppHandle) {
    let scope = app.asset_protocol_scope();
    for dir in asset_dirs() {
        // The window may read only the wallpaper, music, sound and downloaded-media folders. The token store (secrets.bin, device.key) is not in the list.
        std::fs::create_dir_all(&dir).ok();
        let _ = scope.allow_directory(&dir, true);
    }
}

#[cfg(any(target_os = "linux", test))]
#[derive(Debug, PartialEq, Eq)]
enum WebkitRenderer {
    Untouched,
    DmabufOverSharedMemory,
}

/// The AppImage's bundled WebKit (2.50) dereferences a null AcceleratedBackingStore
/// when it runs without the DMA-BUF renderer and the web process still enters
/// accelerated compositing (WebKit bug 265460): SIGSEGV at start on Mesa and NVIDIA
/// alike. Its DMA-BUF renderer with shared-memory buffers paints on both, while GPU
/// buffers fail on NVIDIA ("Failed to create GBM buffer") and on a newer host Mesa,
/// leaving a black or grey window.
///
/// A system WebKit on NVIDIA takes the same path. With the renderer off, native
/// Wayland kept only the last repainted rectangle and the desktop showed through the
/// rest of the window (WebKitGTK 2.54.5 under sway: 82-99 % of it).
#[cfg(any(target_os = "linux", test))]
fn webkit_renderer(appimage: bool, nvidia_driver: bool, user_choice: bool) -> WebkitRenderer {
    if !user_choice && (appimage || nvidia_driver) {
        WebkitRenderer::DmabufOverSharedMemory
    } else {
        WebkitRenderer::Untouched
    }
}

#[cfg(target_os = "linux")]
fn nvidia_driver_loaded() -> bool {
    std::path::Path::new("/sys/module/nvidia").exists() || std::path::Path::new("/proc/driver/nvidia/version").exists()
}

/// Launchers before 2.30.2 turned the renderer off on NVIDIA themselves, and the update
/// starts the new one with the same environment. On Wayland they also set the explicit
/// sync variable, so the pair is theirs and not a choice of the player.
#[cfg(any(target_os = "linux", test))]
fn left_by_an_older_launcher(renderer_off: Option<&str>, explicit_sync_off: Option<&str>, nvidia_driver: bool) -> bool {
    nvidia_driver && renderer_off == Some("1") && explicit_sync_off == Some("1")
}

#[cfg(target_os = "linux")]
fn choose_webkit_renderer() {
    const DISABLE: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
    const FORCE: &str = "WEBKIT_FORCE_DMABUF_RENDERER";
    const FORCE_SHM: &str = "WEBKIT_DMABUF_RENDERER_FORCE_SHM";
    let set = |var: &str| std::env::var(var).ok();
    if left_by_an_older_launcher(set(DISABLE).as_deref(), set("__NV_DISABLE_EXPLICIT_SYNC").as_deref(), nvidia_driver_loaded()) {
        std::env::remove_var(DISABLE);
    }
    let user_choice = [DISABLE, FORCE, FORCE_SHM].iter().any(|var| std::env::var_os(var).is_some());
    match webkit_renderer(std::env::var_os("APPIMAGE").is_some(), nvidia_driver_loaded(), user_choice) {
        WebkitRenderer::Untouched => {}
        WebkitRenderer::DmabufOverSharedMemory => {
            std::env::set_var(FORCE, "1");
            std::env::set_var(FORCE_SHM, "1");
        }
    }
}

#[cfg(any(target_os = "linux", test))]
fn paints_on_cpu(crashed_version: Option<&str>, version: &str, user_choice: bool) -> bool {
    !user_choice && crashed_version.map(str::trim) == Some(version)
}

#[cfg(target_os = "linux")]
fn avoid_gpu_painting_after_crash(version: &str) {
    const VAR: &str = "WEBKIT_SKIA_ENABLE_CPU_RENDERING";
    if paints_on_cpu(linux_window::painting_crash().as_deref(), version, std::env::var_os(VAR).is_some()) {
        std::env::set_var(VAR, "1");
    }
}

/// NVIDIA under native Wayland ends the WebKitGTK window with "Error 71" when
/// explicit sync is on; turning it off keeps the GPU path, unlike the WebKit
/// fallbacks below.
#[cfg(any(target_os = "linux", test))]
fn needs_nv_explicit_sync_off(nvidia_driver: bool, wayland_display: Option<&str>) -> bool {
    nvidia_driver && wayland_display.is_some_and(|d| !d.is_empty())
}

#[cfg(target_os = "linux")]
fn avoid_nvidia_explicit_sync() {
    const VAR: &str = "__NV_DISABLE_EXPLICIT_SYNC";
    let wayland = std::env::var("WAYLAND_DISPLAY").ok();
    if std::env::var_os(VAR).is_none() && needs_nv_explicit_sync_off(nvidia_driver_loaded(), wayland.as_deref()) {
        std::env::set_var(VAR, "1");
    }
}

#[cfg(any(target_os = "linux", test))]
#[derive(Debug, PartialEq, Eq)]
enum AppImageWaylandFix {
    None,
    XWayland,
    SoftwareCompositing,
}

/// The AppImage carries WebKitGTK and libwayland from Ubuntu 22.04. Under a
/// native Wayland session on a newer host Mesa (Arch, CachyOS, Hyprland) its
/// accelerated compositing presents nothing and the window stays black even
/// with DMA-BUF off. XWayland renders it with GPU compositing intact, so the
/// window moves there whenever an X server is reachable; software compositing
/// renders every frame on the CPU and lags, so it is only the last resort.
#[cfg(any(target_os = "linux", test))]
fn appimage_wayland_fix(appimage: bool, wayland_display: Option<&str>, x_display: Option<&str>, gdk_backend: Option<&str>) -> AppImageWaylandFix {
    let wayland = wayland_display.is_some_and(|d| !d.is_empty());
    let has_x = x_display.is_some_and(|d| !d.trim().is_empty());
    let backend = gdk_backend.map(str::trim).filter(|b| !b.is_empty());
    if !appimage || !wayland || backend.is_some_and(|b| b.starts_with("x11")) {
        return AppImageWaylandFix::None;
    }
    if backend.is_none() && has_x {
        return AppImageWaylandFix::XWayland;
    }
    AppImageWaylandFix::SoftwareCompositing
}

#[cfg(target_os = "linux")]
fn avoid_webkit_compositing_on_appimage_wayland() {
    const VAR: &str = "WEBKIT_DISABLE_COMPOSITING_MODE";
    if std::env::var_os(VAR).is_some() {
        return;
    }
    let wayland = std::env::var("WAYLAND_DISPLAY").ok();
    let x_display = std::env::var("DISPLAY").ok();
    let backend = std::env::var("GDK_BACKEND").ok();
    match appimage_wayland_fix(std::env::var_os("APPIMAGE").is_some(), wayland.as_deref(), x_display.as_deref(), backend.as_deref()) {
        AppImageWaylandFix::None => {}
        AppImageWaylandFix::XWayland => std::env::set_var("GDK_BACKEND", "x11"),
        AppImageWaylandFix::SoftwareCompositing => std::env::set_var(VAR, "1"),
    }
}

#[cfg(any(target_os = "linux", test))]
const SYSTEM_FONTCONFIG: &str = "/etc/fonts/fonts.conf";

/// The AppImage's bundled WebKit aborts its web process in Skia's
/// `colrv1_configure_skpaint` on COLRv1 colour fonts, such as Fedora's default
/// Noto-COLRv1.ttf, and leaves a blank window. The launcher alone gets the host
/// font configuration minus those files; emoji fall back to a monochrome font.
#[cfg(any(target_os = "linux", test))]
fn colrv1_free_fontconfig(system_config: &str) -> String {
    format!(
        "<?xml version=\"1.0\"?>\n<!DOCTYPE fontconfig SYSTEM \"urn:fontconfig:fonts.dtd\">\n<fontconfig>\n  <include>{system_config}</include>\n  <selectfont>\n    <rejectfont>\n      <glob>*COLRv1*</glob>\n    </rejectfont>\n  </selectfont>\n</fontconfig>\n"
    )
}

#[cfg(any(target_os = "linux", test))]
fn needs_colrv1_fonts_rejected(appimage: bool, user_fontconfig: bool, system_config_exists: bool) -> bool {
    appimage && !user_fontconfig && system_config_exists
}

#[cfg(target_os = "linux")]
fn avoid_colrv1_fonts_on_appimage() {
    const VAR: &str = "FONTCONFIG_FILE";
    let user_fontconfig = std::env::var_os(VAR).is_some() || std::env::var_os("FONTCONFIG_PATH").is_some();
    let system_config_exists = std::path::Path::new(SYSTEM_FONTCONFIG).is_file();
    if !needs_colrv1_fonts_rejected(std::env::var_os("APPIMAGE").is_some(), user_fontconfig, system_config_exists) {
        return;
    }
    let path = engine::data_dir().join("fontconfig").join("fonts.conf");
    let written = path
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| std::fs::write(&path, colrv1_free_fontconfig(SYSTEM_FONTCONFIG)));
    match written {
        Ok(()) => std::env::set_var(VAR, &path),
        Err(e) => eprintln!("colour emoji fonts stay enabled, {} could not be written: {e}", path.display()),
    }
}

/// The AppImage's GLib (Ubuntu 22.04) loads GIO modules from its built-in
/// /usr/lib/x86_64-linux-gnu/gio/modules, which on Debian and Ubuntu is the host's
/// own folder: Ubuntu 24.04's gvfs and dconf modules, built for a newer GLib, then
/// load into the old one ("undefined symbol: g_task_set_static_name") and the
/// window closes with SIGSEGV (VokselCat1338, 07.12.2026). The bundle ships its own
/// module folder with the TLS module WebKit needs for https, and the gtk hook only
/// adds it as GIO_EXTRA_MODULES. Pointing GIO_MODULE_DIR there keeps host modules
/// out. Children lose it again in engine::outside_appimage, as it lies in the mount.
#[cfg(any(target_os = "linux", test))]
fn appimage_gio_module_dir(appimage: bool, module_dir_set: bool, appdir: Option<&str>, extra_modules: Option<&str>, has_tls: impl Fn(&str) -> bool) -> Option<String> {
    if !appimage || module_dir_set {
        return None;
    }
    let root = appdir?.trim_end_matches('/');
    if root.is_empty() {
        return None;
    }
    let inside = format!("{root}/");
    extra_modules?.split(':').find(|dir| dir.starts_with(&inside) && has_tls(dir)).map(str::to_string)
}

#[cfg(target_os = "linux")]
fn avoid_host_gio_modules_on_appimage() {
    const VAR: &str = "GIO_MODULE_DIR";
    let appdir = std::env::var("APPDIR").ok();
    let extra = std::env::var("GIO_EXTRA_MODULES").ok();
    let has_tls = |dir: &str| std::path::Path::new(dir).join("libgiognutls.so").is_file();
    if let Some(dir) = appimage_gio_module_dir(std::env::var_os("APPIMAGE").is_some(), std::env::var_os(VAR).is_some(), appdir.as_deref(), extra.as_deref(), has_tls) {
        std::env::set_var(VAR, dir);
    }
}

/// Desktops list their own GTK modules in GTK_MODULES (Plasma: colorreload-gtk-module,
/// window-decorations-gtk-module, often appmenu-gtk-module). They are built for the host's GTK, and
/// the AppImage's GTK (Ubuntu 22.04) looks for modules in its built-in multiarch folder, which on
/// Debian and Ubuntu is the host's own: a newer module loaded into the older GTK takes the window
/// process down like the host GIO modules did. The bundled GTK starts without them; host programs
/// the launcher starts get the list back in engine::outside_appimage.
#[cfg(any(target_os = "linux", test))]
fn appimage_drops_gtk_modules(appimage: bool, modules: Option<&str>) -> bool {
    appimage && modules.is_some_and(|m| !m.trim().is_empty())
}

#[cfg(target_os = "linux")]
fn avoid_host_gtk_modules_on_appimage() {
    const VAR: &str = "GTK_MODULES";
    let modules = std::env::var(VAR).ok();
    if !appimage_drops_gtk_modules(std::env::var_os("APPIMAGE").is_some(), modules.as_deref()) {
        return;
    }
    if let Some(list) = modules {
        engine::keep_host_gtk_modules(list);
    }
    std::env::remove_var(VAR);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // `millida-launcher --version`: answers and exits before any window or webview. Release CI runs it on
    // the binary unpacked from every Linux package, so a package whose binary the loader cannot even map
    // (2.2.0–2.7.0: zeros behind a valid ELF header, SIGSEGV in ld.so) fails the build instead of shipping.
    if std::env::args().nth(1).as_deref() == Some("--version") {
        println!("{}", env!("MILLIDA_VERSION"));
        return;
    }
    // The replaced copy of a patch update: starts the new one, sees that it opens, and is gone (engine/core/updatewatch.rs).
    if engine::watch_update() {
        return;
    }
    if engine::uninstall_report_requested() {
        engine::report_uninstall();
        return;
    }
    // A copy started by a launcher that is still closing waits for it to end, so the single-instance guard below does
    // not mistake it for a second start.
    // Before the builder: Tauri creates the window from its config before our setup runs, and a
    // WebView2 that fails there panics with nobody listening (engine::install_panic_hook).
    engine::install_panic_hook(env!("MILLIDA_VERSION").to_string());
    webview_health::catch_open_errors();
    #[cfg(target_os = "windows")]
    webview_health::prepare_runtime();
    // A profile, and on that version the GPU switch, that an earlier rescue found working (webview_health.rs).
    webview_health::apply_saved_mode();
    let _relaunched = engine::wait_for_parent();
    #[cfg(target_os = "windows")]
    if _relaunched {
        webview_health::wait_for_profile();
    }
    cli::remember_startup_args();
    #[cfg(target_os = "linux")]
    {
        // Before the explicit sync variable is set here: together they mean an older launcher.
        choose_webkit_renderer();
        avoid_nvidia_explicit_sync();
        avoid_webkit_compositing_on_appimage_wayland();
        avoid_colrv1_fonts_on_appimage();
        avoid_host_gio_modules_on_appimage();
        avoid_host_gtk_modules_on_appimage();
    }
    let shown_after_update = engine::take_show_after_update();
    // With the system the launcher starts in the tray, and the window is built when somebody opens it (background.rs).
    let headless = background::starts_headless(&std::env::args().skip(1).collect::<Vec<_>>(), shown_after_update);
    let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
    if headless {
        context.config_mut().app.windows.iter_mut().for_each(|w| w.create = false);
    }
    #[cfg(target_os = "linux")]
    avoid_gpu_painting_after_crash(&context.package_info().version.to_string());
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            // This copy is closing and will not show a window again: the click must not vanish.
            if exiting() {
                RELAUNCH_ON_EXIT.store(true, std::sync::atomic::Ordering::SeqCst);
                return;
            }
            cli::forward_second_start(app, &argv);
            tray::show_main(app);
        }))
        .plugin(navguard::init())
        .plugin(tauri_plugin_deep_link::init())
        // Tauri auto-update plugin. The address and the public signing key are in tauri.conf.json. Our own signature check code is in engine/core/selfupdate.rs.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        // Only one global hotkey is registered: the clip hotkey, see engine/rewind.
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // Запуск вместе с системой (06.10.2026): лаунчер живёт в трее, и
        // напоминания о сундуке и серии есть кому показать.
        // Autostart with the system. The user turns it on with a switch in settings.
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![commands::system::AUTOSTART_ARG]),
        ))
        .setup(move |app| {
            engine::note_build_version(app.package_info().version.major);
            if !headless {
                webview_health::recover_unopened(app.handle());
                #[cfg(target_os = "linux")]
                linux_window::opening();
            }
            #[cfg(debug_assertions)]
            app_icon::apply_from_env(app.handle());
            // Portable builds never run an installer, so the deep link scheme is
            // registered at startup as well.
            #[cfg(target_os = "windows")]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = app.deep_link().register_all();
            }
            #[cfg(target_os = "linux")]
            if let Some(executable) = app.env().appimage {
                cli::register_appimage_links(app.handle(), std::path::Path::new(&executable));
            } else {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = app.deep_link().register_all();
            }
            allow_assets(app.handle());
            tray::init(app.handle());
            // macOS: the old LaunchAgent becomes a login item of the app itself, once and silently.
            // Read first: the launch event is only current during setup.
            #[cfg(target_os = "macos")]
            {
                let _ = commands::system::started_by_os();
                autostart_mac::migrate_legacy(&app.package_info().name);
            }
            // Запущен системой при входе: сразу в трей, окно не выскакивает.
            if commands::system::started_by_os() && !shown_after_update && tray::available() {
                tray::hide_main(app.handle());
                background::note_first_login_start(app.handle());
            }
            if headless {
                background::begin_headless(app.handle());
            }
            // A second start while WebView2 was coming up asked for the window before Tauri listed it (background.rs).
            background::first_window_ready(app.handle());
            // An update that was downloaded and checked earlier goes in now, before the window is shown (update_start.rs).
            if let Some(undone) = engine::rollback_to_tell() {
                background::send_perf(app.handle(), vec![background::rollback_event(&undone)]);
            }
            update_start::run(app.handle(), shown_after_update);
            if !headless {
                engine::arm_selfheal(app.handle());
            }
            engine::arm_mod_prefetch();
            engine::arm_dialogs(app.handle());
            engine::start_api_route();
            engine::refresh_pack_heap();
            engine::start_captcha_solver(app.handle());
            background::mark_started();
            realtime_core::start();
            if let Some(w) = app.get_webview_window("main") {
                attach_main(app.handle(), &w);
            }
            uiwatch::watch(app.handle());
            engine::world_backups_on_start(app.handle());
            // Автотест — только в отладочной сборке (аудит 24.09.2026, S-04).
            #[cfg(debug_assertions)]
            if let Ok(mode) = std::env::var("MILLIDA_AUTOTEST") {
                let h = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let existing = std::env::var("MILLIDA_AUTOTEST_PROFILE").ok()
                        .and_then(|n| engine::load_profiles().into_iter().find(|p| p.name == n));
                    let (name, version) = match existing {
                        Some(p) => (p.name.clone(), p.version.clone()),
                        None => {
                            let loader = if mode == "1" { "vanilla".to_string() } else { mode.clone() };
                            let name = format!("test-{}", loader);
                            let version = std::env::var("MILLIDA_AUTOTEST_VERSION").unwrap_or_else(|_| "1.21.4".into());
                            let mut all = engine::load_profiles();
                            all.retain(|p| p.name != name);
                            all.insert(0, engine::Profile{ name: name.clone(), version: version.clone(), fabric: loader=="fabric", loader: Some(loader.clone()), loader_version: None, icon: None });
                            let _ = engine::save_profiles(&all);
                            (name, version)
                        }
                    };
                    let started = std::time::Instant::now();
                    let run = engine::install_and_launch_in(h, version, "Steve".into(), false, 0, name, engine::Auth::default());
                    match engine::begin_launch().run(run).await {
                        Ok(_) => eprintln!("[AUTOTEST] OK: game started in {} ms", started.elapsed().as_millis()),
                        Err(e) => eprintln!("[AUTOTEST] FAIL: {}", e),
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::content::core_version,
            commands::system::app_version,
            commands::system::remember_install_id,
            commands::system::autostart_state,
            commands::system::autostart_set,
            commands::system::ui_text_keys,
            commands::system::set_ui_texts,
            app_icon::set_app_icon,
            commands::system::device_specs,
            commands::system::disk_kind,
            webview_health::take_webview_failure,
            webview_health::page_boot_note,
            webview_health::set_webview_low_memory,
            commands::system::read_crashes,
            commands::system::clear_crashes,
            commands::launch::launch_game,
            commands::bedrock::bedrock_state,
            commands::bedrock::bedrock_launch,
            commands::bedrock::bedrock_join,
            commands::bedrock::bedrock_install,
            commands::bedrock::bedrock_ownership,
            commands::content::install_mod,
            commands::content::millida_mod_state,
            commands::content::millida_mod_fits,
            commands::content::millida_mod_install,
            commands::content::lift_millida_mod_quarantine,
            commands::content::millida_mod_enabled,
            commands::content::set_millida_mod_enabled,
            commands::content::game_menu,
            commands::content::set_game_menu,
            commands::content::set_game_telemetry,
            commands::content::pvp_hud_default,
            commands::content::set_pvp_hud_default,
            commands::content::list_versions,
            commands::content::list_versions_typed,
            commands::content::list_loader_versions,
            commands::profiles::list_profiles,
            commands::profiles::create_profile,
            commands::profiles::launch_profile,
            commands::profiles::warm_launch,
            commands::launch::raise_running,
            commands::launch::running_profile,
            commands::profiles::install_modpack,
            commands::profiles::install_modpack_version,
            commands::profiles::migrate_plan,
            commands::profiles::migrate_profile,
            commands::profiles::install_catalog_pack,
            commands::profiles::install_pack_candidate,
            commands::profiles::update_catalog_pack,
            commands::profiles::sync_catalog_pack,
            commands::profiles::protected_builds,
            commands::profiles::pack_auto_update,
            commands::profiles::set_pack_auto_update,
            commands::profiles::pack_review_candidate,
            commands::profiles::pack_review_queue,
            commands::profiles::millida_packs,
            commands::profiles::redeem_pack_key,
            commands::profiles::pack_buy_url,
            commands::profiles::cf_install_modpack,
            commands::system::open_url,
            commands::launch::cancel_launch,
            commands::launch::stop_game,
            commands::launch::running_games,
            commands::launch::set_game_invite,
            commands::launch::claim_game_invites,
            commands::system::game_dir,
            commands::system::set_game_dir,
            commands::system::pick_game_dir,
            commands::system::open_game_folder,
            commands::system::open_antivirus_settings,
            cli::take_cli_action,
            commands::launch::launch_hooks,
            commands::launch::set_launch_hooks,
            commands::profiles::pick_backups_root,
            commands::profiles::reset_backups_root,
            commands::profiles::backups_root_dir,
            commands::system::minecraft_news,
            commands::profiles::set_screenshot_note,
            commands::profiles::crop_screenshot,
            commands::system::pick_wallpaper,
            commands::system::publish_wallpaper,
            commands::system::save_library_wallpaper,
            commands::system::pick_texture,
            commands::system::copy_picture,
            commands::invite::invite_code_in_clipboard,
            commands::system::save_picture_as,
            commands::system::update_delta_stage,
            commands::system::media_ready,
            commands::system::media_fetch,
            commands::system::music_tracks,
            commands::system::open_music_folder,
            commands::system::music_add,
            commands::system::music_remove,
            commands::system::download_mc_music,
            commands::system::ui_sounds,
            commands::system::download_ui_sounds,
            commands::system::breaking_stages,
            commands::content::list_mods,
            commands::content::toggle_mod,
            commands::content::disable_mods_named,
            commands::content::restore_removed_deps,
            commands::content::settle_build_deps,
            commands::content::undo_mod_swaps,
            commands::content::delete_mod,
            commands::profiles::delete_profile,
            commands::profiles::rename_profile,
            commands::profiles::set_profile_loader,
            commands::profiles::open_profile_folder,
            commands::accounts::discord_presence,
            commands::accounts::discord_status,
            commands::accounts::discord_reconnect,
            commands::accounts::discord_clear,
            commands::content::install_content,
            commands::content::catalog_install,
            commands::content::catalog_install_plan,
            commands::content::list_content,
            commands::content::dep_plan,
            commands::content::install_dep_items,
            commands::content::audit_deps,
            commands::content::scan_content_local,
            commands::content::scan_content,
            commands::content::toggle_content,
            commands::content::mod_dependents,
            commands::content::keep_mods_off,
            commands::content::bisect_status,
            commands::content::bisect_start,
            commands::content::bisect_answer,
            commands::content::bisect_verify,
            commands::content::bisect_finish,
            commands::content::delete_content,
            commands::launch::list_logs,
            commands::launch::read_log,
            commands::profiles::duplicate_profile,
            commands::profiles::save_profile_settings,
            commands::profiles::set_profile_java_major,
            commands::profiles::set_profile_java_vendor,
            commands::profiles::horizon_state,
            commands::profiles::horizon_state_for,
            commands::profiles::set_horizon,
            commands::profiles::horizon_mods_state,
            commands::profiles::horizon_mod_install,
            commands::profiles::horizon_mod_remove,
            commands::profiles::horizon_java_once,
            commands::profiles::linux_tools_state,
            commands::profiles::set_linux_tools,
            commands::profiles::list_build_templates,
            commands::profiles::save_build_template,
            commands::profiles::delete_build_template,
            commands::profiles::apply_build_template,
            commands::profiles::import_packwiz,
            commands::profiles::packwiz_check,
            commands::profiles::packwiz_update,
            commands::profiles::set_pack_visibility,
            commands::profiles::load_profile_settings,
            commands::profiles::set_profile_gpu,
            commands::profiles::set_profile_cds,
            commands::milli::milli_files_list,
            commands::milli::milli_files_read,
            commands::milli::milli_files_write,
            commands::milli::milli_note_read,
            commands::milli::milli_note_write,
            commands::milli::milli_snapshot,
            commands::milli::milli_snapshots,
            commands::milli::milli_snapshot_restore,
            commands::milli::milli_snapshot_delete,
            commands::milli::milli_world_backups,
            commands::milli::apply_milli_options,
            commands::profiles::gpu_switch_supported,
            commands::profiles::skin_mod_state,
            commands::profiles::set_skin_mod,
            commands::profiles::fps_boost_state,
            commands::profiles::set_fps_boost,
            commands::profiles::shaders_state,
            commands::profiles::set_shaders,
            commands::profiles::gfx_preset_state,
            commands::profiles::apply_gfx_preset,
            commands::profiles::revert_gfx_preset,
            commands::profiles::choose_gfx_preset,
            commands::profiles::gfx_unchosen_builds,
            commands::profiles::gpu_driver_issue,
            commands::profiles::shared_pack_sync,
            commands::profiles::create_build_shortcut,
            commands::profiles::shortcut_trusted,
            commands::profiles::common_share_state,
            commands::profiles::set_common_share,
            commands::profiles::modpack_contents,
            commands::profiles::catalog_pack_contents,
            commands::profiles::install_server_pack_file,
            commands::profiles::install_server_mod_file,
            commands::profiles::scan_imports,
            commands::profiles::pick_import_dir,
            commands::profiles::tlauncher_nick,
            commands::profiles::import_instance,
            commands::profiles::import_extras,
            commands::profiles::plan_moves,
            commands::profiles::move_instance,
            commands::profiles::move_blockers,
            commands::profiles::close_move_sources,
            commands::profiles::import_pack_file,
            commands::profiles::import_dropped_pack,
            commands::accounts::ms_device_start,
            commands::accounts::ms_device_poll,
            commands::accounts::ms_session_commit,
            commands::accounts::ms_session_refresh,
            commands::accounts::ms_session_validate,
            commands::accounts::ms_session_forget,
            commands::accounts::accounts_load,
            commands::accounts::accounts_sync,
            commands::accounts::mc_textures,
            commands::accounts::ms_profile,
            commands::accounts::ms_set_cape,
            commands::accounts::ms_upload_skin,
            commands::accounts::ms_reset_skin,
            commands::launch::list_worlds,
            commands::launch::list_servers,
            commands::launch::add_server,
            commands::launch::remove_server,
            commands::launch::pin_server_dat,
            commands::launch::unpin_server_dat,
            commands::launch::unpin_paid_server_dat,
            commands::launch::forget_auto_servers,
            commands::launch::write_visuals_preset,
            commands::launch::quick_play,
            commands::profiles::set_profile_icon,
            commands::profiles::pick_profile_cover,
            commands::profiles::pick_cover_image,
            commands::profiles::clear_profile_cover,
            commands::content::check_updates,
            commands::content::update_content,
            commands::content::content_versions,
            commands::content::set_content_version,
            commands::content::update_all,
            commands::content::set_content_locked,
            commands::content::set_content_tags,
            commands::content::content_tags,
            commands::profiles::dismiss_embedded_jars,
            commands::profiles::list_build_files,
            commands::profiles::reveal_build_file,
            commands::profiles::reveal_saved_file,
            commands::profiles::delete_build_file,
            commands::content::add_local_file,
            commands::content::pick_content_files,
            commands::content::export_mrpack,
            commands::content::export_pack,
            commands::content::world_datapacks,
            commands::content::set_world_datapack,
            commands::content::delete_world_datapack,
            commands::content::add_datapack_to_world,
            commands::content::scan_pack_safety,
            commands::content::quarantine_packs,
            commands::content::ftb_search,
            commands::content::ftb_install,
            commands::content::ftb_check_update,
            commands::content::ftb_update,
            commands::content::hosting_send_build,
            commands::content::install_version,
            commands::content::cf_search,
            commands::content::cf_install,
            commands::content::cf_project,
            commands::content::cf_files,
            commands::content::cf_install_world,
            commands::content::install_catalog_file,
            commands::content::list_world_installs,
            commands::content::active_installs,
            commands::content::cancel_install,
            commands::content::pause_install,
            commands::launch::delete_world,
            commands::launch::detect_java,
            commands::launch::test_java,
            commands::launch::pick_java_path,
            commands::launch::default_java,
            commands::launch::set_default_java,
            commands::launch::java_majors,
            commands::launch::download_java_runtime,
            commands::launch::list_java_runtimes,
            commands::launch::remove_java_runtime,
            commands::launch::get_playtime,
            commands::launch::get_play_stats,
            commands::launch::label_server,
            commands::launch::share_log,
            commands::launch::backup_world,
            commands::launch::list_backups,
            commands::profiles::open_screenshots,
            commands::profiles::count_screenshots,
            commands::profiles::set_profile_group,
            commands::profiles::get_profile_groups,
            commands::profiles::modpack_versions,
            commands::profiles::update_modpack,
            commands::profiles::modpack_info,
            commands::profiles::list_screenshots,
            commands::accounts::millida_api,
            commands::accounts::millida_upload_raw,
            commands::accounts::millida_login_poll,
            commands::accounts::millida_logout,
            commands::accounts::session_status,
            commands::accounts::api_reachability,
            commands::accounts::set_local_skin,
            commands::accounts::skin_diagnose,
            commands::accounts::list_textures,
            commands::accounts::save_texture,
            commands::accounts::fetch_texture,
            commands::accounts::export_png,
            commands::accounts::delete_texture,
            commands::accounts::set_texture_slim,
            commands::accounts::rename_texture,
            commands::accounts::head_avatar,
            commands::hosting::host_console_start,
            commands::hosting::host_console_stop,
            commands::hosting::host_download,
            commands::hosting::host_upload,
            commands::launch::ping_server,
            commands::launch::repair_profile,
            commands::system::cache_size,
            commands::system::clear_cache,
            commands::system::free_disk_space,
            commands::system::disk_usage,
            commands::system::clean_old_logs,
            commands::system::is_flatpak,
            commands::system::update_fallback_check,
            commands::system::update_notes,
            commands::system::update_fallback_stage,
            commands::system::update_staged,
            commands::system::update_fallback_run,
            commands::system::update_stable_return_stage,
            commands::system::show_after_update,
            commands::system::retry_gpu,
            commands::system::update_undone,
            commands::system::frontend_ready,
            commands::system::window_carry_put,
            commands::system::tray_available,
            commands::system::hide_to_tray,
            commands::system::main_window_visible,
            commands::system::show_from_tray,
            commands::system::set_restore_on_exit,
            commands::system::unload_main_window,
            commands::system::take_window_resume,
            commands::system::remember_beat,
            commands::system::realtime_beat,
            commands::system::set_tray_last_build,
            commands::system::ui_prefs,
            commands::system::set_ui_pref,
            commands::overlay::overlay_state,
            commands::overlay::overlay_set_enabled,
            commands::overlay::overlay_notify,
            commands::overlay::overlay_set_toasts,
            commands::overlay::overlay_set_card_ms,
            commands::overlay::overlay_toast,
            commands::overlay::overlay_hide,
            commands::overlay::overlay_autostart_off,
            commands::overlay::overlay_ready,
            commands::overlay::overlay_cleared,
            commands::rewind::rewind_state,
            commands::rewind::rewind_set_settings,
            commands::rewind::rewind_clips,
            commands::moments::moment_prepare,
            commands::moments::moment_put,
            commands::rewind::rewind_delete_clip,
            commands::rewind::rewind_open_folder,
            commands::rewind::rewind_change_folder,
            commands::rewind::rewind_reveal_clip,
            commands::overlay::overlay_hit_areas,
            commands::overlay::overlay_open,
            commands::overlay::realtime_relay,
            commands::overlay::realtime_relay_state,
            commands::system::dedupe_scan,
            commands::system::dedupe_run,
            commands::system::dedupe_gc,
            commands::content::scan_mod_safety,
            commands::content::threats_read,
            commands::content::scan_picked_files,
            commands::content::quarantine_mods,
            commands::launch::world_details,
            commands::launch::rename_world,
            commands::launch::duplicate_world,
            commands::launch::export_world,
            commands::launch::import_world,
            commands::launch::restore_world_backup,
            commands::launch::delete_world_backup,
            commands::launch::open_world_folder,
            commands::launch::apply_crash_fix,
            commands::launch::game_notice,
            commands::launch::game_log_snapshot,
            commands::launch::ram_check,
            commands::launch::mods_set,
            commands::launch::seed_video_options,
            commands::launch::tune_profile,
            commands::launch::set_auto_tune,
            commands::launch::auto_tune_global,
            commands::launch::set_auto_tune_global,
            commands::launch::set_profile_ram,
            commands::profiles::screenshot_gallery,
            commands::profiles::delete_screenshot,
            commands::profiles::save_screenshot_as,
            commands::profiles::share_screenshot,
            commands::profiles::share_profile,
            commands::profiles::unshare_profile,
            commands::profiles::pack_preview,
            commands::profiles::install_shared_pack,
            commands::profiles::cloud_status,
            commands::profiles::cloud_push,
            commands::profiles::cloud_pull,
            commands::profiles::cloud_forget,
            commands::world_backups::world_autobackup,
            commands::world_backups::set_world_autobackup,
            commands::world_backups::cloud_backups_status,
            commands::world_backups::cloud_backup_upload,
            commands::world_backups::cloud_backup_restore,
            commands::world_backups::cloud_backup_delete,
            commands::world_backups::cloud_backup_cancel,
            commands::party_voice::party_voice_join,
            commands::party_voice::party_voice_leave,
            commands::party_voice::party_voice_transmit,
            commands::party_voice::party_voice_deafen,
            commands::party_voice::party_voice_members,
            commands::party_voice::party_voice_bind,
            commands::party_voice::party_voice_audio,
            commands::party_voice::party_voice_volume
        ])
        .build(context)
        .expect("error while running tauri application")
        .run(|app, event| on_run_event(app, &event));
}

#[cfg(test)]
mod tests {
    /// Every permission the main window is allowed to hold. Adding an entry here
    /// is a deliberate act: read the failure message in `capabilities_are_pinned`
    /// before touching this list.
    const ALLOWED_PERMISSIONS: &[&str] = &[
        "core:event:allow-listen",
        "core:event:allow-unlisten",
        "core:window:allow-minimize",
        "core:window:allow-toggle-maximize",
        "core:window:allow-internal-toggle-maximize",
        "core:window:allow-close",
        "core:window:allow-destroy",
        "core:window:allow-start-dragging",
        // Linux draws resize cursors on the frameless window edges only while it is not maximized.
        "core:window:allow-is-maximized",
        // Interface size in Settings: zooming the webview reflows the layout, CSS zoom on the root did not.
        "core:webview:allow-set-webview-zoom",
        "updater:allow-check",
        "updater:allow-download",
        "updater:allow-install",
        "deep-link:allow-get-current",
        "clipboard-manager:allow-write-text",
        "process:allow-restart",
        "process:allow-exit",
        // Все собственные команды ядра (build.rs, AppManifest): только главное окно.
        "main-commands",
    ];

    /// Namespaces that only ever exist to move secret material around. A Tauri
    /// command carrying one of these in its name is reachable from JavaScript,
    /// so it hands the vault to anyone who lands an XSS in the webview.
    const VAULT_NOUNS: &[&str] = &["secret", "vault", "keyring", "keychain", "credential"];

    /// Accessors that turn a token-shaped name into a read/write of the vault.
    /// `token` alone is fine (`ms_token_expiry`), `token_get` is not.
    const TOKEN_ACCESSORS: &[&str] =
        &["get", "read", "all", "many", "list", "dump", "export", "copy", "reveal", "show"];

    fn capabilities_json() -> serde_json::Value {
        let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities/default.json"));
        serde_json::from_str(raw).expect("capabilities/default.json must be valid JSON")
    }

    /// The overlay is a second window over a running game. It holds no window
    /// controls and no plugin access on purpose: everything it can do goes
    /// through the app's own commands, which the core validates itself.
    /// overlay-commands — узкий набор из build.rs (OVERLAY_COMMANDS), а не все команды.
    const OVERLAY_PERMISSIONS: &[&str] =
        &["core:event:allow-listen", "core:event:allow-unlisten", "overlay-commands"];

    fn overlay_capabilities_json() -> serde_json::Value {
        let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities/overlay.json"));
        serde_json::from_str(raw).expect("capabilities/overlay.json must be valid JSON")
    }

    #[test]
    fn overlay_capabilities_are_pinned() {
        let caps = overlay_capabilities_json();
        let actual: Vec<String> = caps["permissions"]
            .as_array()
            .expect("capabilities/overlay.json must contain a \"permissions\" array")
            .iter()
            .map(|p| p.as_str().expect("permissions must be plain strings").to_string())
            .collect();
        assert_eq!(
            actual, OVERLAY_PERMISSIONS,
            "the overlay window's permission set changed. It sits on top of the game and is the              easiest window to reach, so anything granted here should be argued for first."
        );
        let windows: Vec<String> = caps["windows"]
            .as_array()
            .expect("capabilities/overlay.json must name its windows")
            .iter()
            .map(|w| w.as_str().unwrap_or_default().to_string())
            .collect();
        assert_eq!(windows, vec!["overlay".to_string()], "this capability must not reach the main window");
    }

    fn registered_commands() -> Vec<String> {
        let src = include_str!("lib.rs");
        let start = src
            .find("generate_handler![")
            .expect("lib.rs must register its commands through tauri::generate_handler!");
        let body = &src[start + "generate_handler![".len()..];
        let end = body
            .find(']')
            .expect("the generate_handler! list must be closed with ']'");
        body[..end]
            .split(',')
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with("//"))
            .filter_map(|path| path.rsplit("::").next())
            .map(str::to_string)
            .collect()
    }

    fn looks_like_vault_access(command: &str) -> bool {
        let name = command.to_ascii_lowercase();
        if VAULT_NOUNS.iter().any(|noun| name.contains(noun)) {
            return true;
        }
        name.contains("token") && TOKEN_ACCESSORS.iter().any(|verb| name.contains(verb))
    }

    #[test]
    fn capabilities_are_pinned() {
        let caps = capabilities_json();
        let actual: Vec<String> = caps["permissions"]
            .as_array()
            .expect("capabilities/default.json must contain a \"permissions\" array")
            .iter()
            .map(|p| {
                p.as_str()
                    .expect("permissions must be plain strings, not scoped objects")
                    .to_string()
            })
            .collect();

        let added: Vec<&String> =
            actual.iter().filter(|p| !ALLOWED_PERMISSIONS.contains(&p.as_str())).collect();
        let removed: Vec<&&str> = ALLOWED_PERMISSIONS
            .iter()
            .filter(|p| !actual.iter().any(|a| a == *p))
            .collect();

        assert!(
            added.is_empty(),
            "capabilities/default.json grants permissions that this test does not know about: \
             {added:?}. The main window deliberately lists individual permissions instead of \
             `core:default`, because every permission the webview holds is reachable from \
             JavaScript — an XSS in the webview inherits the whole set. If the new permission is \
             genuinely needed, add it to ALLOWED_PERMISSIONS in src/lib.rs together with the \
             reason it is needed; do not widen the file back to `core:default`.",
        );
        assert!(
            removed.is_empty(),
            "capabilities/default.json no longer grants {removed:?}, which this test still expects. \
             Dropping a permission is fine and welcome — just delete it from ALLOWED_PERMISSIONS in \
             src/lib.rs so the pinned list keeps describing reality.",
        );
    }

    #[test]
    fn capabilities_never_use_the_default_permission_set() {
        let caps = capabilities_json();
        let raw = caps["permissions"].to_string();
        assert!(
            !raw.contains("core:default"),
            "capabilities/default.json pulls in `core:default`, which re-enables the full core \
             command surface (window, path, app, resources, webview) for the frontend. The window \
             is expected to hold only the {} permissions it actually uses.",
            ALLOWED_PERMISSIONS.len(),
        );
    }

    #[test]
    fn no_command_exposes_the_secret_vault() {
        let leaking: Vec<String> =
            registered_commands().into_iter().filter(|c| looks_like_vault_access(c)).collect();
        assert!(
            leaking.is_empty(),
            "these Tauri commands look like direct access to the secret vault: {leaking:?}. \
             Anything in generate_handler! can be invoked from the webview, so such a command \
             lets any XSS read or overwrite stored tokens. Secrets must stay inside Rust: expose \
             a command that performs the authenticated action (see millida_api_auth) instead of \
             one that returns the secret value.",
        );
    }

    #[test]
    fn command_list_is_actually_parsed() {
        let commands = registered_commands();
        assert!(
            commands.len() > 50,
            "only {} commands were parsed out of generate_handler! in lib.rs, which means the \
             parser in registered_commands() no longer matches the source layout — \
             no_command_exposes_the_secret_vault would then pass without checking anything.",
            commands.len(),
        );
        assert!(
            commands.iter().any(|c| c == "app_version"),
            "the well-known command `app_version` is missing from the parsed list, so \
             registered_commands() is reading the wrong text.",
        );
    }

    #[test]
    fn vault_access_heuristic_catches_the_removed_commands() {
        for name in ["secret_get", "secret_get_many", "secret_set", "secret_delete", "vault_dump", "get_keyring_entry", "token_get_all"] {
            assert!(
                looks_like_vault_access(name),
                "the heuristic must flag `{name}`; otherwise no_command_exposes_the_secret_vault \
                 would let it back into generate_handler! unnoticed.",
            );
        }
        for name in ["app_version", "millida_api", "ms_session_refresh", "list_profiles", "head_avatar"] {
            assert!(
                !looks_like_vault_access(name),
                "the heuristic flags the legitimate command `{name}`; it is too broad and would \
                 block ordinary work.",
            );
        }
    }

    fn app_config() -> serde_json::Value {
        let raw = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/tauri.conf.json"));
        serde_json::from_str::<serde_json::Value>(raw)
            .expect("tauri.conf.json must stay valid JSON")["app"]
            .clone()
    }

    #[test]
    fn webview_cannot_reach_the_ipc_bridge_globally() {
        assert_eq!(
            app_config()["withGlobalTauri"],
            serde_json::Value::Bool(false),
            "withGlobalTauri exposes the whole IPC bridge as window.__TAURI__, so any injected \
             script reaches every command. The frontend imports what it needs from @tauri-apps \
             packages instead.",
        );
    }

    #[test]
    fn csp_still_blocks_injected_and_remote_scripts() {
        let csp = app_config()["security"]["csp"].clone();
        let list = |key: &str| -> Vec<String> {
            csp[key]
                .as_array()
                .unwrap_or(&vec![])
                .iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        };
        let scripts = list("script-src");
        assert_eq!(
            scripts,
            vec!["'self'".to_string(), "blob:".to_string()],
            "script-src must stay exactly 'self' and blob:. blob: carries the website screens, which \
             remoteUi.ts imports only after their Ed25519 signature and sha256 check out; \
             'unsafe-inline' or 'unsafe-eval' would let injected markup run, and a remote origin \
             would let unchecked code be loaded from the network.",
        );
        assert_eq!(
            list("frame-src"),
            vec!["https://www.youtube-nocookie.com".to_string(), "https://w.soundcloud.com".to_string()],
            "frame-src is exactly the two music and trailer players. A frame from any other origin \
             is a page the launcher does not control drawn inside its window, and a wildcard would \
             let injected markup send data out through a frame address.",
        );
        for key in ["object-src", "frame-ancestors", "form-action"] {
            assert_eq!(
                list(key),
                vec!["'none'".to_string()],
                "{key} must stay 'none'; widening it reopens a path for embedded or exfiltrating \
                 content.",
            );
        }
        assert_eq!(
            list("base-uri"),
            vec!["'self'".to_string()],
            "base-uri must stay 'self', otherwise injected markup can retarget every relative URL.",
        );
    }

    #[test]
    fn asset_protocol_scope_is_granted_at_runtime_only() {
        let scope = app_config()["security"]["assetProtocol"]["scope"].clone();
        assert_eq!(
            scope,
            serde_json::json!([]),
            "the static asset scope must stay empty. Runtime grants (see allow_assets) cover \
             media directories only; a wildcard such as $HOME/** would let an XSS read the whole \
             home directory.",
        );
    }

    type CompositingCase<'a> = (bool, Option<&'a str>, Option<&'a str>, Option<&'a str>, crate::AppImageWaylandFix, &'a str);

    #[test]
    fn appimage_on_wayland_prefers_xwayland_over_software_compositing() {
        use crate::AppImageWaylandFix::{None as Keep, SoftwareCompositing, XWayland};
        let cases: &[CompositingCase] = &[
            (true, Some("wayland-1"), Some(":0"), None, XWayland, "AppImage on KDE/Hyprland/CachyOS with XWayland: no black window and GPU compositing kept"),
            (true, Some("wayland-1"), None, None, SoftwareCompositing, "no XWayland: software compositing is the only way to get a picture"),
            (true, Some("wayland-1"), Some(" "), None, SoftwareCompositing, "a blank DISPLAY is no X server"),
            (true, Some("wayland-0"), Some(":0"), Some("wayland,x11"), SoftwareCompositing, "Wayland preferred by the user still renders through Wayland"),
            (true, Some("wayland-1"), Some(":0"), Some("x11"), Keep, "XWayland chosen by the user already renders fine and keeps WebGL"),
            (true, None, Some(":0"), None, Keep, "X11 session keeps WebGL"),
            (true, Some(""), Some(":0"), None, Keep, "an empty WAYLAND_DISPLAY is not a Wayland session"),
            (false, Some("wayland-1"), Some(":0"), None, Keep, "deb/rpm use the host WebKit and keep native Wayland"),
        ];
        for (appimage, wayland, display, backend, expected, why) in cases {
            assert_eq!(
                crate::appimage_wayland_fix(*appimage, *wayland, *display, *backend),
                *expected,
                "appimage={appimage} WAYLAND_DISPLAY={wayland:?} DISPLAY={display:?} GDK_BACKEND={backend:?}: {why}. \
                 Software compositing renders the whole UI on the CPU and lags; leaving the AppImage \
                 on native Wayland with GPU compositing shows a black window.",
            );
        }
    }

    #[test]
    fn nvidia_explicit_sync_is_off_only_on_nvidia_wayland() {
        let cases: &[(bool, Option<&str>, bool, &str)] = &[
            (true, Some("wayland-1"), true, "NVIDIA on Hyprland: the Error 71 case the Flatpak users fixed by hand"),
            (true, None, false, "NVIDIA on X11 has no explicit sync to turn off"),
            (true, Some(""), false, "an empty WAYLAND_DISPLAY is not a Wayland session"),
            (false, Some("wayland-1"), false, "Mesa drivers ignore the NVIDIA variable; leave the environment alone"),
        ];
        for &(nvidia, wayland, expected, why) in cases {
            assert_eq!(crate::needs_nv_explicit_sync_off(nvidia, wayland), expected, "nvidia={nvidia} wayland={wayland:?}: {why}");
        }
    }

    #[test]
    fn webkit_renderer_avoids_the_null_backing_store_and_blank_windows() {
        use crate::WebkitRenderer::{DmabufOverSharedMemory, Untouched};
        let cases: &[(bool, bool, bool, crate::WebkitRenderer, &str)] = &[
            (true, false, false, DmabufOverSharedMemory, "AppImage on Mesa: renderer off crashed at start (Intel UHD, Manjaro)"),
            (true, true, false, DmabufOverSharedMemory, "AppImage on NVIDIA: renderer off crashed, GPU buffers stayed black"),
            (false, true, false, DmabufOverSharedMemory, "system WebKit on NVIDIA: GPU buffers are grey, renderer off is see-through on Wayland"),
            (false, false, false, Untouched, "deb/rpm/Flatpak on Mesa keep the fast GPU path"),
            (true, true, true, Untouched, "a renderer variable set by the user wins"),
            (false, true, true, Untouched, "a renderer variable set by the user wins outside the AppImage too"),
        ];
        for (appimage, nvidia, user, expected, why) in cases {
            assert_eq!(&crate::webkit_renderer(*appimage, *nvidia, *user), expected, "appimage={appimage} nvidia={nvidia} user={user}: {why}");
        }
    }

    #[test]
    fn only_the_version_that_crashed_paints_on_the_cpu() {
        let cpu = crate::paints_on_cpu;
        assert!(cpu(Some("2.34.0\n"), "2.34.0", false), "the next start of the version that crashed");
        assert!(!cpu(Some("2.33.1"), "2.34.0", false), "a new version tries the GPU again");
        assert!(!cpu(None, "2.34.0", false), "a computer without a crash keeps the GPU");
        assert!(!cpu(Some("2.34.0"), "2.34.0", true), "a variable set by the user wins");
    }

    #[test]
    fn an_update_from_an_older_launcher_does_not_keep_the_renderer_off() {
        let old = crate::left_by_an_older_launcher;
        assert!(old(Some("1"), Some("1"), true), "both variables come from the launcher that installed the update");
        assert!(!old(Some("1"), None, true), "the player turned the renderer off");
        assert!(!old(None, Some("1"), true), "nothing to undo");
        assert!(!old(Some("1"), Some("1"), false), "an older launcher never sets them without NVIDIA");
    }

    #[test]
    fn the_appimage_loads_only_its_own_gio_modules() {
        let bundled = "/tmp/.mount_MilliX/usr/lib/x86_64-linux-gnu/gio/modules";
        let extra = format!("{bundled}:/usr/lib/x86_64-linux-gnu/gio/modules");
        let tls = |dir: &str| dir == bundled;
        let pick = |appimage, set, appdir: Option<&str>, extra: Option<&str>| crate::appimage_gio_module_dir(appimage, set, appdir, extra, tls);
        assert_eq!(pick(true, false, Some("/tmp/.mount_MilliX"), Some(&extra)).as_deref(), Some(bundled), "Ubuntu 24.04: host gvfs stays out");
        assert_eq!(pick(true, false, Some("/tmp/.mount_MilliX/"), Some(&extra)).as_deref(), Some(bundled));
        assert_eq!(pick(false, false, Some("/tmp/.mount_MilliX"), Some(&extra)), None, "deb/rpm use the host GLib with the host modules");
        assert_eq!(pick(true, true, Some("/tmp/.mount_MilliX"), Some(&extra)), None, "a GIO_MODULE_DIR set by the user wins");
        assert_eq!(pick(true, false, Some("/tmp/.mount_MilliX"), Some("/usr/lib/x86_64-linux-gnu/gio/modules")), None, "never a host folder");
        let no_tls = crate::appimage_gio_module_dir(true, false, Some("/tmp/.mount_MilliX"), Some(&extra), |_| false);
        assert_eq!(no_tls, None, "a bundle without the TLS module keeps the host's, or https in WebKit dies");
    }

    #[test]
    fn the_appimage_gtk_starts_without_the_hosts_gtk_modules() {
        let cases: &[(bool, Option<&str>, bool, &str)] = &[
            (true, Some("colorreload-gtk-module:window-decorations-gtk-module"), true, "Plasma under the AppImage: host modules stay out of the bundled GTK"),
            (false, Some("colorreload-gtk-module"), false, "deb/rpm use the host GTK, which the modules are built for"),
            (true, None, false, "nothing to drop"),
            (true, Some("  "), false, "an empty list is left as it is"),
        ];
        for &(appimage, modules, expected, why) in cases {
            assert_eq!(crate::appimage_drops_gtk_modules(appimage, modules), expected, "{why}");
        }
    }

    #[test]
    fn colrv1_fonts_are_rejected_only_in_the_appimage_and_never_over_the_users_config() {
        let cases: &[(bool, bool, bool, bool, &str)] = &[
            (true, false, true, true, "AppImage on Fedora: the bundled WebKit aborts on Noto-COLRv1.ttf"),
            (false, false, true, false, "deb/rpm use the host WebKit, which renders COLRv1"),
            (true, true, true, false, "a FONTCONFIG_FILE or FONTCONFIG_PATH set by the user wins"),
            (true, false, false, false, "without the host fonts.conf the replacement would leave the launcher with no fonts"),
        ];
        for &(appimage, user_fontconfig, system_config, expected, why) in cases {
            assert_eq!(
                crate::needs_colrv1_fonts_rejected(appimage, user_fontconfig, system_config),
                expected,
                "appimage={appimage} user_fontconfig={user_fontconfig} system_config={system_config}: {why}",
            );
        }
    }

    #[test]
    fn colrv1_free_fontconfig_keeps_the_host_fonts_and_drops_only_colrv1_files() {
        let conf = crate::colrv1_free_fontconfig(crate::SYSTEM_FONTCONFIG);
        assert!(
            conf.contains("<include>/etc/fonts/fonts.conf</include>"),
            "FONTCONFIG_FILE replaces the whole configuration; without the host include the launcher loses every font:\n{conf}",
        );
        assert!(
            conf.contains("<rejectfont>\n      <glob>*COLRv1*</glob>\n    </rejectfont>"),
            "the COLRv1 files must be rejected, or the web process aborts on the first emoji:\n{conf}",
        );
        assert_eq!(conf.matches("<glob>").count(), 1, "only COLRv1 files may be rejected:\n{conf}");
    }

    /// directory -> verdict. The vault lives directly under data_dir() and
    /// imports land under game_root(), so granting either root to `asset://`
    /// hands the webview the tokens and every copied file.
    #[test]
    fn asset_dirs_never_include_a_vault_or_game_root() {
        let data = crate::engine::data_dir();
        let forbidden = [data.clone(), crate::engine::game_root(), data.join("..")];
        for dir in crate::asset_dirs() {
            for bad in &forbidden {
                assert_ne!(
                    &dir, bad,
                    "{} is served over asset://; secrets.bin, device.key and imported files sit \
                     under it and would become readable from the webview.",
                    dir.display(),
                );
            }
            assert!(
                dir.starts_with(&data),
                "{} is outside data_dir(); the asset scope must not reach arbitrary paths.",
                dir.display(),
            );
        }
    }
}
