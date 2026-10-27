import { isHabitScheduledOnDate, getOccurrenceStatus, toDateKey } from './habit-engine.js';

export const AUTOPSY_REASONS = {
  tired: {
    id: 'tired',
    icon: '🥱',
    label: 'Low energy',
    fullLabel: 'Low energy / Exhausted',
    detail: 'Physically drained or low on mental bandwidth.',
    category: 'energy',
    suggestion: 'Try shrinking this habit to a 2-minute micro-action when energy dips.',
  },
  busy: {
    id: 'busy',
    icon: '⏳',
    label: 'Too busy',
    fullLabel: 'Too busy / Ran out of time',
    detail: 'Schedule overload or unexpected commitments took over.',
    category: 'time',
    suggestion: 'Pair this habit with an earlier daily routine anchor.',
  },
  forgot: {
    id: 'forgot',
    icon: '🧠',
    label: 'Forgot',
    fullLabel: 'Forgot / Missed cue',
    detail: 'No trigger or reminder caught your attention in time.',
    category: 'cue',
    suggestion: 'Set an actionable reminder or place a visual cue in your space.',
  },
  unmotivated: {
    id: 'unmotivated',
    icon: '🌧',
    label: 'Resistance',
    fullLabel: 'Friction / Low motivation',
    detail: 'Felt internal hesitation, friction, or resistance to start.',
    category: 'mindset',
    suggestion: 'Lower the activation threshold: commit only to the first 60 seconds.',
  },
  sick: {
    id: 'sick',
    icon: '🩹',
    label: 'Unwell',
    fullLabel: 'Under the weather / Sick',
    detail: 'Prioritizing healing, rest, or physical recovery.',
    category: 'health',
    suggestion: 'Rest is restorative. Take guilt-free recovery days.',
  },
  travel: {
    id: 'travel',
    icon: '✈',
    label: 'Travel',
    fullLabel: 'Travel / Routine change',
    detail: 'Out of normal space, time zone, or environment.',
    category: 'context',
    suggestion: 'Create a portable "on-the-go" version of this habit.',
  },
  other: {
    id: 'other',
    icon: '💭',
    label: 'Other',
    fullLabel: 'Other reason',
    detail: 'A unique circumstance or personal reason.',
    category: 'general',
    suggestion: 'Notice the obstacle and experiment with small adjustments.',
  },
};

export function getReasonInfo(reasonKey) {
  if (reasonKey && AUTOPSY_REASONS[reasonKey]) {
    return AUTOPSY_REASONS[reasonKey];
  }
  return {
    id: reasonKey || 'unspecified',
    icon: '✳',
    label: reasonKey ? 'Custom reason' : 'No reason logged',
    fullLabel: reasonKey ? `Reason: ${reasonKey}` : 'No reason logged',
    detail: '',
    category: 'general',
    suggestion: 'Log reasons when skipping to uncover hidden patterns.',
  };
}

export function extractAutopsyRecords(state, { habitId = null, lookbackDays = 30, todayKey = toDateKey(new Date()) } = {}) {
  if (!state || !Array.isArray(state.habits)) return [];
  const habits = habitId ? state.habits.filter((h) => h.id === habitId) : state.habits;

  const records = [];
  const todayDate = new Date(`${todayKey}T12:00:00Z`);

  for (let d = 0; d < lookbackDays; d++) {
    const target = new Date(todayDate.getTime() - d * 86400000);
    const dateKey = toDateKey(target);
    const weekday = target.getUTCDay();

    for (const habit of habits) {
      if (!isHabitScheduledOnDate(habit, dateKey)) continue;

      const status = getOccurrenceStatus(state, habit.id, dateKey, todayKey);
      if (status === 'skipped' || status === 'missed') {
        const reasonEntry = state.checkReasons?.[dateKey]?.[habit.id];
        const reasonKey = typeof reasonEntry === 'string' ? reasonEntry : reasonEntry?.reason || '';
        const reasonNote = typeof reasonEntry === 'object' && reasonEntry?.note ? reasonEntry.note : '';
        const reasonInfo = getReasonInfo(reasonKey);

        records.push({
          date: dateKey,
          weekday,
          habitId: habit.id,
          habitName: habit.name,
          category: habit.category,
          status,
          reasonKey,
          reasonNote,
          reasonInfo,
        });
      }
    }
  }

  return records.sort((a, b) => b.date.localeCompare(a.date));
}

