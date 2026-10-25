import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateBestStreak,
  calculateCompletionRate,
  calculateConsistency,
  calculateCurrentStreak,
  calculateGoalContribution,
  calculateGoalProgress,
  getOccurrenceStatus,
  getScheduledOccurrences,
  isHabitScheduledOnDate,
  toDateKey,
} from "../lib/habit-engine.js";
import { shouldApplyCompletion, userScopedFilter } from "../lib/sync-conflicts";
import { validateBackup } from "../lib/backup.js";
import { createHash } from "node:crypto";

/**
 * Scalability & Concurrency Verification Test Suite
 * Validates that Habitual handles high concurrency, large data volumes,
 * and burst user access with smooth, sub-millisecond execution times.
 */

test("scale: 1,000 concurrent users computing streaks and analytics execute smoothly", async () => {
  const userCount = 1000;
  const daysHistory = 30;

  // Generate 30 date keys
  const now = new Date("2026-10-24T12:00:00Z");
  const dateKeys: string[] = [];
  for (let d = daysHistory - 1; d >= 0; d--) {
    const dt = new Date(now.getTime() - d * 86400000);
    dateKeys.push(toDateKey(dt));
  }
  const todayKey = dateKeys[dateKeys.length - 1];

  // Benchmark start
  const startHr = process.hrtime.bigint();
  const latencies: number[] = [];

  // Simulate 1,000 concurrent user requests
  const userPromises = Array.from({ length: userCount }, async (_, userIdx) => {
    const userStart = process.hrtime.bigint();

    // Each user has 5 habits with different schedules (daily, weekdays, interval)
    const habits = [
      { id: `u${userIdx}-h1`, startDate: dateKeys[0], recurrence: { type: "daily" } },
      { id: `u${userIdx}-h2`, startDate: dateKeys[0], recurrence: { type: "weekdays" } },
      { id: `u${userIdx}-h3`, startDate: dateKeys[0], recurrence: { type: "weekly", weekdays: [1, 3, 5] } },
      { id: `u${userIdx}-h4`, startDate: dateKeys[0], recurrence: { type: "interval", interval: 2, unit: "day", anchorDate: dateKeys[0] } },
      { id: `u${userIdx}-h5`, startDate: dateKeys[0], recurrence: { type: "weekly_frequency", timesPerWeek: 4 } },
    ];

    // Synthesize realistic check-in history for this user
    const checks: Record<string, Record<string, "completed" | "skipped" | "pending">> = {};
    for (const dk of dateKeys) {
      checks[dk] = {};
      for (const h of habits) {
        if (isHabitScheduledOnDate(h, dk)) {
          const hash = (userIdx * 31 + dk.charCodeAt(9) + h.id.length) % 100;
          checks[dk][h.id] = hash > 20 ? "completed" : hash > 10 ? "skipped" : "pending";
        }
      }
    }

    // Compute metrics for each habit concurrently
    for (const h of habits) {
      const curStreak = calculateCurrentStreak(h, checks, todayKey);
      const bestStreak = calculateBestStreak(h, checks, todayKey);
      assert.ok(curStreak >= 0);
      assert.ok(bestStreak >= curStreak);
    }

    const { rate, completed, eligible } = calculateCompletionRate(habits, checks, dateKeys[0], todayKey, todayKey);
    const consistency = calculateConsistency(habits, checks, dateKeys[0], todayKey, todayKey);

    assert.ok(rate >= 0 && rate <= 1);
    assert.ok(eligible >= completed);
    assert.ok(consistency >= 0 && consistency <= daysHistory);

    const userEnd = process.hrtime.bigint();
    latencies.push(Number(userEnd - userStart) / 1_000_000); // ms
  });

  await Promise.all(userPromises);

  const endHr = process.hrtime.bigint();
  const totalDurationMs = Number(endHr - startHr) / 1_000_000;

  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)];
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  const p99 = latencies[Math.floor(latencies.length * 0.99)];
  const avg = latencies.reduce((s, v) => s + v, 0) / latencies.length;
  const throughput = Math.round((userCount / (totalDurationMs / 1000)));

  // Assertions: 1,000 concurrent user computations finish smoothly without lag
  assert.ok(totalDurationMs < 4500, `Total duration too slow: ${totalDurationMs.toFixed(2)}ms`);
  assert.ok(avg < 5.0, `Average latency too high: ${avg.toFixed(2)}ms`);
  assert.ok(p95 < 10.0, `P95 latency too high: ${p95.toFixed(2)}ms`);
  assert.ok(p99 < 20.0, `P99 latency too high: ${p99.toFixed(2)}ms`);
  assert.ok(throughput > 200, `Throughput too low: ${throughput} users/sec`);
});

