// Picking another version of an installed mod: list of project files from Modrinth/CurseForge/the catalog, and swapping the file. The old version is deleted after the new one is in place.
use super::mod_swaps::{keep_before, note_swap};
use crate::engine::*;
use serde_json::Value;
use std::path::PathBuf;

/// One file of a mod's project that this build can load.
#[derive(Clone, serde::Serialize)]
pub struct VersionChoice {
    pub id: String,
    pub number: String,
    /// release | beta | alpha
    pub channel: String,
    pub date: String,
    pub current: bool,
}

/// A candidate with the raw catalogue record it came from, so a pick installs
/// exactly the file that was listed.
struct Candidate {
    choice: VersionChoice,
    raw: Value,
    native: bool,
}

fn newest_in_range<'a>(list: &'a [Candidate], range: &str, game_version: &str) -> Option<&'a Candidate> {
    let fits = |c: &&Candidate| number_in_range(&c.choice.number, range, game_version);
    list.iter().filter(|c| c.native).find(fits).or_else(|| list.iter().find(fits))
}

fn cf_id(project_id: &str) -> Option<u32> {
    project_id.strip_prefix("cf:").and_then(|s| s.parse().ok())
}

/// A mod put into the build from the Millida catalogue. Its files are resolved
/// by our catalogue API, keyed by catalogue file id, not by a Modrinth project:
/// sending its id to the Modrinth version endpoint is the «millida:cosmetica»
/// 404 the crash doctor used to show. Such a mod is updated by reinstalling it
/// from the catalogue, so a version switch here is refused rather than guessed.
pub(crate) fn is_catalog_project(project_id: &str) -> bool {
    project_id.starts_with("millida:")
}

/// Catalogue ids are short alphanumeric tokens (Modrinth) or numbers
/// (CurseForge). Anything else never reaches a URL.
fn version_id_ok(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

fn sourced_entry(profile: &str, kind: &str, file_name: &str) -> Result<ContentEntry, String> {
    let file_name = safe_file_name(file_name)?;
    load_content_manifest(profile)
        .into_iter()
        .find(|e| e.kind == kind && e.file_name == file_name && !e.project_id.is_empty())
        .ok_or_else(|| "У этого файла нет источника — версию меняют только у модов с Modrinth или CurseForge".to_string())
}

fn cf_channel(release_type: u64) -> &'static str {
    match release_type {
        2 => "beta",
        3 => "alpha",
        _ => "release",
    }
}

/// Files of `project_id` the build can load, newest first.
async fn candidates(ctx: &Ctx, project_id: &str, current: &str) -> Result<Vec<Candidate>, String> {
    if is_catalog_project(project_id) {
        return Err("Мод из каталога Millida так не обновить — переустанови его со страницы в каталоге".into());
    }
    if let Some(mod_id) = cf_id(project_id) {
        let lt = if ctx.kind == "mod" { cf_loader_type(&ctx.loader_id) } else { 0 };
        let files = cf_files_for(mod_id, &ctx.game_version, lt).await?;
        return Ok(files
            .into_iter()
            .filter(|f| cf_file_fits(f, &ctx.game_version, &ctx.loaders, &ctx.bridge))
            .map(|f| {
                let id = f["id"].as_u64().unwrap_or(0).to_string();
                let native = cf_file_fits(&f, &ctx.game_version, &ctx.loaders, &[]);
                Candidate {
                    choice: VersionChoice {
                        current: id == current,
                        number: f["displayName"].as_str().unwrap_or("").to_string(),
                        channel: cf_channel(f["releaseType"].as_u64().unwrap_or(1)).into(),
                        date: f["fileDate"].as_str().unwrap_or("").to_string(),
                        id,
                    },
                    raw: f,
                    native,
                }
            })
            .collect());
    }
    let versions = project_versions(project_id).await?;
    Ok(versions
        .into_iter()
        .filter(|v| fits_build(v, &ctx.game_version, &ctx.loaders, &ctx.bridge))
        .map(|v| {
            let id = v["id"].as_str().unwrap_or("").to_string();
            let native = version_fits(&v, &ctx.game_version, &ctx.loaders);
            Candidate {
                choice: VersionChoice {
                    current: id == current,
                    number: v["version_number"].as_str().unwrap_or("").to_string(),
                    channel: v["version_type"].as_str().unwrap_or("release").to_string(),
                    date: v["date_published"].as_str().unwrap_or("").to_string(),
                    id,
                },
                raw: v,
                native,
            }
        })
        .collect())
}

