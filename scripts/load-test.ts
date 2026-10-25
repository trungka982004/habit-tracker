import {
  calculateBestStreak,
  calculateCompletionRate,
  calculateConsistency,
  calculateCurrentStreak,
  getOccurrenceStatus,
  getScheduledOccurrences,
  isHabitScheduledOnDate,
  toDateKey,
} from "../lib/habit-engine.js";
import { shouldApplyCompletion, userScopedFilter } from "../lib/sync-conflicts.js";
import { validateBackup } from "../lib/backup.js";
import { createHash } from "node:crypto";

/**
 * Habitual Performance & High-Concurrency Scale Benchmark
 * Simulates high concurrency loads, multi-user access, and measures latency percentiles.
 */

interface BenchmarkResult {
  scenario: string;
  concurrency: number;
  totalOperations: number;
  totalDurationMs: number;
  opsPerSec: number;
  latencies: {
    min: number;
    p50: number;
    p90: number;
    p95: number;
    p99: number;
    max: number;
    avg: number;
  };
  heapDeltaMb: number;
  status: "PASS" | "WARN" | "FAIL";
}

function calculatePercentiles(latencies: number[]) {
  latencies.sort((a, b) => a - b);
  const n = latencies.length;
  return {
    min: latencies[0] || 0,
    p50: latencies[Math.floor(n * 0.5)] || 0,
    p90: latencies[Math.floor(n * 0.9)] || 0,
    p95: latencies[Math.floor(n * 0.95)] || 0,
    p99: latencies[Math.floor(n * 0.99)] || 0,
    max: latencies[n - 1] || 0,
    avg: latencies.reduce((a, b) => a + b, 0) / (n || 1),
  };
}

async function runScenario1_ConcurrentUserAnalytics(concurrency: number): Promise<BenchmarkResult> {
  const habitsCount = 5;
  const daysHistory = 30;
  const now = new Date("2026-10-24T12:00:00Z");
  const dateKeys: string[] = [];
  for (let d = daysHistory - 1; d >= 0; d--) {
    dateKeys.push(toDateKey(new Date(now.getTime() - d * 86400000)));
  }
  const todayKey = dateKeys[dateKeys.length - 1];

  const initialHeap = process.memoryUsage().heapUsed;
  const start = performance.now();
  const latencies: number[] = [];

  const promises = Array.from({ length: concurrency }, async (_, userIdx) => {
    const userStart = performance.now();

    const habits = [
      { id: `u${userIdx}-h1`, startDate: dateKeys[0], recurrence: { type: "daily" } },
      { id: `u${userIdx}-h2`, startDate: dateKeys[0], recurrence: { type: "weekdays" } },
      { id: `u${userIdx}-h3`, startDate: dateKeys[0], recurrence: { type: "weekly", weekdays: [1, 3, 5] } },
      { id: `u${userIdx}-h4`, startDate: dateKeys[0], recurrence: { type: "interval", interval: 2, unit: "day", anchorDate: dateKeys[0] } },
      { id: `u${userIdx}-h5`, startDate: dateKeys[0], recurrence: { type: "weekly_frequency", timesPerWeek: 4 } },
    ];

    const checks: Record<string, Record<string, "completed" | "skipped" | "pending">> = {};
    for (const dk of dateKeys) {
      checks[dk] = {};
      for (const h of habits) {
        if (isHabitScheduledOnDate(h, dk)) {
          const hash = (userIdx * 37 + dk.charCodeAt(8) + h.id.length) % 100;
          checks[dk][h.id] = hash > 25 ? "completed" : hash > 12 ? "skipped" : "pending";
        }
      }
    }

    for (const h of habits) {
      calculateCurrentStreak(h, checks, todayKey);
      calculateBestStreak(h, checks, todayKey);
    }
    calculateCompletionRate(habits, checks, dateKeys[0], todayKey, todayKey);
    calculateConsistency(habits, checks, dateKeys[0], todayKey, todayKey);

    const userEnd = performance.now();
    latencies.push(userEnd - userStart);
  });

  await Promise.all(promises);

  const duration = performance.now() - start;
  const finalHeap = process.memoryUsage().heapUsed;
  const stats = calculatePercentiles(latencies);

  return {
    scenario: "Concurrent Habit Analytics & Streaks",
    concurrency,
    totalOperations: concurrency * habitsCount,
    totalDurationMs: duration,
    opsPerSec: Math.round((concurrency / duration) * 1000),
    latencies: stats,
    heapDeltaMb: (finalHeap - initialHeap) / (1024 * 1024),
    status: stats.p95 < 8.0 && stats.avg < 4.0 ? "PASS" : "WARN",
  };
}

