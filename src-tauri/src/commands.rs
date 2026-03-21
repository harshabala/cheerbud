use std::sync::Mutex;
use tauri::State;

use crate::store::{self, AppState};

#[tauri::command]
pub fn get_dashboard(state: State<'_, Mutex<AppState>>) -> Result<serde_json::Value, String> {
    let app_state = store::get_state(&state);
    let dashboard = store::build_dashboard(&app_state);
    serde_json::to_value(dashboard).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_reports(state: State<'_, Mutex<AppState>>) -> Result<serde_json::Value, String> {
    let app_state = store::get_state(&state);
    Ok(serde_json::json!({ "reports": app_state.reports }))
}