/// Every file of this mod's project built for the game version and loader of
/// the build, newest first, the installed one marked.
pub async fn content_versions(profile: String, kind: String, file_name: String) -> Result<Vec<VersionChoice>, String> {
    let entry = sourced_entry(&profile, &kind, &file_name)?;
    let ctx = ctx_of(&profile, &kind);
    let list = candidates(&ctx, &entry.project_id, &entry.version_id).await?;
    Ok(list.into_iter().map(|c| c.choice).collect())
}

/// The part of a catalogue version number that is the mod's own version:
/// «mc1.20.1-0.5.8-fabric» and «jei-1.20.1-forge-15.3.0.4» carry the game
/// version and loader next to it, and only one token is what a loader compares.
pub(crate) fn number_in_range(number: &str, range: &str, game_version: &str) -> bool {
    let range = range.trim();
    if range.is_empty() || range == "*" {
        return true;
    }
    let tokens: Vec<&str> = number.split(['-', '+', ' ', '_']).map(|t| t.trim_start_matches(['v', 'V'])).collect();
    tokens
        .iter()
        .enumerate()
        .filter(|(_, t)| t.starts_with(|c: char| c.is_ascii_digit()) && **t != game_version)
        .any(|(i, t)| {
            // «mc26.3-0.9.3-beta.5-fabric»: an addon pinned to that beta asks for `=0.9.3-beta.5`, which «0.9.3» alone never equals.
            let with_pre_release = tokens.get(i + 1).filter(|next| is_pre_release(next)).map(|next| format!("{}-{}", t, next));
            version_satisfies(t, range) || with_pre_release.is_some_and(|v| version_satisfies(&v, range))
        })
}

/// Removes the staged download on every way out except a successful rename.
struct Staged(PathBuf);

impl Drop for Staged {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

struct NewFile<'a> {
    name: String,
    urls: Vec<String>,
    sum: Sum<'a>,
    sha1: &'a str,
    size: Option<u64>,
    print: Option<u32>,
}

/// Puts the new file in place of the old one. The download goes to a hidden
/// file next to the mods, is checked against the catalogue digest, and only
/// then takes the name — the old jar is removed after that, never before, so a
/// failed download leaves the build exactly as it was.
async fn swap_file(profile: &str, kind: &str, old: &str, new: NewFile<'_>) -> Result<String, String> {
    let dir = profile_dir(profile).join(content_dir(kind));
    let old = safe_file_name(old)?;
    let name = safe_file_name(&new.name)?;
    let old_on = safe_child(&dir, &old)?;
    let old_off = safe_child(&dir, &format!("{}.disabled", old))?;
    let was_disabled = old_off.exists() && !old_on.exists();
    let target = safe_child(&dir, &if was_disabled { format!("{}.disabled", name) } else { name.clone() })?;
    let stage = Staged(safe_child(&dir, &format!(".{}.millida-new", name))?);
    let _ = std::fs::remove_file(&stage.0);
    let linked = !new.sha1.is_empty() && link_from_store(new.sha1, &stage.0, new.size) && print_checked(new.print, &stage.0).await.is_ok();
    if !linked {
        let mut last = String::from("у файла нет ссылки на загрузку");
        let mut done = false;
        for u in &new.urls {
            match download_checked_cancellable(u, &stage.0, Some(new.sum), new.size, None).await {
                Ok(()) => match print_checked(new.print, &stage.0).await {
                    Ok(()) => {
                        done = true;
                        break;
                    }
                    Err(e) => last = e,
                },
                Err(e) => last = e,
            }
        }
        if !done {
            return Err(format!("{} не скачался, сборка не тронута: {}", name, last));
        }
    }
    assert_not_running(profile, "смени версию ещё раз")?;
    std::fs::rename(&stage.0, &target).map_err(|e| format!("Не удалось поставить {} — закрой игру и повтори: {}", name, e))?;
    if !new.sha1.is_empty() {
        adopt_to_store(&target, new.sha1);
    }
    if name != old {
        for stale in [old_on, old_off] {
            if stale.exists() && stale != target {
                // Deletes the old mod file from the same modpack after the swap.
                std::fs::remove_file(&stale)
                    .map_err(|e| format!("Новая версия {} встала, но старый файл {} не удалился — удали его вручную: {}", name, old, e))?;
            }
        }
    }
    Ok(name)
}

