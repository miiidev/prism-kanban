mod ai_extractor;
mod auth_bridge;
mod clipboard;
mod db;
mod models;
mod settings;

use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

use models::{
    AiSettingsView, BoardData, Column, ConnectionTestResult, ExtractionDraft, Folder, FolderNode,
    SaveAiSettingsInput, ScheduledSession, Task, TimetableRecord, UpcomingDeadline,
    WorkspaceSnapshot,
};

pub struct AppState {
    pub db: Mutex<Connection>,
}

#[tauri::command]
async fn start_desktop_google_auth(
    bridge_base_url: String,
) -> Result<auth_bridge::DesktopGoogleTokens, String> {
    auth_bridge::start_google_auth(bridge_base_url).await
}

#[tauri::command]
fn get_folder_tree(state: State<AppState>) -> Result<Vec<FolderNode>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::get_folder_tree(&conn)
}

#[tauri::command]
fn get_upcoming_deadlines(state: State<AppState>) -> Result<Vec<UpcomingDeadline>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::get_upcoming_deadlines(&conn)
}

#[tauri::command]
fn create_folder(
    state: State<AppState>,
    parent_id: Option<String>,
    name: String,
    kind: String,
    due_date: Option<String>,
    summary: Option<String>,
) -> Result<Folder, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::create_folder(&conn, parent_id, name, kind, due_date, summary)
}

#[tauri::command]
fn update_folder(
    state: State<AppState>,
    id: String,
    name: Option<String>,
    parent_id: Option<Option<String>>,
    due_date: Option<Option<String>>,
    summary: Option<Option<String>>,
    sort_order: Option<i64>,
) -> Result<Folder, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::update_folder(&conn, &id, name, parent_id, due_date, summary, sort_order)
}

#[tauri::command]
fn delete_folder(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::delete_folder(&conn, &id)
}

#[tauri::command]
fn get_board_data(state: State<AppState>, folder_id: String, rollup: bool) -> Result<BoardData, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::get_board_data(&conn, &folder_id, rollup)
}

#[tauri::command]
fn create_column(state: State<AppState>, folder_id: String, name: String) -> Result<Column, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::create_column(&conn, &folder_id, name)
}

#[tauri::command]
fn update_column(state: State<AppState>, id: String, name: String) -> Result<Column, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::update_column(&conn, &id, name)
}

#[tauri::command]
fn delete_column(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::delete_column(&conn, &id)
}

#[tauri::command]
fn create_task(
    state: State<AppState>,
    folder_id: String,
    column_id: String,
    title: String,
    priority: Option<String>,
    due_date: Option<String>,
    notes: Option<String>,
    estimated_minutes: Option<i64>,
) -> Result<Task, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::create_task(&conn, &folder_id, &column_id, title, priority, due_date, notes, estimated_minutes)
}

#[tauri::command]
fn update_task(
    state: State<AppState>,
    id: String,
    title: Option<String>,
    priority: Option<String>,
    due_date: Option<Option<String>>,
    notes: Option<Option<String>>,
    column_id: Option<String>,
    estimated_minutes: Option<i64>,
) -> Result<Task, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::update_task(&conn, &id, title, priority, due_date, notes, column_id, estimated_minutes)
}

#[tauri::command]
fn move_task(
    state: State<AppState>,
    task_id: String,
    target_column_id: String,
    new_sort_order: i64,
) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    db::move_task(&mut conn, &task_id, &target_column_id, new_sort_order)
}

#[tauri::command]
fn delete_task(state: State<AppState>, id: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::delete_task(&conn, &id)
}

#[tauri::command]
fn read_clipboard_image() -> Result<Option<String>, String> {
    clipboard::read_clipboard_image()
}

#[tauri::command]
async fn extract_brief(
    app: AppHandle,
    state: State<'_, AppState>,
    source_type: String,
    payload: String,
    mime_type: Option<String>,
    active_folder_id: Option<String>,
    recording_date: Option<String>,
) -> Result<Vec<ExtractionDraft>, String> {
    let (creds, tree) = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let c = settings::load_active_credentials(&conn)?;
        let t = db::get_folder_tree(&conn)?;
        (c, t)
    };

    ai_extractor::run_extraction(
        &app,
        &creds,
        &tree,
        &source_type,
        &payload,
        mime_type.as_deref(),
        active_folder_id.as_deref(),
        recording_date.as_deref(),
    )
    .await
}

