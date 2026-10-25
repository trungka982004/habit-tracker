import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateBestStreak, calculateCompletionRate, calculateConsistency, calculateCurrentStreak,
  calculateGoalContribution, calculateGoalProgress, getOccurrenceStatus, getScheduledOccurrences, isHabitScheduledOnDate,
  isValidRecurrence, normalizeRecurrence, toDateKey,
} from "../lib/habit-engine.js";

const daily = { id: "h1", createdAt: "2026-01-01T08:00:00.000Z", recurrence: { type: "daily" } };

test("daily and weekday recurrences use date-only local-independent keys", () => {
  assert.equal(isHabitScheduledOnDate(daily, "2026-02-01"), true);
  const weekdays = { recurrence: { type: "weekdays" } };
  assert.equal(isHabitScheduledOnDate(weekdays, "2026-02-02"), true);
  assert.equal(isHabitScheduledOnDate(weekdays, "2026-02-01"), false);
  assert.deepEqual(getScheduledOccurrences(weekdays, "2026-02-01", "2026-02-07"), ["2026-02-02", "2026-02-03", "2026-02-04", "2026-02-05", "2026-02-06"]);
  assert.equal(toDateKey(new Date(2026, 1, 1, 23, 30)), "2026-02-01");
});

test("an explicit local start date takes precedence over the UTC creation timestamp", () => {
  const habit = { id: "local", createdAt: "2026-02-01T17:00:00.000Z", startDate: "2026-02-02", recurrence: { type: "daily" } };
  assert.deepEqual(getScheduledOccurrences(habit, "2026-02-01", "2026-02-03"), ["2026-02-02", "2026-02-03"]);
});

test("weekly weekday and frequency rules produce repeatable occurrences", () => {
  const selected = { recurrence: { type: "weekly", weekdays: [1, 4] } };
  assert.deepEqual(getScheduledOccurrences(selected, "2026-02-02", "2026-02-08"), ["2026-02-02", "2026-02-05"]);
  const frequency = { recurrence: { type: "weekly_frequency", timesPerWeek: 3 } };
  assert.deepEqual(getScheduledOccurrences(frequency, "2026-02-02", "2026-02-08"), ["2026-02-02", "2026-02-04", "2026-02-06"]);
});

test("interval schedules honor anchored day and week cadence", () => {
  const everyTwoDays = { recurrence: { type: "interval", interval: 2, unit: "day", anchorDate: "2026-02-01" } };
  assert.deepEqual(getScheduledOccurrences(everyTwoDays, "2026-02-01", "2026-02-06"), ["2026-02-01", "2026-02-03", "2026-02-05"]);
  const alternateWeeks = { recurrence: { type: "interval", interval: 2, unit: "week", anchorDate: "2026-02-02" } };
  assert.deepEqual(getScheduledOccurrences(alternateWeeks, "2026-02-02", "2026-02-23"), ["2026-02-02", "2026-02-16"]);
});

test("monthly day clamps to month end and monthly frequency spreads dates", () => {
  const monthEnd = { recurrence: { type: "monthly_day", dayOfMonth: 31 } };
  assert.deepEqual(getScheduledOccurrences(monthEnd, "2026-02-01", "2026-02-28"), ["2026-02-28"]);
  const twice = { recurrence: { type: "monthly_frequency", timesPerMonth: 2 } };
  assert.deepEqual(getScheduledOccurrences(twice, "2026-02-01", "2026-02-28"), ["2026-02-08", "2026-02-22"]);
});

test("legacy weekday arrays migrate into typed recurrence rules", () => {
  assert.deepEqual(normalizeRecurrence(null, [1, 2, 3, 4, 5]), { type: "weekdays" });
  assert.deepEqual(normalizeRecurrence(null, [0, 2]), { type: "weekly", weekdays: [0, 2] });
  assert.equal(isValidRecurrence({ type: "interval", interval: 2, unit: "day", anchorDate: "2026-02-30" }), false);
});

test("pending, completed, skipped, missed, and future states follow occurrence rules", () => {
  const checks = { "2026-02-01": { h1: "skipped" }, "2026-02-02": { h1: "completed" } };
  assert.equal(getOccurrenceStatus({ checks }, "h1", "2026-02-01", "2026-02-03"), "skipped");
  assert.equal(getOccurrenceStatus({ checks }, "h1", "2026-02-02", "2026-02-03"), "completed");
  assert.equal(getOccurrenceStatus({ checks }, "h1", "2026-02-03", "2026-02-03"), "pending");
  assert.equal(getOccurrenceStatus({ checks }, "h1", "2026-02-04", "2026-02-03"), "pending");
  assert.equal(getOccurrenceStatus({ checks }, "h1", "2026-02-01", "2026-02-01"), "skipped");
  assert.equal(getOccurrenceStatus({ checks }, "h1", "2026-01-31", "2026-02-03"), "missed");
});

test("skips preserve current and best streak while missed occurrences end a run", () => {
  const habit = { ...daily, createdAt: "2026-02-01T00:00:00.000Z" };
  const checks = { "2026-02-01": { h1: "completed" }, "2026-02-02": { h1: "completed" }, "2026-02-03": { h1: "skipped" }, "2026-02-04": { h1: "completed" }, "2026-02-05": { h1: "completed" } };
  assert.equal(calculateCurrentStreak(habit, checks, "2026-02-05"), 4);
  assert.equal(calculateBestStreak(habit, checks, "2026-02-05"), 4);
  assert.equal(calculateCurrentStreak(habit, checks, "2026-02-07"), 0);
  assert.equal(calculateBestStreak(habit, checks, "2026-02-07"), 4);
});

test("completion rate excludes skipped and future occurrences; historical misses count", () => {
  const habit = { ...daily, createdAt: "2026-02-01T00:00:00.000Z" };
  const checks = { "2026-02-01": { h1: "completed" }, "2026-02-02": { h1: "skipped" } };
  assert.deepEqual(calculateCompletionRate([habit], checks, "2026-02-01", "2026-02-04", "2026-02-03"), { completed: 1, eligible: 2, rate: 1 / 2 });
});

test("consistency is counted by distinct completed calendar dates", () => {
  const second = { id: "h2", createdAt: daily.createdAt, recurrence: { type: "daily" } };
  const checks = { "2026-02-01": { h1: "completed", h2: "completed" }, "2026-02-02": { h1: "completed" } };
  assert.equal(calculateConsistency([daily, second], checks, "2026-02-01", "2026-02-03", "2026-02-03"), 2);
});

test("goal progress is bounded and handles empty targets", () => {
  assert.equal(calculateGoalProgress({ targetValue: 10, currentValue: 5 }), 50);
  assert.equal(calculateGoalProgress({ targetValue: 10, currentValue: 15 }), 100);
  assert.equal(calculateGoalProgress({ targetValue: 0, currentValue: 4 }), 0);
});

test("linked habit completions contribute one unit to a goal within its date range", () => {
  const habit = { ...daily, createdAt: "2026-02-01T00:00:00.000Z" };
  const goal = { linkedHabitIds: ["h1"], startDate: "2026-02-01", targetDate: "2026-02-05", currentValue: 2, targetValue: 5 };
  const checks = { "2026-02-01": { h1: "completed" }, "2026-02-02": { h1: "skipped" }, "2026-02-03": { h1: "completed" }, "2026-02-04": { h1: "completed" } };
  const contribution = calculateGoalContribution(goal, [habit], checks, "2026-02-04");
  assert.equal(contribution, 3);
  assert.equal(calculateGoalProgress(goal, contribution), 100);
});
