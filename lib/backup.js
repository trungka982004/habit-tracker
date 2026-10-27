import { validateReminderPreferences } from './reminders.js';
import { isValidRecurrence } from './habit-engine.js';

export const BACKUP_FORMAT = 'habitual-backup';
export const BACKUP_SCHEMA_VERSION = 4;

export function migrateBackup(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || input.format !== BACKUP_FORMAT) return null;
  if (input.schemaVersion === BACKUP_SCHEMA_VERSION && input.version === BACKUP_SCHEMA_VERSION) return input;
  if ((input.version === 3 && input.schemaVersion === 3 || input.version === 2 && (input.schemaVersion === undefined || input.schemaVersion === 2)) && input.workspaceStore && Array.isArray(input.workspaceStore.workspaces)) {
    const workspaceStore = {
      ...input.workspaceStore,
      workspaces: input.workspaceStore.workspaces.map((workspace) => ({
        ...workspace,
        state: { ...workspace.state, routines: Array.isArray(workspace.state?.routines) ? workspace.state.routines : [] },
      })),
    };
    return { ...input, workspaceStore, schemaVersion: BACKUP_SCHEMA_VERSION, version: BACKUP_SCHEMA_VERSION };
  }
  return null;
}

export function validateBackup(input) {
  const migrated = migrateBackup(input);
  const store = migrated?.workspaceStore;
  if (!store || !Array.isArray(store.workspaces) || store.workspaces.length < 1 || store.workspaces.length > 30) return null;
  if (typeof migrated.exportedAt !== 'string' || !Number.isFinite(Date.parse(migrated.exportedAt))) return null;
  if (Object.keys(store).some((key) => !['activeId', 'workspaces', 'profile'].includes(key))) return null;
  if (store.profile && (typeof store.profile.name !== 'string' || store.profile.name.length > 80 || typeof store.profile.email !== 'string' || store.profile.email.length > 254)) return null;
  const ids = new Set();
  for (const workspace of store.workspaces) {
    if (!workspace || Object.keys(workspace).some((key) => !['id', 'name', 'state'].includes(key)) || typeof workspace.id !== 'string' || !workspace.id || workspace.id.length > 128 || ids.has(workspace.id) || typeof workspace.name !== 'string' || !workspace.name.trim() || workspace.name.length > 64 || !workspace.state || typeof workspace.state !== 'object' || Array.isArray(workspace.state)) return null;
    ids.add(workspace.id);
    const state = workspace.state;
    if (Object.keys(state).some((key) => !['habits', 'routines', 'checks', 'checkUpdates', 'checkReasons', 'entries', 'goals', 'settings', 'journalDraft'].includes(key)) || !Array.isArray(state.habits) || state.habits.length > 200 || !Array.isArray(state.entries) || state.entries.length > 10000 || !state.checks || typeof state.checks !== 'object' || Array.isArray(state.checks) || (state.goals !== undefined && (!Array.isArray(state.goals) || state.goals.length > 200)) || (state.routines !== undefined && (!Array.isArray(state.routines) || state.routines.length > 100))) return null;
    const habitIds = new Set();
    for (const habit of state.habits) {
      if (!habit || typeof habit.id !== 'string' || !habit.id || habit.id.length > 128 || habitIds.has(habit.id) || typeof habit.name !== 'string' || !habit.name.trim() || habit.name.length > 80 || (habit.microGoal !== undefined && (typeof habit.microGoal !== 'string' || habit.microGoal.length > 120)) || (habit.afterHabitId !== undefined && (typeof habit.afterHabitId !== 'string' || habit.afterHabitId.length > 128)) || (habit.deadline && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(habit.deadline)) || (habit.startDate && !validDate(habit.startDate)) || (habit.schedule && (!Array.isArray(habit.schedule) || habit.schedule.some((day) => !Number.isInteger(day) || day < 0 || day > 6)))) return null;
      habitIds.add(habit.id);
      if (habit.reminder !== undefined && (!habit.reminder || typeof habit.reminder.enabled !== 'boolean' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(habit.reminder.time) || !Array.isArray(habit.reminder.days) || habit.reminder.days.some((day) => !Number.isInteger(day) || day < 0 || day > 6))) return null;
    }
    const routineIds = new Set();
    for (const routine of (state.routines || [])) {
      if (!routine || Object.keys(routine).some((key) => !['id', 'name', 'description', 'accent', 'isSequential', 'items', 'createdAt', 'updatedAt'].includes(key)) || typeof routine.id !== 'string' || !routine.id || routine.id.length > 128 || routineIds.has(routine.id) || typeof routine.name !== 'string' || !routine.name.trim() || routine.name.length > 60 || typeof routine.description !== 'string' || routine.description.length > 240 || typeof routine.accent !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(routine.accent) || (routine.isSequential !== undefined && typeof routine.isSequential !== 'boolean') || !Array.isArray(routine.items) || routine.items.length < 1 || routine.items.length > 30 || !validTimestamp(routine.createdAt) || !validTimestamp(routine.updatedAt)) return null;
      routineIds.add(routine.id);
      for (const item of routine.items) {
        if (!item || Object.keys(item).some((key) => !['name', 'category', 'goal', 'microGoal', 'afterHabitId', 'emoji', 'tint', 'deadline', 'schedule', 'recurrence'].includes(key)) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 80 || !['wellness', 'mindfulness', 'learning', 'fitness', 'lifestyle'].includes(item.category) || typeof item.goal !== 'string' || item.goal.length > 120 || (item.microGoal !== undefined && (typeof item.microGoal !== 'string' || item.microGoal.length > 120)) || (item.afterHabitId !== undefined && (typeof item.afterHabitId !== 'string' || item.afterHabitId.length > 128)) || typeof item.emoji !== 'string' || item.emoji.length > 16 || typeof item.tint !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(item.tint) || (item.deadline !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.deadline)) || !Array.isArray(item.schedule) || item.schedule.length > 7 || item.schedule.some((day) => !Number.isInteger(day) || day < 0 || day > 6) || new Set(item.schedule).size !== item.schedule.length || !isValidRecurrence(item.recurrence)) return null;
      }
    }
    for (const [date, checks] of Object.entries(state.checks)) {
      if (!validDate(date) || !checks || typeof checks !== 'object' || Array.isArray(checks)) return null;
      if (Object.entries(checks).some(([id, status]) => !habitIds.has(id) || ![true, false, 'pending', 'completed', 'skipped', 'missed', 'micro', 'repaired'].includes(status))) return null;
    }
    if (state.checkReasons !== undefined) {
      if (!state.checkReasons || typeof state.checkReasons !== 'object' || Array.isArray(state.checkReasons)) return null;
      for (const [date, reasons] of Object.entries(state.checkReasons)) {
        if (!validDate(date) || !reasons || typeof reasons !== 'object' || Array.isArray(reasons)) return null;
        for (const [id, reasonVal] of Object.entries(reasons)) {
          if (!habitIds.has(id)) return null;
          if (typeof reasonVal === 'string') {
            if (reasonVal.length > 64) return null;
          } else if (reasonVal && typeof reasonVal === 'object' && !Array.isArray(reasonVal)) {
            if (typeof reasonVal.reason !== 'string' || reasonVal.reason.length > 64) return null;
            if (reasonVal.note !== undefined && (typeof reasonVal.note !== 'string' || reasonVal.note.length > 200)) return null;
          } else {
            return null;
          }
        }
      }
    }
    if (state.entries.some((entry) => !entry || !validDate(entry.date) || typeof entry.note !== 'string' || entry.note.length > 10000)) return null;
    const settings = state.settings || {};
    if (Object.keys(settings).some((key) => !['theme', 'startPage', 'reminderPreferences', 'streakInsurance', 'activeChainRoutineId'].includes(key)) || (settings.theme !== undefined && !['light', 'dark'].includes(settings.theme)) || (settings.startPage !== undefined && !['overview', 'habits', 'insights', 'journal'].includes(settings.startPage)) || (settings.reminderPreferences !== undefined && !validateReminderPreferences(settings.reminderPreferences))) return null;
    if (settings.streakInsurance !== undefined && (!settings.streakInsurance || typeof settings.streakInsurance !== 'object' || typeof settings.streakInsurance.shieldsBanked !== 'number' || settings.streakInsurance.shieldsBanked < 0)) return null;
    if (settings.activeChainRoutineId !== undefined && (typeof settings.activeChainRoutineId !== 'string' || settings.activeChainRoutineId.length > 128)) return null;
    if (state.goals?.some((goal) => !goal || typeof goal.id !== 'string' || typeof goal.title !== 'string' || goal.title.length > 100 || !Number.isFinite(goal.targetValue) || !Number.isFinite(goal.currentValue))) return null;
  }
  return migrated;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validTimestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
