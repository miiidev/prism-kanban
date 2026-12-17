use serde::{Deserialize, Serialize};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Debug, Clone, Serialize)]
pub struct DesktopGoogleTokens {
    pub id_token: Option<String>,
    pub access_token: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct JsonCallbackBody {
    state: String,
    id_token: Option<String>,
    access_token: Option<String>,
}

fn open_system_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| format!("Failed to open browser: {e}"))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {e}"))?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Failed to open browser: {e}"))?;
        return Ok(());
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                    if let Ok(val) = u8::from_str_radix(hex_str, 16) {
                        out.push(val);
                        i += 3;
                        continue;
                    }
                }
                out.push(bytes[i]);
                i += 1;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn parse_callback_payload(
    content_type: &str,
    body: &str,
) -> Result<(String, Option<String>, Option<String>), String> {
    let ct_lower = content_type.to_ascii_lowercase();
    let (state, id_token, access_token) = if ct_lower.contains("application/json") || body.trim_start().starts_with('{') {
        let parsed: JsonCallbackBody =
            serde_json::from_str(body).map_err(|e| format!("Invalid JSON callback: {e}"))?;
        (parsed.state, parsed.id_token, parsed.access_token)
    } else {
        let mut state = String::new();
        let mut id_token: Option<String> = None;
        let mut access_token: Option<String> = None;
        for pair in body.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                let key = percent_decode(k);
                let val = percent_decode(v);
                match key.as_str() {
                    "state" => state = val,
                    "idToken" | "id_token" if !val.is_empty() => id_token = Some(val),
                    "accessToken" | "access_token" if !val.is_empty() => access_token = Some(val),
                    _ => {}
                }
            }
        }
        (state, id_token, access_token)
    };

    let clean_id = id_token.filter(|s| !s.trim().is_empty());
    let clean_access = access_token.filter(|s| !s.trim().is_empty());
    if clean_id.is_none() && clean_access.is_none() {
        return Err("Missing Google OAuth token in callback.".to_string());
    }

    Ok((state, clean_id, clean_access))
}

fn allowed_origin(origin_header: Option<&str>) -> String {
    if let Some(orig) = origin_header {
        let trimmed = orig.trim();
        if trimmed == "https://lapang-mauve.vercel.app"
            || trimmed.starts_with("http://localhost:")
            || trimmed.starts_with("http://127.0.0.1:")
            || trimmed == "http://localhost"
            || trimmed == "http://127.0.0.1"
        {
            return trimmed.to_string();
        }
    }
    "https://lapang-mauve.vercel.app".to_string()
}

fn cors_headers(origin: &str) -> String {
    format!(
        "Access-Control-Allow-Origin: {origin}\r\n\
         Access-Control-Allow-Methods: POST, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type\r\n\
         Access-Control-Allow-Private-Network: true\r\n\
         Connection: close\r\n"
    )
}

async fn write_http_response(
    stream: &mut tokio::net::TcpStream,
    status: &str,
    content_type: Option<&str>,
    origin: &str,
    body: &str,
) {
    let mut headers = format!("HTTP/1.1 {status}\r\n{}", cors_headers(origin));
    if let Some(ct) = content_type {
        headers.push_str(&format!("Content-Type: {ct}\r\n"));
    }
    headers.push_str(&format!("Content-Length: {}\r\n\r\n", body.len()));
    let _ = stream.write_all(headers.as_bytes()).await;
    if !body.is_empty() {
        let _ = stream.write_all(body.as_bytes()).await;
    }
    let _ = stream.flush().await;
}

pub fn build_bridge_url(bridge_base_url: &str, port: u16, nonce: &str) -> String {
    let clean_base = bridge_base_url.trim_end_matches('/');
    format!("{clean_base}/?desktopAuth={port}.{nonce}")
}

