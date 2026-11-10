import { toDateKey, isHabitScheduledOnDate, getOccurrenceStatus } from './habit-engine.js';

/**
 * Analyzes co-occurrence and conditional probabilities between habits to identify
 * Keystone Habits (catalysts that lift overall consistency) and strong pairwise synergies.
 * 
 * @param {any} state 
 * @param {{ minOccurrences?: number, lookbackDays?: number, todayKey?: string }} [options] 
 */
export function analyzeHabitCorrelations(state, { minOccurrences = 3, lookbackDays = 60, todayKey = toDateKey(new Date()) } = {}) {
  if (!state || !Array.isArray(state.habits) || state.habits.length < 2) {
    return {
      hasEnoughData: false,
      totalDaysAnalyzed: 0,
      keystoneHabit: null,
      topSynergies: [],
      moodCorrelations: { hasMoodData: false, highMoodRate: 0, lowMoodRate: 0, moodBoosters: [], bulletproofHabits: [] },
    };
  }

  const todayDate = new Date(`${todayKey}T12:00:00Z`);
  const activeHabits = state.habits.filter((h) => !h.archived);
  const habitMap = new Map(activeHabits.map((h) => [h.id, h]));

  // 1. Gather all calendar dates in lookback window that have at least 1 scheduled habit
  const dates = [];
  for (let d = 0; d < lookbackDays; d++) {
    const targetDate = new Date(todayDate.getTime() - d * 86400000);
    const dateKey = toDateKey(targetDate);
    if (activeHabits.some((h) => isHabitScheduledOnDate(h, dateKey))) {
      dates.push(dateKey);
    }
  }

  if (dates.length < minOccurrences) {
    return {
      hasEnoughData: false,
      totalDaysAnalyzed: dates.length,
      keystoneHabit: null,
      topSynergies: [],
      moodCorrelations: { hasMoodData: false, highMoodRate: 0, lowMoodRate: 0, moodBoosters: [], bulletproofHabits: [] },
    };
  }

  // Pre-calculate status for each habit per date
  // statusMap: date -> habitId -> 'completed' | 'micro' | 'repaired' | 'missed' | 'skipped' | 'none'
  const matrix = new Map();
  for (const date of dates) {
    const dayMap = new Map();
    for (const habit of activeHabits) {
      if (isHabitScheduledOnDate(habit, date)) {
        const status = getOccurrenceStatus(state, habit.id, date, todayKey);
        const isDone = ['completed', 'micro', 'repaired'].includes(status);
        dayMap.set(habit.id, { isDone, status });
      }
    }
    matrix.set(date, dayMap);
  }

  // 2. Pairwise Synergy Analysis
  const synergies = [];
  for (let i = 0; i < activeHabits.length; i++) {
    const habitA = activeHabits[i];
    for (let j = 0; j < activeHabits.length; j++) {
      if (i === j) continue;
      const habitB = activeHabits[j];

      let commonDays = 0;
      let aDoneCount = 0;
      let aMissCount = 0;
      let bDoneWhenADone = 0;
      let bDoneWhenAMiss = 0;

      for (const date of dates) {
        const dayMap = matrix.get(date);
        const resA = dayMap.get(habitA.id);
        const resB = dayMap.get(habitB.id);

        if (resA && resB) {
          commonDays++;
          if (resA.isDone) {
            aDoneCount++;
            if (resB.isDone) bDoneWhenADone++;
          } else {
            aMissCount++;
            if (resB.isDone) bDoneWhenAMiss++;
          }
        }
      }

      if (aDoneCount >= minOccurrences && aMissCount >= 1) {
        const probBGivenA = bDoneWhenADone / aDoneCount;
        const probBGivenNotA = bDoneWhenAMiss / aMissCount;
        const diff = probBGivenA - probBGivenNotA;
        const boostPct = Math.round(diff * 100);

        if (boostPct > 15) {
          synergies.push({
            triggerHabitId: habitA.id,
            targetHabitId: habitB.id,
            triggerName: habitA.name,
            targetName: habitB.name,
            triggerEmoji: habitA.emoji || '✨',
            targetEmoji: habitB.emoji || '✨',
            boostPct,
            withRate: Math.round(probBGivenA * 100),
            withoutRate: Math.round(probBGivenNotA * 100),
            sampleDays: commonDays,
            description: `Completing “${habitA.name}” boosts completion of “${habitB.name}” by +${boostPct}% (${Math.round(probBGivenA * 100)}% vs ${Math.round(probBGivenNotA * 100)}%).`,
          });
        }
      }
    }
  }

  synergies.sort((a, b) => b.boostPct - a.boostPct);

  // 3. Keystone Habit Discovery (Catalyst that lifts the entire day)
  const keystoneCandidates = [];
  for (const habit of activeHabits) {
    let daysADone = 0;
    let daysANotDone = 0;
    let totalOtherRateWhenADone = 0;
    let totalOtherRateWhenANotDone = 0;

    for (const date of dates) {
      const dayMap = matrix.get(date);
      const resA = dayMap.get(habit.id);
      if (!resA) continue; // Not scheduled on this date

      // Count other scheduled habits on this day
      let otherTotal = 0;
      let otherDone = 0;
      for (const [otherId, otherRes] of dayMap.entries()) {
        if (otherId === habit.id) continue;
        otherTotal++;
        if (otherRes.isDone) otherDone++;
      }

      if (otherTotal > 0) {
        const otherRate = otherDone / otherTotal;
        if (resA.isDone) {
          daysADone++;
          totalOtherRateWhenADone += otherRate;
        } else {
          daysANotDone++;
          totalOtherRateWhenANotDone += otherRate;
        }
      }
    }

    if (daysADone >= minOccurrences) {
      const avgWhenDone = daysADone > 0 ? totalOtherRateWhenADone / daysADone : 0;
      const avgWhenNotDone = daysANotDone > 0 ? totalOtherRateWhenANotDone / daysANotDone : avgWhenDone * 0.6;
      const lift = avgWhenDone - avgWhenNotDone;
      const liftPercentage = Math.round(lift * 100);

      keystoneCandidates.push({
        habitId: habit.id,
        name: habit.name,
        category: habit.category || 'lifestyle',
        emoji: habit.emoji || '⚓',
        liftPercentage,
        withRate: Math.round(avgWhenDone * 100),
        withoutRate: Math.round(avgWhenNotDone * 100),
        sampleDays: daysADone + daysANotDone,
        insightText: `On days you complete “${habit.name}”, your other habits succeed ${Math.round(avgWhenDone * 100)}% of the time (compared to ${Math.round(avgWhenNotDone * 100)}% on other days).`,
      });
    }
  }

  keystoneCandidates.sort((a, b) => b.liftPercentage - a.liftPercentage);
  const keystoneHabit = keystoneCandidates.length > 0 ? keystoneCandidates[0] : null;

  // 4. Mood Correlation Analysis
  const entries = Array.isArray(state.entries) ? state.entries : [];
  const moodByDate = new Map();
  for (const entry of entries) {
    if (entry?.date && entry?.mood) {
      moodByDate.set(entry.date, entry.mood.toLowerCase());
    }
  }

  let highMoodDoneTotal = 0;
  let highMoodEligible = 0;
  let lowMoodDoneTotal = 0;
  let lowMoodEligible = 0;
  const habitStatsByMood = new Map();

  for (const date of dates) {
    const mood = moodByDate.get(date);
    if (!mood) continue;
    const isHigh = ['great', 'good'].includes(mood);
    const isLow = ['low', 'okay', 'hard'].includes(mood);

    const dayMap = matrix.get(date);
    for (const [habitId, res] of dayMap.entries()) {
      let stat = habitStatsByMood.get(habitId);
      if (!stat) {
        stat = { highDone: 0, highTotal: 0, lowDone: 0, lowTotal: 0 };
        habitStatsByMood.set(habitId, stat);
      }

      if (isHigh) {
        highMoodEligible++;
        stat.highTotal++;
        if (res.isDone) {
          highMoodDoneTotal++;
          stat.highDone++;
        }
      } else if (isLow) {
        lowMoodEligible++;
        stat.lowTotal++;
        if (res.isDone) {
          lowMoodDoneTotal++;
          stat.lowDone++;
        }
      }
    }
  }

  const hasMoodData = highMoodEligible > 0 || lowMoodEligible > 0;
  const highMoodRate = highMoodEligible > 0 ? Math.round((highMoodDoneTotal / highMoodEligible) * 100) : 0;
  const lowMoodRate = lowMoodEligible > 0 ? Math.round((lowMoodDoneTotal / lowMoodEligible) * 100) : 0;

  const moodBoosters = [];
  const bulletproofHabits = [];

  for (const [habitId, stat] of habitStatsByMood.entries()) {
    const habit = habitMap.get(habitId);
    if (!habit) continue;

    if (stat.highTotal >= 2) {
      const rateOnHigh = Math.round((stat.highDone / stat.highTotal) * 100);
      if (rateOnHigh >= 75) {
        moodBoosters.push({
          habitId: habit.id,
          name: habit.name,
          emoji: habit.emoji || '☀️',
          correlationPct: rateOnHigh,
        });
      }
    }

    if (stat.lowTotal >= 2) {
      const rateOnLow = Math.round((stat.lowDone / stat.lowTotal) * 100);
      if (rateOnLow >= 60) {
        bulletproofHabits.push({
          habitId: habit.id,
          name: habit.name,
          emoji: habit.emoji || '🛡️',
          lowMoodRate: rateOnLow,
        });
      }
    }
  }

  return {
    hasEnoughData: Boolean(keystoneHabit || synergies.length > 0 || hasMoodData),
    totalDaysAnalyzed: dates.length,
    keystoneHabit,
    topSynergies: synergies.slice(0, 4),
    moodCorrelations: {
      hasMoodData,
      highMoodRate,
      lowMoodRate,
      moodBoosters: moodBoosters.slice(0, 3),
      bulletproofHabits: bulletproofHabits.slice(0, 3),
    },
  };
}

