mod commands;
mod store;

use std::sync::Mutex;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_state = store::load_or_create_state();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Mutex::new(initial_state))
        .invoke_handler(tauri::generate_handler![
            commands::get_dashboard,
            commands::get_reports,
            commands::upload_report,
            commands::open_report,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CheerBud");
}
