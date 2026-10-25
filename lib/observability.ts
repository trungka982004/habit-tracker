const allowedEvents = new Set([
  "api.sync_failed", "api.sync_load_failed", "api.authentication_failed", "api.registration_failed",
  "api.auth_login_failed", "database.health_check_failed", "client.sync_failed", "client.notification_failed",
]);
const allowedCodes = new Set(["database", "session", "network", "server", "invalid_credentials", "rate_limited", "permission", "schedule"]);

export function logSafeEvent(event: string, code: string, level: "info" | "warn" | "error" = "error") {
  if (!allowedEvents.has(event) || !allowedCodes.has(code)) return;
  const record = JSON.stringify({ timestamp: new Date().toISOString(), level, event, code });
  if (level === "info") console.info(record);
  else if (level === "warn") console.warn(record);
  else console.error(record);
}
