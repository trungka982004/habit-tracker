const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function validTime(value) { return typeof value === 'string' && timePattern.test(value); }

export function validTimezone(value) {
  if (typeof value !== 'string' || value.length > 100) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; }
}

export function localTimeParts(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}`, weekday: weekdays[values.weekday] };
}

export function withinQuietHours(time, quietHours) {
  if (!quietHours?.enabled || !validTime(time) || !validTime(quietHours.start) || !validTime(quietHours.end)) return false;
  const minute = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  const now = minute(time), start = minute(quietHours.start), end = minute(quietHours.end);
  return start === end || (start < end ? now >= start && now < end : now >= start || now < end);
}

export function resolveHabitReminder(habit, preferences) {
  const configured = habit?.reminder;
  const enabled = typeof configured?.enabled === 'boolean' ? configured.enabled : Boolean(preferences?.enabled);
  if (!enabled) return null;
  const timezone = validTimezone(configured?.timezone) ? configured.timezone : validTimezone(preferences?.timezone) ? preferences.timezone : 'UTC';
  const days = Array.isArray(configured?.days) && configured.days.length ? configured.days : null;
  const time = validTime(configured?.time) ? configured.time : habit?.deadline ? (() => {
    const total = (Number(habit.deadline.slice(0, 2)) * 60 + Number(habit.deadline.slice(3)) - 15 + 1440) % 1440;
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  })() : '20:00';
  return { enabled, time, timezone, days };
}

export function validateReminderPreferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = ['enabled', 'timezone', 'quietHours', 'soundEnabled', 'weeklyReview', 'missedHabits'];
  if (Object.keys(value).some((key) => !keys.includes(key))) return null;
  if (value.enabled !== undefined && typeof value.enabled !== 'boolean') return null;
  if (value.soundEnabled !== undefined && typeof value.soundEnabled !== 'boolean') return null;
  if (value.missedHabits !== undefined && typeof value.missedHabits !== 'boolean') return null;
  if (value.timezone !== undefined && !validTimezone(value.timezone)) return null;
  const quietHours = value.quietHours ?? { enabled: false, start: '22:00', end: '08:00' };
  if (!quietHours || typeof quietHours !== 'object' || Array.isArray(quietHours) || Object.keys(quietHours).some((key) => !['enabled', 'start', 'end'].includes(key)) || typeof quietHours.enabled !== 'boolean' || !validTime(quietHours.start) || !validTime(quietHours.end)) return null;
  const weeklyReview = value.weeklyReview ?? { enabled: false, day: 0, time: '18:00' };
  if (!weeklyReview || typeof weeklyReview !== 'object' || Array.isArray(weeklyReview) || Object.keys(weeklyReview).some((key) => !['enabled', 'day', 'time'].includes(key)) || typeof weeklyReview.enabled !== 'boolean' || !Number.isInteger(weeklyReview.day) || weeklyReview.day < 0 || weeklyReview.day > 6 || !validTime(weeklyReview.time)) return null;
  return { enabled: value.enabled ?? false, timezone: value.timezone || 'UTC', quietHours: { enabled: quietHours.enabled, start: quietHours.start, end: quietHours.end }, soundEnabled: value.soundEnabled ?? false, weeklyReview: { enabled: weeklyReview.enabled, day: weeklyReview.day, time: weeklyReview.time }, missedHabits: value.missedHabits ?? false };
}

export function getSmartReminderSuggestion(completionDates, currentTime, timezone = 'UTC') {
  if (!validTime(currentTime) || !validTimezone(timezone) || !Array.isArray(completionDates)) return null;
  const times = completionDates.map((entry) => typeof entry === 'string' ? entry : entry?.at).filter((entry) => typeof entry === 'string').map((entry) => localTimeParts(new Date(entry), timezone).time).filter(validTime).map((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))).sort((a, b) => a - b);
  if (times.length < 3) return null;
  const median = times[Math.floor((times.length - 1) / 2)];
  const current = Number(currentTime.slice(0, 2)) * 60 + Number(currentTime.slice(3));
  if (Math.abs(median - current) < 30) return null;
  const suggested = (median - 15 + 1440) % 1440;
  return `${String(Math.floor(suggested / 60)).padStart(2, '0')}:${String(suggested % 60).padStart(2, '0')}`;
}
