/** @typedef {{type:'daily'} | {type:'weekdays'} | {type:'weekly', weekdays:number[]} | {type:'weekly_frequency', timesPerWeek:number} | {type:'interval', interval:number, unit:'day'|'week', anchorDate:string} | {type:'monthly_day', dayOfMonth:number} | {type:'monthly_frequency', timesPerMonth:number} | {type:'custom', weekdays?:number[], interval?:number, unit?:'day'|'week', anchorDate?:string, timesPerWeek?:number, timesPerMonth?:number} } Recurrence */
const dayMs = 86400000;
const validDate = (key) => { if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false; const date = new Date(`${key}T00:00:00.000Z`); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === key; };
export const toDateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const utcDate = (key) => new Date(`${key}T00:00:00.000Z`);
const weekday = (key) => utcDate(key).getUTCDay();
const monthLength = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** @param {any} recurrence @param {any} legacySchedule */
export function normalizeRecurrence(recurrence, legacySchedule = null) {
  if (recurrence && typeof recurrence === 'object' && typeof recurrence.type === 'string') return recurrence;
  if (Array.isArray(legacySchedule)) {
    const days = [...new Set(legacySchedule.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort();
    if (days.length === 7) return { type: 'daily' };
    if (days.length === 5 && [1, 2, 3, 4, 5].every((day) => days.includes(day))) return { type: 'weekdays' };
    return { type: 'weekly', weekdays: days };
  }
  return { type: 'daily' };
}

export function isValidRecurrence(rule) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return false;
  const hasOnly = (...keys) => Object.keys(rule).every((key) => keys.includes(key));
  switch (rule.type) {
    case 'daily': case 'weekdays': return hasOnly('type');
    case 'weekly': return hasOnly('type','weekdays') && Array.isArray(rule.weekdays) && rule.weekdays.length > 0 && rule.weekdays.length <= 7 && rule.weekdays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) && new Set(rule.weekdays).size === rule.weekdays.length;
    case 'weekly_frequency': return hasOnly('type','timesPerWeek') && Number.isInteger(rule.timesPerWeek) && rule.timesPerWeek >= 1 && rule.timesPerWeek <= 7;
    case 'interval': return hasOnly('type','interval','unit','anchorDate') && Number.isInteger(rule.interval) && rule.interval >= 1 && rule.interval <= 365 && ['day', 'week'].includes(rule.unit) && validDate(rule.anchorDate);
    case 'monthly_day': return hasOnly('type','dayOfMonth') && Number.isInteger(rule.dayOfMonth) && rule.dayOfMonth >= 1 && rule.dayOfMonth <= 31;
    case 'monthly_frequency': return hasOnly('type','timesPerMonth') && Number.isInteger(rule.timesPerMonth) && rule.timesPerMonth >= 1 && rule.timesPerMonth <= 31;
    case 'custom': return [rule.weekdays, rule.interval, rule.timesPerWeek, rule.timesPerMonth].filter((value) => value !== undefined).length === 1 && (rule.weekdays === undefined || (Array.isArray(rule.weekdays) && rule.weekdays.length > 0 && rule.weekdays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6))) && (rule.interval === undefined || (Number.isInteger(rule.interval) && rule.interval >= 1 && rule.interval <= 365 && ['day', 'week'].includes(rule.unit) && validDate(rule.anchorDate))) && (rule.timesPerWeek === undefined || (Number.isInteger(rule.timesPerWeek) && rule.timesPerWeek >= 1 && rule.timesPerWeek <= 7)) && (rule.timesPerMonth === undefined || (Number.isInteger(rule.timesPerMonth) && rule.timesPerMonth >= 1 && rule.timesPerMonth <= 31)) && Object.keys(rule).every((key) => ['type', 'weekdays', 'interval', 'unit', 'anchorDate', 'timesPerWeek', 'timesPerMonth'].includes(key));
    default: return false;
  }
}