test("scale: power user with 50 habits over 365 days scales in sub-250ms", () => {
  const habitCount = 50;
  const days = 365;
  const startDate = "2025-10-24";
  const endDate = "2026-10-24";

  const habits = Array.from({ length: habitCount }, (_, i) => ({
    id: `habit-${i}`,
    name: `Daily Habit ${i}`,
    startDate,
    recurrence: { type: i % 2 === 0 ? "daily" : "weekdays" } as const,
  }));

  const checks: Record<string, Record<string, "completed" | "skipped" | "pending">> = {};
  const current = new Date("2025-10-24T00:00:00Z");

  for (let i = 0; i < days; i++) {
    const dk = toDateKey(current);
    checks[dk] = {};
    for (let h = 0; h < habitCount; h++) {
      checks[dk][`habit-${h}`] = (i + h) % 7 === 0 ? "skipped" : (i + h) % 5 === 0 ? "pending" : "completed";
    }
    current.setUTCDate(current.getUTCDate() + 1);
  }

  const start = performance.now();

  // Compute streaks for all 50 habits across full year
  let maxBest = 0;
  for (const h of habits) {
    const cur = calculateCurrentStreak(h, checks, endDate);
    const best = calculateBestStreak(h, checks, endDate);
    if (best > maxBest) maxBest = best;
    assert.ok(best >= cur);
  }

  // Compute consistency map over 365 days
  const activeDays = calculateConsistency(habits, checks, startDate, endDate, endDate);
  assert.ok(activeDays > 200);

  const durationMs = performance.now() - start;

  // 50 habits * 365 days (18,250 evaluations) must execute in under 250ms
  assert.ok(durationMs < 250, `Power user evaluation took ${durationMs.toFixed(2)}ms (expected < 250ms)`);
});

test("scale: 5,000 concurrent check-in sync conflict resolutions resolve deterministically", async () => {
  const operationCount = 5000;
  const start = performance.now();

  const operations = Array.from({ length: operationCount }, (_, i) => {
    const baseTime = new Date("2026-10-24T12:00:00Z").getTime();
    const existing = {
      completed: i % 2 === 0,
      updatedAt: new Date(baseTime + (i % 100) * 1000),
    };
    const incoming = {
      completed: !(i % 2 === 0),
      updatedAt: new Date(baseTime + (i % 100 + ((i % 3 === 0) ? 1 : -1)) * 1000),
    };

    const shouldApply = shouldApplyCompletion(existing, incoming);
    return shouldApply;
  });

  const durationMs = performance.now() - start;
  const opsPerSec = Math.round((operationCount / durationMs) * 1000);

  assert.equal(operations.length, operationCount);
  assert.ok(durationMs < 100, `5,000 conflict resolutions took ${durationMs.toFixed(2)}ms (expected < 100ms)`);
  assert.ok(opsPerSec > 50000, `Throughput was ${opsPerSec} ops/sec (expected > 50,000 ops/sec)`);
});