#[tauri::command]
async fn extract_timetable_image(
    state: State<'_, AppState>,
    base64_data: String,
    mime_type: String,
) -> Result<String, String> {
    let creds = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        settings::load_active_credentials(&conn)?
    };
    ai_extractor::extract_timetable_image(&creds, &base64_data, &mime_type).await
}

#[tauri::command]
fn commit_extracted_brief(
    state: State<AppState>,
    drafts: Vec<ExtractionDraft>,
) -> Result<Vec<String>, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    db::commit_extracted_brief(&mut conn, drafts)
}

#[tauri::command]
fn get_ai_settings(state: State<AppState>) -> Result<AiSettingsView, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    settings::get_ai_settings(&conn)
}

#[tauri::command]
fn save_ai_settings(
    state: State<AppState>,
    input: SaveAiSettingsInput,
) -> Result<AiSettingsView, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    settings::save_ai_settings(&conn, input)
}

#[tauri::command]
fn delete_api_key(state: State<AppState>, provider: String) -> Result<AiSettingsView, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    settings::delete_api_key(&conn, &provider)
}

#[tauri::command]
fn set_active_ai_profile(
    state: State<AppState>,
    profile_id: String,
) -> Result<AiSettingsView, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    settings::set_active_ai_profile(&conn, &profile_id)
}

#[tauri::command]
fn delete_ai_profile(
    state: State<AppState>,
    profile_id: String,
) -> Result<AiSettingsView, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    settings::delete_ai_profile(&conn, &profile_id)
}

#[tauri::command]
fn save_theme(state: State<AppState>, theme: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    settings::save_theme(&conn, &theme)
}

#[tauri::command]
async fn test_ai_connection(state: State<'_, AppState>) -> Result<ConnectionTestResult, String> {
    let creds = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        settings::load_active_credentials(&conn)?
    };
    Ok(ai_extractor::test_connection(&creds).await)
}

#[tauri::command]
fn get_all_tasks_for_scheduling(state: State<AppState>) -> Result<Vec<Task>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::get_all_tasks_for_scheduling(&conn)
}

#[tauri::command]
fn get_timetable(state: State<AppState>) -> Result<Option<TimetableRecord>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::get_timetable(&conn)
}

#[tauri::command]
fn save_timetable(state: State<AppState>, data_json: String) -> Result<TimetableRecord, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::save_timetable(&conn, data_json)
}

#[tauri::command]
fn get_scheduled_sessions(state: State<AppState>) -> Result<Vec<ScheduledSession>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::get_scheduled_sessions(&conn)
}

#[tauri::command]
fn replace_scheduled_sessions(
    state: State<AppState>,
    sessions: Vec<ScheduledSession>,
) -> Result<Vec<ScheduledSession>, String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    db::replace_scheduled_sessions(&mut conn, sessions)
}

#[tauri::command]
fn update_session_status(
    state: State<AppState>,
    id: String,
    status: String,
) -> Result<(), String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::update_session_status(&conn, &id, &status)
}

#[tauri::command]
fn export_workspace_json(state: State<AppState>) -> Result<WorkspaceSnapshot, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    db::export_workspace_json(&conn)
}

#[tauri::command]
fn import_workspace_json(
    state: State<AppState>,
    snapshot: WorkspaceSnapshot,
) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|e| e.to_string())?;
    db::import_workspace_json(&mut conn, snapshot)
}

fn resolve_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        let dir = PathBuf::from("./data");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(dir.join("prism-kanban.db"))
    } else {
        let dir = app
            .path()
            .app_local_data_dir()
            .map_err(|e| format!("Cannot resolve app_local_data_dir: {e}"))?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Ok(dir.join("prism-kanban.db"))
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let db_path = resolve_db_path(app.handle())?;
            let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
            db::init_db(&conn)?;
            db::seed_sample_data(&conn)?;
            app.manage(AppState {
                db: Mutex::new(conn),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_folder_tree,
            get_upcoming_deadlines,
            create_folder,
            update_folder,
            delete_folder,
            get_board_data,
            create_column,
            update_column,
            delete_column,
            create_task,
            update_task,
            move_task,
            delete_task,
            read_clipboard_image,
            extract_brief,
            extract_timetable_image,
            commit_extracted_brief,
            get_ai_settings,
            save_ai_settings,
            delete_api_key,
            set_active_ai_profile,
            delete_ai_profile,
            save_theme,
            test_ai_connection,
            get_all_tasks_for_scheduling,
            get_timetable,
            save_timetable,
            get_scheduled_sessions,
            replace_scheduled_sessions,
            update_session_status,
            export_workspace_json,
            import_workspace_json,
            start_desktop_google_auth,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Prism Kanban");
}
