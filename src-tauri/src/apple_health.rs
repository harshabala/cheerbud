use regex::Regex;
use serde_json::Value;

/// Validate and normalize an Apple Health ingest payload.
/// Returns Ok(normalized_data) or Err(vec_of_error_strings).
pub fn validate_and_normalize(body: &Value) -> Result<Value, Vec<String>> {
    let mut errors = Vec::new();

    // Validate steps7d
    match body.get("steps7d").and_then(|v| v.as_f64()) {
        Some(v) if v >= 0.0 => {}
        _ => errors.push("steps7d must be a number >= 0".into()),
    }

    // Validate calories7d
    match body.get("calories7d").and_then(|v| v.as_f64()) {
        Some(v) if v >= 0.0 => {}
        _ => errors.push("calories7d must be a number >= 0".into()),
    }

    // Validate sleepAvgHours
    match body.get("sleepAvgHours").and_then(|v| v.as_f64()) {
        Some(v) if v >= 0.0 => {}
        _ => errors.push("sleepAvgHours must be a number >= 0".into()),
    }

    // Validate trend
    let date_re = Regex::new(r"^\d{4}-\d{2}-\d{2}$").unwrap();
    match body.get("trend").and_then(|v| v.as_array()) {
        Some(arr) => {
            for (i, item) in arr.iter().enumerate() {
                match item.get("date").and_then(|v| v.as_str()) {
                    Some(d) if date_re.is_match(d) => {}
                    _ => errors.push(format!("trend[{i}].date must be a YYYY-MM-DD string")),
                }
                match item.get("steps").and_then(|v| v.as_f64()) {
                    Some(v) if v >= 0.0 => {}
                    _ => errors.push(format!("trend[{i}].steps must be a number >= 0")),
                }
                match item.get("calories").and_then(|v| v.as_f64()) {
                    Some(v) if v >= 0.0 => {}
                    _ => errors.push(format!("trend[{i}].calories must be a number >= 0")),
                }
            }
        }
        None => errors.push("trend must be an array".into()),
    }

    if !errors.is_empty() {
        return Err(errors);
    }

    // Build normalized output
    let steps7d = body["steps7d"].as_f64().unwrap();
    let calories7d = body["calories7d"].as_f64().unwrap();
    let sleep_avg = body["sleepAvgHours"].as_f64().unwrap();
    let trend = body["trend"].clone();

    Ok(serde_json::json!({
        "provider": "appleHealth",
        "syncedAt": chrono::Utc::now().to_rfc3339(),
        "totals": {
            "steps7d": steps7d,
            "calories7d": calories7d,
            "sleepAvgHours": sleep_avg
        },
        "trend": trend
    }))
}
