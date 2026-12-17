use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::Local;
use reqwest::header::{AUTHORIZATION, CONTENT_LENGTH, CONTENT_TYPE};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::fs::File;
use tokio_util::io::ReaderStream;

use crate::models::{
    ConnectionTestResult, ExtractProgressEvent, ExtractedAssignmentInfo, ExtractedTaskDraft,
    ExtractionDraft, FolderNode,
};
use crate::settings::{provider_capabilities, ActiveCredentials};

const INLINE_LIMIT_BYTES: u64 = 15 * 1024 * 1024;

pub fn mime_from_path(path: &str) -> &'static str {
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "pdf" => "application/pdf",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "webm" => "audio/webm",
        _ => "application/octet-stream",
    }
}

fn is_audio_mime(mime: &str) -> bool {
    mime.starts_with("audio/")
}

fn emit_progress(app: &AppHandle, stage: &str, percent: u8, message: &str) {
    let _ = app.emit(
        "extract-progress",
        ExtractProgressEvent {
            stage: stage.to_string(),
            percent,
            message: message.to_string(),
        },
    );
}

#[derive(Debug, Deserialize)]
struct RawResponsePayload {
    assignments: Vec<RawAssignmentEntry>,
}

#[derive(Debug, Deserialize)]
struct RawAssignmentEntry {
    course_name: String,
    topic_name: String,
    assignment: RawAssignmentMeta,
    tasks: Vec<RawTaskEntry>,
}

#[derive(Debug, Deserialize)]
struct RawAssignmentMeta {
    title: String,
    due_date: Option<String>,
    summary: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawTaskEntry {
    title: String,
    priority: Option<String>,
    status: Option<String>,
    due_date: Option<String>,
    source_timestamp: Option<String>,
    source_quote: Option<String>,
    notes: Option<String>,
}

fn build_prompt(
    tree: &[FolderNode],
    active_folder_id: Option<&str>,
    recording_date: Option<&str>,
    is_audio: bool,
) -> String {
    let today = Local::now().format("%Y-%m-%d").to_string();
    let mut folder_lines = Vec::new();
    let mut active_hint = String::new();

    for c in tree {
        let topic_names: Vec<String> = c.children.iter().map(|t| t.name.clone()).collect();
        folder_lines.push(format!("- Course \"{}\" (Topics: {})", c.name, if topic_names.is_empty() { "none".into() } else { topic_names.join(", ") }));
        if active_folder_id == Some(c.id.as_str()) {
            active_hint = format!("Active folder context: Course \"{}\". Default new assignments into this course.", c.name);
        }
        for t in &c.children {
            if active_folder_id == Some(t.id.as_str()) {
                active_hint = format!("Active folder context: Course \"{}\" › Topic \"{}\". Default new assignments here.", c.name, t.name);
            }
            for a in &t.children {
                if active_folder_id == Some(a.id.as_str()) {
                    active_hint = format!("Active folder context: Course \"{}\" › Topic \"{}\".", c.name, t.name);
                }
            }
        }
    }

    let existing_tree_str = if folder_lines.is_empty() {
        "No existing courses yet.".to_string()
    } else {
        folder_lines.join("\n")
    };

    let rec_str = recording_date
        .filter(|s| !s.trim().is_empty())
        .map(|d| format!("Recording date: {d}. "))
        .unwrap_or_default();

    let audio_guidance = if is_audio {
        "This input is a lecture audio recording. Listen carefully for ALL verbal assignment announcements, quizzes, labs, or homework mentioned anywhere in the recording. For each task, include `source_timestamp` (e.g. \"48:30\") and a brief verbatim `source_quote` from the lecturer."
    } else {
        "Decompose multi-step rubrics or prompts into discrete, logical sub-task cards (e.g. Setup, Core Implementation, Edge-Case Testing, Submission) rather than dumping everything into one card."
    };

    format!(
        "You are an academic coursework organizer for Prism Kanban.\n\
         Current local date: {today}. {rec_str}Resolve all relative deadlines (e.g. 'next Friday', 'before Tuesday') into ISO YYYY-MM-DD dates.\n\
         {audio_guidance}\n\
         Existing folders:\n{existing_tree_str}\n\
         {active_hint}\n\n\
         Return ONLY valid JSON matching this exact structure:\n\
         {{\n\
           \"assignments\": [\n\
             {{\n\
               \"course_name\": \"string\",\n\
               \"topic_name\": \"string\",\n\
               \"assignment\": {{ \"title\": \"string\", \"due_date\": \"YYYY-MM-DD or null\", \"summary\": \"string\" }},\n\
               \"tasks\": [\n\
                 {{ \"title\": \"string\", \"priority\": \"Low|Medium|High\", \"status\": \"To Do\", \"due_date\": \"YYYY-MM-DD or null\", \"source_timestamp\": \"MM:SS or null\", \"source_quote\": \"string or null\", \"notes\": \"string or null\" }}\n\
               ]\n\
             }}\n\
           ]\n\
         }}"
    )
}

fn gemini_response_schema() -> Value {
    json!({
        "type": "OBJECT",
        "properties": {
            "assignments": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "course_name": { "type": "STRING" },
                        "topic_name": { "type": "STRING" },
                        "assignment": {
                            "type": "OBJECT",
                            "properties": {
                                "title": { "type": "STRING" },
                                "due_date": { "type": "STRING", "nullable": true },
                                "summary": { "type": "STRING", "nullable": true }
                            },
                            "required": ["title"]
                        },
                        "tasks": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "title": { "type": "STRING" },
                                    "priority": { "type": "STRING", "enum": ["Low", "Medium", "High"] },
                                    "status": { "type": "STRING" },
                                    "due_date": { "type": "STRING", "nullable": true },
                                    "source_timestamp": { "type": "STRING", "nullable": true },
                                    "source_quote": { "type": "STRING", "nullable": true },
                                    "notes": { "type": "STRING", "nullable": true }
                                },
                                "required": ["title", "priority", "status"]
                            }
                        }
                    },
                    "required": ["course_name", "topic_name", "assignment", "tasks"]
                }
            }
        },
        "required": ["assignments"]
    })
}