pub async fn start_google_auth(bridge_base_url: String) -> Result<DesktopGoogleTokens, String> {
    let nonce = uuid::Uuid::new_v4().to_string();
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Could not start local auth listener: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Could not read local auth port: {e}"))?
        .port();

    let auth_url = build_bridge_url(&bridge_base_url, port, &nonce);
    open_system_browser(&auth_url)?;

    let wait_future = async {
        loop {
            let (mut stream, _) = listener
                .accept()
                .await
                .map_err(|e| format!("Auth callback accept failed: {e}"))?;

            let mut buf = Vec::with_capacity(4096);
            let mut chunk = [0u8; 2048];
            let header_end = loop {
                let n = stream.read(&mut chunk).await.unwrap_or(0);
                if n == 0 {
                    break None;
                }
                buf.extend_from_slice(&chunk[..n]);
                if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    break Some(pos + 4);
                }
                if buf.len() > 16 * 1024 {
                    break None;
                }
            };

            let Some(hdr_end) = header_end else {
                continue;
            };

            let header_str = String::from_utf8_lossy(&buf[..hdr_end]).into_owned();
            let mut lines = header_str.split("\r\n");
            let request_line = lines.next().unwrap_or("");
            let mut req_parts = request_line.split_whitespace();
            let method = req_parts.next().unwrap_or("");
            let path = req_parts.next().unwrap_or("");

            let mut origin_hdr: Option<String> = None;
            let mut content_type = String::new();
            let mut content_length: usize = 0;

            for line in lines {
                if let Some((k, v)) = line.split_once(':') {
                    let key_lower = k.trim().to_ascii_lowercase();
                    let val = v.trim();
                    if key_lower == "origin" {
                        origin_hdr = Some(val.to_string());
                    } else if key_lower == "content-type" {
                        content_type = val.to_string();
                    } else if key_lower == "content-length" {
                        content_length = val.parse::<usize>().unwrap_or(0).min(32 * 1024);
                    }
                }
            }

            let origin = allowed_origin(origin_hdr.as_deref());

            if method.eq_ignore_ascii_case("OPTIONS") {
                write_http_response(&mut stream, "204 No Content", None, &origin, "").await;
                continue;
            }

            if method.eq_ignore_ascii_case("POST") && path.starts_with("/callback") {
                while buf.len() < hdr_end + content_length {
                    let n = stream.read(&mut chunk).await.unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.len() >= hdr_end + 32 * 1024 {
                        break;
                    }
                }
                let body_end = (hdr_end + content_length).min(buf.len());
                let body_str = String::from_utf8_lossy(&buf[hdr_end..body_end]).into_owned();

                match parse_callback_payload(&content_type, &body_str) {
                    Ok((received_state, id_token, access_token)) if received_state == nonce => {
                        let is_json = content_type.to_ascii_lowercase().contains("application/json");
                        if is_json {
                            write_http_response(
                                &mut stream,
                                "200 OK",
                                Some("application/json"),
                                &origin,
                                r#"{"ok":true}"#,
                            )
                            .await;
                        } else {
                            let html = "<!doctype html><html><body style=\"font-family:system-ui;background:#F5FBF7;color:#10231A;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0\"><div style=\"background:#fff;border:1px solid #D5E6DC;border-radius:16px;padding:28px;max-width:420px;text-align:center\"><h2 style=\"margin:0 0 8px\">Signed in to Prism Kanban</h2><p style=\"margin:0;color:#45604F;font-size:14px\">You can close this tab and return to the desktop app.</p></div></body></html>";
                            write_http_response(
                                &mut stream,
                                "200 OK",
                                Some("text/html; charset=utf-8"),
                                &origin,
                                html,
                            )
                            .await;
                        }
                        return Ok(DesktopGoogleTokens {
                            id_token,
                            access_token,
                        });
                    }
                    _ => {
                        write_http_response(
                            &mut stream,
                            "400 Bad Request",
                            Some("application/json"),
                            &origin,
                            r#"{"ok":false,"error":"Invalid state or token"}"#,
                        )
                        .await;
                        continue;
                    }
                }
            }

            write_http_response(
                &mut stream,
                "404 Not Found",
                Some("text/plain"),
                &origin,
                "Not Found",
            )
            .await;
        }
    };

    tokio::time::timeout(Duration::from_secs(180), wait_future)
        .await
        .map_err(|_| "Google sign-in timed out after 3 minutes. Please try again.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::{build_bridge_url, parse_callback_payload};

    #[test]
    fn builds_shell_safe_bridge_url() {
        let url = build_bridge_url("https://lapang-mauve.vercel.app/", 54321, "abc-123");
        assert_eq!(url, "https://lapang-mauve.vercel.app/?desktopAuth=54321.abc-123");
        assert!(!url.contains('&'));
    }

    #[test]
    fn parses_json_callback_payload() {
        let body = r#"{"state":"abc-123","idToken":"id.tok.val","accessToken":"acc+tok/1="}"#;
        let (state, id_tok, acc_tok) = parse_callback_payload("application/json", body).unwrap();
        assert_eq!(state, "abc-123");
        assert_eq!(id_tok.as_deref(), Some("id.tok.val"));
        assert_eq!(acc_tok.as_deref(), Some("acc+tok/1="));
    }

    #[test]
    fn parses_form_urlencoded_payload() {
        let body = "state=xyz-999&idToken=header.payload.sig&accessToken=tok%2B1%2F2%3D";
        let (state, id_tok, acc_tok) =
            parse_callback_payload("application/x-www-form-urlencoded", body).unwrap();
        assert_eq!(state, "xyz-999");
        assert_eq!(id_tok.as_deref(), Some("header.payload.sig"));
        assert_eq!(acc_tok.as_deref(), Some("tok+1/2="));
    }

    #[test]
    fn rejects_missing_tokens() {
        let body = r#"{"state":"abc-123","idToken":"","accessToken":null}"#;
        assert!(parse_callback_payload("application/json", body).is_err());
    }
}
