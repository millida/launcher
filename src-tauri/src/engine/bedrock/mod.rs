use crate::engine::*;
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::process::{Command, Output};
use std::time::Duration;
use tauri::AppHandle;

const STORE_PRODUCT: &str = "9NBLGGH2JHXJ";
const PACKAGE: &str = "Microsoft.MinecraftUWP";
const PACKAGE_PROBE: &str = "Get-AppxPackage -Name Microsoft.MinecraftUWP | Select-Object -ExpandProperty Name";
const GDK_EXE: &str = "XboxGames\\Minecraft for Windows\\Content\\Minecraft.Windows.exe";
const INSTALL_JOB: &str = "bedrock";
const WINGET_ALREADY_INSTALLED: i32 = -1978335189;
const ADD_BEFORE_JOIN: Duration = Duration::from_millis(400);
const HOST_MAX: usize = 253;
const ENTITLEMENTS: &str = "https://api.minecraftservices.com/entitlements/mcstore";
const JAVA_RIGHTS: &[&str] = &["product_minecraft", "game_minecraft"];
const GAME_PASS_RIGHTS: &[&str] = &["game_pass_pc", "game_pass_ultimate"];

#[derive(Serialize)]
pub struct BedrockState {
    pub installed: bool,
    pub supported: bool,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BedrockInstall {
    Installed,
    Store,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BedrockOwnership {
    Owned,
    NotOwned,
    SignedOut,
    Unavailable,
}

pub async fn bedrock_ownership(account_id: &str) -> Result<BedrockOwnership, String> {
    let Some(token) = mc_token(account_id) else {
        return Ok(BedrockOwnership::SignedOut);
    };
    let r = client().get(ENTITLEMENTS).bearer_auth(&token).send().await.map_err(|e| net_err(&e))?;
    if r.status().as_u16() == 401 {
        return Ok(BedrockOwnership::SignedOut);
    }
    if !r.status().is_success() {
        return Ok(BedrockOwnership::Unavailable);
    }
    let entitlements: Value = r.json().await.map_err(|e| e.to_string())?;
    Ok(if owns_bedrock(&entitlements) { BedrockOwnership::Owned } else { BedrockOwnership::NotOwned })
}

fn owns_bedrock(entitlements: &Value) -> bool {
    entitlements["items"].as_array().is_some_and(|items| {
        items.iter().filter_map(|i| i["name"].as_str()).map(str::to_ascii_lowercase).any(|n| {
            n.contains("bedrock") || JAVA_RIGHTS.contains(&n.as_str()) || GAME_PASS_RIGHTS.iter().any(|g| n.contains(*g))
        })
    })
}

pub fn bedrock_state() -> BedrockState {
    let supported = cfg!(target_os = "windows");
    BedrockState { installed: supported && bedrock_installed(), supported }
}

pub fn bedrock_launch() -> Result<(), String> {
    open_in_bedrock("minecraft://")
}

pub fn bedrock_join(host: &str, port: u16) -> Result<(), String> {
    let host = host.trim();
    if !server_host_ok(host) || port == 0 {
        return Err("Неверный адрес сервера".into());
    }
    open_in_bedrock(&add_server_uri(host, port))?;
    std::thread::sleep(ADD_BEFORE_JOIN);
    open_in_bedrock(&bedrock_join_uri(host, port))
}

pub async fn bedrock_install(app: AppHandle) -> Result<BedrockInstall, String> {
    windows_only()?;
    let job = Job::start(INSTALL_JOB, "Minecraft Bedrock")?;
    let res = install_from_store(&app, &job).await;
    job.finish(&app, res)
}

fn windows_only() -> Result<(), String> {
    if cfg!(target_os = "windows") {
        Ok(())
    } else {
        Err("Minecraft Bedrock есть только на Windows".into())
    }
}

fn open_in_bedrock(uri: &str) -> Result<(), String> {
    windows_only()?;
    tauri_plugin_opener::open_url(uri, None::<&str>).map_err(|e| format!("Bedrock не открылся: {}", e))
}

fn server_host_ok(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= HOST_MAX
        && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && !host.starts_with(['.', '-'])
}

fn bedrock_join_uri(host: &str, port: u16) -> String {
    format!("minecraft://connect?serverUrl={}&serverPort={}", host, port)
}

fn add_server_uri(host: &str, port: u16) -> String {
    format!("minecraft://?addExternalServer={}|{}:{}", host, host, port)
}

fn store_page_uri() -> String {
    format!("ms-windows-store://pdp/?productid={}", STORE_PRODUCT)
}

async fn install_from_store(app: &AppHandle, job: &Job) -> Result<BedrockInstall, String> {
    job.not_pausable();
    job.emit(app, 5.0, "Ставим через Microsoft Store");
    let out = tauri::async_runtime::spawn_blocking(winget_install).await.map_err(|e| e.to_string())?;
    job.check()?;
    if out.is_ok_and(|o| winget_done(o.status.code(), &String::from_utf8_lossy(&o.stdout))) {
        job.emit(app, 100.0, "Готово");
        return Ok(BedrockInstall::Installed);
    }
    tauri_plugin_opener::open_url(store_page_uri(), None::<&str>).map_err(|e| format!("Microsoft Store не открылся: {}", e))?;
    Ok(BedrockInstall::Store)
}

fn winget_install() -> std::io::Result<Output> {
    let mut cmd = Command::new("winget");
    cmd.args([
        "install",
        "--id",
        STORE_PRODUCT,
        "--source",
        "msstore",
        "--exact",
        "--silent",
        "--accept-package-agreements",
        "--accept-source-agreements",
        "--disable-interactivity",
    ]);
    quiet(&mut cmd).output()
}

fn winget_done(code: Option<i32>, stdout: &str) -> bool {
    let text = stdout.to_lowercase();
    code == Some(0)
        || code == Some(WINGET_ALREADY_INSTALLED)
        || text.contains("already installed")
        || text.contains("уже установлен")
}

fn bedrock_installed() -> bool {
    ('C'..='H').map(|d| PathBuf::from(format!("{}:\\{}", d, GDK_EXE))).any(|exe| exe.is_file()) || package_registered()
}

fn package_registered() -> bool {
    let Some(root) = std::env::var_os("SystemRoot") else { return false };
    let shell = PathBuf::from(root).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");
    let mut cmd = Command::new(shell);
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", PACKAGE_PROBE]);
    quiet(&mut cmd).output().is_ok_and(|o| lists_package(&String::from_utf8_lossy(&o.stdout)))
}

fn lists_package(probe: &str) -> bool {
    probe.lines().any(|l| l.trim().eq_ignore_ascii_case(PACKAGE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_hosts_reach_the_bedrock_link() {
        let cases: &[(&str, bool, &str)] = &[
            ("play.example.net", true, "an ordinary server name joins"),
            ("mc-1.example.net", true, "digits and dashes inside a name are fine"),
            ("a|b", false, "| splits the add-server entry into a name and an address"),
            ("a&b", false, "& would start a parameter of its own in the connect link"),
            ("a?b", false, "? would start a query of its own in the connect link"),
            ("a b", false, "a space breaks the link"),
            ("", false, "an empty host connects nowhere"),
            ("-x.example.net", false, "a leading dash is not a host name"),
            (".example.net", false, "a leading dot is not a host name"),
            ("play.example.net&serverPort=1", false, "a host must not override the port"),
        ];
        for (host, ok, why) in cases {
            assert_eq!(server_host_ok(host), *ok, "{host:?}: {why}");
        }
        assert!(!server_host_ok(&"a".repeat(HOST_MAX + 1)), "a name longer than DNS allows is not a host");
    }

    #[test]
    fn links_carry_exactly_the_host_and_port() {
        assert_eq!(
            bedrock_join_uri("play.example.net", 19132),
            "minecraft://connect?serverUrl=play.example.net&serverPort=19132"
        );
        assert_eq!(
            add_server_uri("play.example.net", 19132),
            "minecraft://?addExternalServer=play.example.net|play.example.net:19132"
        );
        assert_eq!(store_page_uri(), "ms-windows-store://pdp/?productid=9NBLGGH2JHXJ");
    }

    #[test]
    fn a_bad_address_never_opens_the_game() {
        assert!(bedrock_join("x.example.net|y", 19132).is_err(), "a host with | must be refused before any link opens");
        assert!(bedrock_join("x.example.net?y", 19132).is_err(), "a host with ? must be refused before any link opens");
        assert!(bedrock_join("play.example.net", 0).is_err(), "port 0 is no server");
    }

    #[test]
    fn winget_outcome_decides_between_play_and_the_store_page() {
        let cases: &[(Option<i32>, &str, bool, &str)] = &[
            (Some(0), "Successfully installed", true, "a clean install"),
            (Some(WINGET_ALREADY_INSTALLED), "", true, "already installed and nothing newer is a success"),
            (Some(1), "Found an existing package already installed.", true, "the English already-installed answer"),
            (Some(1), "Найден существующий пакет, уже установлен.", true, "the Russian already-installed answer"),
            (Some(1), "No package found matching input criteria.", false, "the Store did not hand out the game: open its page"),
            (None, "", false, "winget killed or missing: open the Store page"),
        ];
        for (code, out, ok, why) in cases {
            assert_eq!(winget_done(*code, out), *ok, "{why}");
        }
    }

    #[test]
    fn bedrock_rights_are_read_from_the_mojang_entitlements() {
        let rights = |names: &[&str]| serde_json::json!({ "items": names.iter().map(|n| serde_json::json!({ "name": n, "signature": "x" })).collect::<Vec<_>>() });
        let cases: &[(Value, bool, &str)] = &[
            (rights(&["product_minecraft_bedrock", "game_minecraft_bedrock"]), true, "Bedrock bought on its own"),
            (rights(&["product_minecraft", "game_minecraft"]), true, "a Java owner has Bedrock for PC since the 07.06.2022 bundle"),
            (rights(&["game_minecraft"]), true, "either Java right alone is the bundle"),
            (rights(&["product_game_pass_pc"]), true, "PC Game Pass includes Java and Bedrock"),
            (rights(&["product_game_pass_ultimate"]), true, "Ultimate includes PC Game Pass"),
            (rights(&["PRODUCT_MINECRAFT_BEDROCK"]), true, "names are compared without case"),
            (rights(&["product_dungeons", "product_legends"]), false, "spin-offs are not Minecraft"),
            (rights(&["product_minecraft_trial"]), false, "a trial is not the game"),
            (rights(&[]), false, "no rights at all"),
            (serde_json::json!({}), false, "an answer without items"),
            (serde_json::json!({ "items": [{ "name": 7 }, { "id": "product_minecraft" }] }), false, "malformed items grant nothing"),
        ];
        for (answer, owned, why) in cases {
            assert_eq!(owns_bedrock(answer), *owned, "{why}");
        }
    }

    #[test]
    fn ownership_answers_the_webview_understands() {
        let as_text = |o: BedrockOwnership| serde_json::to_value(o).unwrap_or_default();
        assert_eq!(as_text(BedrockOwnership::Owned), "owned");
        assert_eq!(as_text(BedrockOwnership::NotOwned), "not_owned");
        assert_eq!(as_text(BedrockOwnership::SignedOut), "signed_out");
        assert_eq!(as_text(BedrockOwnership::Unavailable), "unavailable");
        assert_eq!(serde_json::to_value(BedrockInstall::Store).unwrap_or_default(), "store");
    }

    #[test]
    fn package_probe_finds_only_bedrock() {
        assert!(lists_package("Microsoft.MinecraftUWP\r\n"));
        assert!(!lists_package(""), "no output means the package is not registered");
        assert!(!lists_package("Microsoft.MinecraftEducationEdition\r\n"), "Education is another game");
    }
}
