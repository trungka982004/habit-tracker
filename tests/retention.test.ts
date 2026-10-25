import assert from "node:assert/strict";
import test from "node:test";
import { getSmartReminderSuggestion, localTimeParts, resolveHabitReminder, validateReminderPreferences, validTimezone, withinQuietHours } from "../lib/reminders.js";
import { migrateBackup, validateBackup } from "../lib/backup.js";

test("reminder preferences reject invalid times, time zones and unexpected fields", () => {
  assert.equal(validateReminderPreferences({ enabled: true, timezone: "Bad/Zone" }), null);
  assert.equal(validateReminderPreferences({ enabled: true, extra: "invalid" }), null);
  assert.equal(validateReminderPreferences({ enabled: true, quietHours: { enabled: true, start: "25:00", end: "08:00" } }), null);
  assert.ok(validateReminderPreferences({ enabled: false, timezone: "Asia/Saigon" }));
});

test("per-habit reminder settings override workspace defaults", () => {
  const preferences = validateReminderPreferences({ enabled: true, timezone: "Asia/Saigon" })!;
  assert.equal(resolveHabitReminder({ deadline: "20:00" }, preferences)?.time, "19:45");
  assert.equal(resolveHabitReminder({ deadline: "20:00", reminder: { enabled: false, time: "20:00", timezone: "Asia/Saigon", days: [] } }, preferences), null);
  assert.equal(resolveHabitReminder({ reminder: { enabled: true, time: "19:15", timezone: "Asia/Saigon", days: [1, 2] } }, { enabled: false })?.time, "19:15");
});

test("quiet hours support ranges crossing midnight", () => {
  const quiet = { enabled: true, start: "22:00", end: "07:00" };
  assert.equal(withinQuietHours("23:30", quiet), true);
  assert.equal(withinQuietHours("06:59", quiet), true);
  assert.equal(withinQuietHours("07:00", quiet), false);
  assert.equal(withinQuietHours("14:00", quiet), false);
});

test("timezone conversion uses the requested local wall time", () => {
  const result = localTimeParts(new Date("2026-10-08T13:00:00.000Z"), "Asia/Saigon");
  assert.equal(result.time, "20:00");
  assert.equal(result.date, "2026-10-08");
  assert.equal(validTimezone("UTC"), true);
});

test("smart reminder suggestions require enough real completion timestamps", () => {
  assert.equal(getSmartReminderSuggestion(["2026-10-01T20:30:00Z", "2026-10-02T20:40:00Z"], "19:00", "UTC"), null);
  assert.equal(getSmartReminderSuggestion(["2026-10-01T20:30:00Z", "2026-10-02T20:40:00Z", "2026-10-03T20:35:00Z"], "19:00", "UTC"), "20:20");
  assert.equal(getSmartReminderSuggestion(["2026-10-01T20:30:00Z", "2026-10-02T20:40:00Z", "2026-10-03T20:35:00Z"], "20:20", "UTC"), null);
});

const workspaceStore = {
  activeId: "personal", profile: { name: "Test", email: "test@example.com" },
  workspaces: [{ id: "personal", name: "Personal", state: { habits: [{ id: "read", name: "Read" }], entries: [], checks: { "2026-10-08": { read: "completed" } } } }],
};

test("backup validator migrates the previous v2 export format", () => {
  const old = { format: "habitual-backup", version: 2, exportedAt: "2026-10-08T00:00:00.000Z", workspaceStore };
  const migrated = migrateBackup(old);
  assert.equal(migrated?.schemaVersion, 4);
  assert.equal(validateBackup(old)?.version, 4);
});

test("backup validator rejects malformed or cross-linked check-in data", () => {
  const valid = { format: "habitual-backup", schemaVersion: 3, version: 3, exportedAt: "2026-10-08T00:00:00.000Z", workspaceStore };
  assert.ok(validateBackup(valid));
  const invalid = { ...valid, workspaceStore: { ...workspaceStore, workspaces: [{ ...workspaceStore.workspaces[0], state: { ...workspaceStore.workspaces[0].state, checks: { "2026-10-08": { read: "completed", unknown: "completed" } } } }] } };
  assert.equal(validateBackup(invalid), null);
  assert.equal(validateBackup({ ...valid, schemaVersion: 99, version: 99 }), null);
});