fn parse_and_match_drafts(
    raw_json_str: &str,
    tree: &[FolderNode],
    source_file: Option<String>,
) -> Result<Vec<ExtractionDraft>, String> {
    let cleaned = raw_json_str
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();

    let parsed: RawResponsePayload = serde_json::from_str(cleaned)
        .map_err(|e| format!("Failed to parse AI JSON output: {e}\nRaw output: {cleaned}"))?;

    let drafts = parsed
        .assignments
        .into_iter()
        .map(|entry| {
            let matched_course = tree
                .iter()
                .find(|c| c.name.eq_ignore_ascii_case(entry.course_name.trim()));
            let matched_topic = matched_course.and_then(|c| {
                c.children
                    .iter()
                    .find(|t| t.name.eq_ignore_ascii_case(entry.topic_name.trim()))
            });

            ExtractionDraft {
                course_name: entry.course_name,
                topic_name: entry.topic_name,
                matched_course_id: matched_course.map(|c| c.id.clone()),
                matched_topic_id: matched_topic.map(|t| t.id.clone()),
                source_file: source_file.clone(),
                assignment: ExtractedAssignmentInfo {
                    title: entry.assignment.title,
                    due_date: entry.assignment.due_date,
                    summary: entry.assignment.summary,
                },
                tasks: entry
                    .tasks
                    .into_iter()
                    .map(|t| ExtractedTaskDraft {
                        title: t.title,
                        priority: t.priority.unwrap_or_else(|| "Medium".into()),
                        status: t.status.unwrap_or_else(|| "To Do".into()),
                        due_date: t.due_date,
                        source_timestamp: t.source_timestamp,
                        source_quote: t.source_quote,
                        notes: t.notes,
                    })
                    .collect(),
            }
        })
        .collect();

    Ok(drafts)
}

