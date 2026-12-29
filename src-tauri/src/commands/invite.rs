// A friend's invite code waiting in the clipboard on the very first start.

/// The alphabet of the service's codes (friend-referral.rules.ts): no 0, 1, I and O.
fn code_shape(s: &str) -> bool {
    s.len() == 8 && s.bytes().all(|b| (b.is_ascii_uppercase() && !matches!(b, b'I' | b'O')) || matches!(b, b'2'..=b'9'))
}

/// The code when the text is nothing but a friend's link or the code itself. Anything else, however alike, is not ours
/// to read.
fn invite_code_in(text: &str) -> Option<String> {
    let text = text.trim();
    if code_shape(text) {
        return Some(text.to_string());
    }
    if text.len() > 300 || text.contains(char::is_whitespace) {
        return None;
    }
    let url = url::Url::parse(text).ok()?;
    let code = match (url.scheme(), url.host_str()?) {
        ("https", "millida.net" | "www.millida.net") => url.query_pairs().find(|(k, _)| k == "ref")?.1.into_owned(),
        ("millida", "invite") => url.path().trim_matches('/').to_string(),
        _ => return None,
    }
    .to_ascii_uppercase();
    code_shape(&code).then_some(code)
}

/// Asked once, by the first start. The window gets a code or nothing: the text itself stays in the core and is written
/// nowhere. macOS shows its own «wants to paste» question for a read nobody asked for, so it is not read there.
#[tauri::command]
pub async fn invite_code_in_clipboard(app: tauri::AppHandle) -> Option<String> {
    if cfg!(target_os = "macos") {
        return None;
    }
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let text = super::blocking(move || app.clipboard().read_text().ok()).await.ok()??;
    invite_code_in(&text)
}

#[cfg(test)]
mod tests {
    use super::invite_code_in;

    #[test]
    fn only_a_friends_code_leaves_the_clipboard() {
        let cases: &[(&str, Option<&str>, &str)] = &[
            ("K7M2QX9R", Some("K7M2QX9R"), "the code itself"),
            (" K7M2QX9R\n", Some("K7M2QX9R"), "copied with the line end"),
            ("https://millida.net/?ref=K7M2QX9R", Some("K7M2QX9R"), "the link the launcher gives out"),
            ("https://millida.net/en?utm_source=tg&ref=k7m2qx9r", Some("K7M2QX9R"), "another page, other marks, lower case"),
            ("millida://invite/K7M2QX9R", Some("K7M2QX9R"), "the deep link"),
            ("k7m2qx9r", None, "bare lower case may be anyone's password"),
            ("K7M2QX9", None, "too short"),
            ("K7M2QX90", None, "0 is not in the alphabet"),
            ("заходи K7M2QX9R", None, "a message is not a code"),
            ("https://millida.net/?ref=steve", None, "an author's name is not a friend's code"),
            ("https://evil.com/?ref=K7M2QX9R", None, "another site"),
            ("https://millida.net.evil.com/?ref=K7M2QX9R", None, "our name in front of another site"),
            ("", None, "empty"),
        ];
        for (text, want, why) in cases {
            assert_eq!(invite_code_in(text).as_deref(), *want, "{why}");
        }
    }
}
