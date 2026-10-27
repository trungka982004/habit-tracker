import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCurrentStreak,
  calculateBestStreak,
  calculateCompletionRate,
  getOccurrenceStatus,
} from '../lib/habit-engine.js';
import {
  DEFAULT_SHIELD_SETTINGS,
  getStreakInsuranceSettings,
  getHabitDebts,
  applyInsuranceShield,
  redeemHabitDebt,
  calculateResilienceMetrics,
} from '../lib/elastic-insurance.js';

test('elastic habits: micro completions maintain streak continuity and boost rate', () => {
  const habit = {
    id: 'habit-1',
    name: 'Read Philosophy',
    category: 'learning',
    goal: '30 mins',
    microGoal: 'Read 1 page',
    schedule: [0, 1, 2, 3, 4, 5, 6],
    recurrence: { type: 'daily' },
    startDate: '2026-10-20',
  };

  const checks = {
    '2026-10-20': { 'habit-1': 'completed' },
    '2026-10-21': { 'habit-1': 'micro' }, // Low energy day, did 1 page!
    '2026-10-22': { 'habit-1': 'completed' },
  };

  const todayKey = '2026-10-22';
  assert.equal(getOccurrenceStatus({ checks }, 'habit-1', '2026-10-21', todayKey), 'micro');

  const currentStreak = calculateCurrentStreak(habit, checks, todayKey);
  assert.equal(currentStreak, 3, 'Streak should count 3 consecutive days including the micro-habit day');

  const bestStreak = calculateBestStreak(habit, checks, todayKey);
  assert.equal(bestStreak, 3);

  const rate = calculateCompletionRate([habit], checks, '2026-10-20', '2026-10-22', todayKey);
  assert.equal(rate.completed, 3);
  assert.equal(rate.rate, 1.0);
});

test('streak insurance & debt: 48h debt detection, shield consumption, and redemption', () => {
  const habit = {
    id: 'habit-gym',
    name: 'Morning Workout',
    category: 'fitness',
    goal: '45 mins gym',
    microGoal: '10 push-ups & stretch',
    schedule: [0, 1, 2, 3, 4, 5, 6],
    recurrence: { type: 'daily' },
    startDate: '2026-10-20',
  };

  const state = {
    habits: [habit],
    checks: {
      '2026-10-24': { 'habit-gym': 'completed' },
      '2026-10-25': { 'habit-gym': 'completed' },
      // 2026-10-26 missed! (yesterday)
    } as Record<string, Record<string, any>>,
    checkUpdates: {},
    checkReasons: {} as Record<string, Record<string, any>>,
    settings: {
      streakInsurance: {
        shieldsBanked: 2,
        maxShields: 3,
        autoApply: false,
      },
    },
  };

  const todayKey = '2026-10-27';

  // 1. Detect habit debt from yesterday (2026-10-26)
  const debts = getHabitDebts(state, { lookbackDays: 2, todayKey });
  assert.equal(debts.length, 1);
  assert.equal(debts[0].habitId, 'habit-gym');
  assert.equal(debts[0].date, '2026-10-26');
  assert.equal(debts[0].isYesterday, true);
  assert.equal(debts[0].canInsure, true);
  assert.equal(debts[0].microGoal, '10 push-ups & stretch');

  // Without repair, streak on 2026-10-27 is 0
  assert.equal(calculateCurrentStreak(habit, state.checks, todayKey), 0);

  // 2. Test Redeeming Debt via Make-up Challenge
  const redemptionResult = redeemHabitDebt(state, 'habit-gym', '2026-10-26', {
    note: 'Double set workout redemption completed',
    isMicro: false,
  });

  assert.equal(redemptionResult.success, true);
  assert.equal(state.checks['2026-10-26']['habit-gym'], 'repaired');
  assert.equal(state.checkReasons['2026-10-26']['habit-gym'].reason, 'debt_repaired');

  // Check that current streak is now restored!
  // Oct 24 (completed) + Oct 25 (completed) + Oct 26 (repaired) = 3
  const restoredStreak = calculateCurrentStreak(habit, state.checks, todayKey);
  assert.equal(restoredStreak, 3, 'Streak should be restored through repaired debt occurrence');

  // 3. Test Applying Shield
  // Reset Oct 26 to missed
  delete state.checks['2026-10-26']['habit-gym'];
  const shieldResult = applyInsuranceShield(state, 'habit-gym', '2026-10-26');
  assert.equal(shieldResult.success, true);
  assert.equal(shieldResult.remainingShields, 1);
  assert.equal(state.checks['2026-10-26']['habit-gym'], 'skipped');
  assert.equal(state.checkReasons['2026-10-26']['habit-gym'].reason, 'shield');

  // A skipped shield occurrence preserves streak
  const shieldedStreak = calculateCurrentStreak(habit, state.checks, todayKey);
  assert.equal(shieldedStreak, 2, 'Shielded day should preserve previous streak run');
});

test('resilience metrics: aggregates full vs micro vs repaired vs shielded days', () => {
  const habit = {
    id: 'habit-code',
    name: 'Code practice',
    category: 'learning',
    schedule: [0, 1, 2, 3, 4, 5, 6],
    recurrence: { type: 'daily' },
    startDate: '2026-10-20',
  };

  const state = {
    habits: [habit],
    checks: {
      '2026-10-20': { 'habit-code': 'completed' },
      '2026-10-21': { 'habit-code': 'micro' },
      '2026-10-22': { 'habit-code': 'repaired' },
      '2026-10-23': { 'habit-code': 'skipped' },
    },
    checkReasons: {
      '2026-10-23': { 'habit-code': { reason: 'shield' } },
    },
  };

  const metrics = calculateResilienceMetrics(state, { lookbackDays: 5, todayKey: '2026-10-24' });
  assert.equal(metrics.fullCount, 1);
  assert.equal(metrics.microCount, 1);
  assert.equal(metrics.repairedCount, 1);
  assert.equal(metrics.shieldedCount, 1);
  assert.equal(metrics.totalCompletions, 3);
  assert.equal(metrics.resilientCompletions, 3); // micro + repaired + shielded
  assert.ok(metrics.resilienceRatio > 0);
});