const frequencyWeekdays = (n) => ({ 1:[3], 2:[2,5], 3:[1,3,5], 4:[1,2,4,6], 5:[1,2,3,4,5], 6:[1,2,3,4,5,6], 7:[0,1,2,3,4,5,6] })[n] || [];
const monthlyDays = (year, month, count) => {
  const length = monthLength(year, month);
  return Array.from({ length: count }, (_, i) => Math.min(length, Math.floor((i + 0.5) * length / count) + 1));
};

export function isHabitScheduledOnDate(habitOrRule, dateKey, legacySchedule = null) {
  if (!validDate(dateKey)) return false;
  const rule = habitOrRule?.recurrence ? normalizeRecurrence(habitOrRule.recurrence, habitOrRule.schedule, dateKey) : normalizeRecurrence(habitOrRule, legacySchedule, dateKey);
  const day = weekday(dateKey);
  if (rule.type === 'daily') return true;
  if (rule.type === 'weekdays') return day >= 1 && day <= 5;
  if (rule.type === 'weekly') return rule.weekdays.includes(day);
  if (rule.type === 'weekly_frequency') return frequencyWeekdays(rule.timesPerWeek).includes(day);
  if (rule.type === 'monthly_day') { const [y, m] = dateKey.split('-').map(Number); return Number(dateKey.slice(-2)) === Math.min(rule.dayOfMonth, monthLength(y, m - 1)); }
  if (rule.type === 'monthly_frequency') { const [y, m] = dateKey.split('-').map(Number); return monthlyDays(y, m - 1, rule.timesPerMonth).includes(Number(dateKey.slice(-2))); }
  if (rule.type === 'interval') {
    const diff = (utcDate(dateKey).getTime() - utcDate(rule.anchorDate).getTime()) / dayMs;
    return rule.unit === 'day' ? diff >= 0 && diff % rule.interval === 0 : diff >= 0 && Math.floor(diff / 7) % rule.interval === 0 && weekday(dateKey) === weekday(rule.anchorDate);
  }
  if (rule.type === 'custom') {
    if (rule.interval) return isHabitScheduledOnDate({ type: 'interval', interval: rule.interval, unit: rule.unit, anchorDate: rule.anchorDate }, dateKey);
    if (rule.weekdays) return rule.weekdays.includes(day);
    if (rule.timesPerWeek) return frequencyWeekdays(rule.timesPerWeek).includes(day);
    if (rule.timesPerMonth) return isHabitScheduledOnDate({ type: 'monthly_frequency', timesPerMonth: rule.timesPerMonth }, dateKey);
  }
  return false;
}

export function getScheduledOccurrences(habit, fromDate, toDate) {
  if (!validDate(fromDate) || !validDate(toDate) || fromDate > toDate) return [];
  const createdKey = validDate(habit?.startDate) ? habit.startDate : typeof habit?.createdAt === 'string' && validDate(habit.createdAt.slice(0, 10)) ? habit.createdAt.slice(0, 10) : fromDate;
  const startDate = createdKey > fromDate ? createdKey : fromDate;
  const output = [];
  for (let date = utcDate(startDate), end = utcDate(toDate); date <= end; date = new Date(date.getTime() + dayMs)) {
    const key = date.toISOString().slice(0, 10);
    if (isHabitScheduledOnDate(habit, key)) output.push(key);
  }
  return output;
}

export function getOccurrenceStatus(state, habitId, dateKey, todayKey = toDateKey(new Date())) {
  if (dateKey > todayKey) return 'pending';
  const value = state?.checks?.[dateKey]?.[habitId];
  if (value === 'completed' || value === true) return 'completed';
  if (value === 'micro') return 'micro';
  if (value === 'repaired') return 'repaired';
  if (value === 'skipped') return 'skipped';
  if (value === 'missed') return 'missed';
  return dateKey < todayKey ? 'missed' : 'pending';
}