async fn install_candidate(profile: &str, kind: &str, entry: &ContentEntry, c: &Candidate) -> Result<String, String> {
    keep_before(profile, kind, entry);
    if cf_id(&entry.project_id).is_some() {
        let v = &cf_with_digest(&c.raw).await;
        let name = safe_file_name(v["fileName"].as_str().ok_or("нет имени файла")?)?;
        let sha1 = cf_sha1(v);
        if sha1.is_empty() {
            return Err(format!("CurseForge не дал контрольную сумму {} — такой файл лаунчер не ставит", name));
        }
        let urls = cf_file_urls(v, &name);
        let size = cf_file_length(v);
        let installed = swap_file(profile, kind, &entry.file_name, NewFile { name, urls, sum: Sum::Sha1(&sha1), sha1: &sha1, size, print: cf_print(v) }).await?;
        record(profile, kind, entry, &installed, ContentEntry {
            version_id: c.choice.id.clone(),
            version_number: c.choice.number.clone(),
            download_url: cf_file_urls(v, &installed).into_iter().next().unwrap_or_default(),
            sha1: sha1.clone(),
            sha512: String::new(),
            file_size: size.unwrap_or(0),
            ..entry.clone()
        });
        return Ok(installed);
    }
    let v = &c.raw;
    let file = v["files"]
        .as_array()
        .and_then(|fs| fs.iter().find(|f| f["primary"] == true).or_else(|| fs.first()))
        .ok_or("Файл не найден")?;
    let name = safe_file_name(file["filename"].as_str().ok_or("нет имени файла")?)?;
    let sha512 = file["hashes"]["sha512"].as_str().unwrap_or("");
    let sha1 = file["hashes"]["sha1"].as_str().unwrap_or("");
    let sum = if !sha512.is_empty() {
        Sum::Sha512(sha512)
    } else if !sha1.is_empty() {
        Sum::Sha1(sha1)
    } else {
        return Err(format!("Modrinth не дал контрольную сумму {} — такой файл лаунчер не ставит", name));
    };
    let url = file["url"].as_str().unwrap_or("").to_string();
    let size = file["size"].as_u64();
    let installed = swap_file(profile, kind, &entry.file_name, NewFile { name, urls: vec![url.clone()], sum, sha1, size, print: None }).await?;
    record(profile, kind, entry, &installed, ContentEntry {
        version_id: c.choice.id.clone(),
        version_number: c.choice.number.clone(),
        download_url: url,
        sha1: sha1.to_string(),
        sha512: sha512.to_string(),
        file_size: size.unwrap_or(0),
        ..entry.clone()
    });
    Ok(installed)
}

fn record(profile: &str, kind: &str, old: &ContentEntry, installed: &str, mut next: ContentEntry) {
    if installed != old.file_name {
        manifest_remove(profile, kind, &old.file_name);
    }
    next.kind = kind.to_string();
    next.file_name = installed.to_string();
    note_swap(profile, kind, old, &next);
    manifest_upsert(profile, next);
}

fn pinned_refusal(profile: &str, ctx: &Ctx, entry: &ContentEntry) -> Result<(), String> {
    if fabric_api_pinned(profile, &ctx.bridge, &entry.project_id) {
        return Err("Fabric API этой сборки закреплён под неё — его версию менять нельзя".into());
    }
    Ok(())
}