#[allow(clippy::too_many_arguments)]
pub async fn run_extraction(
    app: &AppHandle,
    creds: &ActiveCredentials,
    tree: &[FolderNode],
    source_type: &str, // "clipboard_image" | "file_path" | "text"
    payload: &str,
    mime_type: Option<&str>,
    active_folder_id: Option<&str>,
    recording_date: Option<&str>,
) -> Result<Vec<ExtractionDraft>, String> {
    if creds.provider != "custom" && creds.api_key.as_deref().unwrap_or("").is_empty() {
        return Err(format!(
            "No API key configured for '{}'. Open Settings to add your own API key.",
            creds.provider
        ));
    }

    let (resolved_mime, source_file_name) = match source_type {
        "clipboard_image" => ("image/png".to_string(), Some("Clipboard_Snip.png".to_string())),
        "file_path" => {
            let m = mime_type
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| mime_from_path(payload).to_string());
            let fname = Path::new(payload)
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_string());
            (m, fname)
        }
        _ => ("text/plain".to_string(), None),
    };

    let is_audio = is_audio_mime(&resolved_mime);
    let caps = provider_capabilities(&creds.provider);
    if is_audio && !caps.audio {
        return Err(format!(
            "Provider '{}' does not support native lecture audio extraction. Switch to Google Gemini in Settings.",
            creds.provider
        ));
    }
    if resolved_mime == "application/pdf" && !caps.pdf {
        return Err(format!(
            "Provider '{}' does not support direct PDF upload. Switch to Google Gemini or Anthropic in Settings.",
            creds.provider
        ));
    }

    let prompt = build_prompt(tree, active_folder_id, recording_date, is_audio);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| e.to_string())?;

    let raw_json = match creds.provider.as_str() {
        "gemini" => {
            extract_via_gemini(
                app,
                &client,
                creds,
                source_type,
                payload,
                &resolved_mime,
                source_file_name.as_deref(),
                &prompt,
            )
            .await?
        }
        "anthropic" => {
            emit_progress(app, "analyzing", 55, "Analyzing with Anthropic Claude...");
            extract_via_anthropic(&client, creds, source_type, payload, &resolved_mime, &prompt).await?
        }
        _ => {
            emit_progress(app, "analyzing", 55, "Analyzing with OpenAI-compatible model...");
            extract_via_openai_compat(&client, creds, source_type, payload, &resolved_mime, &prompt).await?
        }
    };

    emit_progress(app, "ready", 100, "Extraction complete");
    parse_and_match_drafts(&raw_json, tree, source_file_name)
}

#[allow(clippy::too_many_arguments)]
async fn extract_via_gemini(
    app: &AppHandle,
    client: &reqwest::Client,
    creds: &ActiveCredentials,
    source_type: &str,
    payload: &str,
    mime: &str,
    file_name: Option<&str>,
    prompt: &str,
) -> Result<String, String> {
    let api_key = creds.api_key.as_deref().unwrap_or("");
    let base = creds
        .base_url
        .as_deref()
        .unwrap_or("https://generativelanguage.googleapis.com")
        .trim_end_matches('/');

    let mut uploaded_file_name: Option<String> = None;

    let content_part = match source_type {
        "text" => json!({ "text": format!("{prompt}\n\n--- ASSIGNMENT BRIEF ---\n{payload}") }),
        "clipboard_image" => {
            emit_progress(app, "analyzing", 45, "Sending clipboard screenshot to Gemini...");
            json!({
                "inlineData": {
                    "mimeType": "image/png",
                    "data": payload
                }
            })
        }
        "file_path" => {
            let meta = tokio::fs::metadata(payload)
                .await
                .map_err(|e| format!("Cannot read file '{payload}': {e}"))?;
            if meta.len() >= INLINE_LIMIT_BYTES {
                emit_progress(
                    app,
                    "uploading",
                    20,
                    &format!("Streaming {:.1} MB via Gemini Files API...", meta.len() as f64 / (1024.0 * 1024.0)),
                );
                let (file_uri, res_name) =
                    gemini_files_upload(client, base, api_key, payload, mime, file_name.unwrap_or("lecture"), meta.len())
                        .await?;
                uploaded_file_name = Some(res_name.clone());
                emit_progress(app, "analyzing", 65, "Processing media & extracting assignments...");
                gemini_wait_active(client, base, api_key, &res_name).await?;
                json!({
                    "fileData": {
                        "mimeType": mime,
                        "fileUri": file_uri
                    }
                })
            } else {
                emit_progress(app, "analyzing", 45, "Sending file to Gemini...");
                let bytes = tokio::fs::read(payload)
                    .await
                    .map_err(|e| format!("Failed to read file: {e}"))?;
                json!({
                    "inlineData": {
                        "mimeType": mime,
                        "data": STANDARD.encode(bytes)
                    }
                })
            }
        }
        _ => return Err("Invalid source_type".into()),
    };

    let parts = if source_type == "text" {
        vec![content_part]
    } else {
        vec![content_part, json!({ "text": prompt })]
    };

    let url = format!("{base}/v1beta/models/{}:generateContent?key={api_key}", creds.model_id);
    let body = json!({
        "contents": [{ "parts": parts }],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseSchema": gemini_response_schema(),
            "temperature": 0.2
        }
    });

    let res = client
        .post(&url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Gemini request failed: {e}"))?;

    let status = res.status();
    let json_resp: Value = res.json().await.map_err(|e| format!("Invalid Gemini response: {e}"))?;

    // Best-effort cleanup of uploaded Gemini file
    if let Some(res_name) = uploaded_file_name {
        let del_url = format!("{base}/v1beta/{res_name}?key={api_key}");
        let _ = client.delete(&del_url).send().await;
    }

    if !status.is_success() {
        return Err(format!("Gemini API error ({status}): {json_resp}"));
    }

    json_resp["candidates"][0]["content"]["parts"][0]["text"]
        .as_str()
        .map(|s| s.to_string())
        .ok_or_else(|| format!("Unexpected Gemini response shape: {json_resp}"))
}

