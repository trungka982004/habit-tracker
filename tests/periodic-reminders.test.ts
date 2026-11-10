import assert from "node:assert/strict";
import test from "node:test";
import { withinQuietHours, localTimeParts } from "../lib/reminders.js";
import { getOccurrenceStatus, isHabitScheduledOnDate } from "../lib/habit-engine.js";

// Helper function modeling pending daily habits retrieval
function getPendingDailyHabitsForTest(habits: any[], checks: Record<string, Record<string, string>>, dateStr: string) {
  const scheduled = habits.filter((habit) => isHabitScheduledOnDate(habit, dateStr));
  return scheduled.filter((habit) => {
    const status = getOccurrenceStatus({ habits, checks }, habit.id, dateStr, dateStr);
    return status !== "completed" && status !== "micro" && status !== "repaired" && status !== "skipped";
  });
}

// Helper function modeling periodic interval check
function shouldTriggerPeriodicReminder({
  enabled,
  lastNotifiedTime,
  nowTime,
  intervalHours = 3,
  snoozedUntil = 0,
  isQuietHours = false,
  pendingCount = 1
}: {
  enabled: boolean;
  lastNotifiedTime: number;
  nowTime: number;
  intervalHours?: number;
  snoozedUntil?: number;
  isQuietHours?: boolean;
  pendingCount?: number;
}) {
  if (!enabled) return { trigger: false, reason: "disabled" };
  if (isQuietHours) return { trigger: false, reason: "quiet_hours" };
  if (snoozedUntil && nowTime < snoozedUntil) return { trigger: false, reason: "snoozed" };

  const intervalMs = intervalHours * 60 * 60 * 1000;
  if (!lastNotifiedTime) {
    return { trigger: false, reason: "initialized_first_run" };
  }

  const elapsed = nowTime - lastNotifiedTime;
  if (elapsed < intervalMs) {
    return { trigger: false, reason: "interval_not_elapsed", remainingMs: intervalMs - elapsed };
  }

  if (pendingCount <= 0) {
    return { trigger: false, reason: "no_pending_habits" };
  }

  return { trigger: true, reason: "due" };
}

test("periodic reminders: detects pending daily habits and ignores completed/skipped/micro", () => {
  const habits = [
    { id: "water", name: "Drink water", schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: "daily" } },
    { id: "meditate", name: "Meditate", schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: "daily" } },
    { id: "read", name: "Read book", schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: "daily" } },
    { id: "move", name: "Workout", schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: "daily" } },
  ];

  const dateStr = "2026-11-10";
  const checks = {
    [dateStr]: {
      water: "completed",
      meditate: "micro",
      read: "skipped",
      // "move" is pending / uncompleted
    }
  };

  const pending = getPendingDailyHabitsForTest(habits, checks, dateStr);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].id, "move");
});

test("periodic reminders: triggers when 3 hours have elapsed in real-time", () => {
  const baseTime = 1793700000000; // arbitrary timestamp
  const threeHoursLater = baseTime + (3 * 60 * 60 * 1000);
  const twoHoursLater = baseTime + (2 * 60 * 60 * 1000);

  // When less than 3 hours have passed: should NOT trigger
  const res2h = shouldTriggerPeriodicReminder({
    enabled: true,
    lastNotifiedTime: baseTime,
    nowTime: twoHoursLater,
    intervalHours: 3,
    pendingCount: 2
  });
  assert.equal(res2h.trigger, false);
  assert.equal(res2h.reason, "interval_not_elapsed");

  // When exactly or more than 3 hours have passed: SHOULD trigger
  const res3h = shouldTriggerPeriodicReminder({
    enabled: true,
    lastNotifiedTime: baseTime,
    nowTime: threeHoursLater,
    intervalHours: 3,
    pendingCount: 2
  });
  assert.equal(res3h.trigger, true);
  assert.equal(res3h.reason, "due");
});

test("periodic reminders: honors snooze, quiet hours, and 100% completion", () => {
  const baseTime = 1793700000000;
  const fourHoursLater = baseTime + (4 * 60 * 60 * 1000);

  // Snoozed for 30 minutes
  const resSnoozed = shouldTriggerPeriodicReminder({
    enabled: true,
    lastNotifiedTime: baseTime,
    nowTime: fourHoursLater,
    snoozedUntil: fourHoursLater + (15 * 60 * 1000), // still 15m in future
    pendingCount: 2
  });
  assert.equal(resSnoozed.trigger, false);
  assert.equal(resSnoozed.reason, "snoozed");

  // In quiet hours
  const resQuiet = shouldTriggerPeriodicReminder({
    enabled: true,
    lastNotifiedTime: baseTime,
    nowTime: fourHoursLater,
    isQuietHours: true,
    pendingCount: 2
  });
  assert.equal(resQuiet.trigger, false);
  assert.equal(resQuiet.reason, "quiet_hours");

  // All habits already completed (pendingCount = 0)
  const resAllDone = shouldTriggerPeriodicReminder({
    enabled: true,
    lastNotifiedTime: baseTime,
    nowTime: fourHoursLater,
    pendingCount: 0
  });
  assert.equal(resAllDone.trigger, false);
  assert.equal(resAllDone.reason, "no_pending_habits");
});

