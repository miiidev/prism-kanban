use keyring::Entry;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::models::{AiKeyProfile, AiSettingsView, ProviderCapabilities, SaveAiSettingsInput};

const KEYRING_SERVICE: &str = "prism-kanban";
const PROFILES_KEY: &str = "ai_profiles_json";
const ACTIVE_PROFILE_KEY: &str = "ai_active_profile_id";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredProfile {
    id: String,
    label: String,
    provider: String,
    model_id: String,
    base_url: Option<String>,
}

pub fn default_model_for_provider(provider: &str) -> &'static str {
    match provider {
        "openai" => "gpt-4o-mini",
        "anthropic" => "claude-sonnet-4-20250514",
        "custom" => "llama3.2",
        _ => "gemini-2.5-flash",
    }
}

pub fn default_label_for_provider(provider: &str) -> &'static str {
    match provider {
        "openai" => "OpenAI",
        "anthropic" => "Anthropic Claude",
        "custom" => "OpenRouter / Custom",
        _ => "Google Gemini",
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

fn keyring_entry(account: &str) -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, account)
        .map_err(|e| format!("Credential Manager unavailable: {e}"))
}

fn read_keyring_account(account: &str) -> Option<String> {
    let entry = keyring_entry(account).ok()?;
    match entry.get_password() {
        Ok(pw) if !pw.trim().is_empty() => Some(pw),
        _ => None,
    }
}

pub fn read_api_key(provider: &str) -> Option<String> {
    read_keyring_account(&format!("api_key_{provider}"))
}

fn read_profile_api_key(profile: &StoredProfile) -> Option<String> {
    if let Some(k) = read_keyring_account(&format!("api_key_profile_{}", profile.id)) {
        return Some(k);
    }
    if profile.id == format!("legacy_{}", profile.provider) {
        return read_api_key(&profile.provider);
    }
    None
}

fn write_profile_api_key(profile_id: &str, key: &str) -> Result<(), String> {
    let entry = keyring_entry(&format!("api_key_profile_{profile_id}"))?;
    entry
        .set_password(key)
        .map_err(|e| format!("Failed to save key to Windows Credential Manager: {e}"))
}

fn delete_profile_api_key(profile: &StoredProfile) {
    if let Ok(entry) = keyring_entry(&format!("api_key_profile_{}", profile.id)) {
        let _ = entry.delete_credential();
    }
    if profile.id == format!("legacy_{}", profile.provider) {
        if let Ok(entry) = keyring_entry(&format!("api_key_{}", profile.provider)) {
            let _ = entry.delete_credential();
        }
    }
}

fn mask_key(key: &str) -> String {
    let trimmed = key.trim();
    if trimmed.len() <= 8 {
        return "••••••••".to_string();
    }
    let prefix: String = trimmed.chars().take(6).collect();
    let suffix: String = trimmed
        .chars()
        .rev()
        .take(4)
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    format!("{prefix}••••••••••••••••••••••••{suffix}")
}

fn save_profiles_list(conn: &Connection, profiles: &[StoredProfile]) -> Result<(), String> {
    let json = serde_json::to_string(profiles).map_err(|e| e.to_string())?;
    set_setting(conn, PROFILES_KEY, &json)
}

fn ensure_profiles_loaded(conn: &Connection) -> Result<(Vec<StoredProfile>, Option<String>), String> {
    if let Some(raw) = get_setting(conn, PROFILES_KEY)? {
        let profiles: Vec<StoredProfile> = serde_json::from_str(&raw).unwrap_or_default();
        let active_id = get_setting(conn, ACTIVE_PROFILE_KEY)?
            .filter(|id| profiles.iter().any(|p| p.id == *id))
            .or_else(|| profiles.first().map(|p| p.id.clone()));
        return Ok((profiles, active_id));
    }

    // Migrate legacy single-provider settings + any saved keyring entries
    let legacy_provider = get_setting(conn, "ai_provider")?.unwrap_or_else(|| "gemini".to_string());
    let legacy_model = get_setting(conn, "ai_model")?
        .unwrap_or_else(|| default_model_for_provider(&legacy_provider).to_string());
    let legacy_base_url = get_setting(conn, "ai_base_url")?.filter(|s| !s.trim().is_empty());

    let mut migrated: Vec<StoredProfile> = Vec::new();
    for prov in ["gemini", "openai", "anthropic", "custom"] {
        let has_key = read_api_key(prov).is_some();
        if has_key || prov == legacy_provider {
            let is_legacy = prov == legacy_provider;
            let profile = StoredProfile {
                id: format!("legacy_{prov}"),
                label: default_label_for_provider(prov).to_string(),
                provider: prov.to_string(),
                model_id: if is_legacy {
                    legacy_model.clone()
                } else {
                    default_model_for_provider(prov).to_string()
                },
                base_url: if is_legacy { legacy_base_url.clone() } else { None },
            };
            if let Some(k) = read_api_key(prov) {
                let _ = write_profile_api_key(&profile.id, &k);
            }
            migrated.push(profile);
        }
    }

    let active_id = migrated
        .iter()
        .find(|p| p.provider == legacy_provider)
        .or_else(|| migrated.first())
        .map(|p| p.id.clone());

    save_profiles_list(conn, &migrated)?;
    if let Some(id) = &active_id {
        set_setting(conn, ACTIVE_PROFILE_KEY, id)?;
    }

    Ok((migrated, active_id))
}