async fn gemini_files_upload(
    client: &reqwest::Client,
    base: &str,
    api_key: &str,
    path: &str,
    mime: &str,
    display_name: &str,
    size_bytes: u64,
) -> Result<(String, String), String> {
    let init_url = format!("{base}/upload/v1beta/files?key={api_key}");
    let init_resp = client
        .post(&init_url)
        .header("X-Goog-Upload-Protocol", "resumable")
        .header("X-Goog-Upload-Command", "start")
        .header("X-Goog-Upload-Header-Content-Length", size_bytes.to_string())
        .header("X-Goog-Upload-Header-Content-Type", mime)
        .json(&json!({ "file": { "display_name": display_name } }))
        .send()
        .await
        .map_err(|e| format!("Gemini Files API init failed: {e}"))?;

    if !init_resp.status().is_success() {
        let txt = init_resp.text().await.unwrap_or_default();
        return Err(format!("Gemini Files API init error: {txt}"));
    }

    let upload_url = init_resp
        .headers()
        .get("x-goog-upload-url")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing x-goog-upload-url header".to_string())?
        .to_string();

    let file = File::open(path)
        .await
        .map_err(|e| format!("Failed to open audio file for streaming: {e}"))?;
    let stream = ReaderStream::new(file);
    let body = reqwest::Body::wrap_stream(stream);

    let upload_resp = client
        .post(&upload_url)
        .header(CONTENT_LENGTH, size_bytes)
        .header("X-Goog-Upload-Offset", "0")
        .header("X-Goog-Upload-Command", "upload, finalize")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Gemini Files API upload failed: {e}"))?;

    let status = upload_resp.status();
    let resp_json: Value = upload_resp
        .json()
        .await
        .map_err(|e| format!("Invalid Files API response: {e}"))?;

    if !status.is_success() {
        return Err(format!("Gemini Files API upload error ({status}): {resp_json}"));
    }

    let uri = resp_json["file"]["uri"]
        .as_str()
        .ok_or_else(|| "Missing file.uri in Files API response".to_string())?
        .to_string();
    let name = resp_json["file"]["name"]
        .as_str()
        .ok_or_else(|| "Missing file.name in Files API response".to_string())?
        .to_string();

    Ok((uri, name))
}

