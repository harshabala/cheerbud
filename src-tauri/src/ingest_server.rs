use std::sync::{Arc, Mutex};
use std::thread;

use crate::apple_health;
use crate::config;
use crate::store::{self, AppState};

/// Handle that allows stopping the ingest server.
#[allow(dead_code)]
pub struct IngestHandle {
    server: Arc<tiny_http::Server>,
}

#[allow(dead_code)]
impl IngestHandle {
    /// Stop the running server.
    pub fn stop(&self) {
        self.server.unblock();
    }
}

/// Start the Apple Health ingest HTTP server on a background thread.
/// Tries the configured port, then up to 20 sequential ports if busy.
/// Returns the handle (for stopping) and the actual bound port.
pub fn start(
    state: Arc<Mutex<AppState>>,
) -> Result<(IngestHandle, u16), String> {
    let cfg = config::load_or_create_config();
    let base_port = cfg.ingest_port;

    // Try binding to ports base_port .. base_port+20
    let mut server_opt = None;
    let mut bound_port = base_port;

    for offset in 0..20u16 {
        let port = base_port.saturating_add(offset);
        let addr = format!("0.0.0.0:{port}");
        match tiny_http::Server::http(&addr) {
            Ok(s) => {
                bound_port = port;
                server_opt = Some(s);
                break;
            }
            Err(_) => continue,
        }
    }

    let server = server_opt.ok_or_else(|| {
        format!("Could not bind ingest server on ports {base_port}–{}", base_port + 19)
    })?;

    let server = Arc::new(server);
    let handle = IngestHandle {
        server: Arc::clone(&server),
    };

    let api_key = cfg.apple_health_ingest_key.clone();

    // Spawn a background thread to handle requests
    thread::spawn(move || {
        for request in server.incoming_requests() {
            handle_request(request, &state, &api_key);
        }
    });

    eprintln!("[CheerBud] Apple Health ingest server listening on 0.0.0.0:{bound_port}");
    Ok((handle, bound_port))
}

fn handle_request(
    mut request: tiny_http::Request,
    state: &Arc<Mutex<AppState>>,
    api_key: &str,
) {
    let method = request.method().to_string();
    let url = request.url().to_string();

    // Only handle POST /api/integrations/apple-health/ingest
    if method != "POST" || url != "/api/integrations/apple-health/ingest" {
        let resp = tiny_http::Response::from_string(
            r#"{"error":"Not Found"}"#,
        )
        .with_status_code(404)
        .with_header(
            tiny_http::Header::from_bytes("Content-Type", "application/json").unwrap(),
        );
        request.respond(resp).ok();
        return;
    }

    // Validate API key if configured
    if !api_key.is_empty() {
        let provided_key = request
            .headers()
            .iter()
            .find(|h| h.field.as_str().to_string().eq_ignore_ascii_case("x-api-key"))
            .map(|h| h.value.as_str().to_string());

        match provided_key {
            Some(k) if k == api_key => {}
            _ => {
                let resp = tiny_http::Response::from_string(
                    r#"{"error":"Unauthorized"}"#,
                )
                .with_status_code(401)
                .with_header(
                    tiny_http::Header::from_bytes("Content-Type", "application/json")
                        .unwrap(),
                );
                request.respond(resp).ok();
                return;
            }
        }
    }

    // Read body
    let mut body = String::new();
    if let Err(_) = std::io::Read::read_to_string(request.as_reader(), &mut body) {
        let resp = tiny_http::Response::from_string(
            r#"{"error":"Failed to read request body"}"#,
        )
        .with_status_code(400)
        .with_header(
            tiny_http::Header::from_bytes("Content-Type", "application/json").unwrap(),
        );
        request.respond(resp).ok();
        return;
    }

    // Parse JSON
    let parsed: serde_json::Value = match serde_json::from_str(&body) {
        Ok(v) => v,
        Err(e) => {
            let resp = tiny_http::Response::from_string(format!(
                r#"{{"error":"Invalid JSON: {e}"}}"#
            ))
            .with_status_code(400)
            .with_header(
                tiny_http::Header::from_bytes("Content-Type", "application/json").unwrap(),
            );
            request.respond(resp).ok();
            return;
        }
    };

    // Validate and normalize
    match apple_health::validate_and_normalize(&parsed) {
        Ok(normalized) => {
            // Update app state
            {
                let mut app_state = state.lock().unwrap();
                app_state.integrations.apple_health.connected = true;
                app_state.integrations.apple_health.last_sync =
                    Some(chrono::Utc::now().to_rfc3339());
                app_state.integrations.apple_health.data = normalized.clone();
                store::save_state(&app_state);
            }

            let response_body = serde_json::json!({
                "success": true,
                "data": normalized
            })
            .to_string();

            let resp = tiny_http::Response::from_string(response_body)
                .with_status_code(201)
                .with_header(
                    tiny_http::Header::from_bytes("Content-Type", "application/json")
                        .unwrap(),
                );
            request.respond(resp).ok();
        }
        Err(errors) => {
            let response_body = serde_json::json!({
                "success": false,
                "errors": errors
            })
            .to_string();

            let resp = tiny_http::Response::from_string(response_body)
                .with_status_code(400)
                .with_header(
                    tiny_http::Header::from_bytes("Content-Type", "application/json")
                        .unwrap(),
                );
            request.respond(resp).ok();
        }
    }
}
