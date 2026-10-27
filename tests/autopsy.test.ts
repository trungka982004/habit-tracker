import assert from "node:assert/strict";
import test from "node:test";
import { AUTOPSY_REASONS, getReasonInfo, extractAutopsyRecords, analyzeAutopsy } from "../lib/autopsy.js";

test("autopsy reasons catalog contains curated root causes with recovery guidance", () => {
  assert.ok(AUTOPSY_REASONS.tired);
  assert.ok(AUTOPSY_REASONS.busy);
  assert.ok(AUTOPSY_REASONS.forgot);
  assert.ok(AUTOPSY_REASONS.unmotivated);
  assert.ok(AUTOPSY_REASONS.sick);
  assert.ok(AUTOPSY_REASONS.travel);
  assert.ok(AUTOPSY_REASONS.other);

  assert.equal(AUTOPSY_REASONS.tired.icon, "🥱");
  assert.equal(AUTOPSY_REASONS.busy.icon, "⏳");
  assert.equal(AUTOPSY_REASONS.forgot.icon, "🧠");

  assert.ok(getReasonInfo("tired").suggestion.length > 0);
  assert.equal(getReasonInfo("nonexistent").label, "Custom reason");
  assert.equal(getReasonInfo("").label, "No reason logged");
});

test("extractAutopsyRecords extracts skipped and missed occurrences with reasons", () => {
  const state = {
    habits: [
      { id: "h1", name: "Morning Run", schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: "daily" } },
      { id: "h2", name: "Read Book", schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: "daily" } },
    ],
    checks: {
      "2026-10-20": { h1: "completed", h2: "skipped" },
      "2026-10-21": { h1: "skipped", h2: "completed" },
      "2026-10-22": { h1: "missed", h2: "pending" }, // on 2026-10-22, h1 missed
    },
    checkReasons: {
      "2026-10-20": { h2: { reason: "busy", note: "late meeting" } },
      "2026-10-21": { h1: "tired" },
      "2026-10-22": { h1: { reason: "forgot" } },
    },
  };

  const records = extractAutopsyRecords(state, { lookbackDays: 7, todayKey: "2026-10-23" });
  assert.equal(records.length, 10); // 2 skipped + 8 missed (1 explicit + 7 unrecorded past days)

  const withReason = records.filter((r) => r.reasonKey);
  assert.equal(withReason.length, 3); // h2 on 20th, h1 on 21st, h1 on 22nd

  const r1 = records.find((r) => r.habitId === "h2" && r.date === "2026-10-20");
  assert.ok(r1);
  assert.equal(r1.reasonKey, "busy");
  assert.equal(r1.reasonNote, "late meeting");
  assert.equal(r1.reasonInfo.label, "Too busy");

  const r2 = records.find((r) => r.habitId === "h1" && r.date === "2026-10-21");
  assert.ok(r2);
  assert.equal(r2.reasonKey, "tired");
});

test("analyzeAutopsy computes obstacle breakdown and produces smart recommendations", () => {
  const state = {
    habits: [
      { id: "meditate", name: "Meditation", schedule: [1, 2, 3, 4, 5], recurrence: { type: "weekdays" } },
      { id: "workout", name: "Workout", schedule: [1, 3, 5], recurrence: { type: "weekly", weekdays: [1, 3, 5] } },
    ],
    checks: {
      "2026-10-14": { meditate: "skipped" },
      "2026-10-15": { meditate: "skipped" },
      "2026-10-16": { workout: "skipped", meditate: "skipped" },
      "2026-10-19": { workout: "missed" },
    },
    checkReasons: {
      "2026-10-14": { meditate: "forgot" },
      "2026-10-15": { meditate: "forgot" },
      "2026-10-16": { workout: "tired", meditate: "tired" },
      "2026-10-19": { workout: "tired" },
    },
  };

  const analysis = analyzeAutopsy(state, { lookbackDays: 14, todayKey: "2026-10-20" });

  assert.equal(analysis.skippedCount, 4);
  assert.ok(analysis.totalUncompleted >= 5);

  // Top specified reasons should be tired (3) and forgot (2)
  const tiredBreakdown = analysis.reasonBreakdown.find((r) => r.id === "tired");
  assert.ok(tiredBreakdown);
  assert.equal(tiredBreakdown.count, 3);

  const forgotBreakdown = analysis.reasonBreakdown.find((r) => r.id === "forgot");
  assert.ok(forgotBreakdown);
  assert.equal(forgotBreakdown.count, 2);

  // Recommendations should detect forgot pattern for meditation -> reminder suggestion
  const forgotRec = analysis.recommendations.find((r) => r.type === "reminder" && r.habitId === "meditate");
  assert.ok(forgotRec);
  assert.match(forgotRec.description, /forgotten|forgetting/i);

  // Recommendations should detect tired pattern for workout -> micro_habit suggestion
  const microRec = analysis.recommendations.find((r) => r.type === "micro_habit" && r.habitId === "workout");
  assert.ok(microRec);
  assert.match(microRec.description, /energy or time crunch/i);
});
