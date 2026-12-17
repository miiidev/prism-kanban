use keyring::Entry;
use rusqlite::{params, Connection, OptionalExtension};

use crate::models::{AiSettingsView, ProviderCapabilities, SaveAiSettingsInput};

const KEYRING_SERVICE: &str = "prism-kanban";

pub fn default_model_for_provider(provider: &str) -> &'static str {
    match provider {
        "openai" => "gpt-4o-mini",
        "anthropic" => "claude-sonnet-4-20250514",
        "custom" => "llama3.2",
        _ => "gemini-2.5-flash",
    }
}

pub fn provider_capabilities(provider: &str) -> ProviderCapabilities {
    match provider {
        "gemini" => ProviderCapabilities {
            vision: true,
            pdf: true,
            audio: true,
        },
        "anthropic" => ProviderCapabilities {
            vision: true,
            pdf: true,
            audio: false,
        },
        _ => ProviderCapabilities {
            vision: true,
            pdf: false,
            audio: false,
        },
    }
}

fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT value FROM app_settings WHERE key = ?1",
        params![key],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn keyring_entry(provider: &str) -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, &format!("api_key_{provider}"))
        .map_err(|e| format!("Credential Manager unavailable: {e}"))
}

pub fn read_api_key(provider: &str) -> Option<String> {
    let entry = keyring_entry(provider).ok()?;
    match entry.get_password() {
        Ok(pw) if !pw.trim().is_empty() => Some(pw),
        _ => None,
    }
}

fn mask_key(key: &str) -> String {
    let trimmed = key.trim();
    if trimmed.len() <= 8 {
        return "••••••••".to_string();
    }
    let prefix: String = trimmed.chars().take(6).collect();
    let suffix: String = trimmed.chars().rev().take(4).collect::<String>().chars().rev().collect();
    format!("{prefix}••••••••••••••••••••••••{suffix}")
}

pub fn get_ai_settings(conn: &Connection) -> Result<AiSettingsView, String> {
    let provider = get_setting(conn, "ai_provider")?.unwrap_or_else(|| "gemini".to_string());
    let model_id = get_setting(conn, "ai_model")?
        .unwrap_or_else(|| default_model_for_provider(&provider).to_string());
    let base_url = get_setting(conn, "ai_base_url")?.filter(|s| !s.trim().is_empty());
    let theme = get_setting(conn, "theme")?.unwrap_or_else(|| "dark".to_string());

    let raw_key = read_api_key(&provider);
    let has_api_key = raw_key.is_some();
    let key_hint = raw_key.as_deref().map(mask_key);

    Ok(AiSettingsView {
        provider,
        model_id,
        base_url,
        has_api_key,
        key_hint,
        theme,
    })
}

pub fn save_ai_settings(conn: &Connection, input: SaveAiSettingsInput) -> Result<AiSettingsView, String> {
    let provider = input.provider.trim().to_lowercase();
    if !matches!(provider.as_str(), "gemini" | "openai" | "anthropic" | "custom") {
        return Err("Unsupported AI provider".into());
    }
    let model = if input.model_id.trim().is_empty() {
        default_model_for_provider(&provider).to_string()
    } else {
        input.model_id.trim().to_string()
    };

    set_setting(conn, "ai_provider", &provider)?;
    set_setting(conn, "ai_model", &model)?;
    set_setting(
        conn,
        "ai_base_url",
        input.base_url.as_deref().unwrap_or("").trim(),
    )?;

    if let Some(key) = input.api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            let entry = keyring_entry(&provider)?;
            entry
                .set_password(trimmed)
                .map_err(|e| format!("Failed to save key to Windows Credential Manager: {e}"))?;
        }
    }

    get_ai_settings(conn)
}

pub fn delete_api_key(conn: &Connection, provider: &str) -> Result<AiSettingsView, String> {
    let entry = keyring_entry(provider)?;
    let _ = entry.delete_credential();
    get_ai_settings(conn)
}

pub fn save_theme(conn: &Connection, theme: &str) -> Result<(), String> {
    let clean = if theme == "light" { "light" } else { "dark" };
    set_setting(conn, "theme", clean)
}

pub struct ActiveCredentials {
    pub provider: String,
    pub model_id: String,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
}

pub fn load_active_credentials(conn: &Connection) -> Result<ActiveCredentials, String> {
    let provider = get_setting(conn, "ai_provider")?.unwrap_or_else(|| "gemini".to_string());
    let model_id = get_setting(conn, "ai_model")?
        .unwrap_or_else(|| default_model_for_provider(&provider).to_string());
    let base_url = get_setting(conn, "ai_base_url")?.filter(|s| !s.trim().is_empty());
    let api_key = read_api_key(&provider);

    Ok(ActiveCredentials {
        provider,
        model_id,
        base_url,
        api_key,
    })
}