/// Replaces an installed mod with another file of the same project. Only a
/// file listed for this build is accepted: the id is looked up among the
/// project's own files, so neither another project nor a jar for another game
/// version can come in through it.
pub async fn set_content_version(profile: String, kind: String, file_name: String, version_id: String) -> Result<String, String> {
    if !version_id_ok(&version_id) {
        return Err("Некорректная версия".into());
    }
    assert_not_running(&profile, "смени версию ещё раз")?;
    let entry = sourced_entry(&profile, &kind, &file_name)?;
    if entry.version_id == version_id {
        return Ok(entry.file_name);
    }
    let ctx = ctx_of(&profile, &kind);
    pinned_refusal(&profile, &ctx, &entry)?;
    let list = candidates(&ctx, &entry.project_id, &entry.version_id).await?;
    let pick = list
        .iter()
        .find(|c| c.choice.id == version_id)
        .ok_or("Эта версия не подходит к сборке — выбери другую из списка")?;
    install_candidate(&profile, &kind, &entry, pick).await
}

/// Puts the newest file of this mod that fits the build and `range` — the
/// version a loader asked for. `*` means «any file for this build», which is
/// how a mod built for another game version is brought to this one. The range
/// is narrowed by what the other mods of the build ask of this one; when no
/// file suits them all, the mods asking for another version move instead.
/// Returns every swap made as (old file, new file).
pub(crate) async fn set_content_version_in_range(profile: &str, kind: &str, file_name: &str, range: &str) -> Result<Vec<(String, String)>, String> {
    match move_content_to_range(profile, kind, file_name, range).await? {
        VersionMove::Swapped(swaps) => Ok(swaps),
        VersionMove::AlreadyNewest(why) => Err(why),
    }
}

pub(crate) enum VersionMove {
    Swapped(Vec<(String, String)>),
    AlreadyNewest(String),
}

pub(crate) async fn move_content_to_range(profile: &str, kind: &str, file_name: &str, range: &str) -> Result<VersionMove, String> {
    assert_not_running(profile, "повтори починку")?;
    let from_our_catalogue = sourced_entry(profile, kind, file_name).ok().filter(|e| is_catalog_project(&e.project_id));
    let moved = move_sourced_to_range(profile, kind, file_name, range).await;
    // The file stayed: it is still the one our catalogue put in.
    if let (Some(entry), false) = (from_our_catalogue, matches!(moved, Ok(VersionMove::Swapped(_)))) {
        manifest_upsert(profile, entry);
    }
    moved
}

/// Whether the mod in `file_name` has another file that meets `range` and what the rest of the build asks of it. Nothing is
/// moved here: the launch does that and tells the player which mod changed its version.
pub(crate) async fn has_version_in_range(profile: &str, file_name: &str, range: &str) -> bool {
    let Ok(entry) = listed_entry(profile, "mod", file_name).await else { return false };
    let ctx = ctx_of(profile, "mod");
    if pinned_refusal(profile, &ctx, &entry).is_err() {
        return false;
    }
    let range = range_with_build_demands(profile, &entry.file_name, range).await;
    let Ok(list) = candidates(&ctx, &entry.project_id, &entry.version_id).await else { return false };
    newest_in_range(&list, &range, &ctx.game_version).is_some_and(|c| !c.choice.current)
}

/// The manifest entry of a file whose other versions can be listed.
async fn listed_entry(profile: &str, kind: &str, file_name: &str) -> Result<ContentEntry, String> {
    match sourced_entry(profile, kind, file_name) {
        Ok(entry) if !is_catalog_project(&entry.project_id) => return Ok(entry),
        Ok(_) => find_source_again(profile, kind, file_name).await,
        // The mod came with an imported pack or by hand: the catalogues know the file by its hash.
        Err(_) => find_sources(profile, kind, std::slice::from_ref(&file_name.to_string())).await,
    }
    sourced_entry(profile, kind, file_name)
}

async fn move_sourced_to_range(profile: &str, kind: &str, file_name: &str, range: &str) -> Result<VersionMove, String> {
    let entry = listed_entry(profile, kind, file_name).await?;
    let ctx = ctx_of(profile, kind);
    pinned_refusal(profile, &ctx, &entry)?;
    let title = if entry.title.is_empty() { entry.file_name.clone() } else { entry.title.clone() };
    let range = if kind == "mod" { range_with_build_demands(profile, &entry.file_name, range).await } else { range.to_string() };
    let list = candidates(&ctx, &entry.project_id, &entry.version_id).await?;
    let Some(pick) = newest_in_range(&list, &range, &ctx.game_version) else {
        let no_version = format!("У «{}» нет версии под эту сборку, которая подошла бы ({}) — отключи мод", title, range);
        return if kind == "mod" { refit_dependents(profile, &ctx, &entry.file_name, no_version).await.map(VersionMove::Swapped) } else { Err(no_version) };
    };
    if pick.choice.current {
        return Ok(VersionMove::AlreadyNewest(format!("«{}» уже стоит в подходящей версии — новее под эту сборку нет, отключи мод", title)));
    }
    let installed = install_candidate(profile, kind, &entry, pick).await?;
    Ok(VersionMove::Swapped(vec![(entry.file_name, installed)]))
}