export function analyzeAutopsy(state, { habitId = null, lookbackDays = 30, todayKey = toDateKey(new Date()) } = {}) {
  const records = extractAutopsyRecords(state, { habitId, lookbackDays, todayKey });
  const totalUncompleted = records.length;
  const skippedCount = records.filter((r) => r.status === 'skipped').length;
  const missedCount = records.filter((r) => r.status === 'missed').length;

  const countsByReason = new Map();
  const countsByWeekday = Array(7).fill(0);
  const habitSkipCounts = new Map();

  for (const r of records) {
    countsByWeekday[r.weekday]++;
    const key = r.reasonKey || 'unspecified';
    countsByReason.set(key, (countsByReason.get(key) || 0) + 1);

    const hCount = habitSkipCounts.get(r.habitId) || { count: 0, habitName: r.habitName, reasons: {} };
    hCount.count++;
    if (r.reasonKey) {
      hCount.reasons[r.reasonKey] = (hCount.reasons[r.reasonKey] || 0) + 1;
    }
    habitSkipCounts.set(r.habitId, hCount);
  }

  const reasonBreakdown = [...countsByReason.entries()]
    .map(([key, count]) => {
      const info = getReasonInfo(key === 'unspecified' ? '' : key);
      const percentage = totalUncompleted ? Math.round((count / totalUncompleted) * 100) : 0;
      return {
        id: key,
        label: info.label,
        fullLabel: info.fullLabel,
        icon: info.icon,
        count,
        percentage,
        suggestion: info.suggestion,
      };
    })
    .sort((a, b) => b.count - a.count);

  const topReason = reasonBreakdown.find((r) => r.id !== 'unspecified') || reasonBreakdown[0] || null;

  // Find top weekday for skips/misses
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  let maxDayCount = 0;
  let topWeekdayIdx = -1;
  for (let w = 0; w < 7; w++) {
    if (countsByWeekday[w] > maxDayCount) {
      maxDayCount = countsByWeekday[w];
      topWeekdayIdx = w;
    }
  }

  // Generate pattern insights
  const insights = [];
  const recommendations = [];

  if (topReason && topReason.count >= 2) {
    insights.push({
      type: 'primary_obstacle',
      icon: topReason.icon,
      text: `${topReason.percentage}% of uncompleted check-ins cite "${topReason.label}" as the obstacle.`,
    });
  }

  if (maxDayCount >= 2 && topWeekdayIdx >= 0) {
    const dayName = weekdayNames[topWeekdayIdx];
    insights.push({
      type: 'weekday_cluster',
      icon: '📅',
      text: `${dayName} has the highest skip rate (${maxDayCount} times in the last ${lookbackDays} days).`,
    });
  }

  // Find habits that struggle most
  const strugglingHabits = [...habitSkipCounts.entries()]
    .map(([id, data]) => ({ id, ...data }))
    .sort((a, b) => b.count - a.count);

  for (const h of strugglingHabits) {
    const habitObj = state.habits?.find((item) => item.id === h.id);
    if (!habitObj) continue;

    // Reason: forgot
    if ((h.reasons.forgot || 0) >= 2) {
      recommendations.push({
        id: `rec-forgot-${h.id}`,
        habitId: h.id,
        habitName: h.habitName,
        type: 'reminder',
        icon: '🧠',
        title: `Set cue for "${h.habitName}"`,
        description: `Missed ${h.reasons.forgot} times due to forgetting. A scheduled notification will keep this in focus.`,
        actionLabel: 'Configure reminder',
      });
    }

    // Reason: tired / busy -> Micro-habit suggestion
    if ((h.reasons.tired || 0) + (h.reasons.busy || 0) >= 2) {
      recommendations.push({
        id: `rec-micro-${h.id}`,
        habitId: h.id,
        habitName: h.habitName,
        type: 'micro_habit',
        icon: '🌱',
        title: `Scale down "${h.habitName}"`,
        description: `Frequent energy or time crunch (${(h.reasons.tired || 0) + (h.reasons.busy || 0)} skips). Try a 2-minute minimum viable version.`,
        actionLabel: 'Edit habit goal',
      });
    }

    // Weekday fatigue -> schedule adjustment
    if (topWeekdayIdx >= 0 && maxDayCount >= 2 && habitObj.schedule?.includes(topWeekdayIdx)) {
      const dayName = weekdayNames[topWeekdayIdx];
      recommendations.push({
        id: `rec-schedule-${h.id}`,
        habitId: h.id,
        habitName: h.habitName,
        type: 'schedule',
        icon: '☕',
        title: `Rest day on ${dayName} for "${h.habitName}"`,
        description: `You frequently need a breather on ${dayName}s. Turning it into an intentional rest day protects your streak.`,
        actionLabel: `Take ${dayName}s off`,
        dayToToggle: topWeekdayIdx,
      });
    }
  }

  return {
    totalUncompleted,
    skippedCount,
    missedCount,
    reasonBreakdown,
    topReason,
    countsByWeekday,
    topWeekday: topWeekdayIdx >= 0 && maxDayCount > 0 ? { index: topWeekdayIdx, name: weekdayNames[topWeekdayIdx], count: maxDayCount } : null,
    insights,
    recommendations: recommendations.slice(0, 3), // Top 3 most actionable
    records: records.slice(0, 50),
  };
}
