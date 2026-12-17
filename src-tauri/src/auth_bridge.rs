use serde::{Deserialize, Serialize};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;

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
    let (state, id_token, access_token) =
        if ct_lower.contains("application/json") || body.trim_start().starts_with('{') {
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
                        "accessToken" | "access_token" if !val.is_empty() => {
                            access_token = Some(val)
                        }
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
    stream: &mut TcpStream,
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

async fn handle_connection(
    mut stream: TcpStream,
    nonce: String,
    tx: mpsc::Sender<DesktopGoogleTokens>,
) {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 2048];
    let header_end = loop {
        let n = stream.read(&mut chunk).await.unwrap_or(0);
        if n == 0 {
            return;
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos + 4;
        }
        if buf.len() > 16 * 1024 {
            return;
        }
    };

    let header_str = String::from_utf8_lossy(&buf[..header_end]).into_owned();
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
        eprintln!("[auth_bridge] OPTIONS {path} from {origin}");
        write_http_response(&mut stream, "204 No Content", None, &origin, "").await;
        return;
    }

    if method.eq_ignore_ascii_case("POST") && path.starts_with("/callback") {
        while buf.len() < header_end + content_length {
            let n = stream.read(&mut chunk).await.unwrap_or(0);
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&chunk[..n]);
            if buf.len() >= header_end + 32 * 1024 {
                break;
            }
        }
        let body_end = (header_end + content_length).min(buf.len());
        let body_str = String::from_utf8_lossy(&buf[header_end..body_end]).into_owned();

        match parse_callback_payload(&content_type, &body_str) {
            Ok((received_state, id_token, access_token)) if received_state == nonce => {
                eprintln!("[auth_bridge] received valid callback tokens");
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
                let _ = tx
                    .send(DesktopGoogleTokens {
                        id_token,
                        access_token,
                    })
                    .await;
            }
            _ => {
                eprintln!("[auth_bridge] rejected callback with invalid state or missing token");
                write_http_response(
                    &mut stream,
                    "400 Bad Request",
                    Some("application/json"),
                    &origin,
                    r#"{"ok":false,"error":"Invalid state or token"}"#,
                )
                .await;
            }
        }
        return;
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

pub async fn serve_auth_listener(
    listener: TcpListener,
    nonce: String,
) -> Result<DesktopGoogleTokens, String> {
    let (tx, mut rx) = mpsc::channel::<DesktopGoogleTokens>(1);

    let wait_future = async {
        loop {
            tokio::select! {
                maybe_tokens = rx.recv() => {
                    if let Some(tokens) = maybe_tokens {
                        return Ok(tokens);
                    }
                    return Err("Auth callback channel closed unexpectedly.".to_string());
                }
                accept_res = listener.accept() => {
                    let (stream, _) = accept_res
                        .map_err(|e| format!("Auth callback accept failed: {e}"))?;
                    let conn_nonce = nonce.clone();
                    let conn_tx = tx.clone();
                    tokio::spawn(async move {
                        let _ = tokio::time::timeout(
                            Duration::from_secs(10),
                            handle_connection(stream, conn_nonce, conn_tx),
                        )
                        .await;
                    });
                }
            }
        }
    };

    tokio::time::timeout(Duration::from_secs(180), wait_future)
        .await
        .map_err(|_| "Google sign-in timed out after 3 minutes. Please try again.".to_string())?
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
    eprintln!("[auth_bridge] listening on 127.0.0.1:{port}, opening {auth_url}");
    open_system_browser(&auth_url)?;

    serve_auth_listener(listener, nonce).await
}

#[cfg(test)]
mod tests {
    use super::{build_bridge_url, parse_callback_payload, serve_auth_listener};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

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

    #[tokio::test]
    async fn handles_idle_preconnect_socket_concurrently_with_options_and_post() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let nonce = "test-nonce-1".to_string();

        let server_handle = tokio::spawn(serve_auth_listener(listener, nonce.clone()));

        // Socket 1: simulate Chrome speculative preconnect that sends 0 bytes and stays open
        let _idle_socket = TcpStream::connect(("127.0.0.1", port)).await.unwrap();

        // Socket 2: OPTIONS preflight must succeed immediately despite idle_socket
        let mut opt_sock = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        opt_sock
            .write_all(
                b"OPTIONS /callback HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: https://lapang-mauve.vercel.app\r\n\r\n",
            )
            .await
            .unwrap();
        let mut opt_resp = String::new();
        opt_sock.read_to_string(&mut opt_resp).await.unwrap();
        assert!(opt_resp.contains("204 No Content"));
        assert!(opt_resp.contains("Access-Control-Allow-Private-Network: true"));

        // Socket 3: POST /callback with JSON tokens
        let mut post_sock = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let payload = r#"{"state":"test-nonce-1","idToken":"id.jwt","accessToken":"acc.tok"}"#;
        let req = format!(
            "POST /callback HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: https://lapang-mauve.vercel.app\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            payload.len(),
            payload
        );
        post_sock.write_all(req.as_bytes()).await.unwrap();
        let mut post_resp = String::new();
        post_sock.read_to_string(&mut post_resp).await.unwrap();
        assert!(post_resp.contains("200 OK"));
        assert!(post_resp.contains(r#"{"ok":true}"#));

        let tokens = server_handle.await.unwrap().unwrap();
        assert_eq!(tokens.id_token.as_deref(), Some("id.jwt"));
        assert_eq!(tokens.access_token.as_deref(), Some("acc.tok"));
    }
}
