use serde::{Deserialize, Serialize};

fn default_rev() -> i64 {
    1
}

fn default_est_minutes() -> i64 {
    45
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Folder {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub kind: String, // "course" | "topic" | "assignment"
    pub due_date: Option<String>,
    pub summary: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default = "default_rev")]
    pub rev: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderNode {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub kind: String,
    pub due_date: Option<String>,
    pub summary: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default = "default_rev")]
    pub rev: i64,
    pub total_tasks: i64,
    pub done_tasks: i64,
    pub active_assignments: i64,
    pub next_due_date: Option<String>,
    pub children: Vec<FolderNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpcomingDeadline {
    pub folder_id: String,
    pub title: String,
    pub course_name: String,
    pub due_date: String,
    pub total_tasks: i64,
    pub done_tasks: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Column {
    pub id: String,
    pub folder_id: String,
    pub name: String,
    pub sort_order: i64,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default = "default_rev")]
    pub rev: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub folder_id: String,
    pub column_id: String,
    pub title: String,
    pub priority: String, // "Low" | "Medium" | "High"
    pub due_date: Option<String>,
    pub notes: Option<String>,
    pub source_timestamp: Option<String>,
    pub source_file: Option<String>,
    pub source_quote: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    #[serde(default = "default_est_minutes")]
    pub estimated_minutes: i64,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default = "default_rev")]
    pub rev: i64,
    pub origin_path: Option<String>,
    pub column_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScheduledSession {
    pub id: String,
    pub task_id: String,
    pub date: String,
    pub start_time: String,
    pub end_time: String,
    pub status: String, // "planned" | "done" | "missed"
    pub updated_at: String,
    #[serde(default = "default_rev")]
    pub rev: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimetableRecord {
    pub id: String,
    pub data_json: String,
    #[serde(default = "default_rev")]
    pub rev: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceSnapshot {
    pub folders: Vec<Folder>,
    pub columns: Vec<Column>,
    pub tasks: Vec<Task>,
    pub timetable: Option<TimetableRecord>,
    pub sessions: Vec<ScheduledSession>,
    pub exported_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TopicProgress {
    pub id: String,
    pub name: String,
    pub total_tasks: i64,
    pub done_tasks: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoardData {
    pub folder: Folder,
    pub columns: Vec<Column>,
    pub tasks: Vec<Task>,
    pub is_rollup: bool,
    pub child_topics: Vec<TopicProgress>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiKeyProfile {
    pub id: String,
    pub label: String,
    pub provider: String,
    pub model_id: String,
    pub base_url: Option<String>,
    pub has_api_key: bool,
    pub key_hint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiSettingsView {
    pub provider: String, // "gemini" | "openai" | "anthropic" | "custom"
    pub model_id: String,
    pub base_url: Option<String>,
    pub has_api_key: bool,
    pub key_hint: Option<String>,
    pub theme: String, // "dark" | "light"
    pub active_profile_id: Option<String>,
    pub profiles: Vec<AiKeyProfile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveAiSettingsInput {
    #[serde(default)]
    pub profile_id: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    pub provider: String,
    pub model_id: String,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
    #[serde(default)]
    pub make_active: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderCapabilities {
    pub vision: bool,
    pub pdf: bool,
    pub audio: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub message: String,
    pub capabilities: ProviderCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedTaskDraft {
    pub title: String,
    pub priority: String,
    pub status: String,
    pub due_date: Option<String>,
    pub source_timestamp: Option<String>,
    pub source_quote: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractedAssignmentInfo {
    pub title: String,
    pub due_date: Option<String>,
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractionDraft {
    pub course_name: String,
    pub topic_name: String,
    pub matched_course_id: Option<String>,
    pub matched_topic_id: Option<String>,
    pub source_file: Option<String>,
    pub assignment: ExtractedAssignmentInfo,
    pub tasks: Vec<ExtractedTaskDraft>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractProgressEvent {
    pub stage: String, // "uploading" | "analyzing" | "ready" | "error"
    pub percent: u8,
    pub message: String,
}