async fn gemini_wait_active(
    client: &reqwest::Client,
    base: &str,
    api_key: &str,
    res_name: &str,
) -> Result<(), String> {
    let url = format!("{base}/v1beta/{res_name}?key={api_key}");
    for _ in 0..45 {
        let resp = client.get(&url).send().await.map_err(|e| e.to_string())?;
        let val: Value = resp.json().await.map_err(|e| e.to_string())?;
        let state = val["state"].as_str().unwrap_or("");
        if state == "ACTIVE" || state.is_empty() {
            return Ok(());
        }
        if state == "FAILED" {
            return Err("Gemini failed to process uploaded audio/media file".into());
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
    Err("Timed out waiting for Gemini media processing".into())
}

async fn extract_via_openai_compat(
    client: &reqwest::Client,
    creds: &ActiveCredentials,
    source_type: &str,
    payload: &str,
    mime: &str,
    prompt: &str,
) -> Result<String, String> {
    let base = creds
        .base_url
        .as_deref()
        .unwrap_or_else(|| {
            if creds.provider == "custom" {
                "http://localhost:11434/v1"
            } else {
                "https://api.openai.com/v1"
            }
        })
        .trim_end_matches('/');

    let user_content = match source_type {
        "text" => json!(format!("{prompt}\n\n--- ASSIGNMENT BRIEF ---\n{payload}")),
        "clipboard_image" => json!([
            { "type": "text", "text": prompt },
            { "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{payload}") } }
        ]),
        "file_path" => {
            let bytes = tokio::fs::read(payload).await.map_err(|e| e.to_string())?;
            let b64 = STANDARD.encode(bytes);
            json!([
                { "type": "text", "text": prompt },
                { "type": "image_url", "image_url": { "url": format!("data:{mime};base64,{b64}") } }
            ])
        }
        _ => return Err("Invalid source_type".into()),
    };

    let mut req = client.post(format!("{base}/chat/completions"));
    if let Some(key) = creds.api_key.as_deref().filter(|s| !s.is_empty()) {
        req = req.header(AUTHORIZATION, format!("Bearer {key}"));
    }

    let mut body = json!({
        "model": creds.model_id,
        "temperature": 0.2,
        "messages": [
            { "role": "user", "content": user_content }
        ]
    });
    if creds.provider != "custom" {
        body["response_format"] = json!({ "type": "json_object" });
    }

    let res = req.json(&body).send().await.map_err(|e| format!("Request failed: {e}"))?;
    let status = res.status();
    let val: Value = res.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("Provider error ({status}): {val}"));
    }

    val["choices"][0]["message"]["content"]
        .as_str()
        .map(|s| s.to_string())
        .ok_or_else(|| format!("Unexpected chat/completions response: {val}"))
}

async fn extract_via_anthropic(
    client: &reqwest::Client,
    creds: &ActiveCredentials,
    source_type: &str,
    payload: &str,
    mime: &str,
    prompt: &str,
) -> Result<String, String> {
    let api_key = creds.api_key.as_deref().unwrap_or("");
    let base = creds
        .base_url
        .as_deref()
        .unwrap_or("https://api.anthropic.com")
        .trim_end_matches('/');

    let content = match source_type {
        "text" => json!([{ "type": "text", "text": format!("{prompt}\n\n--- ASSIGNMENT BRIEF ---\n{payload}") }]),
        "clipboard_image" => json!([
            { "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": payload } },
            { "type": "text", "text": prompt }
        ]),
        "file_path" => {
            let bytes = tokio::fs::read(payload).await.map_err(|e| e.to_string())?;
            let b64 = STANDARD.encode(bytes);
            if mime == "application/pdf" {
                json!([
                    { "type": "document", "source": { "type": "base64", "media_type": "application/pdf", "data": b64 } },
                    { "type": "text", "text": prompt }
                ])
            } else {
                json!([
                    { "type": "image", "source": { "type": "base64", "media_type": mime, "data": b64 } },
                    { "type": "text", "text": prompt }
                ])
            }
        }
        _ => return Err("Invalid source_type".into()),
    };

    let res = client
        .post(format!("{base}/v1/messages"))
        .header("x-api-key", api_key)
        .header("anthropic-version", "2023-06-01")
        .header(CONTENT_TYPE, "application/json")
        .json(&json!({
            "model": creds.model_id,
            "max_tokens": 4096,
            "messages": [{ "role": "user", "content": content }]
        }))
        .send()
        .await
        .map_err(|e| format!("Anthropic request failed: {e}"))?;

    let status = res.status();
    let val: Value = res.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("Anthropic API error ({status}): {val}"));
    }

    val["content"][0]["text"]
        .as_str()
        .map(|s| s.to_string())
        .ok_or_else(|| format!("Unexpected Anthropic response: {val}"))
}

