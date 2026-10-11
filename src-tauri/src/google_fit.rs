use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader, Write as IoWrite};
use std::net::TcpListener;
use std::time::Duration;

use crate::store;

const GOOGLE_AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const GOOGLE_FIT_SCOPE: &str = "https://www.googleapis.com/auth/fitness.activity.read";
const GOOGLE_FIT_AGGREGATE_URL: &str =
    "https://www.googleapis.com/fitness/v1/users/me/dataset:aggregate";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GoogleFitTokens {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
}

fn tokens_path() -> std::path::PathBuf {
    store::data_dir().join("google-fit-tokens.json")
}

pub fn load_tokens() -> Option<GoogleFitTokens> {
    let path = tokens_path();
    if !path.exists() {
        return None;
    }
    let contents = fs::read_to_string(&path).ok()?;
    serde_json::from_str(&contents).ok()
}

pub fn save_tokens(tokens: &GoogleFitTokens) {
    let dir = store::data_dir();
    fs::create_dir_all(&dir).ok();
    let json = serde_json::to_string_pretty(tokens).expect("Failed to serialize tokens");
    fs::write(tokens_path(), json).ok();
}

pub fn delete_tokens() {
    let path = tokens_path();
    if path.exists() {
        fs::remove_file(&path).ok();
    }
}

pub fn build_auth_url(client_id: &str, redirect_uri: &str, state: &str) -> String {
    let params = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", GOOGLE_FIT_SCOPE)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent")
        .append_pair("state", state)
        .finish();
    format!("{GOOGLE_AUTH_URL}?{params}")
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: i64,
}

pub async fn exchange_auth_code(
    code: &str,
    client_id: &str,
    client_secret: &str,
    redirect_uri: &str,
) -> Result<GoogleFitTokens, String> {
    let client = reqwest::Client::new();
    let params = [
        ("code", code),
        ("client_id", client_id),
        ("client_secret", client_secret),
        ("redirect_uri", redirect_uri),
        ("grant_type", "authorization_code"),
    ];

    let resp = client
        .post(GOOGLE_TOKEN_URL)
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Token exchange request failed: {e}"))?;

    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Token exchange failed: {text}"));
    }

    let data: TokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse token response: {e}"))?;

    let now_ms = chrono::Utc::now().timestamp_millis();
    Ok(GoogleFitTokens {
        access_token: data.access_token,
        refresh_token: data.refresh_token.unwrap_or_default(),
        expires_at: now_ms + data.expires_in * 1000,
    })
}

pub async fn refresh_access_token(
    refresh_token: &str,
    client_id: &str,
    client_secret: &str,
) -> Result<GoogleFitTokens, String> {
    let client = reqwest::Client::new();
    let params = [
        ("refresh_token", refresh_token),
        ("client_id", client_id),
        ("client_secret", client_secret),
        ("grant_type", "refresh_token"),
    ];

    let resp = client
        .post(GOOGLE_TOKEN_URL)
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Token refresh request failed: {e}"))?;

    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Token refresh failed: {text}"));
    }

    let data: TokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse refresh response: {e}"))?;

    let now_ms = chrono::Utc::now().timestamp_millis();
    Ok(GoogleFitTokens {
        access_token: data.access_token,
        refresh_token: refresh_token.to_string(),
        expires_at: now_ms + data.expires_in * 1000,
    })
}

pub async fn get_valid_access_token(
    client_id: &str,
    client_secret: &str,
) -> Option<String> {
    let tokens = load_tokens()?;
    let now_ms = chrono::Utc::now().timestamp_millis();

    // If not expired (with 60s buffer), use existing token
    if now_ms < tokens.expires_at - 60_000 {
        return Some(tokens.access_token);
    }

    // Try to refresh
    match refresh_access_token(&tokens.refresh_token, client_id, client_secret).await {
        Ok(refreshed) => {
            save_tokens(&refreshed);
            Some(refreshed.access_token)
        }
        Err(_) => {
            delete_tokens();
            None
        }
    }
}