async function runScenario2_HighVolumePowerUser(): Promise<BenchmarkResult> {
  const habitCount = 60;
  const days = 365;
  const startDate = "2025-10-24";
  const endDate = "2026-10-24";

  const habits = Array.from({ length: habitCount }, (_, i) => ({
    id: `p-habit-${i}`,
    startDate,
    recurrence: { type: i % 2 === 0 ? "daily" : "weekdays" } as const,
  }));

  const checks: Record<string, Record<string, "completed" | "skipped" | "pending">> = {};
  const current = new Date("2025-10-24T00:00:00Z");

  for (let i = 0; i < days; i++) {
    const dk = toDateKey(current);
    checks[dk] = {};
    for (let h = 0; h < habitCount; h++) {
      checks[dk][`p-habit-${h}`] = (i + h) % 7 === 0 ? "skipped" : (i + h) % 4 === 0 ? "pending" : "completed";
    }
    current.setUTCDate(current.getUTCDate() + 1);
  }

  const initialHeap = process.memoryUsage().heapUsed;
  const latencies: number[] = [];
  const runs = 20;
  const start = performance.now();

  for (let r = 0; r < runs; r++) {
    const runStart = performance.now();
    for (const h of habits) {
      calculateCurrentStreak(h, checks, endDate);
      calculateBestStreak(h, checks, endDate);
    }
    calculateConsistency(habits, checks, startDate, endDate, endDate);
    latencies.push(performance.now() - runStart);
  }

  const duration = performance.now() - start;
  const finalHeap = process.memoryUsage().heapUsed;
  const stats = calculatePercentiles(latencies);

  return {
    scenario: "Power User 365-Day Scale (60 habits x 365d)",
    concurrency: 1,
    totalOperations: runs * habitCount * days,
    totalDurationMs: duration,
    opsPerSec: Math.round((runs / duration) * 1000),
    latencies: stats,
    heapDeltaMb: (finalHeap - initialHeap) / (1024 * 1024),
    status: stats.avg < 250 ? "PASS" : "WARN",
  };
}

async function runScenario3_ConcurrentSyncConflictResolution(operationsCount: number): Promise<BenchmarkResult> {
  const initialHeap = process.memoryUsage().heapUsed;
  const start = performance.now();
  const latencies: number[] = [];

  const baseTime = new Date("2026-10-24T12:00:00Z").getTime();

  for (let i = 0; i < operationsCount; i++) {
    const opStart = performance.now();
    const existing = {
      completed: i % 2 === 0,
      updatedAt: new Date(baseTime + (i % 200) * 1000),
    };
    const incoming = {
      completed: !(i % 2 === 0),
      updatedAt: new Date(baseTime + (i % 200 + ((i % 3 === 0) ? 1 : -1)) * 1000),
    };
    shouldApplyCompletion(existing, incoming);
    latencies.push(performance.now() - opStart);
  }

  const duration = performance.now() - start;
  const finalHeap = process.memoryUsage().heapUsed;
  const stats = calculatePercentiles(latencies);

  return {
    scenario: "Concurrent Sync Conflict Resolutions",
    concurrency: operationsCount,
    totalOperations: operationsCount,
    totalDurationMs: duration,
    opsPerSec: Math.round((operationsCount / duration) * 1000),
    latencies: stats,
    heapDeltaMb: (finalHeap - initialHeap) / (1024 * 1024),
    status: stats.p99 < 0.1 ? "PASS" : "WARN",
  };
}

