use serde::{Deserialize, Serialize};
use std::fs;

use crate::store;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub google_client_id: String,
    pub google_client_secret: String,
    pub apple_health_ingest_key: String,
    pub ingest_port: u16,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            google_client_id: String::new(),
            google_client_secret: String::new(),
            apple_health_ingest_key: String::new(),
            ingest_port: 3000,
        }
    }
}

fn config_path() -> std::path::PathBuf {
    store::data_dir().join("config.json")
}

pub fn load_or_create_config() -> AppConfig {
    let path = config_path();

    if path.exists() {
        if let Ok(contents) = fs::read_to_string(&path) {
            if let Ok(config) = serde_json::from_str(&contents) {
                return config;
            }
        }
    }

    let config = AppConfig::default();
    save_config(&config);
    config
}

pub fn save_config(config: &AppConfig) {
    let dir = store::data_dir();
    fs::create_dir_all(&dir).ok();
    let path = config_path();
    let json = serde_json::to_string_pretty(config).expect("Failed to serialize config");
    fs::write(&path, json).ok();
}