fn build_view(
    conn: &Connection,
    profiles: Vec<StoredProfile>,
    active_id: Option<String>,
) -> Result<AiSettingsView, String> {
    let theme = get_setting(conn, "theme")?.unwrap_or_else(|| "light".to_string());

    let mut view_profiles: Vec<AiKeyProfile> = Vec::with_capacity(profiles.len());
    for p in &profiles {
        let raw_key = read_profile_api_key(p);
        view_profiles.push(AiKeyProfile {
            id: p.id.clone(),
            label: p.label.clone(),
            provider: p.provider.clone(),
            model_id: p.model_id.clone(),
            base_url: p.base_url.clone(),
            has_api_key: raw_key.is_some(),
            key_hint: raw_key.as_deref().map(mask_key),
        });
    }

    let active = active_id
        .as_deref()
        .and_then(|id| view_profiles.iter().find(|p| p.id == id))
        .or_else(|| view_profiles.first());

    if let Some(act) = active {
        Ok(AiSettingsView {
            provider: act.provider.clone(),
            model_id: act.model_id.clone(),
            base_url: act.base_url.clone(),
            has_api_key: act.has_api_key,
            key_hint: act.key_hint.clone(),
            theme,
            active_profile_id: Some(act.id.clone()),
            profiles: view_profiles,
        })
    } else {
        Ok(AiSettingsView {
            provider: "gemini".to_string(),
            model_id: default_model_for_provider("gemini").to_string(),
            base_url: None,
            has_api_key: false,
            key_hint: None,
            theme,
            active_profile_id: None,
            profiles: view_profiles,
        })
    }
}

pub fn get_ai_settings(conn: &Connection) -> Result<AiSettingsView, String> {
    let (profiles, active_id) = ensure_profiles_loaded(conn)?;
    build_view(conn, profiles, active_id)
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
    let label = input
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_label_for_provider(&provider))
        .to_string();
    let base_url = input
        .base_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let (mut profiles, mut active_id) = ensure_profiles_loaded(conn)?;

    let target_id = if let Some(pid) = input
        .profile_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Some(existing) = profiles.iter_mut().find(|p| p.id == pid) {
            existing.label = label;
            existing.provider = provider.clone();
            existing.model_id = model.clone();
            existing.base_url = base_url.clone();
            pid.to_string()
        } else {
            let new_id = format!("prof_{}", Uuid::new_v4().simple());
            profiles.push(StoredProfile {
                id: new_id.clone(),
                label,
                provider: provider.clone(),
                model_id: model.clone(),
                base_url: base_url.clone(),
            });
            new_id
        }
    } else {
        let new_id = format!("prof_{}", Uuid::new_v4().simple());
        profiles.push(StoredProfile {
            id: new_id.clone(),
            label,
            provider: provider.clone(),
            model_id: model.clone(),
            base_url: base_url.clone(),
        });
        new_id
    };

    if let Some(key) = input.api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            write_profile_api_key(&target_id, trimmed)?;
        }
    }

    if input.make_active.unwrap_or(true) || active_id.is_none() {
        active_id = Some(target_id.clone());
        set_setting(conn, ACTIVE_PROFILE_KEY, &target_id)?;
        set_setting(conn, "ai_provider", &provider)?;
        set_setting(conn, "ai_model", &model)?;
        set_setting(conn, "ai_base_url", base_url.as_deref().unwrap_or(""))?;
    }

    save_profiles_list(conn, &profiles)?;
    build_view(conn, profiles, active_id)
}

