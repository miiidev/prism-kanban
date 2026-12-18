export type FolderKind = "course" | "topic" | "assignment";
export type Priority = "Low" | "Medium" | "High";
export type AiProvider = "gemini" | "openai" | "anthropic" | "custom";
export type ThemeMode = "dark" | "light";
export type AppMode = "boards" | "schedule" | "timetable";
export type SessionStatus = "planned" | "done" | "missed";
export type SyncStatus = "local" | "offline" | "syncing" | "synced" | "error";

export interface Folder {
  id: string;
  parent_id: string | null;
  name: string;
  kind: FolderKind;
  due_date: string | null;
  summary: string | null;
  sort_order: number;
  created_at: string;
  updated_at?: string | null;
  rev?: number;
}

export interface FolderNode extends Folder {
  total_tasks: number;
  done_tasks: number;
  active_assignments: number;
  next_due_date: string | null;
  children: FolderNode[];
}

export interface UpcomingDeadline {
  folder_id: string;
  title: string;
  course_name: string;
  due_date: string;
  total_tasks: number;
  done_tasks: number;
}

export interface Column {
  id: string;
  folder_id: string;
  name: string;
  sort_order: number;
  updated_at?: string | null;
  rev?: number;
}

export interface Task {
  id: string;
  folder_id: string;
  column_id: string;
  title: string;
  priority: Priority;
  due_date: string | null;
  notes: string | null;
  source_timestamp: string | null;
  source_file: string | null;
  source_quote: string | null;
  sort_order: number;
  created_at: string;
  estimated_minutes: number;
  updated_at?: string | null;
  rev?: number;
  origin_path: string | null;
  column_name: string | null;
}

export interface ScheduledSession {
  id: string;
  task_id: string;
  date: string;
  start_time: string;
  end_time: string;
  status: SessionStatus;
  updated_at: string;
  rev: number;
}

export interface TimetableRecord {
  id: string;
  data_json: string;
  rev: number;
  updated_at: string;
}

export interface SyncTombstones {
  folders: Record<string, string>;
  columns: Record<string, string>;
  tasks: Record<string, string>;
}

export interface WorkspaceSnapshot {
  folders: Folder[];
  columns: Column[];
  tasks: Task[];
  timetable: TimetableRecord | null;
  sessions: ScheduledSession[];
  exported_at: string;
  deleted?: SyncTombstones;
  updated_by?: string;
}

export interface QueuedBriefItem {
  id: string;
  sourceType: "text" | "file_base64";
  payload: string;
  mimeType: string | null;
  fileName: string | null;
  activeFolderId: string | null;
  recordingDate: string | null;
  createdAt: string;
}

export interface TopicProgress {
  id: string;
  name: string;
  total_tasks: number;
  done_tasks: number;
}

export interface BoardData {
  folder: Folder;
  columns: Column[];
  tasks: Task[];
  is_rollup: boolean;
  child_topics: TopicProgress[];
}

export interface AiKeyProfile {
  id: string;
  label: string;
  provider: AiProvider;
  model_id: string;
  base_url: string | null;
  has_api_key: boolean;
  key_hint: string | null;
}

export interface AiSettingsView {
  provider: AiProvider;
  model_id: string;
  base_url: string | null;
  has_api_key: boolean;
  key_hint: string | null;
  theme: ThemeMode;
  active_profile_id: string | null;
  profiles: AiKeyProfile[];
}

export interface SaveAiSettingsInput {
  profile_id?: string | null;
  label?: string | null;
  provider: AiProvider;
  model_id: string;
  base_url: string | null;
  api_key: string | null;
  make_active?: boolean;
}

export interface ProviderCapabilities {
  vision: boolean;
  pdf: boolean;
  audio: boolean;
}

export interface ConnectionTestResult {
  ok: boolean;
  latency_ms: number;
  message: string;
  capabilities: ProviderCapabilities;
}

export interface ExtractedTaskDraft {
  title: string;
  priority: Priority;
  status: string;
  due_date: string | null;
  source_timestamp: string | null;
  source_quote: string | null;
  notes: string | null;
}

export interface ExtractedAssignmentInfo {
  title: string;
  due_date: string | null;
  summary: string | null;
}

export interface ExtractionDraft {
  course_name: string;
  topic_name: string;
  matched_course_id: string | null;
  matched_topic_id: string | null;
  source_file: string | null;
  assignment: ExtractedAssignmentInfo;
  tasks: ExtractedTaskDraft[];
}

export interface ExtractProgressEvent {
  stage: "uploading" | "analyzing" | "ready" | "error";
  percent: number;
  message: string;
}
