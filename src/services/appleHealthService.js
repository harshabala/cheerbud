const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateAndNormalizeIngest(body) {
  const errors = [];

  if (typeof body.steps7d !== "number" || body.steps7d < 0) {
    errors.push("steps7d must be a number >= 0");
  }
  if (typeof body.calories7d !== "number" || body.calories7d < 0) {
    errors.push("calories7d must be a number >= 0");
  }
  if (typeof body.sleepAvgHours !== "number" || body.sleepAvgHours < 0) {
    errors.push("sleepAvgHours must be a number >= 0");
  }
  if (!Array.isArray(body.trend)) {
    errors.push("trend must be an array");
  } else {
    for (let i = 0; i < body.trend.length; i++) {
      const item = body.trend[i];
      if (typeof item.date !== "string" || !DATE_RE.test(item.date)) {
        errors.push(`trend[${i}].date must be a YYYY-MM-DD string`);
      }
      if (typeof item.steps !== "number" || item.steps < 0) {
        errors.push(`trend[${i}].steps must be a number >= 0`);
      }
      if (typeof item.calories !== "number" || item.calories < 0) {
        errors.push(`trend[${i}].calories must be a number >= 0`);
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      provider: "appleHealth",
      syncedAt: new Date().toISOString(),
      totals: {
        steps7d: body.steps7d,
        calories7d: body.calories7d,
        sleepAvgHours: body.sleepAvgHours
      },
      trend: body.trend
    }
  };
}