/**
 * Builds sequential progression details for a routine stack or active chain.
 * 
 * @param {any} state 
 * @param {string} routineId 
 * @param {string} [targetDate] 
 */
export function getSequentialRoutineChain(state, routineId, targetDate = toDateKey(new Date())) {
  if (!state || !Array.isArray(state.routines)) return null;
  const routine = state.routines.find((r) => r.id === routineId);
  if (!routine || !Array.isArray(routine.items) || routine.items.length === 0) return null;

  const activeHabits = Array.isArray(state.habits) ? state.habits : [];
  const steps = [];
  let completedSteps = 0;

  for (let i = 0; i < routine.items.length; i++) {
    const item = routine.items[i];
    // Find matching real habit in workspace by name or legacyId
    const habit = activeHabits.find((h) => h.name.toLowerCase() === item.name.toLowerCase()) || {
      id: `chain-item-${i}`,
      name: item.name,
      category: item.category,
      emoji: item.emoji,
      goal: item.goal,
      microGoal: item.microGoal,
    };

    const status = getOccurrenceStatus(state, habit.id, targetDate, targetDate);
    const isDone = ['completed', 'micro', 'repaired'].includes(status);
    if (isDone) completedSteps++;

    steps.push({
      index: i + 1,
      stepIndex: i,
      habitId: habit.id,
      name: item.name,
      cueText: item.cueText || habit.cueText || '',
      category: item.category || 'lifestyle',
      emoji: item.emoji || '✦',
      goal: item.goal || 'Daily',
      microGoal: item.microGoal || habit.microGoal || '',
      status,
      isDone,
      isCurrent: false,
      isWaiting: false,
    });
  }

  // Determine current (next actionable) step in sequence
  let firstPendingIndex = steps.findIndex((s) => !s.isDone && s.status !== 'skipped');
  if (firstPendingIndex === -1 && steps.some((s) => !s.isDone)) {
    firstPendingIndex = steps.findIndex((s) => !s.isDone);
  }

  steps.forEach((step, idx) => {
    if (step.isDone) {
      step.isCurrent = false;
      step.isWaiting = false;
    } else if (idx === firstPendingIndex) {
      step.isCurrent = true;
      step.isWaiting = false;
    } else {
      step.isCurrent = false;
      step.isWaiting = true;
    }
  });

  const totalSteps = steps.length;
  const isComplete = totalSteps > 0 && completedSteps === totalSteps;
  const progressPct = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;
  const nextStep = firstPendingIndex !== -1 ? steps[firstPendingIndex] : null;

  return {
    hasChain: true,
    routineId: routine.id,
    routineName: routine.name,
    name: routine.name,
    description: routine.description || '',
    accent: routine.accent || '#829570',
    totalSteps,
    completedSteps,
    isComplete,
    progressPct,
    completionPercent: progressPct,
    currentStepIndex: firstPendingIndex,
    nextStep,
    steps,
  };
}

/**
 * Retrieves the currently active sequential chain to display on the Today overview.
 * 
 * @param {any} state 
 * @param {string} [targetDate] 
 */
export function getActiveHabitChain(state, targetDate = toDateKey(new Date())) {
  if (!state || !Array.isArray(state.routines) || state.routines.length === 0) return null;
  const activeId = state?.settings?.activeChainRoutineId;
  const selected = activeId
    ? state.routines.find((r) => r.id === activeId)
    : state.routines[0];

  if (!selected) return null;
  return getSequentialRoutineChain(state, selected.id, targetDate);
}