export function calculateCompletionRate(habits, checks, fromDate, toDate, todayKey = toDateKey(new Date())) {
  let completed = 0, eligible = 0;
  for (const habit of habits) for (const date of getScheduledOccurrences(habit, fromDate, toDate)) {
    if (date > todayKey) continue;
    const status = getOccurrenceStatus({ checks }, habit.id, date, todayKey);
    if (status === 'skipped') continue;
    eligible += 1;
    if (status === 'completed' || status === 'micro' || status === 'repaired') completed += 1;
  }
  return { completed, eligible, rate: eligible ? completed / eligible : 0 };
}

export function calculateCurrentStreak(habit, checks, todayKey = toDateKey(new Date())) {
  if (!validDate(todayKey)) return 0;
  let cursor = utcDate(todayKey), count = 0, scanned = 0;
  if (isHabitScheduledOnDate(habit, todayKey) && getOccurrenceStatus({ checks }, habit.id, todayKey, todayKey) === 'pending') cursor = new Date(cursor.getTime() - dayMs);
  while (scanned < 3660) {
    scanned += 1;
    const key = cursor.toISOString().slice(0, 10);
    const startDate = validDate(habit.startDate) ? habit.startDate : String(habit.createdAt || '').slice(0,10);
    if (startDate && key < startDate) break;
    if (isHabitScheduledOnDate(habit, key)) {
      const status = getOccurrenceStatus({ checks }, habit.id, key, todayKey);
      if (status === 'skipped') { cursor = new Date(cursor.getTime() - dayMs); continue; }
      if (status !== 'completed' && status !== 'micro' && status !== 'repaired') break;
      count += 1;
    }
    cursor = new Date(cursor.getTime() - dayMs);
  }
  return count;
}

export function calculateBestStreak(habit, checks, todayKey = toDateKey(new Date())) {
  const created = validDate(habit.startDate) ? habit.startDate : validDate(String(habit.createdAt || '').slice(0, 10)) ? String(habit.createdAt).slice(0, 10) : todayKey;
  const occurrences = getScheduledOccurrences(habit, created, todayKey);
  let best = 0, current = 0;
  for (const key of occurrences) {
    const status = getOccurrenceStatus({ checks }, habit.id, key, todayKey);
    if (status === 'skipped') continue;
    if (status === 'completed' || status === 'micro' || status === 'repaired') { current += 1; best = Math.max(best, current); } else current = 0;
  }
  return best;
}

export function calculateConsistency(habits, checks, fromDate, toDate, todayKey = toDateKey(new Date())) {
  const active = new Set();
  for (const habit of habits) for (const key of getScheduledOccurrences(habit, fromDate, toDate)) {
    if (key <= todayKey) {
      const status = getOccurrenceStatus({ checks }, habit.id, key, todayKey);
      if (status === 'completed' || status === 'micro' || status === 'repaired') active.add(key);
    }
  }
  return active.size;
}

export function calculateGoalContribution(goal, habits, checks, todayKey = toDateKey(new Date())) {
  if (!goal || !Array.isArray(goal.linkedHabitIds)) return 0;
  const end = goal.targetDate < todayKey ? goal.targetDate : todayKey;
  return habits.filter((habit) => goal.linkedHabitIds.includes(habit.id)).reduce((total, habit) => total + getScheduledOccurrences(habit, goal.startDate, end).filter((date) => {
    const status = getOccurrenceStatus({ checks }, habit.id, date, todayKey);
    return status === 'completed' || status === 'micro' || status === 'repaired';
  }).length, 0);
}

export function calculateGoalProgress(goal, contribution = 0) {
  const target = Number(goal?.targetValue) || 0;
  const current = (Number(goal?.currentValue) || 0) + (Number(contribution) || 0);
  return target > 0 ? Math.max(0, Math.min(100, current / target * 100)) : 0;
}