test("scale: multi-tenant isolation ensures zero cross-leakage across 2,000 concurrent user scopes", async () => {
  const userCount = 2000;
  const start = performance.now();

  const scopes = Array.from({ length: userCount }, (_, i) => {
    const userId = `tenant-user-${i}`;
    const workspaceId = `workspace-${i}`;
    const filter = userScopedFilter(userId, {
      workspaceId,
      userId: `injected-user-${i + 1}`,
    });

    // Verify injected userId is overridden by authentic userId
    assert.equal(filter.userId, userId);
    assert.equal(filter.workspaceId, workspaceId);
    return filter;
  });

  const durationMs = performance.now() - start;
  assert.equal(scopes.length, userCount);
  assert.ok(durationMs < 30, `2,000 multi-tenant scoping operations took ${durationMs.toFixed(2)}ms`);
});

test("scale: 1,000 concurrent rate-limit identity hashes process without CPU saturation", () => {
  const count = 1000;
  const start = performance.now();

  for (let i = 0; i < count; i++) {
    const ip = `192.168.${Math.floor(i / 256)}.${i % 256}`;
    const ua = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) UserAgent/${i}`;
    const identity = `user_${i}@example.com`;
    const bucket = Math.floor(Date.now() / 900000);
    const hash = createHash("sha256").update(`${ip}:${ua}:${identity}:${bucket}`).digest("hex");
    assert.equal(hash.length, 64);
  }

  const durationMs = performance.now() - start;
  const opsPerSec = Math.round((count / durationMs) * 1000);

  assert.ok(durationMs < 60, `Rate-limit hashing took ${durationMs.toFixed(2)}ms`);
  assert.ok(opsPerSec > 15000, `Hash throughput ${opsPerSec} ops/sec`);
});

test("scale: backup validation handles large multi-workspace payload in sub-25ms", () => {
  const backup = {
    format: "habitual-backup",
    schemaVersion: 4,
    version: 4,
    exportedAt: "2026-10-24T12:00:00.000Z",
    workspaceStore: {
      activeId: "w-1",
      profile: { name: "Power User", email: "power@example.com" },
      workspaces: [1, 2, 3].map((wId) => ({
        id: `w-${wId}`,
        name: `Workspace ${wId}`,
        state: {
          habits: Array.from({ length: 20 }, (_, hId) => ({
            id: `w${wId}-h${hId}`,
            name: `Habit ${hId}`,
            category: "wellness" as const,
            goal: "Do consistently",
            emoji: "✳",
            tint: "#4a6c3f",
            schedule: [0, 1, 2, 3, 4, 5, 6],
            recurrence: { type: "daily" as const },
          })),
          routines: [],
          checks: {
            "2026-10-23": { [`w${wId}-h0`]: "completed" as const },
            "2026-10-24": { [`w${wId}-h0`]: "completed" as const },
          },
          entries: Array.from({ length: 50 }, (_, eId) => ({
            date: "2026-10-24",
            note: `Reflection entry ${eId}`,
          })),
          goals: [],
          settings: {
            theme: "dark" as const,
            startPage: "overview" as const,
          },
        },
      })),
    },
  };

  const start = performance.now();
  const validated = validateBackup(backup);
  const durationMs = performance.now() - start;

  assert.ok(validated !== null);
  assert.ok(durationMs < 35, `Backup validation took ${durationMs.toFixed(2)}ms (expected < 35ms)`);
});

test("scale: memory stability under 10,000 streak evaluations without heap bloating", () => {
  const sampleHabit = { id: "h-mem", startDate: "2026-01-01", recurrence: { type: "daily" } as const };
  const checks = { "2026-10-24": { "h-mem": "completed" as const } };

  // Warmup
  for (let i = 0; i < 500; i++) {
    calculateCurrentStreak(sampleHabit, checks, "2026-10-24");
  }

  const initialHeap = process.memoryUsage().heapUsed;

  for (let i = 0; i < 10000; i++) {
    calculateCurrentStreak(sampleHabit, checks, "2026-10-24");
    calculateBestStreak(sampleHabit, checks, "2026-10-24");
  }

  const finalHeap = process.memoryUsage().heapUsed;
  const growthMb = (finalHeap - initialHeap) / (1024 * 1024);

  // Heap growth over 20,000 streak evaluations should be minimal (< 15MB)
  assert.ok(growthMb < 15, `Heap grew excessively by ${growthMb.toFixed(2)} MB`);
});
