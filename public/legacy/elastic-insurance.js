import { toDateKey, isHabitScheduledOnDate, getOccurrenceStatus } from './habit-engine.js';

export const DEFAULT_SHIELD_SETTINGS = {
  shieldsBanked: 2,
  maxShields: 3,
  autoApply: false,
};

/**
 * Returns current streak insurance settings and effective shields.
 * @param {any} state
 * @returns {{ shieldsBanked: number, maxShields: number, autoApply: boolean, lastEarnedDate?: string }}
 */
export function getStreakInsuranceSettings(state) {
  const current = state?.settings?.streakInsurance ?? state?.streakInsurance ?? state;
  const shieldsBanked = typeof current?.shieldsBanked === 'number' && current.shieldsBanked >= 0
    ? current.shieldsBanked
    : typeof current?.availableShields === 'number' && current.availableShields >= 0
      ? current.availableShields
      : DEFAULT_SHIELD_SETTINGS.shieldsBanked;
  const maxShields = typeof current?.maxShields === 'number' && current.maxShields >= 1
    ? current.maxShields
    : DEFAULT_SHIELD_SETTINGS.maxShields;
  const autoApply = typeof current?.autoApply === 'boolean'
    ? current.autoApply
    : DEFAULT_SHIELD_SETTINGS.autoApply;
  return {
    shieldsBanked,
    availableShields: shieldsBanked,
    maxShields,
    autoApply,
    lastEarnedDate: current?.lastEarnedDate || undefined,
  };
}

/**
 * Identifies uncompleted habits from the last 48 hours that broke or risk breaking a streak.
 * @param {any} state
 * @param {{ lookbackDays?: number, todayKey?: string } | string} [options]
 */