pub async fn fetch_fitness_summary(
    access_token: &str,
    days: u32,
) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::new();
    let now_ms = chrono::Utc::now().timestamp_millis();
    let start_ms = now_ms - (days as i64) * 24 * 60 * 60 * 1000;

    let body = serde_json::json!({
        "aggregateBy": [
            { "dataTypeName": "com.google.step_count.delta" },
            { "dataTypeName": "com.google.calories.expended" }
        ],
        "bucketByTime": { "durationMillis": 86_400_000 },
        "startTimeMillis": start_ms,
        "endTimeMillis": now_ms
    });

    let resp = client
        .post(GOOGLE_FIT_AGGREGATE_URL)
        .header("Authorization", format!("Bearer {access_token}"))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Google Fit API request failed: {e}"))?;

    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Google Fit sync failed: {text}"));
    }

    let payload: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Fit response: {e}"))?;

    // Parse buckets into trend data
    let buckets = payload
        .get("bucket")
        .and_then(|b| b.as_array())
        .cloned()
        .unwrap_or_default();

    let mut trend = Vec::new();
    let mut total_steps: f64 = 0.0;
    let mut total_calories: f64 = 0.0;

    for bucket in &buckets {
        let datasets = bucket
            .get("dataset")
            .and_then(|d| d.as_array())
            .cloned()
            .unwrap_or_default();

        let steps = sum_points(&datasets, "step_count");
        let calories = sum_points(&datasets, "calories");
        total_steps += steps;
        total_calories += calories;

        let date = bucket
            .get("startTimeMillis")
            .and_then(|s| s.as_str().or_else(|| s.as_i64().map(|_| "")))
            .unwrap_or("");

        let start_millis = bucket
            .get("startTimeMillis")
            .and_then(|v| v.as_str().and_then(|s| s.parse::<i64>().ok()).or(v.as_i64()))
            .unwrap_or(0);

        let date_str = chrono::DateTime::from_timestamp_millis(start_millis)
            .map(|dt| dt.format("%Y-%m-%d").to_string())
            .unwrap_or_else(|| date.to_string());

        trend.push(serde_json::json!({
            "date": date_str,
            "steps": steps.round() as i64,
            "calories": calories.round() as i64,
        }));
    }

    Ok(serde_json::json!({
        "provider": "googleFit",
        "syncedAt": chrono::Utc::now().to_rfc3339(),
        "totals": {
            "steps7d": total_steps.round() as i64,
            "calories7d": total_calories.round() as i64,
        },
        "trend": trend
    }))
}

fn sum_points(datasets: &[serde_json::Value], data_type: &str) -> f64 {
    for ds in datasets {
        let source_id = ds
            .get("dataSourceId")
            .and_then(|s| s.as_str())
            .unwrap_or("");
        if !source_id.contains(data_type) {
            continue;
        }
        let points = ds
            .get("point")
            .and_then(|p| p.as_array())
            .cloned()
            .unwrap_or_default();
        let mut total = 0.0;
        for point in &points {
            let values = point
                .get("value")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            for val in &values {
                if let Some(int_val) = val.get("intVal").and_then(|v| v.as_f64()) {
                    total += int_val;
                } else if let Some(fp_val) = val.get("fpVal").and_then(|v| v.as_f64()) {
                    total += fp_val;
                }
            }
        }
        return total;
    }
    0.0
}

/// Start a temporary TcpListener, open browser for OAuth, wait for callback.
/// Returns the authorization code and the redirect_uri used.
pub fn run_oauth_listener(
    client_id: &str,
    state_param: &str,
) -> Result<(String, String), String> {
    // Bind to random available port
    let listener =
        TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Failed to bind listener: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to get port: {e}"))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}");

    // Set a timeout so we don't block forever
    listener
        .set_nonblocking(false)
        .ok();

    let auth_url = build_auth_url(client_id, &redirect_uri, state_param);
    open::that(&auth_url).map_err(|e| format!("Failed to open browser: {e}"))?;

    // Wait for callback (with timeout)
    listener
        .set_nonblocking(true)
        .ok();

    let start = std::time::Instant::now();
    let timeout = Duration::from_secs(120);

    loop {
        if start.elapsed() > timeout {
            return Err("OAuth timeout — no callback received within 120 seconds.".into());
        }

        match listener.accept() {
            Ok((mut stream, _)) => {
                // Read the HTTP request
                let mut reader = BufReader::new(&stream);
                let mut request_line = String::new();
                reader.read_line(&mut request_line).ok();

                // Parse query params from GET /?code=...&state=...
                let code = extract_param(&request_line, "code");
                let received_state = extract_param(&request_line, "state");
                let error = extract_param(&request_line, "error");

                // Send a response to close the browser tab
                let html = if error.is_some() {
                    "<html><body><h2>Connection failed.</h2><p>You can close this tab.</p></body></html>"
                } else {
                    "<html><body><h2>Connected!</h2><p>You can close this tab and return to CheerBud.</p></body></html>"
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\n\r\n{}",
                    html.len(),
                    html
                );
                stream.write_all(response.as_bytes()).ok();
                stream.flush().ok();

                if let Some(err) = error {
                    return Err(format!("Google returned error: {err}"));
                }

                // Validate state
                if received_state.as_deref() != Some(state_param) {
                    return Err("Invalid OAuth state parameter.".into());
                }

                match code {
                    Some(c) => return Ok((c, redirect_uri)),
                    None => return Err("No authorization code received.".into()),
                }
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
                continue;
            }
            Err(e) => {
                return Err(format!("Listener error: {e}"));
            }
        }
    }
}

fn extract_param(request_line: &str, param: &str) -> Option<String> {
    // Request line looks like: "GET /?code=xxx&state=yyy HTTP/1.1"
    let path = request_line.split_whitespace().nth(1)?;
    let query = path.split('?').nth(1)?;
    for pair in query.split('&') {
        let mut parts = pair.splitn(2, '=');
        let key = parts.next()?;
        let value = parts.next()?;
        if key == param {
            return Some(url::form_urlencoded::parse(value.as_bytes())
                .next()
                .map(|(_, v)| v.to_string())
                .unwrap_or_else(|| value.to_string()));
        }
    }
    None
}
