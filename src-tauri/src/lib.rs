mod apple_health;
mod commands;
mod config;
mod google_fit;
mod ingest_server;
mod store;

use std::sync::{Arc, Mutex};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_state = store::load_or_create_state();
    let shared_state = Arc::new(Mutex::new(initial_state));

    // Start Apple Health ingest server in background
    let ingest_state = Arc::clone(&shared_state);
    match ingest_server::start(ingest_state) {
        Ok((_handle, port)) => {
            eprintln!("[CheerBud] Ingest server started on port {port}");
        }
        Err(e) => {
            eprintln!("[CheerBud] Warning: Could not start ingest server: {e}");
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(shared_state)
        .invoke_handler(tauri::generate_handler![
            commands::get_dashboard,
            commands::get_reports,
            commands::upload_report,
            commands::open_report,
            commands::get_config,
            commands::save_config_cmd,
            commands::google_fit_auth,
            commands::google_fit_sync,
            commands::google_fit_disconnect,
            commands::apple_health_ingest,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CheerBud");
}