/// A mod put back to an earlier file: its name now, and the version it was.
pub(crate) struct SteppedBack {
    pub file: String,
    pub was: String,
}

/// Puts back a mod that refuses `beside` as it is: to the version `beside` was published with, or else to
/// the last release before the installed one. `asked` is what the rest of the build wants of the mod.
pub(crate) async fn step_back(profile: &str, file_name: &str, beside: &str, asked: &str) -> Result<SteppedBack, String> {
    assert_not_running(profile, "повтори починку")?;
    if sourced_entry(profile, "mod", beside).is_err() {
        find_sources(profile, "mod", std::slice::from_ref(&beside.to_string())).await;
    }
    let entry = listed_entry(profile, "mod", file_name).await?;
    let ctx = ctx_of(profile, "mod");
    pinned_refusal(profile, &ctx, &entry)?;
    let list = candidates(&ctx, &entry.project_id, &entry.version_id).await?;
    let made_with = published_with(profile, beside, &entry.project_id).await;
    let pick = earlier(&list, made_with.as_deref(), asked, &ctx.game_version)
        .ok_or_else(|| format!("нет версии под эту сборку{}", if asked == "*" { String::new() } else { format!(" в диапазоне {}", asked) }))?;
    let was = entry.version_id.clone();
    Ok(SteppedBack { file: install_candidate(profile, "mod", &entry, pick).await?, was })
}

/// The version of `project` that the installed file `holder` names in its own catalogue record.
async fn published_with(profile: &str, holder: &str, project: &str) -> Option<String> {
    let holder = sourced_entry(profile, "mod", holder).ok()?;
    if cf_id(&holder.project_id).is_some() || is_catalog_project(&holder.project_id) || holder.version_id.is_empty() {
        return None;
    }
    let version = bulk_versions(std::slice::from_ref(&holder.version_id)).await.remove(&holder.version_id)?;
    mr_deps(&version).into_iter().find(|d| d.project_id == project && !d.version_id.is_empty()).map(|d| d.version_id)
}

fn earlier<'a>(list: &'a [Candidate], made_with: Option<&str>, asked: &str, game_version: &str) -> Option<&'a Candidate> {
    let fits = |c: &&Candidate| !c.choice.current && number_in_range(&c.choice.number, asked, game_version);
    let named = made_with.and_then(|id| list.iter().filter(fits).find(|c| c.choice.id == id));
    named.or_else(|| {
        let at = list.iter().position(|c| c.choice.current)?;
        list[at + 1..].iter().filter(fits).find(|c| c.native && c.choice.channel == "release")
    })
}

/// Moves the mods whose requirement `file_name` does not meet to their newest
/// file that takes the version installed. `no_version` is the answer when
/// nothing in the build asks for another version, or the asking mod has no
/// catalogue source to pick a file from.
async fn refit_dependents(profile: &str, ctx: &Ctx, file_name: &str, no_version: String) -> Result<Vec<(String, String)>, String> {
    let dependents = unmet_dependents(profile, file_name).await;
    if !dependents.is_empty() {
        find_sources(profile, "mod", &dependents).await;
    }
    let manifest = load_content_manifest(profile);
    let mut swaps: Vec<(String, String)> = vec![];
    for file in dependents {
        let Some(dependent) = manifest
            .iter()
            .find(|e| e.kind == "mod" && e.file_name == file && !e.project_id.is_empty() && cf_id(&e.project_id).is_none() && !is_catalog_project(&e.project_id))
        else {
            return Err(no_version);
        };
        if is_content_locked(profile, &dependent.kind, &dependent.project_id, &dependent.file_name) {
            return Err(format!("{}: {}", dependent.title, "Версия этого файла закреплена — сними замок, чтобы обновить"));
        }
        let versions = project_versions(&dependent.project_id).await?;
        let Some(newest) = versions
            .iter()
            .find(|v| v["version_type"].as_str() != Some("alpha") && fits_build(v, &ctx.game_version, &ctx.loaders, &ctx.bridge))
        else {
            return Err(no_version);
        };
        let installed = apply_update(profile, "mod", &file, newest).await?;
        swaps.push((file, installed));
    }
    if swaps.is_empty() { Err(no_version) } else { Ok(swaps) }
}