pub fn set_active_ai_profile(conn: &Connection, profile_id: &str) -> Result<AiSettingsView, String> {
    let (profiles, _) = ensure_profiles_loaded(conn)?;
    let chosen = profiles
        .iter()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| "Selected API key profile was not found.".to_string())?
        .clone();

    set_setting(conn, ACTIVE_PROFILE_KEY, &chosen.id)?;
    set_setting(conn, "ai_provider", &chosen.provider)?;
    set_setting(conn, "ai_model", &chosen.model_id)?;
    set_setting(
        conn,
        "ai_base_url",
        chosen.base_url.as_deref().unwrap_or(""),
    )?;

    build_view(conn, profiles, Some(chosen.id))
}

pub fn delete_ai_profile(conn: &Connection, profile_id: &str) -> Result<AiSettingsView, String> {
    let (mut profiles, mut active_id) = ensure_profiles_loaded(conn)?;
    if let Some(pos) = profiles.iter().position(|p| p.id == profile_id) {
        let removed = profiles.remove(pos);
        delete_profile_api_key(&removed);
    }

    if active_id.as_deref() == Some(profile_id) {
        active_id = profiles.first().map(|p| p.id.clone());
        if let Some(next_id) = &active_id {
            set_setting(conn, ACTIVE_PROFILE_KEY, next_id)?;
        } else {
            set_setting(conn, ACTIVE_PROFILE_KEY, "")?;
        }
    }

    save_profiles_list(conn, &profiles)?;
    build_view(conn, profiles, active_id)
}

pub fn delete_api_key(conn: &Connection, provider: &str) -> Result<AiSettingsView, String> {
    let (profiles, active_id) = ensure_profiles_loaded(conn)?;
    if let Some(act_id) = active_id.as_deref() {
        if let Some(p) = profiles.iter().find(|p| p.id == act_id) {
            delete_profile_api_key(p);
        }
    }
    if let Ok(entry) = keyring_entry(&format!("api_key_{provider}")) {
        let _ = entry.delete_credential();
    }
    build_view(conn, profiles, active_id)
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
    let (profiles, active_id) = ensure_profiles_loaded(conn)?;
    let active = active_id
        .as_deref()
        .and_then(|id| profiles.iter().find(|p| p.id == id))
        .or_else(|| profiles.first());

    if let Some(p) = active {
        return Ok(ActiveCredentials {
            provider: p.provider.clone(),
            model_id: p.model_id.clone(),
            base_url: p.base_url.clone(),
            api_key: read_profile_api_key(p),
        });
    }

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

#[cfg(test)]
mod tests {
    use super::{
        delete_ai_profile, get_ai_settings, save_ai_settings, set_active_ai_profile,
    };
    use crate::models::SaveAiSettingsInput;
    use rusqlite::Connection;

    fn setup_mem_db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )
        .unwrap();
        conn
    }

    #[test]
    fn creates_switches_and_deletes_multiple_ai_profiles() {
        let conn = setup_mem_db();

        let initial = get_ai_settings(&conn).unwrap();
        let initial_count = initial.profiles.len();
        assert!(initial_count >= 1);

        let with_first = save_ai_settings(
            &conn,
            SaveAiSettingsInput {
                profile_id: None,
                label: Some("Test Gemini".to_string()),
                provider: "gemini".to_string(),
                model_id: "gemini-2.5-flash".to_string(),
                base_url: None,
                api_key: None,
                make_active: Some(true),
            },
        )
        .unwrap();
        assert_eq!(with_first.profiles.len(), initial_count + 1);
        let first_id = with_first.active_profile_id.clone().unwrap();

        let with_or = save_ai_settings(
            &conn,
            SaveAiSettingsInput {
                profile_id: None,
                label: Some("OpenRouter Vision".to_string()),
                provider: "custom".to_string(),
                model_id: "google/gemini-2.0-flash-exp:free".to_string(),
                base_url: Some("https://openrouter.ai/api/v1".to_string()),
                api_key: None,
                make_active: Some(true),
            },
        )
        .unwrap();

        assert_eq!(with_or.profiles.len(), initial_count + 2);
        assert_eq!(with_or.provider, "custom");
        assert_eq!(with_or.model_id, "google/gemini-2.0-flash-exp:free");
        let or_id = with_or.active_profile_id.clone().unwrap();
        assert_ne!(or_id, first_id);

        let switched = set_active_ai_profile(&conn, &first_id).unwrap();
        assert_eq!(switched.active_profile_id.as_deref(), Some(first_id.as_str()));
        assert_eq!(switched.provider, "gemini");

        let after_delete = delete_ai_profile(&conn, &first_id).unwrap();
        assert_eq!(after_delete.profiles.len(), initial_count + 1);
        assert!(after_delete.active_profile_id.is_some());
    }
}