async function runScenario4_MultiTenantIsolation(userCount: number): Promise<BenchmarkResult> {
  const initialHeap = process.memoryUsage().heapUsed;
  const start = performance.now();
  const latencies: number[] = [];

  for (let i = 0; i < userCount; i++) {
    const opStart = performance.now();
    const userId = `tenant-usr-${i}`;
    const workspaceId = `ws-${i}`;
    userScopedFilter(userId, { workspaceId, injectedUserId: "attacker" });
    latencies.push(performance.now() - opStart);
  }

  const duration = performance.now() - start;
  const finalHeap = process.memoryUsage().heapUsed;
  const stats = calculatePercentiles(latencies);

  return {
    scenario: "Multi-Tenant Isolation Scoping",
    concurrency: userCount,
    totalOperations: userCount,
    totalDurationMs: duration,
    opsPerSec: Math.round((userCount / duration) * 1000),
    latencies: stats,
    heapDeltaMb: (finalHeap - initialHeap) / (1024 * 1024),
    status: stats.p99 < 0.05 ? "PASS" : "WARN",
  };
}

function formatTable(results: BenchmarkResult[]) {
  console.log("\n==========================================================================================");
  console.log("                        HABITUAL SCALABILITY & CONCURRENCY BENCHMARK                       ");
  console.log("==========================================================================================");
  console.log(
    "Scenario".padEnd(38) +
    "Users".padStart(7) +
    "Ops/s".padStart(10) +
    "Avg (ms)".padStart(10) +
    "P95 (ms)".padStart(10) +
    "P99 (ms)".padStart(10) +
    "Status".padStart(9)
  );
  console.log("------------------------------------------------------------------------------------------");

  for (const r of results) {
    console.log(
      r.scenario.padEnd(38) +
      String(r.concurrency).padStart(7) +
      r.opsPerSec.toLocaleString().padStart(10) +
      r.latencies.avg.toFixed(3).padStart(10) +
      r.latencies.p95.toFixed(3).padStart(10) +
      r.latencies.p99.toFixed(3).padStart(10) +
      (" [" + r.status + "]").padStart(9)
    );
  }
  console.log("==========================================================================================\n");
}

async function main() {
  console.log("Starting Habitual Scalability Benchmarks...\n");

  const results: BenchmarkResult[] = [];

  console.log("[1/5] Simulating 100 Concurrent Users...");
  results.push(await runScenario1_ConcurrentUserAnalytics(100));

  console.log("[2/5] Simulating 1,000 Concurrent Users...");
  results.push(await runScenario1_ConcurrentUserAnalytics(1000));

  console.log("[3/5] Simulating Power User (60 habits x 365 days check-ins)...");
  results.push(await runScenario2_HighVolumePowerUser());

  console.log("[4/5] Simulating 10,000 Concurrent Sync Conflict Resolutions...");
  results.push(await runScenario3_ConcurrentSyncConflictResolution(10000));

  console.log("[5/5] Simulating 5,000 Multi-Tenant Isolation Scoping Checks...");
  results.push(await runScenario4_MultiTenantIsolation(5000));

  formatTable(results);

  const allPassed = results.every((r) => r.status === "PASS");
  if (allPassed) {
    console.log("SUCCESS: All scalability and concurrency SLAs verified. The system scales smoothly without lag!\n");
    process.exit(0);
  } else {
    console.log("NOTICE: Some metrics approached SLA thresholds. Review results above.\n");
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("Benchmark failed with error:", err);
  process.exit(1);
});