/// The newest file of a Modrinth project that fits the build and `range`, for
/// a dependency the loader said is missing.
pub(crate) async fn version_for_dependency(ctx: &Ctx, project: &str, range: &str) -> Result<String, String> {
    let list = candidates(ctx, project, "").await?;
    newest_in_range(&list, range, &ctx.game_version)
        .map(|c| c.choice.id.clone())
        .ok_or_else(|| format!("нет версии под эту сборку{}", if range == "*" { String::new() } else { format!(" в диапазоне {}", range) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The pairs behind most of the «another version is needed» crashes of the last week of 2026, against the real lists.
    #[tokio::test]
    #[ignore = "hits the network"]
    async fn the_catalogue_has_a_sodium_for_the_mods_that_pin_it() {
        for (game, asked, newest_is_not_it) in [
            ("1.21.11", "=0.8.4 || =0.8.6 || =0.8.7 || =0.8.11 || =0.8.12", true),
            ("1.21.11", "=0.8.11 || =0.8.12", true),
            ("26.3", ">=0.9.3-", false),
        ] {
            let ctx = Ctx { profile: String::new(), kind: "mod".into(), game_version: game.into(), loader_id: "fabric".into(), loaders: vec!["fabric".into()], bridge: vec![] };
            let range = plain_fabric_range(asked);
            let list = candidates(&ctx, "sodium", "").await.expect("the list of Sodium");
            let pick = newest_in_range(&list, &range, game).unwrap_or_else(|| panic!("{game}: nothing for {asked}"));
            println!("{game} {asked} → {}", pick.choice.number);
            assert_eq!(list[0].choice.id != pick.choice.id, newest_is_not_it, "{game}: {}", pick.choice.number);
        }
    }

    fn candidate(number: &str, native: bool) -> Candidate {
        Candidate {
            choice: VersionChoice { id: number.into(), number: number.into(), channel: "release".into(), date: String::new(), current: false },
            raw: Value::Null,
            native,
        }
    }

    /// Sodium for 26.2 on 24.12.2026, and Iris 1.11.4 that was published with 0.9.2.
    #[test]
    fn a_mod_goes_back_to_what_the_other_was_made_with() {
        let list = |current: &str| {
            [("mc26.2-0.9.4-fabric", "release"), ("mc26.2-0.9.4-beta.1-fabric", "beta"), ("mc26.2-0.9.2-fabric", "release"), ("mc26.2-0.9.0-fabric", "release")]
                .map(|(number, channel)| {
                    let mut c = candidate(number, true);
                    c.choice.channel = channel.into();
                    c.choice.current = number == current;
                    c
                })
        };
        let (new, old, first) = ("mc26.2-0.9.4-fabric", "mc26.2-0.9.2-fabric", "mc26.2-0.9.0-fabric");
        let cases = [
            (new, Some(first), "*", Some(first), "the version named by the other mod, even if a later one is there"),
            (new, None, "*", Some(old), "nothing named: the last release, not a beta"),
            (new, Some("gone"), "*", Some(old), "the named version is not for this build"),
            (new, Some(first), ">=0.9.2", Some(old), "another mod of the build wants at least 0.9.2"),
            (new, None, ">=0.9.4", None, "another mod needs the new one: nothing is moved"),
            (first, None, "*", None, "already the oldest"),
        ];
        for (current, made_with, asked, want, why) in cases {
            let list = list(current);
            assert_eq!(earlier(&list, made_with, asked, "26.2").map(|c| c.choice.id.as_str()), want, "{why}");
        }
    }

    #[test]
    fn a_bridged_file_is_taken_only_when_the_loader_has_none() {
        let list = vec![candidate("1.21.1-3.9.6-fabric", false), candidate("1.21-2.30.2-neoforge", true), candidate("1.21-2.28.0-neoforge", true)];
        assert_eq!(newest_in_range(&list, ">=2.29.0", "1.21.1").map(|c| c.choice.number.as_str()), Some("1.21-2.30.2-neoforge"));
        assert_eq!(newest_in_range(&list, ">=3.0", "1.21.1").map(|c| c.choice.number.as_str()), Some("1.21.1-3.9.6-fabric"));
        assert!(newest_in_range(&list, ">=4.0", "1.21.1").is_none());
    }

    /// catalogue version number, range -> fits. The number carries the game
    /// version and the loader next to the mod version; a wrong answer installs
    /// a file the loader refuses again, or refuses one that fits.
    #[test]
    fn the_mod_version_is_read_out_of_the_catalogue_number() {
        let cases: [(&str, &str, bool, &str); 13] = [
            ("mc26.3-0.9.3-beta.5-fabric", "=0.9.3-beta.5+mc26.3", true, "Reese's Sodium Options 2.2.6-beta.4 is pinned to exactly this Sodium beta"),
            ("mc26.3-0.9.3-beta.4-fabric", "=0.9.3-beta.5+mc26.3", false, "the beta before it is another version"),
            ("mc26.3-0.9.3-beta.5-fabric", ">=0.9.3-beta.3", true, "Better Block Entities 1.4.1 takes any beta from the third on"),
            ("mc26.3-0.9.2-fabric", ">=0.9.3-beta.3", false, "the release before those betas is below the floor"),
            ("mc1.20.1-0.5.8-fabric", ">=0.5.8", true, "Sodium на Modrinth: версия игры спереди"),
            ("mc1.20.1-0.5.3-fabric", ">=0.5.8", false, "та же запись, но версия ниже требования"),
            ("0.5.11+mc1.20.1", ">=0.5.8 <0.6", true, "версия с метаданными сборки"),
            ("jei-1.20.1-forge-15.3.0.4", ">=15.2", true, "имя файла CurseForge"),
            ("1.20.1-0.3", ">=1.20", false, "версия игры в номере не засчитывается за версию мода"),
            ("v2.3.0", "=2.3.0", true, "префикс v"),
            ("Beta 7", "*", true, "любая версия"),
            ("1.0.0-beta.3", ">=1.0", true, "пре-релиз читается по числовой части"),
            ("release", ">=1.0", false, "в номере нет версии — не угадываем"),
        ];
        for (number, range, want, why) in cases {
            assert_eq!(number_in_range(number, range, "1.20.1"), want, "{} / {}: {}", number, range, why);
        }
    }

    /// id -> accepted. The id goes into a catalogue URL; a path or a query
    /// string must never get there.
    #[test]
    fn only_catalogue_shaped_ids_reach_a_url() {
        let cases: [(&str, bool, &str); 6] = [
            ("AANobbMI", true, "Modrinth"),
            ("5012345", true, "CurseForge"),
            ("", false, "пусто"),
            ("../../v2/project", false, "путь"),
            ("abc?x=1", false, "запрос"),
            ("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", false, "слишком длинный"),
        ];
        for (id, want, why) in cases {
            assert_eq!(version_id_ok(id), want, "{}: {}", id, why);
        }
    }

    /// project id -> is it a catalogue mod. A wrong «false» lets a catalogue id
    /// reach the Modrinth version endpoint as a slug — the «millida:cosmetica»
    /// 404 on the crash dialog. A wrong «true» would hide a real Modrinth mod
    /// from the version switch.
    #[test]
    fn catalogue_mods_are_not_resolved_through_modrinth() {
        let cases: [(&str, bool, &str); 5] = [
            ("millida:cosmetica", true, "мод из каталога Millida — версии резолвит наш API"),
            ("AANobbMI", false, "id Modrinth"),
            ("cf:238222", false, "CurseForge резолвится своей веткой, а не как каталог"),
            ("sodium", false, "slug Modrinth"),
            ("", false, "пусто — не каталог"),
        ];
        for (id, want, why) in cases {
            assert_eq!(is_catalog_project(id), want, "{}: {}", id, why);
        }
    }
}