export function getHabitDebts(state, options = {}) {
  if (!state || !Array.isArray(state.habits)) return [];
  const opts = typeof options === 'string' ? { todayKey: options } : (options || {});
  const lookbackDays = opts.lookbackDays ?? 2;
  const todayKey = opts.todayKey || toDateKey(new Date());
  const insurance = getStreakInsuranceSettings(state);
  const debts = [];
  const todayDate = new Date(`${todayKey}T12:00:00Z`);

  for (let d = 1; d <= lookbackDays; d++) {
    const targetDate = new Date(todayDate.getTime() - d * 86400000);
    const dateKey = toDateKey(targetDate);

    for (const habit of state.habits) {
      if (habit.archived) continue;
      if (!isHabitScheduledOnDate(habit, dateKey)) continue;

      const status = getOccurrenceStatus(state, habit.id, dateKey, todayKey);
      if (status === 'missed') {
        debts.push({
          habit,
          habitId: habit.id,
          habitName: habit.name,
          category: habit.category || 'lifestyle',
          microGoal: habit.microGoal || '',
          date: dateKey,
          daysAgo: d,
          hoursRemaining: Math.max(1, 48 - d * 24),
          isYesterday: d === 1,
          canInsure: insurance.shieldsBanked > 0,
          canRedeem: true,
        });
      }
    }
  }

  return debts.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Consumes 1 insurance shield to protect a missed habit occurrence as an intentional rest day.
 * @param {any} state
 * @param {string} habitId
 * @param {string} dateKey
 */
export function applyInsuranceShield(state, habitId, dateKey) {
  if (!state || !habitId || !dateKey) return { success: false, error: 'Invalid parameters' };
  const settings = getStreakInsuranceSettings(state);
  if (settings.shieldsBanked <= 0) return { success: false, error: 'No shields available' };

  state.settings = state.settings || {};
  state.settings.streakInsurance = {
    ...settings,
    shieldsBanked: Math.max(0, settings.shieldsBanked - 1),
  };

  state.checks = state.checks || {};
  state.checks[dateKey] = state.checks[dateKey] || {};
  state.checks[dateKey][habitId] = 'skipped';

  state.checkUpdates = state.checkUpdates || {};
  state.checkUpdates[dateKey] = state.checkUpdates[dateKey] || {};
  state.checkUpdates[dateKey][habitId] = new Date().toISOString();

  state.checkReasons = state.checkReasons || {};
  state.checkReasons[dateKey] = state.checkReasons[dateKey] || {};
  state.checkReasons[dateKey][habitId] = {
    reason: 'shield',
    note: 'Protected by Streak Insurance Shield 🛡️',
  };

  return { success: true, remainingShields: state.settings.streakInsurance.shieldsBanked };
}

/**
 * Redeems habit debt by completing a make-up session within the 48-hour recovery window.
 * @param {any} state
 * @param {string} habitId
 * @param {string} dateKey
 * @param {{ note?: string, isMicro?: boolean }} [options]
 */
export function redeemHabitDebt(state, habitId, dateKey, options = {}) {
  if (!state || !habitId || !dateKey) return { success: false, error: 'Invalid parameters' };
  const opts = typeof options === 'string' ? { note: options } : (options || {});
  const note = opts.note || '';
  const isMicro = Boolean(opts.isMicro);

  state.checks = state.checks || {};
  state.checks[dateKey] = state.checks[dateKey] || {};
  state.checks[dateKey][habitId] = isMicro ? 'micro' : 'repaired';

  state.checkUpdates = state.checkUpdates || {};
  state.checkUpdates[dateKey] = state.checkUpdates[dateKey] || {};
  state.checkUpdates[dateKey][habitId] = new Date().toISOString();

  state.checkReasons = state.checkReasons || {};
  state.checkReasons[dateKey] = state.checkReasons[dateKey] || {};
  state.checkReasons[dateKey][habitId] = {
    reason: isMicro ? 'micro_recovery' : 'debt_repaired',
    note: note || (isMicro ? 'Recovered via 2-min micro make-up ⚡' : 'Streak repaired via 48h make-up challenge 🔧'),
  };

  return { success: true, status: isMicro ? 'micro' : 'repaired' };
}

/**
 * Calculates consistency and resilience metrics over a period.
 * @param {any} state
 * @param {{ lookbackDays?: number, todayKey?: string }} [options]
 */
export function calculateResilienceMetrics(state, { lookbackDays = 30, todayKey = toDateKey(new Date()) } = {}) {
  if (!state || !Array.isArray(state.habits)) {
    return { fullCount: 0, standardCount: 0, microCount: 0, repairedCount: 0, shieldedCount: 0, restCount: 0, missedCount: 0, totalCompletions: 0, resilienceRatio: 0, availableShields: 0, maxShields: 3 };
  }

  let fullCount = 0;
  let microCount = 0;
  let repairedCount = 0;
  let shieldedCount = 0;
  let restCount = 0;
  let missedCount = 0;

  const todayDate = new Date(`${todayKey}T12:00:00Z`);

  for (let d = 0; d < lookbackDays; d++) {
    const targetDate = new Date(todayDate.getTime() - d * 86400000);
    const dateKey = toDateKey(targetDate);

    for (const habit of state.habits) {
      if (habit.archived) continue;
      if (!isHabitScheduledOnDate(habit, dateKey)) continue;

      const status = getOccurrenceStatus(state, habit.id, dateKey, todayKey);
      const reasonObj = state.checkReasons?.[dateKey]?.[habit.id];
      const reasonKey = typeof reasonObj === 'string' ? reasonObj : reasonObj?.reason;

      if (status === 'completed') fullCount++;
      else if (status === 'micro') microCount++;
      else if (status === 'repaired') repairedCount++;
      else if (status === 'skipped') {
        if (reasonKey === 'shield') shieldedCount++;
        else restCount++;
      } else if (status === 'missed') {
        missedCount++;
      }
    }
  }

  const totalCompletions = fullCount + microCount + repairedCount;
  const resilientCompletions = microCount + repairedCount + shieldedCount;
  const totalTracked = totalCompletions + restCount + shieldedCount + missedCount;
  const resilienceRatio = totalTracked > 0 ? Math.round((resilientCompletions / totalTracked) * 100) : 0;
  const insurance = getStreakInsuranceSettings(state);

  return {
    fullCount,
    standardCount: fullCount,
    microCount,
    repairedCount,
    shieldedCount,
    restCount,
    missedCount,
    totalCompletions,
    resilientCompletions,
    resilienceRatio,
    availableShields: insurance.availableShields,
    maxShields: insurance.maxShields,
  };
}