pub async fn test_connection(creds: &ActiveCredentials) -> ConnectionTestResult {
    let caps = provider_capabilities(&creds.provider);
    if creds.provider != "custom" && creds.api_key.as_deref().unwrap_or("").is_empty() {
        return ConnectionTestResult {
            ok: false,
            latency_ms: 0,
            message: format!("No API key saved for {}.", creds.provider),
            capabilities: caps,
        };
    }

    let client = match reqwest::Client::builder().timeout(Duration::from_secs(15)).build() {
        Ok(c) => c,
        Err(e) => {
            return ConnectionTestResult {
                ok: false,
                latency_ms: 0,
                message: e.to_string(),
                capabilities: caps,
            }
        }
    };

    let start = Instant::now();
    let res = match creds.provider.as_str() {
        "gemini" => {
            let base = creds
                .base_url
                .as_deref()
                .unwrap_or("https://generativelanguage.googleapis.com")
                .trim_end_matches('/');
            let key = creds.api_key.as_deref().unwrap_or("");
            client
                .get(format!("{base}/v1beta/models/{}?key={key}", creds.model_id))
                .send()
                .await
        }
        "anthropic" => {
            let base = creds
                .base_url
                .as_deref()
                .unwrap_or("https://api.anthropic.com")
                .trim_end_matches('/');
            let key = creds.api_key.as_deref().unwrap_or("");
            client
                .post(format!("{base}/v1/messages"))
                .header("x-api-key", key)
                .header("anthropic-version", "2023-06-01")
                .json(&json!({
                    "model": creds.model_id,
                    "max_tokens": 1,
                    "messages": [{ "role": "user", "content": "ping" }]
                }))
                .send()
                .await
        }
        _ => {
            let base = creds
                .base_url
                .as_deref()
                .unwrap_or_else(|| {
                    if creds.provider == "custom" {
                        "http://localhost:11434/v1"
                    } else {
                        "https://api.openai.com/v1"
                    }
                })
                .trim_end_matches('/');
            let mut req = client.get(format!("{base}/models"));
            if let Some(key) = creds.api_key.as_deref().filter(|s| !s.is_empty()) {
                req = req.header(AUTHORIZATION, format!("Bearer {key}"));
            }
            req.send().await
        }
    };

    let latency_ms = start.elapsed().as_millis() as u64;
    match res {
        Ok(r) if r.status().is_success() => ConnectionTestResult {
            ok: true,
            latency_ms,
            message: format!("Connected · {} ({} ms)", creds.model_id, latency_ms),
            capabilities: caps,
        },
        Ok(r) => {
            let status = r.status();
            let txt = r.text().await.unwrap_or_default();
            ConnectionTestResult {
                ok: false,
                latency_ms,
                message: format!("HTTP {status}: {}", txt.chars().take(160).collect::<String>()),
                capabilities: caps,
            }
        }
        Err(e) => ConnectionTestResult {
            ok: false,
            latency_ms,
            message: format!("Connection failed: {e}"),
            capabilities: caps,
        },
    }
}

