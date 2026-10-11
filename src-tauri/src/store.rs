use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    pub reports: Vec<Report>,
    pub integrations: Integrations,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub id: String,
    pub original_name: String,
    pub stored_name: String,
    pub mime_type: String,
    pub size: u64,
    pub notes: String,
    pub uploaded_at: String,
    pub path: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Integrations {
    pub google_fit: IntegrationState,
    pub apple_health: IntegrationState,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationState {
    pub connected: bool,
    pub last_sync: Option<String>,
    pub data: serde_json::Value,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Dashboard {
    pub summary: DashboardSummary,
    pub trend: Vec<serde_json::Value>,
    pub integrations: Integrations,
    pub reports: Vec<Report>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DashboardSummary {
    pub reports_uploaded: usize,
    pub steps7d: i64,
    pub calories7d: i64,
    pub sleep_avg_hours: f64,
    pub last_report_uploaded_at: Option<String>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            reports: Vec::new(),
            integrations: Integrations {
                google_fit: IntegrationState {
                    connected: false,
                    last_sync: None,
                    data: serde_json::json!({}),
                },
                apple_health: IntegrationState {
                    connected: false,
                    last_sync: None,
                    data: serde_json::json!({}),
                },
            },
        }
    }
}

pub fn data_dir() -> PathBuf {
    dirs::home_dir()
        .expect("Could not determine home directory")
        .join(".cheerbud")
}

fn state_file_path() -> PathBuf {
    data_dir().join("app-state.json")
}

pub fn load_or_create_state() -> AppState {
    let path = state_file_path();

    // If no state file exists, attempt migration from old Node.js data directory
    if !path.exists() {
        migrate_from_old_data_dir();
    }

    if path.exists() {
        match fs::read_to_string(&path) {
            Ok(contents) => match serde_json::from_str(&contents) {
                Ok(state) => return state,
                Err(e) => eprintln!("Failed to parse state file: {e}"),
            },
            Err(e) => eprintln!("Failed to read state file: {e}"),
        }
    }

    let state = AppState::default();
    save_state(&state);
    state
}

/// One-time migration from the old Node.js `data/` directory to `~/.cheerbud/`.
fn migrate_from_old_data_dir() {
    // Try known locations for old data
    let candidates = vec![
        // Relative to where the user likely ran the old app
        dirs::home_dir().map(|h| h.join("code/CheerBud/data")),
    ];

    let old_dir = candidates
        .into_iter()
        .flatten()
        .find(|p| p.join("app-state.json").exists());

    let old_dir = match old_dir {
        Some(d) => d,
        None => return, // No old data found, skip migration silently
    };

    eprintln!("[CheerBud] Found old data directory at {:?}, migrating...", old_dir);

    let new_dir = data_dir();
    fs::create_dir_all(&new_dir).ok();

    // 1. Copy app-state.json
    let old_state = old_dir.join("app-state.json");
    let new_state = new_dir.join("app-state.json");
    if old_state.exists() {
        match fs::read_to_string(&old_state) {
            Ok(contents) => {
                // Parse, update report paths, and save
                if let Ok(mut state) = serde_json::from_str::<AppState>(&contents) {
                    let new_uploads = new_dir.join("uploads");
                    fs::create_dir_all(&new_uploads).ok();

                    for report in &mut state.reports {
                        let old_file = std::path::Path::new(&report.path);
                        if old_file.exists() {
                            let new_file = new_uploads.join(&report.stored_name);
                            if fs::copy(old_file, &new_file).is_ok() {
                                report.path = new_file.to_string_lossy().to_string();
                            }
                        }
                    }

                    save_state(&state);
                    eprintln!("[CheerBud] Migrated app state with {} reports", state.reports.len());
                } else {
                    // Can't parse, just copy as-is
                    fs::copy(&old_state, &new_state).ok();
                    eprintln!("[CheerBud] Copied app-state.json (unparseable, raw copy)");
                }
            }
            Err(e) => eprintln!("[CheerBud] Failed to read old state: {e}"),
        }
    }

    // 2. Copy google-fit-tokens.json if exists
    let old_tokens = old_dir.join("google-fit-tokens.json");
    let new_tokens = new_dir.join("google-fit-tokens.json");
    if old_tokens.exists() && !new_tokens.exists() {
        if fs::copy(&old_tokens, &new_tokens).is_ok() {
            eprintln!("[CheerBud] Migrated Google Fit tokens");
        }
    }

    eprintln!("[CheerBud] Migration complete");
}

pub fn save_state(state: &AppState) {
    let dir = data_dir();
    fs::create_dir_all(&dir).ok();
    let path = state_file_path();
    let json = serde_json::to_string_pretty(state).expect("Failed to serialize state");
    fs::write(&path, json).ok();
}

pub fn get_state(state: &Mutex<AppState>) -> AppState {
    state.lock().unwrap().clone()
}

fn extract_f64(value: &serde_json::Value, keys: &[&str]) -> f64 {
    let mut current = value;
    for key in keys {
        current = match current.get(key) {
            Some(v) => v,
            None => return 0.0,
        };
    }
    current.as_f64().unwrap_or(0.0)
}

fn extract_trend(data: &serde_json::Value) -> Vec<serde_json::Value> {
    data.get("trend")
        .and_then(|t| t.as_array())
        .cloned()
        .unwrap_or_default()
}

pub fn build_dashboard(state: &AppState) -> Dashboard {
    let google_data = &state.integrations.google_fit.data;
    let apple_data = &state.integrations.apple_health.data;

    let steps7d = extract_f64(google_data, &["totals", "steps7d"])
        + extract_f64(apple_data, &["totals", "steps7d"]);
    let calories7d = extract_f64(google_data, &["totals", "calories7d"])
        + extract_f64(apple_data, &["totals", "calories7d"]);
    let sleep_avg_hours = extract_f64(apple_data, &["totals", "sleepAvgHours"]);

    let google_trend = extract_trend(google_data);
    let apple_trend = extract_trend(apple_data);
    let trend = if !google_trend.is_empty() {
        google_trend
    } else if !apple_trend.is_empty() {
        apple_trend
    } else {
        Vec::new()
    };

    let last_report_uploaded_at = state
        .reports
        .first()
        .map(|r| r.uploaded_at.clone());

    Dashboard {
        summary: DashboardSummary {
            reports_uploaded: state.reports.len(),
            steps7d: steps7d as i64,
            calories7d: calories7d as i64,
            sleep_avg_hours,
            last_report_uploaded_at,
        },
        trend,
        integrations: state.integrations.clone(),
        reports: state.reports.iter().take(8).cloned().collect(),
    }
}
