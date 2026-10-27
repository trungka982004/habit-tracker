import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeHabitCorrelations,
  getSequentialRoutineChain,
  getActiveHabitChain,
} from '../lib/correlation.js';

test('correlation engine: discovers Keystone Habit that lifts overall daily consistency', () => {
  const habits = [
    { id: 'h-meditate', name: 'Morning meditation', category: 'mindfulness', emoji: '☀️', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
    { id: 'h-read', name: 'Read books', category: 'learning', emoji: '📖', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
    { id: 'h-workout', name: 'Exercise', category: 'fitness', emoji: '🌱', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
  ];

  // Construct scenario where on days meditation is completed, read and workout are almost always done (high lift)
  const checks: Record<string, Record<string, any>> = {
    // Days with meditation done: read & workout done
    '2026-10-20': { 'h-meditate': 'completed', 'h-read': 'completed', 'h-workout': 'completed' },
    '2026-10-21': { 'h-meditate': 'completed', 'h-read': 'completed', 'h-workout': 'completed' },
    '2026-10-22': { 'h-meditate': 'completed', 'h-read': 'completed', 'h-workout': 'micro' },
    '2026-10-23': { 'h-meditate': 'completed', 'h-read': 'completed', 'h-workout': 'completed' },

    // Days without meditation: read and workout frequently missed
    '2026-10-24': { 'h-read': 'completed' }, // meditate missed
    '2026-10-25': {}, // all missed
    '2026-10-26': { 'h-workout': 'completed' },
  };

  const state = { habits, checks, entries: [] };
  const analysis = analyzeHabitCorrelations(state, { minOccurrences: 3, lookbackDays: 7, todayKey: '2026-10-27' });

  assert.equal(analysis.hasEnoughData, true);
  assert.ok(analysis.keystoneHabit, 'Should identify a Keystone Habit');
  assert.equal(analysis.keystoneHabit?.habitId, 'h-meditate');
  assert.ok((analysis.keystoneHabit?.liftPercentage || 0) > 30, 'Lift should be > 30%');
  assert.ok(analysis.keystoneHabit?.insightText.includes('Morning meditation'));
});

test('correlation engine: detects pairwise habit synergies (A boosts B)', () => {
  const habits = [
    { id: 'h-water', name: 'Hydrate 2L', category: 'wellness', emoji: '💧', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
    { id: 'h-run', name: 'Evening Run', category: 'fitness', emoji: '🏃', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
  ];

  const checks: Record<string, Record<string, any>> = {
    // When water is done, run is done 4/4
    '2026-10-20': { 'h-water': 'completed', 'h-run': 'completed' },
    '2026-10-21': { 'h-water': 'completed', 'h-run': 'completed' },
    '2026-10-22': { 'h-water': 'completed', 'h-run': 'completed' },
    '2026-10-23': { 'h-water': 'completed', 'h-run': 'completed' },
    // When water is missed, run is missed 3/3
    '2026-10-24': {},
    '2026-10-25': {},
    '2026-10-26': {},
  };

  const state = { habits, checks, entries: [] };
  const analysis = analyzeHabitCorrelations(state, { minOccurrences: 3, lookbackDays: 7, todayKey: '2026-10-27' });

  assert.ok(analysis.topSynergies.length >= 1, 'Should find at least 1 positive synergy');
  const synergy = analysis.topSynergies[0];
  assert.equal(synergy.triggerHabitId, 'h-water');
  assert.equal(synergy.targetHabitId, 'h-run');
  assert.equal(synergy.boostPct, 100);
});

test('correlation engine: correlates journal moods with habit completion rates', () => {
  const habits = [
    { id: 'h-deepwork', name: 'Deep Work', category: 'learning', emoji: '💻', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
    { id: 'h-walk', name: 'Walking', category: 'wellness', emoji: '🚶', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
  ];

  const checks: Record<string, Record<string, any>> = {
    '2026-10-24': { 'h-deepwork': 'completed', 'h-walk': 'completed' },
    '2026-10-25': { 'h-deepwork': 'completed', 'h-walk': 'completed' },
    '2026-10-26': { 'h-walk': 'completed' }, // deepwork dropped on hard day
    '2026-10-27': { 'h-walk': 'completed' },
  };

  const entries = [
    { date: '2026-10-24', mood: 'Great', note: 'Feeling productive' },
    { date: '2026-10-25', mood: 'Good', note: 'Calm and steady' },
    { date: '2026-10-26', mood: 'Low', note: 'Exhausted' },
    { date: '2026-10-27', mood: 'Hard', note: 'Rough schedule' },
  ];

  const state = { habits, checks, entries };
  const analysis = analyzeHabitCorrelations(state, { minOccurrences: 2, lookbackDays: 4, todayKey: '2026-10-27' });

  assert.equal(analysis.moodCorrelations.hasMoodData, true);
  assert.equal(analysis.moodCorrelations.highMoodRate, 100);
  assert.equal(analysis.moodCorrelations.lowMoodRate, 50);

  // 'Walking' succeeded on both low/hard days -> Bulletproof habit
  const bulletproof = analysis.moodCorrelations.bulletproofHabits.find((h) => h.habitId === 'h-walk');
  assert.ok(bulletproof, 'Walking should be recognized as a bulletproof habit');
  assert.equal(bulletproof?.lowMoodRate, 100);
});

test('sequential chains: tracks step-by-step flow, active step, and combo progress', () => {
  const routines = [
    {
      id: 'routine-morning',
      name: 'Morning Power Flow',
      accent: '#2f6048',
      items: [
        { name: 'Drink water', category: 'wellness', emoji: '💧', goal: '1 glass', recurrence: { type: 'daily' } },
        { name: 'Morning meditation', category: 'mindfulness', emoji: '☀️', goal: '5 min', recurrence: { type: 'daily' } },
        { name: 'Light stretch', category: 'fitness', emoji: '🌱', goal: '5 min', recurrence: { type: 'daily' } },
      ],
    },
  ];

  const habits = [
    { id: 'h-1', name: 'Drink water', category: 'wellness', emoji: '💧', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
    { id: 'h-2', name: 'Morning meditation', category: 'mindfulness', emoji: '☀️', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
    { id: 'h-3', name: 'Light stretch', category: 'fitness', emoji: '🌱', schedule: [0, 1, 2, 3, 4, 5, 6], recurrence: { type: 'daily' } },
  ];

  const targetDate = '2026-10-27';
  // Scenario 1: Step 1 (Drink water) is completed, Step 2 is next!
  const state = {
    routines,
    habits,
    checks: {
      [targetDate]: {
        'h-1': 'completed',
      },
    } as Record<string, Record<string, any>>,
    settings: {
      activeChainRoutineId: 'routine-morning',
    },
  };

  const chain = getActiveHabitChain(state, targetDate);
  assert.ok(chain, 'Chain should be retrieved');
  assert.equal(chain?.totalSteps, 3);
  assert.equal(chain?.completedSteps, 1);
  assert.equal(chain?.progressPct, 33);
  assert.equal(chain?.isComplete, false);

  assert.equal(chain?.steps[0].isDone, true);
  assert.equal(chain?.steps[0].isCurrent, false);

  // Step 2 should be the active / current next step
  assert.equal(chain?.steps[1].isDone, false);
  assert.equal(chain?.steps[1].isCurrent, true);
  assert.equal(chain?.nextStep?.name, 'Morning meditation');

  // Step 3 should be waiting
  assert.equal(chain?.steps[2].isWaiting, true);

  // Scenario 2: Complete step 2 and step 3 -> chain is complete!
  state.checks[targetDate]['h-2'] = 'micro';
  state.checks[targetDate]['h-3'] = 'completed';

  const completedChain = getActiveHabitChain(state, targetDate);
  assert.equal(completedChain?.completedSteps, 3);
  assert.equal(completedChain?.progressPct, 100);
  assert.equal(completedChain?.isComplete, true);
  assert.equal(completedChain?.nextStep, null);
});
