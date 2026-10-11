use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::State;
use uuid::Uuid;

use crate::apple_health;
use crate::config::{self, AppConfig};
use crate::google_fit;
use crate::store::{self, AppState, Report};

const ALLOWED_EXTENSIONS: &[&str] = &["pdf", "png", "jpg", "jpeg", "webp", "heic", "heif"];
const MAX_FILE_SIZE: u64 = 15 * 1024 * 1024; // 15 MB

#[tauri::command]
pub fn get_dashboard(state: State<'_, Arc<Mutex<AppState>>>) -> Result<serde_json::Value, String> {
    let app_state = store::get_state(&state);
    let dashboard = store::build_dashboard(&app_state);
    serde_json::to_value(dashboard).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_reports(state: State<'_, Arc<Mutex<AppState>>>) -> Result<serde_json::Value, String> {
    let app_state = store::get_state(&state);
    Ok(serde_json::json!({ "reports": app_state.reports }))
}

#[tauri::command]
pub fn upload_report(
    state: State<'_, Arc<Mutex<AppState>>>,
    path: String,
    notes: String,
) -> Result<serde_json::Value, String> {
    let source = Path::new(&path);

    if !source.exists() {
        return Err("File does not exist.".into());
    }

    // Validate extension
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();

    if !ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
        return Err("Only PDF and image files (png, jpg, webp, heic, heif) are allowed.".into());
    }

    // Validate size
    let metadata = fs::metadata(source).map_err(|e| format!("Cannot read file: {e}"))?;
    if metadata.len() > MAX_FILE_SIZE {
        return Err("File exceeds 15 MB limit.".into());
    }

    // Reject HTML in notes
    if notes.contains('<') && notes.contains('>') {
        return Err("Notes must not contain HTML.".into());
    }

    // Copy to uploads directory
    let uploads_dir = store::data_dir().join("uploads");
    fs::create_dir_all(&uploads_dir).map_err(|e| format!("Cannot create uploads dir: {e}"))?;

    let stored_name = format!("{}.{}", Uuid::new_v4(), ext);
    let dest = uploads_dir.join(&stored_name);
    fs::copy(source, &dest).map_err(|e| format!("Failed to copy file: {e}"))?;

    let original_name = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();

    let report = Report {
        id: Uuid::new_v4().to_string(),
        original_name,
        stored_name: stored_name.clone(),
        mime_type: match ext.as_str() {
            "pdf" => "application/pdf".into(),
            "png" => "image/png".into(),
            "jpg" | "jpeg" => "image/jpeg".into(),
            "webp" => "image/webp".into(),
            "heic" | "heif" => "image/heic".into(),
            _ => "application/octet-stream".into(),
        },
        size: metadata.len(),
        notes,
        uploaded_at: chrono::Utc::now().to_rfc3339(),
        path: dest.to_string_lossy().to_string(),
    };

    // Add to state
    {
        let mut app_state = state.lock().unwrap();
        app_state.reports.insert(0, report.clone());
        store::save_state(&app_state);
    }

    serde_json::to_value(&report).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_report(stored_name: String) -> Result<(), String> {
    let file_path = store::data_dir().join("uploads").join(&stored_name);

    if !file_path.exists() {
        return Err("Report file not found.".into());
    }

    open::that(&file_path).map_err(|e| format!("Failed to open file: {e}"))
}

// ── Config commands ─────────────────────────────────────────────────

#[tauri::command]
pub fn get_config() -> Result<serde_json::Value, String> {
    let config = config::load_or_create_config();
    serde_json::to_value(config).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_config_cmd(config: AppConfig) -> Result<(), String> {
    config::save_config(&config);
    Ok(())
}

// ── Google Fit commands ─────────────────────────────────────────────

#[tauri::command]
pub async fn google_fit_auth(
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<serde_json::Value, String> {
    let config = config::load_or_create_config();
    if config.google_client_id.is_empty() || config.google_client_secret.is_empty() {
        return Err("Google client ID and secret must be configured first.".into());
    }

    let state_param = uuid::Uuid::new_v4().to_string();

    // Run the OAuth listener in a blocking thread (it opens the browser and waits)
    let client_id = config.google_client_id.clone();
    let state_clone = state_param.clone();

    let (code, redirect_uri) = tokio::task::spawn_blocking(move || {
        google_fit::run_oauth_listener(&client_id, &state_clone)
    })
    .await
    .map_err(|e| format!("OAuth listener task failed: {e}"))??;

    // Exchange the code for tokens
    let tokens = google_fit::exchange_auth_code(
        &code,
        &config.google_client_id,
        &config.google_client_secret,
        &redirect_uri,
    )
    .await?;

    google_fit::save_tokens(&tokens);

    // Update integration state
    {
        let mut app_state = state.lock().unwrap();
        app_state.integrations.google_fit.connected = true;
        store::save_state(&app_state);
    }

    Ok(serde_json::json!({ "connected": true }))
}

#[tauri::command]
pub async fn google_fit_sync(
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<serde_json::Value, String> {
    let config = config::load_or_create_config();

    let access_token = google_fit::get_valid_access_token(
        &config.google_client_id,
        &config.google_client_secret,
    )
    .await
    .ok_or("Not connected to Google Fit. Please authenticate first.")?;

    let summary = google_fit::fetch_fitness_summary(&access_token, 7).await?;

    // Update integration state
    {
        let mut app_state = state.lock().unwrap();
        app_state.integrations.google_fit.connected = true;
        app_state.integrations.google_fit.last_sync =
            Some(chrono::Utc::now().to_rfc3339());
        app_state.integrations.google_fit.data = summary.clone();
        store::save_state(&app_state);
    }

    Ok(summary)
}

#[tauri::command]
pub fn google_fit_disconnect(
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<(), String> {
    google_fit::delete_tokens();

    let mut app_state = state.lock().unwrap();
    app_state.integrations.google_fit.connected = false;
    app_state.integrations.google_fit.last_sync = None;
    app_state.integrations.google_fit.data = serde_json::Value::Null;
    store::save_state(&app_state);

    Ok(())
}

// ── Apple Health commands ───────────────────────────────────────────

#[tauri::command]
pub fn apple_health_ingest(
    state: State<'_, Arc<Mutex<AppState>>>,
    data: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let normalized = apple_health::validate_and_normalize(&data)
        .map_err(|errs| errs.join("; "))?;

    let mut app_state = state.lock().unwrap();
    app_state.integrations.apple_health.connected = true;
    app_state.integrations.apple_health.last_sync =
        Some(chrono::Utc::now().to_rfc3339());
    app_state.integrations.apple_health.data = normalized.clone();
    store::save_state(&app_state);

    Ok(normalized)
}