pub async fn extract_timetable_image(
    creds: &ActiveCredentials,
    base64_data: &str,
    mime_type: &str,
) -> Result<String, String> {
    if creds.provider != "custom" && creds.api_key.as_deref().unwrap_or("").is_empty() {
        return Err(format!(
            "No API key configured for {}. Open Settings to add your key.",
            creds.provider
        ));
    }

    let clean_b64 = base64_data
        .split_once(',')
        .map(|(_, b)| b)
        .unwrap_or(base64_data)
        .trim();
    let mime = if mime_type.trim().is_empty() {
        "image/png"
    } else {
        mime_type.trim()
    };

    let prompt = "Extract all weekly university classes from this timetable screenshot.\n\
                  Return ONLY valid JSON:\n\
                  {\n\
                    \"classes\": [\n\
                      { \"name\": \"CSC302 Software Engineering\", \"day\": 0, \"start\": \"09:00\", \"end\": \"11:00\", \"venue\": \"DK2\" }\n\
                    ]\n\
                  }\n\
                  Where \"day\" is 0=Monday .. 6=Sunday, and start/end are 24-hour \"HH:MM\".";

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| e.to_string())?;

    match creds.provider.as_str() {
        "gemini" => {
            let api_key = creds.api_key.as_deref().unwrap_or("");
            let base = creds
                .base_url
                .as_deref()
                .unwrap_or("https://generativelanguage.googleapis.com")
                .trim_end_matches('/');
            let url = format!(
                "{base}/v1beta/models/{}:generateContent?key={api_key}",
                creds.model_id
            );
            let body = json!({
                "contents": [{
                    "parts": [
                        { "text": prompt },
                        { "inline_data": { "mime_type": mime, "data": clean_b64 } }
                    ]
                }],
                "generationConfig": { "responseMimeType": "application/json" }
            });
            let res = client
                .post(&url)
                .json(&body)
                .send()
                .await
                .map_err(|e| format!("Gemini request failed: {e}"))?;
            let status = res.status();
            let val: Value = res.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                return Err(format!("Gemini error ({status}): {val}"));
            }
            val["candidates"][0]["content"]["parts"][0]["text"]
                .as_str()
                .map(|s| s.to_string())
                .ok_or_else(|| format!("Unexpected Gemini response: {val}"))
        }
        "anthropic" => {
            let api_key = creds.api_key.as_deref().unwrap_or("");
            let base = creds
                .base_url
                .as_deref()
                .unwrap_or("https://api.anthropic.com")
                .trim_end_matches('/');
            let res = client
                .post(format!("{base}/v1/messages"))
                .header("x-api-key", api_key)
                .header("anthropic-version", "2023-06-01")
                .header(CONTENT_TYPE, "application/json")
                .json(&json!({
                    "model": creds.model_id,
                    "max_tokens": 4096,
                    "messages": [{
                        "role": "user",
                        "content": [
                            { "type": "image", "source": { "type": "base64", "media_type": mime, "data": clean_b64 } },
                            { "type": "text", "text": prompt }
                        ]
                    }]
                }))
                .send()
                .await
                .map_err(|e| format!("Anthropic request failed: {e}"))?;
            let status = res.status();
            let val: Value = res.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                return Err(format!("Anthropic API error ({status}): {val}"));
            }
            val["content"][0]["text"]
                .as_str()
                .map(|s| s.to_string())
                .ok_or_else(|| format!("Unexpected Anthropic response: {val}"))
        }
        _ => {
            let base = creds
                .base_url
                .as_deref()
                .unwrap_or_else(|| {
                    if creds.provider == "custom" {
                        "http://localhost:11434/v1"
                    } else {
                        "https://api.openai.com/v1"
                    }
                })
                .trim_end_matches('/');
            let mut req = client.post(format!("{base}/chat/completions"));
            if let Some(key) = creds.api_key.as_deref().filter(|s| !s.is_empty()) {
                req = req.header(AUTHORIZATION, format!("Bearer {key}"));
            }
            let mut body = json!({
                "model": creds.model_id,
                "temperature": 0.2,
                "messages": [{
                    "role": "user",
                    "content": [
                        { "type": "text", "text": prompt },
                        { "type": "image_url", "image_url": { "url": format!("data:{mime};base64,{clean_b64}") } }
                    ]
                }]
            });
            if creds.provider != "custom" {
                body["response_format"] = json!({ "type": "json_object" });
            }
            let res = req
                .json(&body)
                .send()
                .await
                .map_err(|e| format!("Provider request failed: {e}"))?;
            let status = res.status();
            let val: Value = res.json().await.map_err(|e| e.to_string())?;
            if !status.is_success() {
                return Err(format!("Provider error ({status}): {val}"));
            }
            val["choices"][0]["message"]["content"]
                .as_str()
                .map(|s| s.to_string())
                .ok_or_else(|| format!("Unexpected chat/completions response: {val}"))
        }
    }
}
