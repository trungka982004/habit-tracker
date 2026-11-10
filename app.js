import { calculateBestStreak, calculateCompletionRate, calculateConsistency, calculateCurrentStreak, calculateGoalContribution, calculateGoalProgress, getOccurrenceStatus, getScheduledOccurrences, isHabitScheduledOnDate, normalizeRecurrence, toDateKey } from './habit-engine.js';
import { getSmartReminderSuggestion, localTimeParts, resolveHabitReminder, validateReminderPreferences, validTimezone, withinQuietHours } from './reminders.js';
import { validateBackup } from './backup.js';
import { createWorkspaceRepository } from './workspace-repository.js';
import { AUTOPSY_REASONS, getReasonInfo, analyzeAutopsy } from './autopsy.js';
import { getStreakInsuranceSettings, getHabitDebts, applyInsuranceShield, redeemHabitDebt, calculateResilienceMetrics } from './elastic-insurance.js';
import { analyzeHabitCorrelations, getSequentialRoutineChain, getActiveHabitChain } from './correlation.js';
const t = (key, params) => (window.HabitualI18n ? window.HabitualI18n.t(key, params) : key);
const isViLang = () => (window.HabitualI18n ? window.HabitualI18n.getLanguage() === 'vi' : true);
const initialHabits = [];
const categoryIcons = { wellness: '💧', mindfulness: '☀️', learning: '📖', fitness: '🌱', lifestyle: '✨' };
const categoryColors = { wellness: '#edf5f4', mindfulness: '#fff4e6', learning: '#f3edfa', fitness: '#edf3e8', lifestyle: '#f6eff9' };
const routineTemplates = [
  { id: 'morning-reset', title: 'Morning reset', description: 'A calm start with hydration, intention, and a little movement.', icon: '☀️', habits: [
    { name: 'Drink a glass of water', category: 'wellness', goal: '1 glass', recurrence: { type: 'daily' } },
    { name: 'Take a mindful moment', category: 'mindfulness', goal: '5 min', recurrence: { type: 'daily' } },
    { name: 'Step outside', category: 'fitness', goal: '10 min', recurrence: { type: 'daily' } },
  ] },
  { id: 'evening-wind-down', title: 'Evening wind-down', description: 'Create a softer landing at the end of your day.', icon: '🌙', habits: [
    { name: 'Read a few pages', category: 'learning', goal: '10 pages', recurrence: { type: 'daily' } },
    { name: 'Write a short reflection', category: 'mindfulness', goal: '5 min', recurrence: { type: 'daily' } },
    { name: 'Prepare for tomorrow', category: 'lifestyle', goal: '5 min', recurrence: { type: 'daily' } },
  ] },
  { id: 'focused-practice', title: 'Focused practice', description: 'Make room for steady learning and distraction-free work.', icon: '✦', habits: [
    { name: 'Practice a skill', category: 'learning', goal: '25 min', recurrence: { type: 'weekdays' } },
    { name: 'Plan one priority', category: 'lifestyle', goal: '5 min', recurrence: { type: 'weekdays' } },
    { name: 'Take a screen break', category: 'wellness', goal: '10 min', recurrence: { type: 'weekdays' } },
  ] },
  { id: 'gentle-movement', title: 'Gentle movement', description: 'A flexible trio to help movement feel approachable.', icon: '🌱', habits: [
    { name: 'Go for a walk', category: 'fitness', goal: '20 min', recurrence: { type: 'weekly_frequency', timesPerWeek: 3 } },
    { name: 'Stretch gently', category: 'wellness', goal: '10 min', recurrence: { type: 'daily' } },
    { name: 'Pause for a breath', category: 'mindfulness', goal: '2 min', recurrence: { type: 'daily' } },
  ] },
];
let selectedRoutineTemplate = '';
let authSession = {};
let sessionRequestFailed = false;
try {
  const authSessionResponse = await fetch('/api/auth/session', { cache: 'no-store' });
  authSession = await authSessionResponse.json().catch(() => ({}));
  if (authSessionResponse.status === 401 || (authSessionResponse.ok && !authSession?.user?.id)) { navigateToLogin(); throw new Error('Authentication required.'); }
  if (!authSessionResponse.ok) throw new Error('Session service unavailable.');
  localStorage.setItem('habitual-offline-session-v1', JSON.stringify({ user: authSession.user }));
} catch (error) {
  if (error.message === 'Authentication required.') throw error;
  sessionRequestFailed = true;
  try { authSession = JSON.parse(localStorage.getItem('habitual-offline-session-v1') || '{}'); } catch { authSession = {}; }
}
function navigateToLogin() {
  const link = document.createElement('a');
  link.href = '/login';
  link.target = '_top';
  link.click();
}
if (!authSession?.user?.id) { if (!sessionRequestFailed) navigateToLogin(); throw new Error('Sign in online once to use Habitual offline on this device.'); }
const legacyImportRequested = sessionStorage.getItem('habitual-migrate-local') === 'yes';
sessionStorage.removeItem('habitual-migrate-local');
const today = new Date();
function dateKey(date) {
  return toDateKey(date);
}
const dayKey = dateKey(today);
const accountStorageSuffix = authSession.user.id;
const storageKey = `habitual-state-v2-${accountStorageSuffix}`;
const workspaceStorageKey = `habitual-workspaces-v2-${accountStorageSuffix}`;
const mongoSnapshotKey = `habitual-mongodb-snapshot-v2-${accountStorageSuffix}`;
const lastSyncStorageKey = `habitual-last-sync-v1-${accountStorageSuffix}`;
const workspaceRepository = createWorkspaceRepository({ storage: localStorage, storageKey: workspaceStorageKey });
const hadSavedWorkspaceData = Boolean(localStorage.getItem(workspaceStorageKey) || (legacyImportRequested && (localStorage.getItem('habitual-workspaces-v1') || localStorage.getItem('habitual-state-v1'))));
let importedLegacyLocalData = false;
let workspaceStore;
let state;
let mongoSyncReady = false;
let mongoInitBusy = false;
let mongoSaveBusy = false;
let mongoSavePending = false;
let mongoSaveTimer;
let mongoRetryTimer;
let mongoRetryCount = 0;
let lastSuccessfulSync = localStorage.getItem(lastSyncStorageKey) || '';
const overviewFilters = { category: 'all', status: 'all', sort: 'newest' };
try {
  workspaceStore = workspaceRepository.loadLocal();
} catch { workspaceStore = null; }
if ((!workspaceStore || !Array.isArray(workspaceStore.workspaces) || !workspaceStore.workspaces.length) && legacyImportRequested) {
  try { workspaceStore = JSON.parse(localStorage.getItem('habitual-workspaces-v1')); } catch { workspaceStore = null; }
  if (workspaceStore && Array.isArray(workspaceStore.workspaces) && workspaceStore.workspaces.length) importedLegacyLocalData = true;
}
if (!workspaceStore || !Array.isArray(workspaceStore.workspaces) || !workspaceStore.workspaces.length) {
  let previousState;
  try { previousState = JSON.parse(localStorage.getItem(storageKey) || (legacyImportRequested ? localStorage.getItem('habitual-state-v1') : null)) || {}; } catch { previousState = {}; }
  if (legacyImportRequested && localStorage.getItem('habitual-state-v1')) importedLegacyLocalData = true;
  workspaceStore = { activeId: 'personal', workspaces: [{ id: 'personal', name: 'Personal', state: previousState }] };
}
if (authSession?.user?.name) {
  if (!workspaceStore.profile || typeof workspaceStore.profile !== 'object' || !workspaceStore.profile.name || workspaceStore.profile.name === 'Mika') {
    workspaceStore.profile = { name: authSession.user.name, email: authSession.user.email || '' };
  }
}
function normalizeState(value) {
  const result = value && typeof value === 'object' ? value : {};
  if (!Array.isArray(result.habits)) result.habits = initialHabits.map((habit) => ({ ...habit }));
  const inferredCreationBase = Date.now() - result.habits.length;
  result.habits.forEach((habit, index) => {
    if (!habit.createdAt) habit.createdAt = new Date(inferredCreationBase + index).toISOString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(habit.startDate || '')) habit.startDate = dateKey(new Date(habit.createdAt));
    habit.recurrence = normalizeRecurrence(habit.recurrence, habit.schedule);
    if (!Array.isArray(habit.schedule)) habit.schedule = habit.recurrence.type === 'weekly' ? habit.recurrence.weekdays : habit.recurrence.type === 'weekdays' ? [1,2,3,4,5] : [0,1,2,3,4,5,6];
    habit.microGoal = typeof habit.microGoal === 'string' && habit.microGoal.trim() ? habit.microGoal : (initialHabits.find((h) => h.id === habit.id)?.microGoal || `2 min of ${habit.name.toLowerCase()}`);
    if (habit.afterHabitId && typeof habit.afterHabitId === 'string') habit.afterHabitId = habit.afterHabitId.trim();
    else if (!habit.afterHabitId && initialHabits.find((h) => h.id === habit.id)?.afterHabitId) habit.afterHabitId = initialHabits.find((h) => h.id === habit.id).afterHabitId;
  });
  if (!result.checks || typeof result.checks !== 'object') result.checks = {};
  if (!result.checkUpdates || typeof result.checkUpdates !== 'object') result.checkUpdates = {};
  if (!result.checkReasons || typeof result.checkReasons !== 'object') result.checkReasons = {};
  if (!result.checks[dayKey] || typeof result.checks[dayKey] !== 'object') result.checks[dayKey] = {};
  if (!Array.isArray(result.entries)) result.entries = [];
  if (!Array.isArray(result.goals)) result.goals = [];
  if (!Array.isArray(result.routines)) result.routines = [];
  if (result.routines.length === 0 && result.habits.length >= 3) {
    result.routines.push({
      id: 'routine-morning-flow',
      name: 'Morning Habit Stacking Flow',
      description: 'Sequential atomic habit chain to kickstart your day.',
      accent: '#6366f1',
      isSequential: true,
      items: [
        { name: result.habits[0].name, category: result.habits[0].category, goal: result.habits[0].goal, emoji: result.habits[0].emoji, tint: result.habits[0].tint, schedule: [0,1,2,3,4,5,6], recurrence: { type: 'daily' } },
        { name: result.habits[1].name, category: result.habits[1].category, goal: result.habits[1].goal, emoji: result.habits[1].emoji, tint: result.habits[1].tint, afterHabitId: result.habits[0].id, schedule: [0,1,2,3,4,5,6], recurrence: { type: 'daily' } },
        { name: result.habits[2].name, category: result.habits[2].category, goal: result.habits[2].goal, emoji: result.habits[2].emoji, tint: result.habits[2].tint, afterHabitId: result.habits[1].id, schedule: [0,1,2,3,4,5,6], recurrence: { type: 'daily' } }
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }
  result.routines.forEach((routine) => { if (routine.isSequential === undefined) routine.isSequential = true; });
  Object.values(result.checks).forEach((checks) => Object.entries(checks || {}).forEach(([id, status]) => {
    if (typeof status === 'boolean') checks[id] = status ? 'completed' : 'pending';
    if (!['pending', 'completed', 'skipped', 'missed', 'micro', 'repaired'].includes(checks[id])) delete checks[id];
  }));
  if (!result.settings || typeof result.settings !== 'object') result.settings = { theme: 'light', startPage: 'overview' };
  if (!['light', 'dark'].includes(result.settings.theme)) result.settings.theme = 'light';
  if (!['overview', 'habits', 'insights', 'journal'].includes(result.settings.startPage)) result.settings.startPage = 'overview';
  result.settings.reminderPreferences = validateReminderPreferences(result.settings.reminderPreferences) || validateReminderPreferences({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
  result.settings.streakInsurance = getStreakInsuranceSettings(result);
  if (!result.settings.activeChainRoutineId && result.routines.length > 0) {
    result.settings.activeChainRoutineId = result.routines[0].id;
  }
  return result;
}
if (!workspaceStore.workspaces.some((workspace) => workspace.id === workspaceStore.activeId)) {
  workspaceStore.activeId = workspaceStore.workspaces[0].id;
}
workspaceStore.workspaces.forEach((workspace) => { workspace.state = normalizeState(workspace.state); });
state = workspaceStore.workspaces.find((workspace) => workspace.id === workspaceStore.activeId).state;
if (importedLegacyLocalData) localStorage.setItem(workspaceStorageKey, JSON.stringify(workspaceStore));

const $ = (selector) => document.querySelector(selector);
const habitList = $('#habit-list');
const dialog = $('#habit-dialog');
let toastTimer;
const notificationStorageKey = `habitual-notified-v1-${authSession.user.id}`;
const snoozeStorageKey = `habitual-snoozes-v1-${authSession.user.id}`;
const periodicReminderStorageKey = `habitual-periodic-reminder-v1-${authSession.user.id}`;
let notificationMarks = {};
let snoozes = {};
let periodicReminderConfig = {
  enabled: true,
  intervalHours: 3,
  lastNotifiedTime: 0,
  snoozedUntil: 0
};
try { notificationMarks = JSON.parse(localStorage.getItem(notificationStorageKey) || '{}'); } catch {}
try { snoozes = JSON.parse(localStorage.getItem(snoozeStorageKey) || '{}'); } catch {}
try {
  const savedPeriodic = JSON.parse(localStorage.getItem(periodicReminderStorageKey) || '{}');
  if (typeof savedPeriodic === 'object' && savedPeriodic !== null) {
    periodicReminderConfig = { ...periodicReminderConfig, ...savedPeriodic };
  }
} catch {}

function savePeriodicReminderConfig() {
  localStorage.setItem(periodicReminderStorageKey, JSON.stringify(periodicReminderConfig));
}

function persist() {
  const current = workspaceStore.workspaces.find((workspace) => workspace.id === workspaceStore.activeId);
  if (current) current.state = state;
  workspaceRepository.saveLocal(workspaceStore);
  if (mongoSyncReady) queueMongoSave();
}

function setMongoSyncStatus(message, status = 'ready') {
  const label = $('#mongo-sync-status');
  if (!label) return;
  label.textContent = message;
  label.dataset.status = status;
  const syncMenuSpan = $('#topbar-menu-sync'); if (syncMenuSpan) syncMenuSpan.textContent = message;
  if (lastSuccessfulSync) label.title = `Last successful sync: ${new Date(lastSuccessfulSync).toLocaleString()}`;
}

function scheduleMongoRetry(callback) {
  clearTimeout(mongoRetryTimer);
  const delay = Math.min(60_000, 1_000 * (2 ** Math.min(mongoRetryCount++, 6)));
  mongoRetryTimer = setTimeout(() => {
    mongoRetryTimer = undefined;
    callback();
  }, delay);
}

function mergeWorkspaceStores(localStore, remoteStore) {
  const workspaces = new Map(remoteStore.workspaces.map((workspace) => [workspace.id, workspace]));
  localStore.workspaces.forEach((localWorkspace) => {
    const remoteWorkspace = workspaces.get(localWorkspace.id);
    if (!remoteWorkspace) { workspaces.set(localWorkspace.id, localWorkspace); return; }
    const localState = localWorkspace.state;
    const remoteState = remoteWorkspace.state;
    const habits = new Map(remoteState.habits.map((habit) => [habit.id, habit]));
    localState.habits.forEach((habit) => habits.set(habit.id, habit));
    const routines = new Map((remoteState.routines || []).map((routine) => [routine.id, routine]));
    (localState.routines || []).forEach((routine) => {
      const remote = routines.get(routine.id);
      if (!remote || (Date.parse(routine.updatedAt || routine.createdAt || '') || 0) >= (Date.parse(remote.updatedAt || remote.createdAt || '') || 0)) routines.set(routine.id, routine);
    });
    const entries = new Map(remoteState.entries.map((entry) => [entry.date, entry]));
    localState.entries.forEach((entry) => entries.set(entry.date, entry));
    const checks = structuredClone(remoteState.checks || {});
    const checkUpdates = structuredClone(remoteState.checkUpdates || {});
    const checkReasons = structuredClone(remoteState.checkReasons || {});
    Object.entries(localState.checks || {}).forEach(([date, localChecks]) => {
      Object.entries(localChecks).forEach(([habitId, completed]) => {
        const localUpdated = Date.parse(localState.checkUpdates?.[date]?.[habitId] || '');
        const remoteUpdated = Date.parse(checkUpdates[date]?.[habitId] || '');
        if (checks[date]?.[habitId] === undefined || (Number.isFinite(localUpdated) && localUpdated > remoteUpdated)) {
          (checks[date] ||= {})[habitId] = completed;
          const updatedAt = localState.checkUpdates?.[date]?.[habitId];
          if (updatedAt) (checkUpdates[date] ||= {})[habitId] = updatedAt;
          if (localState.checkReasons?.[date]?.[habitId]) {
            (checkReasons[date] ||= {})[habitId] = localState.checkReasons[date][habitId];
          } else if (checkReasons[date]?.[habitId] && completed !== 'skipped') {
            delete checkReasons[date][habitId];
          }
        }
      });
    });
    workspaces.set(localWorkspace.id, {
      ...remoteWorkspace,
      name: localWorkspace.name || remoteWorkspace.name,
      state: {
        ...remoteState,
        ...localState,
        habits: [...habits.values()], routines: [...routines.values()], entries: [...entries.values()], checks, checkUpdates, checkReasons,
        journalDraft: localState.journalDraft || remoteState.journalDraft,
      },
    });
  });
  return {
    activeId: workspaces.has(localStore.activeId) ? localStore.activeId : remoteStore.activeId,
    profile: (localStore.profile?.name && localStore.profile.name !== 'Mika')
      ? localStore.profile
      : ((remoteStore?.profile?.name && remoteStore.profile.name !== 'Mika')
          ? remoteStore.profile
          : { name: authSession?.user?.name || 'Mika', email: authSession?.user?.email || '' }),
    workspaces: [...workspaces.values()],
  };
}

function syncedLabel(timestamp) {
  return `Synced ${new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

async function sendMongoStore(method, store) {
  return workspaceRepository.sync(method, store);
}

function queueMongoSave() {
  mongoSavePending = true;
  setMongoSyncStatus('Saving to MongoDB…', 'saving');
  clearTimeout(mongoSaveTimer);
  mongoSaveTimer = setTimeout(flushMongoSave, 500);
}

async function flushMongoSave() {
  if (mongoSaveBusy || !mongoSavePending) return;
  mongoSaveBusy = true;
  mongoSavePending = false;
  const snapshot = JSON.stringify(workspaceStore);
  try {
    await sendMongoStore('PUT', JSON.parse(snapshot));
    if (JSON.stringify(workspaceStore) === snapshot) {
      localStorage.setItem(mongoSnapshotKey, snapshot);
      lastSuccessfulSync = new Date().toISOString();
      localStorage.setItem(lastSyncStorageKey, lastSuccessfulSync);
      clearTimeout(mongoRetryTimer);
      mongoRetryTimer = undefined;
      mongoRetryCount = 0;
      setMongoSyncStatus(syncedLabel(lastSuccessfulSync), 'synced');
    }
  } catch {
    mongoSavePending = true;
    reportClientEvent('client.sync_failed', 'network');
    setMongoSyncStatus(lastSuccessfulSync ? 'Sync paused · changes saved locally' : 'Offline · saved in this browser', 'error');
    scheduleMongoRetry(flushMongoSave);
  } finally {
    mongoSaveBusy = false;
    if (mongoSavePending && !mongoRetryTimer) flushMongoSave();
  }
}

async function initializeMongoSync() {
  if (mongoInitBusy) return;
  mongoInitBusy = true;
  setMongoSyncStatus('Connecting to MongoDB…', 'saving');
  try {
    const localAtStart = JSON.stringify(workspaceStore);
    const response = await fetch('/api/sync', { cache: 'no-store' });
    if (response.status === 401) { navigateToLogin(); return; }
    if (!response.ok) throw new Error('MongoDB is unavailable.');
    const { data: remoteStore } = await response.json();
    const localSnapshot = JSON.stringify(workspaceStore);
    const lastSyncSnapshot = localStorage.getItem(mongoSnapshotKey);

    if (remoteStore) {
      if (lastSyncSnapshot && localSnapshot !== lastSyncSnapshot) {
        await sendMongoStore('PUT', workspaceStore);
      } else if (!lastSyncSnapshot && hadSavedWorkspaceData) {
        workspaceStore = mergeWorkspaceStores(workspaceStore, remoteStore);
        await sendMongoStore('PUT', workspaceStore);
      } else if (localSnapshot !== localAtStart) {
        workspaceStore = mergeWorkspaceStores(workspaceStore, remoteStore);
        await sendMongoStore('PUT', workspaceStore);
      } else {
        workspaceStore = remoteStore;
      }
    } else {
      await sendMongoStore('POST', workspaceStore);
    }

    if (!workspaceStore.workspaces.some((workspace) => workspace.id === workspaceStore.activeId)) {
      workspaceStore.activeId = workspaceStore.workspaces[0]?.id;
    }
    workspaceStore.workspaces.forEach((workspace) => { workspace.state = normalizeState(workspace.state); });
    state = workspaceStore.workspaces.find((workspace) => workspace.id === workspaceStore.activeId)?.state || normalizeState({});
    workspaceRepository.saveLocal(workspaceStore);
    if (importedLegacyLocalData) {
      localStorage.removeItem('habitual-workspaces-v1');
      localStorage.removeItem('habitual-state-v1');
      importedLegacyLocalData = false;
    }
    const syncedSnapshot = JSON.stringify(workspaceStore);
    localStorage.setItem(mongoSnapshotKey, syncedSnapshot);
    lastSuccessfulSync = new Date().toISOString();
    localStorage.setItem(lastSyncStorageKey, lastSuccessfulSync);
    clearTimeout(mongoRetryTimer);
    mongoRetryTimer = undefined;
    mongoRetryCount = 0;
    mongoSyncReady = true;
    renderWorkspaceSelect();
    render();
    setMongoSyncStatus(syncedLabel(lastSuccessfulSync), 'synced');
  } catch {
    setMongoSyncStatus(lastSuccessfulSync ? 'Sync paused · changes saved locally' : 'Offline · saved in this browser', 'error');
    scheduleMongoRetry(initializeMongoSync);
  } finally { mongoInitBusy = false; }
}

// Wire up Topbar Responsive Menubar Dropdown
const topbarMenuBtn = $('#topbar-menu-btn');
const topbarMenuPopover = $('#topbar-menu-popover');

function updateTopbarMenuInfo() {
  const isVi = isViLang();
  const flagSpan = $('#topbar-menu-lang-flag');
  const labelSmall = $('#topbar-menu-lang-label');
  if (flagSpan) flagSpan.textContent = isVi ? '🇻🇳' : '🇬🇧';
  if (labelSmall) labelSmall.textContent = isVi ? 'Tiếng Việt (Bấm để đổi)' : 'English (Click to switch)';

  const dateSpan = $('#topbar-menu-date');
  if (dateSpan) dateSpan.textContent = $('#top-date')?.textContent || '';

  const syncSpan = $('#topbar-menu-sync');
  if (syncSpan) syncSpan.textContent = $('#mongo-sync-status')?.textContent || '';
}

if (topbarMenuBtn && topbarMenuPopover) {
  topbarMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isExpanded = topbarMenuBtn.getAttribute('aria-expanded') === 'true';
    if (isExpanded) {
      topbarMenuPopover.hidden = true;
      topbarMenuBtn.setAttribute('aria-expanded', 'false');
    } else {
      updateTopbarMenuInfo();
      $('#profile-popover')?.setAttribute('hidden', '');
      $('#profile-menu-button')?.setAttribute('aria-expanded', 'false');
      $('#workspace-popover')?.setAttribute('hidden', '');
      $('#workspace-dropdown-trigger')?.setAttribute('aria-expanded', 'false');
      $('#workspace-dropdown-trigger')?.classList.remove('active');

      topbarMenuPopover.hidden = false;
      topbarMenuBtn.setAttribute('aria-expanded', 'true');
    }
  });

  document.addEventListener('click', (e) => {
    if (!topbarMenuPopover.hidden && !topbarMenuPopover.contains(e.target) && e.target !== topbarMenuBtn && !topbarMenuBtn.contains(e.target)) {
      topbarMenuPopover.hidden = true;
      topbarMenuBtn.setAttribute('aria-expanded', 'false');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !topbarMenuPopover.hidden) {
      topbarMenuPopover.hidden = true;
      topbarMenuBtn.setAttribute('aria-expanded', 'false');
      topbarMenuBtn.focus();
    }
  });

  $('#topbar-menu-guide')?.addEventListener('click', () => {
    topbarMenuPopover.hidden = true;
    topbarMenuBtn.setAttribute('aria-expanded', 'false');
    $('#help-guide-btn')?.click();
  });

  $('#topbar-menu-lang')?.addEventListener('click', () => {
    topbarMenuPopover.hidden = true;
    topbarMenuBtn.setAttribute('aria-expanded', 'false');
    $('#lang-switch-btn')?.click();
  });

  $('#topbar-menu-workspace')?.addEventListener('click', () => {
    topbarMenuPopover.hidden = true;
    topbarMenuBtn.setAttribute('aria-expanded', 'false');
    $('#create-workspace')?.click();
  });

  $('#topbar-menu-notif')?.addEventListener('click', () => {
    topbarMenuPopover.hidden = true;
    topbarMenuBtn.setAttribute('aria-expanded', 'false');
    showToast(t('toast.allCaughtUp'));
  });
}



window.addEventListener('online', () => {
  mongoRetryCount = 0;
  if (mongoSyncReady) queueMongoSave(); else initializeMongoSync();
});

function isScheduled(habit, date) {
  return isHabitScheduledOnDate(habit, dateKey(date));
}

function dueHabits(date) {
  return state.habits.filter((habit) => isScheduled(habit, date));
}

function scheduleLabel(habit) {
  const rule = habit.recurrence || normalizeRecurrence(null, habit.schedule, dateKey(today));
  if (rule.type === 'daily') return t('schedule.everyDay');
  if (rule.type === 'weekdays') return t('schedule.weekdays');
  if (rule.type === 'weekly_frequency') return t('schedule.xPerWeek', { count: rule.timesPerWeek });
  if (rule.type === 'interval') {
    const unitText = rule.unit === 'day' ? t('schedule.day') : t('schedule.week');
    return t('schedule.everyInterval', { count: rule.interval, unit: unitText });
  }
  if (rule.type === 'monthly_day') return t('schedule.monthlyDay', { day: rule.dayOfMonth });
  if (rule.type === 'monthly_frequency') return t('schedule.xPerMonth', { count: rule.timesPerMonth });
  const days = rule.weekdays || [];
  if (!days.length) return t('schedule.noDays');
  if (days.length === 7) return t('schedule.everyDay');
  const weekdays = [1, 2, 3, 4, 5];
  if (weekdays.every((day) => days.includes(day)) && days.length === 5) return t('schedule.weekdays');
  const dayNames = isViLang() ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return [1, 2, 3, 4, 5, 6, 0].filter((day) => days.includes(day)).map((day) => dayNames[day]).join(', ') || t('schedule.noDays');
}

function safeText(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2300);
}

function renderWorkspaceSelect() {
  const select = $('#workspace-select');
  if (select) {
    select.innerHTML = workspaceStore.workspaces.map((workspace) => `<option value="${safeText(workspace.id)}">${safeText(workspace.name)}</option>`).join('');
    select.value = workspaceStore.activeId;
  }

  const currentWorkspace = workspaceStore.workspaces.find((w) => w.id === workspaceStore.activeId) || workspaceStore.workspaces[0];
  const nameEl = $('#workspace-current-name');
  const iconEl = $('#workspace-current-icon');
  if (nameEl && currentWorkspace) {
    nameEl.textContent = currentWorkspace.name;
  }
  if (iconEl && currentWorkspace) {
    iconEl.textContent = (currentWorkspace.name || 'W').charAt(0).toUpperCase();
  }
  const countEl = $('#workspace-popover-count');
  if (countEl) {
    countEl.textContent = workspaceStore.workspaces.length;
  }

  const listEl = $('#workspace-popover-list');
  if (listEl) {
    listEl.innerHTML = workspaceStore.workspaces.map((workspace) => {
      const isActive = workspace.id === workspaceStore.activeId;
      const initial = (workspace.name || 'W').charAt(0).toUpperCase();
      return `
        <button type="button" class="workspace-item ${isActive ? 'active' : ''}" data-workspace-id="${safeText(workspace.id)}" role="option" aria-selected="${isActive}">
          <span class="workspace-item-icon">${initial}</span>
          <span class="workspace-item-name">${safeText(workspace.name)}</span>
          ${isActive ? '<span class="workspace-item-check" aria-hidden="true">✓</span>' : ''}
        </button>
      `;
    }).join('');
  }
}

function applyTheme(theme) {
  document.body.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#1c231d' : '#f7f7f2';
}

function flashSaveState(text = 'All changes saved') {
  const pill = $('#settings-save-state');
  if (!pill) return;
  pill.textContent = text;
  pill.classList.remove('is-flash');
  void pill.offsetWidth;
  pill.classList.add('is-flash');
  clearTimeout(pill._timer);
  pill._timer = setTimeout(() => pill.classList.remove('is-flash'), 1800);
}

function renderWorkspaceList() {
  const host = $('#settings-workspace-list');
  if (!host) return;
  host.innerHTML = workspaceStore.workspaces.map((ws) => {
    const isCurrent = ws.id === workspaceStore.activeId;
    const initial = (ws.name || 'W').charAt(0).toUpperCase();
    const habitCount = ws.state?.habits?.length || 0;
    return `<div class="workspace-item ${isCurrent ? 'is-current' : ''}"><span class="workspace-mark" aria-hidden="true">${safeText(initial)}</span><div class="row-text"><strong>${safeText(ws.name || 'Workspace')}</strong><small>${habitCount} habit${habitCount === 1 ? '' : 's'}</small></div>${isCurrent ? '<span class="workspace-badge">Active</span>' : `<button class="settings-save" type="button" data-switch-workspace="${safeText(ws.id)}">Switch</button>`}</div>`;
  }).join('');
}

function renderDataOverview() {
  const host = $('#data-overview');
  if (!host) return;
  const totalHabits = state.habits?.length || 0;
  let totalCompletions = 0;
  Object.values(state.checks || {}).forEach((dayChecks) => {
    if (dayChecks && typeof dayChecks === 'object') {
      Object.values(dayChecks).forEach((val) => {
        if (val === 'completed' || val === true) totalCompletions++;
      });
    }
  });
  const totalEntries = (state.entries || []).length;
  const totalGoals = (state.goals || []).length;
  let byteSize = 0;
  try {
    byteSize = new Blob([JSON.stringify(state)]).size;
  } catch {
    byteSize = JSON.stringify(state).length;
  }
  const sizeFormatted = byteSize > 1024 * 1024 ? `${(byteSize / (1024 * 1024)).toFixed(1)} MB` : `${(byteSize / 1024).toFixed(1)} KB`;

  host.innerHTML = `
    <div class="data-tile"><span aria-hidden="true">▦</span><strong>${totalHabits}</strong><small>Active habits</small></div>
    <div class="data-tile"><span aria-hidden="true">✓</span><strong>${totalCompletions}</strong><small>Total check-ins</small></div>
    <div class="data-tile"><span aria-hidden="true">▤</span><strong>${totalEntries}</strong><small>Reflections</small></div>
    <div class="data-tile"><span aria-hidden="true">◎</span><strong>${totalGoals}</strong><small>Goals (${sizeFormatted})</small></div>
  `;
  const syncLabel = $('#data-last-sync');
  if (syncLabel) {
    syncLabel.textContent = lastSuccessfulSync ? `Synced ${new Date(lastSuccessfulSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Saved in this browser';
  }
}


// ---------------------------------------------------------------------------
// Periodic 3-Hour Habit Reminder System
// ---------------------------------------------------------------------------
function getPendingDailyHabits(targetDate = today) {
  const dateStr = dateKey(targetDate);
  const scheduled = dueHabits(targetDate);
  return scheduled.filter((habit) => {
    const status = getOccurrenceStatus(state, habit.id, dateStr, dateStr);
    return status !== 'completed' && status !== 'micro' && status !== 'repaired' && status !== 'skipped';
  });
}

function playPeriodicReminderChime() {
  if (state.settings?.reminderPreferences?.soundEnabled === false) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      const context = new AudioContextClass();
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, context.currentTime); // D5
      osc.frequency.setValueAtTime(880, context.currentTime + 0.1); // A5
      gain.gain.setValueAtTime(0.04, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.4);
      osc.connect(gain);
      gain.connect(context.destination);
      osc.start();
      osc.stop(context.currentTime + 0.45);
      setTimeout(() => context.close(), 600);
    }
  } catch {}
}

function renderPeriodicReminderCard(pendingHabits) {
  const card = $('#periodic-habit-reminder-card');
  if (!card) return;
  const count = pendingHabits.length;
  if (count === 0) {
    card.classList.remove('visible');
    setTimeout(() => { card.hidden = true; }, 350);
    return;
  }
  const titleEl = $('#periodic-reminder-title');
  const subtitleEl = $('#periodic-reminder-subtitle');
  const listEl = $('#periodic-reminder-list');

  if (titleEl) {
    titleEl.textContent = t(count === 1 ? 'reminder.periodicTitleSingular' : 'reminder.periodicTitlePlural', { count });
  }
  if (subtitleEl) {
    subtitleEl.textContent = t('reminder.periodicSubtitle');
  }

  if (listEl) {
    const maxVisible = 4;
    const visibleHabits = pendingHabits.slice(0, maxVisible);
    const remainingCount = count - visibleHabits.length;

    let itemsHtml = visibleHabits.map((habit) => {
      const emoji = habit.emoji || '🌱';
      const name = safeText(habit.name);
      return `
        <li class="periodic-reminder-item" data-habit-id="${safeText(habit.id)}">
          <span class="periodic-habit-emoji" aria-hidden="true">${emoji}</span>
          <span class="periodic-habit-name">${name}</span>
          <button type="button" class="periodic-quick-check-btn" data-periodic-complete="${safeText(habit.id)}" title="${t('reminder.quickDone')}">
            <span aria-hidden="true">✓</span>
          </button>
        </li>
      `;
    }).join('');

    if (remainingCount > 0) {
      itemsHtml += `
        <li class="periodic-reminder-more">
          <span>+${remainingCount} ${isViLang() ? 'thói quen khác' : 'more habits'}</span>
        </li>
      `;
    }

    listEl.innerHTML = itemsHtml;
  }

  card.hidden = false;
  requestAnimationFrame(() => card.classList.add('visible'));
}

function dismissPeriodicReminderCard() {
  const card = $('#periodic-habit-reminder-card');
  if (!card) return;
  card.classList.remove('visible');
  setTimeout(() => { card.hidden = true; }, 350);
}

function triggerPeriodicHabitReminder(pendingHabits) {
  if (!pendingHabits || !pendingHabits.length) return;
  renderPeriodicReminderCard(pendingHabits);
  playPeriodicReminderChime();
  const habitNames = pendingHabits.map((h) => h.name).slice(0, 3).join(', ');
  const moreText = pendingHabits.length > 3 ? ` (+${pendingHabits.length - 3})` : '';
  const title = t(pendingHabits.length === 1 ? 'reminder.periodicTitleSingular' : 'reminder.periodicTitlePlural', { count: pendingHabits.length });
  const body = `${habitNames}${moreText}. ${t('reminder.periodicSubtitle')}`;
  notifyUser(title, body, { url: '/legacy/index.html#overview', tag: `periodic:${dayKey}` });
}

function checkPeriodicHabitReminder(now = new Date(), force = false) {
  if (!periodicReminderConfig.enabled) return;
  const preferences = state.settings.reminderPreferences;
  const workspaceTime = localTimeParts(now, preferences.timezone);
  if (!force && withinQuietHours(workspaceTime.time, preferences.quietHours)) return;
  if (!force && periodicReminderConfig.snoozedUntil && now.getTime() < periodicReminderConfig.snoozedUntil) return;

  const intervalHours = Number(periodicReminderConfig.intervalHours) || 3;
  const intervalMs = intervalHours * 60 * 60 * 1000;

  if (!periodicReminderConfig.lastNotifiedTime) {
    periodicReminderConfig.lastNotifiedTime = now.getTime();
    savePeriodicReminderConfig();
    return;
  }

  const elapsed = now.getTime() - periodicReminderConfig.lastNotifiedTime;
  if (!force && elapsed < intervalMs) return;

  const pendingHabits = getPendingDailyHabits(today);
  if (!pendingHabits.length) {
    periodicReminderConfig.lastNotifiedTime = now.getTime();
    savePeriodicReminderConfig();
    return;
  }

  triggerPeriodicHabitReminder(pendingHabits);
  periodicReminderConfig.lastNotifiedTime = now.getTime();
  periodicReminderConfig.snoozedUntil = 0;
  savePeriodicReminderConfig();
}

window.triggerPeriodicReminderTest = (force = true) => checkPeriodicHabitReminder(new Date(), force);

function setupPeriodicReminderListeners() {
  const card = $('#periodic-habit-reminder-card');
  if (!card) return;

  $('#periodic-reminder-close')?.addEventListener('click', () => {
    dismissPeriodicReminderCard();
  });

  $('#periodic-reminder-focus')?.addEventListener('click', () => {
    dismissPeriodicReminderCard();
    showPage('overview');
    const habitSection = $('#habit-list') || document.querySelector('.habits-section');
    if (habitSection) {
      habitSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  $('#periodic-reminder-snooze')?.addEventListener('click', () => {
    periodicReminderConfig.snoozedUntil = Date.now() + 30 * 60 * 1000;
    savePeriodicReminderConfig();
    dismissPeriodicReminderCard();
    showToast(t('toast.periodicSnoozed'));
  });

  card.addEventListener('click', (event) => {
    const quickBtn = event.target.closest('[data-periodic-complete]');
    if (!quickBtn) return;
    const habitId = quickBtn.dataset.periodicComplete;
    if (!habitId) return;

    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return;

    updateOccurrence(habitId, 'completed', dayKey);
    showToast(t('toast.periodicHabitCompleted', { name: habit.name }));

    const itemEl = quickBtn.closest('.periodic-reminder-item');
    if (itemEl) itemEl.classList.add('completed');

    setTimeout(() => {
      const remaining = getPendingDailyHabits(today);
      if (remaining.length === 0) {
        const titleEl = $('#periodic-reminder-title');
        const subtitleEl = $('#periodic-reminder-subtitle');
        const listEl = $('#periodic-reminder-list');
        if (titleEl) titleEl.textContent = '🎉 ' + t('reminder.allHabitsCompleted');
        if (subtitleEl) subtitleEl.textContent = '';
        if (listEl) listEl.innerHTML = '';
        setTimeout(dismissPeriodicReminderCard, 2200);
      } else {
        renderPeriodicReminderCard(remaining);
      }
    }, 250);
  });
}

function renderSettings() {
  const current = workspaceStore.workspaces.find((workspace) => workspace.id === workspaceStore.activeId);
  const nameSetting = $('#workspace-name-setting');
  if (nameSetting) {
    nameSetting.value = current?.name || 'Personal';
    const counter = $('#workspace-name-counter');
    if (counter) counter.textContent = `${nameSetting.value.length}/28`;
  }
  const startPageSelect = $('#start-page-setting');
  if (startPageSelect) startPageSelect.value = state.settings.startPage;

  // Display & theme preferences
  const displayPrefs = window.HabitualDisplay ? window.HabitualDisplay.get() : { followSystem: false, accent: 'sage', density: 'comfortable', textScale: 'default', reduceMotion: false, components: {} };

  if (displayPrefs.followSystem) {
    const sysRadio = $('#theme-mode-system');
    if (sysRadio) sysRadio.checked = true;
  } else {
    const themeRadio = $(`#theme-mode-${state.settings.theme}`);
    if (themeRadio) themeRadio.checked = true;
  }

  const accentRadio = $(`input[name="accent"][value="${displayPrefs.accent || 'sage'}"]`);
  if (accentRadio) accentRadio.checked = true;

  const textRadio = $(`input[name="text-scale"][value="${displayPrefs.textScale || 'default'}"]`);
  if (textRadio) textRadio.checked = true;

  const densityRadio = $(`input[name="density"][value="${displayPrefs.density || 'comfortable'}"]`);
  if (densityRadio) densityRadio.checked = true;

  const motionSwitch = $('#reduce-motion');
  if (motionSwitch) motionSwitch.checked = Boolean(displayPrefs.reduceMotion);

  // Component visibility switches
  let visibleComponents = 0;
  const components = displayPrefs.components || {};
  ['stats', 'habitStreak', 'quote', 'goal', 'footer', 'proCard', 'topDate', 'syncStatus'].forEach((key) => {
    const sw = $(`#component-${key}`);
    const isVisible = components[key] !== false;
    if (sw) sw.checked = isVisible;
    if (isVisible) visibleComponents++;
  });
  const countLabel = $('#display-visible-count');
  if (countLabel) countLabel.textContent = t('settings.visibleCount', { count: visibleComponents });

  // Sync language selection radio
  const currentLang = window.HabitualI18n ? window.HabitualI18n.getLanguage() : 'vi';
  const langRadio = $(`input[name="app-language"][value="${currentLang}"]`);
  if (langRadio) langRadio.checked = true;

  // Reminders
  const preferences = state.settings.reminderPreferences;
  if ($('#reminders-enabled')) $('#reminders-enabled').checked = preferences.enabled;
  if ($('#missed-reminders')) $('#missed-reminders').checked = preferences.missedHabits;
  if ($('#reminder-sound')) $('#reminder-sound').checked = preferences.soundEnabled;
  if ($('#reminder-timezone')) $('#reminder-timezone').value = preferences.timezone;
  if ($('#quiet-hours-enabled')) $('#quiet-hours-enabled').checked = preferences.quietHours.enabled;
  if ($('#quiet-hours-start')) $('#quiet-hours-start').value = preferences.quietHours.start;
  if ($('#quiet-hours-end')) $('#quiet-hours-end').value = preferences.quietHours.end;
  if ($('#weekly-review-enabled')) $('#weekly-review-enabled').checked = preferences.weeklyReview.enabled;
  if ($('#weekly-review-day')) $('#weekly-review-day').value = String(preferences.weeklyReview.day);
  if ($('#weekly-review-time')) $('#weekly-review-time').value = preferences.weeklyReview.time;

  const quietFields = $('#quiet-hours-fields');
  if (quietFields) quietFields.classList.toggle('is-disabled', !preferences.quietHours.enabled);
  const weeklyFields = $('#weekly-review-fields');
  if (weeklyFields) weeklyFields.classList.toggle('is-disabled', !preferences.weeklyReview.enabled);

  if ($('#periodic-reminders-enabled')) $('#periodic-reminders-enabled').checked = periodicReminderConfig.enabled;
  if ($('#periodic-reminder-interval')) $('#periodic-reminder-interval').value = String(periodicReminderConfig.intervalHours || 3);
  const periodicFields = $('#periodic-reminders-fields');
  if (periodicFields) periodicFields.classList.toggle('is-disabled', !periodicReminderConfig.enabled);

  const tzHint = $('#timezone-hint');
  if (tzHint) {
    try {
      const nowStr = new Date().toLocaleTimeString([], { timeZone: preferences.timezone, hour: '2-digit', minute: '2-digit' });
      tzHint.textContent = t('settings.timezoneHintCurrent', { time: nowStr });
    } catch {
      tzHint.textContent = t('settings.timezoneHint');
    }
  }

  // Permission status card
  const permission = 'Notification' in window ? Notification.permission : 'unsupported';
  const reminderStatus = $('#reminder-status');
  const reminderTitle = $('#reminder-status-title');
  if (reminderStatus) {
    reminderStatus.dataset.state = permission === 'granted' ? 'granted' : permission === 'denied' ? 'denied' : permission === 'unsupported' ? 'unsupported' : 'default';
  }
  if (reminderTitle) {
    reminderTitle.textContent = permission === 'granted' ? t('settings.notifActive') : permission === 'denied' ? t('settings.notifBlocked') : permission === 'unsupported' ? t('settings.notifUnsupported') : t('settings.notifOff');
  }
  const reminderSupport = $('#reminder-support');
  if (reminderSupport) {
    reminderSupport.textContent = permission === 'granted' ? t('settings.notifActiveSub') : permission === 'denied' ? t('settings.notifBlockedSub') : permission === 'unsupported' ? t('settings.notifUnsupportedSub') : t('settings.notifOffSub');
  }

  renderSmartReminderSuggestions();
  renderProfile();
  renderWorkspaceList();
  renderDataOverview();
  applyTheme(state.settings.theme);

  if ($('#profile-theme-label')) {
    $('#profile-theme-label').textContent = state.settings.theme === 'dark' ? t('nav.accountLightTheme') : t('nav.accountDarkTheme');
  }
  if ($('#profile-theme-icon')) {
    $('#profile-theme-icon').textContent = state.settings.theme === 'dark' ? '☼' : '☾';
  }
}

function capitalizeFirstLetter(str) {
  if (!str || typeof str !== 'string') return '';
  return str.trim().split(/\s+/).map((word) => {
    if (!word) return '';
    if (word === word.toLowerCase() || word === word.toUpperCase()) {
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    }
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join(' ');
}

function getFormattedUserName() {
  const profile = workspaceStore?.profile || {};
  const rawName = (profile.name && profile.name !== 'Mika') ? profile.name : (authSession?.user?.name || 'Mika');
  return capitalizeFirstLetter(rawName);
}
window.__getHabitualUserName = getFormattedUserName;

function updateOverviewGreeting(name) {
  const formattedName = name ? capitalizeFirstLetter(name) : getFormattedUserName();
  const greetingEl = document.querySelector('[data-i18n="overview.greeting"]');
  if (greetingEl) {
    greetingEl.textContent = t('overview.greeting', { name: formattedName });
  }
}

function getProfileInitials(name) {
  return String(name || authSession?.user?.name || 'Mika').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || 'M';
}

function renderProfile() {
  const profile = workspaceStore.profile || {};
  let rawName = profile.name;
  if (!rawName || rawName === 'Mika') {
    rawName = authSession?.user?.name || 'Mika';
  }
  const email = profile.email || authSession?.user?.email || '';
  const name = capitalizeFirstLetter(rawName);
  const initials = getProfileInitials(name);
  if ($('#profile-name-setting')) $('#profile-name-setting').value = rawName;
  if ($('#profile-email-setting')) $('#profile-email-setting').value = email;
  if ($('#profile-preview-name')) $('#profile-preview-name').textContent = name;
  if ($('#profile-preview-email')) $('#profile-preview-email').textContent = email || 'Add an email address';
  if ($('#profile-preview-initials')) $('#profile-preview-initials').textContent = initials;
  document.querySelectorAll('.profile-name').forEach((element) => { element.textContent = name; });
  document.querySelectorAll('.profile-initials').forEach((element) => { element.textContent = initials; });
  const accAvatar = $('.account-avatar');
  if (accAvatar) accAvatar.textContent = initials;
  const accName = $('.settings-account strong');
  if (accName) accName.textContent = name;
  const wsChip = $('#profile-workspace-count');
  if (wsChip) wsChip.textContent = `${workspaceStore.workspaces.length} workspace${workspaceStore.workspaces.length === 1 ? '' : 's'}`;
  const habitChip = $('#profile-habit-count');
  if (habitChip) habitChip.textContent = `${state.habits.length} habit${state.habits.length === 1 ? '' : 's'}`;
  updateOverviewGreeting(name);
}

function switchWorkspace(workspaceId) {
  const workspace = workspaceStore.workspaces.find((item) => item.id === workspaceId);
  if (!workspace || workspace.id === workspaceStore.activeId) return;
  persist();
  workspaceStore.activeId = workspace.id;
  state = normalizeState(workspace.state);
  pendingMood = '';
  renderWorkspaceSelect();
  render();
  showToast(`Switched to ${workspace.name}.`);
}

$('#workspace-select').addEventListener('change', (event) => switchWorkspace(event.target.value));

// Custom Workspace Dropdown Interactions
const workspaceDropdownWrap = $('#workspace-dropdown-wrap');
const workspaceDropdownTrigger = $('#workspace-dropdown-trigger');
const workspaceDropdownPopover = $('#workspace-popover');

function toggleWorkspaceDropdown(open) {
  const shouldOpen = open !== undefined ? open : workspaceDropdownPopover?.hasAttribute('hidden');
  if (shouldOpen) {
    workspaceDropdownPopover?.removeAttribute('hidden');
    workspaceDropdownTrigger?.setAttribute('aria-expanded', 'true');
    workspaceDropdownTrigger?.classList.add('active');
  } else {
    workspaceDropdownPopover?.setAttribute('hidden', '');
    workspaceDropdownTrigger?.setAttribute('aria-expanded', 'false');
    workspaceDropdownTrigger?.classList.remove('active');
  }
}

workspaceDropdownTrigger?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleWorkspaceDropdown();
});

workspaceDropdownPopover?.addEventListener('click', (e) => {
  const item = e.target.closest('[data-workspace-id]');
  if (item) {
    const id = item.dataset.workspaceId;
    toggleWorkspaceDropdown(false);
    if (id !== workspaceStore.activeId) {
      switchWorkspace(id);
    }
    return;
  }
  const addBtn = e.target.closest('#workspace-popover-add');
  if (addBtn) {
    toggleWorkspaceDropdown(false);
    $('#create-workspace')?.click();
    return;
  }
});

document.addEventListener('click', (e) => {
  if (workspaceDropdownWrap && !workspaceDropdownWrap.contains(e.target)) {
    toggleWorkspaceDropdown(false);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && workspaceDropdownPopover && !workspaceDropdownPopover.hasAttribute('hidden')) {
    toggleWorkspaceDropdown(false);
    workspaceDropdownTrigger?.focus();
  }
});
$('#create-workspace').addEventListener('click', () => {
  $('#workspace-form').reset();
  $('#workspace-dialog').showModal();
  $('#workspace-name').focus();
});
$('.workspace-close').addEventListener('click', () => $('#workspace-dialog').close());
$('#workspace-dialog').addEventListener('click', (event) => {
  if (event.target === $('#workspace-dialog')) $('#workspace-dialog').close();
});
$('#workspace-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = $('#workspace-name').value.trim();
  if (!name) return;
  if (workspaceStore.workspaces.some((workspace) => workspace.name.toLowerCase() === name.toLowerCase())) {
    showToast('A workspace with that name already exists.');
    $('#workspace-name').focus();
    return;
  }
  persist();
  const workspace = {
    id: `workspace-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    state: normalizeState({ habits: initialHabits.map((habit) => ({ ...habit })), checks: {}, entries: [] })
  };
  workspaceStore.workspaces.push(workspace);
  workspaceStore.activeId = workspace.id;
  state = workspace.state;
  pendingMood = '';
  $('#workspace-dialog').close();
  renderWorkspaceSelect();
  render();
  showToast(`Created ${name}. Your workspace is ready.`);
});

function renderHabits() {
  renderActiveChainFlow();
  renderShieldWidget();
  renderHabitDebtAlert();
  const scheduledToday = dueHabits(today);
  const todayHabits = scheduledToday.filter((habit) => {
    const matchesCategory = overviewFilters.category === 'all' || habit.category === overviewFilters.category;
    const status = getOccurrenceStatus(state, habit.id, dayKey, dayKey);
    const done = status === 'completed' || status === 'micro' || status === 'repaired';
    const matchesStatus = overviewFilters.status === 'all' || (overviewFilters.status === 'completed' ? done : !done);
    return matchesCategory && matchesStatus;
  }).map((habit, index) => ({ habit, index })).sort((left, right) => {
    const leftCreated = Date.parse(left.habit.createdAt || '') || left.index;
    const rightCreated = Date.parse(right.habit.createdAt || '') || right.index;
    if (overviewFilters.sort === 'deadline') {
      return (left.habit.deadline || '23:59').localeCompare(right.habit.deadline || '23:59') || rightCreated - leftCreated;
    }
    return rightCreated - leftCreated || (left.habit.deadline || '23:59').localeCompare(right.habit.deadline || '23:59');
  }).map(({ habit }) => habit);
  if (todayHabits.length === 0) {
    const noMatches = scheduledToday.length > 0;
    const emptyTitle = noMatches ? t('overview.emptyFilter') : state.habits.length ? t('overview.emptyDay') : t('overview.emptyNoHabits');
    const emptySub = noMatches ? t('overview.emptyFilterSub') : state.habits.length ? t('overview.emptyDaySub') : t('overview.emptyNoHabitsSub');
    const resetBtn = noMatches ? `<button type="button" class="filter-empty-reset" data-clear-overview-filters>${t('overview.clearFilters')}</button>` : '';
    habitList.innerHTML = `<div class="empty-habits"><span>✳</span><strong>${emptyTitle}</strong><p>${emptySub}</p>${resetBtn}</div>`;
    updateOverviewFilterButton();
    return;
  }
  habitList.innerHTML = todayHabits.map((habit) => {
    const status = getOccurrenceStatus(state, habit.id, dayKey, dayKey);
    const done = status === 'completed';
    const isMicro = status === 'micro';
    const isRepaired = status === 'repaired';
    const isSkipped = status === 'skipped';
    const category = safeText(habit.category || 'lifestyle');
    const categoryText = safeText(t('category.' + (habit.category || 'lifestyle')) || habit.category || 'lifestyle');
    const goal = safeText(habit.goal || 'Daily');
    const microGoal = habit.microGoal ? safeText(habit.microGoal) : '';
    const afterHabit = habit.afterHabitId ? state.habits.find((h) => h.id === habit.afterHabitId) : null;
    const afterCue = afterHabit ? `<span class="atomic-cue-tag" style="display:inline-flex;align-items:center;gap:3px;font-size:0.75rem;color:#4f46e5;background:rgba(99,102,241,0.1);padding:1px 6px;border-radius:6px;font-weight:600;" title="Atomic Habit Stack: perform right after ${safeText(afterHabit.name)}">🔗 ${t('overview.afterCue', { name: safeText(afterHabit.name) })}</span>` : '';
    const deadline = habit.deadline ? ` · ${t('overview.due', { time: safeText(formatDeadline(habit.deadline)) })}` : '';
    const hasReminder = Boolean(resolveHabitReminder(habit, state.settings.reminderPreferences));
    const reasonEntry = state.checkReasons?.[dayKey]?.[habit.id];
    const reasonKey = typeof reasonEntry === 'string' ? reasonEntry : reasonEntry?.reason || '';
    const reasonInfo = isSkipped && reasonKey ? getReasonInfo(reasonKey) : null;
    const reasonLabel = reasonInfo ? (t('autopsy.reason.' + reasonKey) || reasonInfo.label) : '';
    return `<article class="habit-row${done ? ' is-done' : ''}${isMicro ? ' is-micro' : ''}${isRepaired ? ' is-repaired' : ''}${isSkipped ? ' is-skipped' : ''}">
      <div class="habit-emoji" style="background:${categoryColors[category] || '#f2f1eb'}">${categoryIcons[category] || '✨'}</div>
      <div class="habit-info">
        <div class="habit-title">${safeText(habit.name)}${isMicro ? `<span class="resilience-badge-pill micro-pill">${t('overview.microPill')}</span>` : ''}${isRepaired ? `<span class="resilience-badge-pill repaired-pill">${t('overview.repairedPill')}</span>` : ''}${reasonInfo ? `<button type="button" class="autopsy-badge-pill" data-open-autopsy="${safeText(habit.id)}" title="${safeText(reasonLabel)}">${reasonInfo.icon} ${safeText(reasonLabel)}</button>` : ''}</div>
        <div class="habit-meta"><b>${goal}</b>${microGoal ? `<span class="micro-goal-tag" title="2-minute elastic fallback">⚡ ${microGoal}</span>` : ''}${afterCue ? ` · ${afterCue}` : ''} · ${categoryText}${deadline}</div>
      </div>
      <div class="habit-streak"><span>♨</span> ${t('overview.streakCount', { count: currentStreak(habit.id) })}</div>
      <button class="check-button" data-habit="${safeText(habit.id)}" aria-label="${done ? t('overview.undo') : t('overview.complete')} ${safeText(habit.name)}" aria-pressed="${done || isMicro || isRepaired}">${done ? '✓' : isMicro ? '⚡' : isRepaired ? '🔧' : ''}</button>
      ${microGoal && !done && !isMicro && !isRepaired ? `<button type="button" class="micro-check-btn" data-micro-habit="${safeText(habit.id)}" title="Complete 2-minute micro version (⚡ ${microGoal})" aria-label="Complete micro version of ${safeText(habit.name)}">⚡</button>` : ''}
      <button class="skip-button" data-skip-habit="${safeText(habit.id)}" aria-label="${isSkipped ? (isViLang() ? 'Bỏ ngày nghỉ cho' : 'Remove rest day for') : t('overview.skip')} ${safeText(habit.name)}" title="${isSkipped ? (isViLang() ? 'Đang nghỉ ngơi (bảo toàn chuỗi). Bấm để tiếp tục.' : 'Rest day active (preserves streak). Click to resume.') : (isViLang() ? 'Nghỉ ngơi có chủ đích hôm nay' : 'Take an intentional rest day')}">${isSkipped ? t('overview.resting') : t('overview.skip')}</button>
      ${hasReminder ? `<button class="snooze-button" data-snooze-habit="${safeText(habit.id)}" aria-label="Snooze ${safeText(habit.name)} reminder">${t('overview.snooze')}</button>` : ''}
    </article>`;
  }).join('');
  updateOverviewFilterButton();
}

function updateOverviewFilterButton() {
  const button = $('#overview-filter-button');
  if (!button) return;
  const activeCount = Number(overviewFilters.category !== 'all') + Number(overviewFilters.status !== 'all') + Number(overviewFilters.sort !== 'newest');
  button.classList.toggle('has-filters', activeCount > 0);
  $('#overview-filter-count').textContent = activeCount || '';
  $('#overview-filter-count').hidden = activeCount === 0;
}

function clearOverviewFilters() {
  overviewFilters.category = 'all';
  overviewFilters.status = 'all';
  overviewFilters.sort = 'newest';
  $('#overview-category-filter').value = 'all';
  $('#overview-status-filter').value = 'all';
  $('#overview-sort-filter').value = 'newest';
  renderHabits();
}

function formatDeadline(value) {
  const [hours, minutes] = String(value).split(':').map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return value;
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return window.HabitualI18n ? window.HabitualI18n.formatTime(date) : new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(date);
}

function renderProgress() {
  const todayHabits = dueHabits(today).filter((habit) => getOccurrenceStatus(state, habit.id, dayKey, dayKey) !== 'skipped');
  const total = todayHabits.length;
  const done = todayHabits.filter((habit) => ['completed', 'micro', 'repaired'].includes(getOccurrenceStatus(state, habit.id, dayKey, dayKey))).length;
  const percent = total ? Math.round(done / total * 100) : 0;
  $('#habit-count').textContent = total;
  $('#progress-stat').innerHTML = `${done}<span>/${total}</span>`;
  $('#progress-fill').style.width = `${percent}%`;
  $('#mini-ring').style.background = `conic-gradient(#789169 ${percent}%, #edf1e6 ${percent}% 100%)`;
  $('#mini-ring').style.border = '0';
  $('#mini-ring').style.position = 'relative';
  $('#mini-ring').innerHTML = `<span style="background:var(--surface);width:28px;height:28px;border-radius:50%;display:grid;place-items:center">${percent}%</span>`;
  $('#progress-note').textContent = !total
    ? t('overview.emptyDaySub')
    : percent === 100
      ? t('overview.progressDone')
      : done
        ? (isViLang() ? `Còn ${total - done} thói quen nữa. Bạn đang làm rất tốt!` : `${total - done} more ${total - done === 1 ? 'habit' : 'habits'} to go. You're doing great.`)
        : t('overview.progressStart');
  const week = getLastDays(7);
  const weekResult = calculateCompletionRate(state.habits,state.checks,dateKey(week[0]),dateKey(week.at(-1)),dayKey);
  const weekPercent = Math.round(weekResult.rate * 100);
  const weekRate = document.querySelector('.week-stat p strong');
  if (weekRate) weekRate.textContent = `${weekPercent}%`;
  const bars = $('#week-bars');
  if (bars) bars.innerHTML = week.map((date) => {
    const count = completionCount(date);
    const due = dueHabits(date).filter((habit) => getOccurrenceStatus(state,habit.id,dateKey(date),dayKey)!=='skipped').length;
    const height = due ? Math.max(9, count / due * 100) : 9;
    const dateName = window.HabitualI18n ? window.HabitualI18n.formatDate(date, { weekday: 'long' }) : date.toLocaleDateString('en-US', { weekday: 'long' });
    return `<i style="height:${height}%" title="${dateName}: ${count} ${t('common.completed')}"></i>`;
  }).join('');
  const labels = document.querySelector('.week-labels');
  if (labels) labels.innerHTML = week.map((date) => {
    const dayNarrow = isViLang() ? ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][date.getDay()] : date.toLocaleDateString('en-US', { weekday: 'narrow' });
    return `<span>${dayNarrow}</span>`;
  }).join('');
  const streaks = state.habits.map((habit) => currentStreak(habit.id));
  const bestStreak = Math.max(0, ...streaks);
  const streakStat = document.querySelector('.streak-card-value');
  if (streakStat) streakStat.innerHTML = `${bestStreak} <small>${t('overview.days')}</small>`;
}

function getLastDays(count, end = today) {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - count + 1 + index);
    return date;
  });
}

function currentStreak(habitId) {
  const habit = state.habits.find((item) => item.id === habitId);
  return habit ? calculateCurrentStreak(habit, state.checks, dayKey) : 0;
}

function updateOccurrence(habitId, status, targetDate = dayKey, reason = null, note = '') {
  const habit = state.habits.find((item) => item.id === habitId);
  if (!habit || !isHabitScheduledOnDate(habit, targetDate)) return;
  (state.checks[targetDate] ||= {})[habitId] = status;
  (state.checkUpdates[targetDate] ||= {})[habitId] = new Date().toISOString();
  if (['skipped', 'micro', 'repaired'].includes(status) && reason) {
    (state.checkReasons ||= {})[targetDate] ||= {};
    state.checkReasons[targetDate][habitId] = { reason, note: note || '' };
  } else if (!['skipped', 'micro', 'repaired'].includes(status) && state.checkReasons?.[targetDate]?.[habitId]) {
    delete state.checkReasons[targetDate][habitId];
  }
  render();
}

function renderRetention() {
  const recovery = $('#recovery-message');
  const week = getLastDays(8).slice(0, 7).map(dateKey);
  const missed = week.reduce((count, date) => count + dueHabits(new Date(`${date}T12:00:00`)).filter((habit) => !['completed', 'skipped'].includes(getOccurrenceStatus(state, habit.id, date, dayKey))).length, 0);
  const autopsy = analyzeAutopsy(state, { lookbackDays: 7, todayKey: dayKey });
  if (recovery) {
    if (missed > 0 || autopsy.skippedCount > 0) {
      const topObstacleText = autopsy.topReason ? ` · Main reason: <b>${autopsy.topReason.icon} ${safeText(autopsy.topReason.label)}</b>` : '';
      recovery.innerHTML = `<div class="recovery-card"><span aria-hidden="true">✳</span><div><strong>You had ${missed ? `${missed} missed` : ''}${missed && autopsy.skippedCount ? ' and ' : ''}${autopsy.skippedCount ? `${autopsy.skippedCount} rest` : ''} occurrences this week.${topObstacleText}</strong><p>Consistency isn’t about being robotic—it’s learning from what gets in the way.</p></div><div class="recovery-actions" style="display:flex;gap:8px;align-items:center"><button type="button" data-recovery-today>See today’s habits</button><button type="button" class="recovery-autopsy-link" data-recovery-autopsy style="background:var(--surface,#fff);border:1px solid var(--border,#cbd5e1);color:#000000;padding:6px 12px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer">Habit autopsy ↗</button></div></div>`;
    } else {
      recovery.innerHTML = '';
    }
  }
  const completedDates = [...new Set(Object.entries(state.checks).filter(([, checks]) => Object.values(checks || {}).includes('completed')).map(([date]) => date))].sort();
  let bestDays = 0, run = 0, previous = '';
  for (const date of completedDates) {
    const current = new Date(`${date}T00:00:00Z`);
    const prior = previous ? new Date(`${previous}T00:00:00Z`) : null;
    run = prior && (current - prior) === 86400000 ? run + 1 : 1;
    bestDays = Math.max(bestDays, run); previous = date;
  }
  const completedCount = Object.values(state.checks).reduce((total, checks) => total + Object.values(checks || {}).filter((status) => status === 'completed').length, 0);
  const completedGoals = state.goals.filter((goal) => goal.status === 'completed').length;
  const milestonesList = [
    { title: '7-day consistency', detail: 'Show up on seven consecutive days.', icon: '🌱', target: 7, current: bestDays, earned: bestDays >= 7, unit: 'days' },
    { title: '30-day streak', detail: 'A full month of steady progress.', icon: '🌿', target: 30, current: bestDays, earned: bestDays >= 30, unit: 'days' },
    { title: '100 check-ins', detail: 'One hundred moments of follow-through.', icon: '✨', target: 100, current: completedCount, earned: completedCount >= 100, unit: 'wins' },
    { title: 'First goal completed', detail: 'Bring your first milestone across the line.', icon: '🎯', target: 1, current: completedGoals, earned: completedGoals >= 1, unit: 'goal' },
  ];
  const host = $('#retention-milestones');
  if (host) {
    host.innerHTML = milestonesList.map((m) => {
      const pct = Math.min(100, Math.round((m.current / m.target) * 100));
      if (m.earned) {
        return `<article class="milestone-card is-unlocked">
          <div class="milestone-top-row">
            <span class="milestone-badge-icon" aria-hidden="true">${m.icon}</span>
            <span class="milestone-pill unlocked">✦ Unlocked</span>
          </div>
          <div class="milestone-content">
            <strong>${safeText(m.title)}</strong>
            <small>${safeText(m.detail)}</small>
            <div class="milestone-done-text">✓ Achieved · ${m.current} ${m.unit}</div>
          </div>
        </article>`;
      }
      return `<article class="milestone-card">
        <div class="milestone-top-row">
          <span class="milestone-badge-icon" aria-hidden="true">${m.icon}</span>
          <span class="milestone-pill progress">${pct}%</span>
        </div>
        <div class="milestone-content">
          <strong>${safeText(m.title)}</strong>
          <small>${safeText(m.detail)}</small>
          <div class="milestone-track"><span style="width:${Math.max(6, pct)}%"></span></div>
          <div class="milestone-progress-text"><span>${m.current} / ${m.target} ${m.unit}</span><span>${m.target - m.current} to go</span></div>
        </div>
      </article>`;
    }).join('');
  }
}

function renderSmartReminderSuggestions() {
  const host = $('#smart-reminder-suggestions');
  if (!host) return;
  const suggestions = state.habits.map((habit) => {
    const reminder = resolveHabitReminder(habit, state.settings.reminderPreferences);
    if (!reminder) return null;
    const recent = [];
    Object.entries(state.checks).forEach(([date, checks]) => {
      if (checks?.[habit.id] === 'completed' && dayKey >= date && (Date.parse(`${dayKey}T00:00:00`) - Date.parse(`${date}T00:00:00`)) <= 30 * 86400000) {
        const at = state.checkUpdates?.[date]?.[habit.id];
        if (at) recent.push(at);
      }
    });
    const suggestion = getSmartReminderSuggestion(recent, reminder.time, reminder.timezone);
    return suggestion ? { id: habit.id, name: habit.name, time: suggestion } : null;
  }).filter(Boolean);
  host.innerHTML = suggestions.length ? `<h3>Timing suggestion</h3>${suggestions.map((item) => `<div class="smart-reminder-card"><p>You often complete <strong>${safeText(item.name)}</strong> around this time. Try a reminder at <strong>${item.time}</strong>?</p><button type="button" data-reminder-suggestion="${safeText(item.id)}" data-reminder-time="${item.time}">Use ${item.time}</button></div>`).join('')}` : '<p class="settings-hint">Timing suggestions appear after at least three recorded completions.</p>';
}

function updateReminderPreferences(key, value) {
  state.settings.reminderPreferences = validateReminderPreferences({ ...state.settings.reminderPreferences, [key]: value });
  renderSettings();
  persist();
}

async function notifyUser(title, body, data = {}, actions = []) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, { body, icon: '/icons/icon-192.svg', badge: '/icons/icon-192.svg', tag: data.tag || 'habitual-reminder', renotify: false, data, actions });
    } else new Notification(title, { body, tag: data.tag || 'habitual-reminder', data });
    if (state.settings.reminderPreferences.soundEnabled && document.visibilityState === 'visible') {
      try { const Audio = window.AudioContext || window.webkitAudioContext; if (Audio) { const context = new Audio(); const oscillator = context.createOscillator(); const gain = context.createGain(); oscillator.frequency.value = 660; gain.gain.value = 0.035; oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.12); setTimeout(() => context.close(), 250); } } catch {}
    }
    return true;
  } catch {
    reportClientEvent('client.notification_failed', 'schedule');
    return false;
  }
}

function reportClientEvent(event, code) {
  fetch('/api/telemetry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: event === 'notification_failure' ? 'client.notification_failed' : event, code }), keepalive: true }).catch(() => {});
}

function notificationAlreadySent(key) { return Boolean(notificationMarks[key]); }
function markNotificationSent(key) {
  notificationMarks[key] = Date.now();
  const entries = Object.entries(notificationMarks).sort((a, b) => b[1] - a[1]).slice(0, 500);
  notificationMarks = Object.fromEntries(entries);
  localStorage.setItem(notificationStorageKey, JSON.stringify(notificationMarks));
}

async function runReminderScheduler() {
  if (document.visibilityState !== 'visible' || !('Notification' in window) || Notification.permission !== 'granted') return;
  const now = new Date();
  const preferences = state.settings.reminderPreferences;
  const weekly = preferences.weeklyReview;
  const workspaceTime = localTimeParts(now, preferences.timezone);
  if (weekly.enabled && workspaceTime.weekday === weekly.day && workspaceTime.time === weekly.time && !withinQuietHours(workspaceTime.time, preferences.quietHours)) {
    const key = `weekly:${workspaceTime.date}`;
    if (!notificationAlreadySent(key) && await notifyUser('Your weekly review is ready', 'Take a moment to review this week in Insights.', { url: '/legacy/index.html?focus=weekly-review#insights', tag: key })) markNotificationSent(key);
  }
  const missedHabits = [];
  for (const habit of state.habits) {
    const reminder = resolveHabitReminder(habit, preferences);
    if (!reminder) continue;
    const local = localTimeParts(now, reminder.timezone);
    const scheduled = reminder.days ? reminder.days.includes(local.weekday) : isHabitScheduledOnDate(habit, local.date);
    if (!scheduled || withinQuietHours(workspaceTime.time, preferences.quietHours)) continue;
    const status = getOccurrenceStatus(state, habit.id, local.date, local.date);
    if (status === 'completed' || status === 'skipped') continue;
    const snoozeKey = `${habit.id}:${local.date}`;
    const snoozedUntil = Number(snoozes[snoozeKey] || 0);
    if (snoozedUntil && now.getTime() >= snoozedUntil) {
      const key = `snooze:${snoozeKey}:${snoozedUntil}`;
      if (!notificationAlreadySent(key) && await notifyUser(`Time for ${habit.name}`, 'Your snoozed reminder is ready.', { habitId: habit.id, date: local.date, url: `/legacy/index.html#overview`, tag: key }, [{ action: 'complete', title: 'Complete' }, { action: 'snooze', title: 'Snooze 10m' }])) markNotificationSent(key);
    }
    const reminderKey = `${habit.id}:${local.date}`;
    if (local.time === reminder.time && habit.deadline !== local.time) {
      const key = `upcoming:${reminderKey}`;
      if (!notificationAlreadySent(key) && await notifyUser(`${habit.name} reminder`, 'A small check-in is ready when you are.', { habitId: habit.id, date: local.date, url: '/legacy/index.html#overview', tag: key }, [{ action: 'complete', title: 'Complete' }, { action: 'snooze', title: 'Snooze 10m' }])) markNotificationSent(key);
    }
    if (habit.deadline && local.time === habit.deadline) {
      const key = `due:${reminderKey}`;
      if (!notificationAlreadySent(key) && await notifyUser(`${habit.name} is due`, 'You can complete it, skip today, or come back later.', { habitId: habit.id, date: local.date, url: '/legacy/index.html#overview', tag: key }, [{ action: 'complete', title: 'Complete' }, { action: 'snooze', title: 'Snooze 10m' }])) markNotificationSent(key);
    }
    const missedAfter = habit.deadline || reminder.time;
    if (preferences.missedHabits && local.time > missedAfter) missedHabits.push(habit);
  }
  if (missedHabits.length) {
    const key = `missed-summary:${workspaceTime.date}`;
    if (!notificationAlreadySent(key) && await notifyUser(`${missedHabits.length} habit${missedHabits.length === 1 ? '' : 's'} still open`, 'Start again today whenever it works for you.', { url: '/legacy/index.html#overview', tag: key })) markNotificationSent(key);
  }
}

function snoozeHabit(habitId, date = dayKey) {
  snoozes[`${habitId}:${date}`] = Date.now() + 10 * 60_000;
  localStorage.setItem(snoozeStorageKey, JSON.stringify(snoozes));
  showToast('Reminder snoozed for 10 minutes.');
}

function completionCount(date) {
  const checks = state.checks[dateKey(date)] || {};
  return dueHabits(date).filter((habit) => ['completed', 'micro', 'repaired'].includes(checks[habit.id])).length;
}

function renderManagement() {
  const stats = $('#management-stats');
  const list = $('#managed-habits');
  if (!stats || !list) return;
  const todaysHabits = dueHabits(today).filter((habit) => getOccurrenceStatus(state,habit.id,dayKey,dayKey)!=='skipped');
  const completed = todaysHabits.filter((habit) => ['completed', 'micro', 'repaired'].includes(getOccurrenceStatus(state,habit.id,dayKey,dayKey))).length;
  const bestStreak = Math.max(0, ...state.habits.map((habit) => calculateBestStreak(habit,state.checks,dayKey)));
  stats.innerHTML = `<article class="management-stat"><span class="management-stat-icon">▦</span><div><strong>${state.habits.length}</strong><small>${t('habits.activeHabits')}</small></div></article><article class="management-stat"><span class="management-stat-icon mint-stat-icon">✓</span><div><strong>${completed}<small>/${todaysHabits.length} ${t('habits.due')}</small></strong><small>${t('habits.completedToday')}</small></div></article><article class="management-stat"><span class="management-stat-icon peach-stat-icon">♨</span><div><strong>${bestStreak}<small> ${t('habits.occurrences')}</small></strong><small>${t('habits.bestStreak')}</small></div></article>`;
  renderRoutineStacks();
  const filter = $('#habit-filter')?.value || 'all';
  const habits = state.habits.filter((habit) => filter === 'all' || habit.category === filter);
  if (!habits.length) {
    list.innerHTML = `<div class="empty-habits"><span>✳</span><strong>${state.habits.length ? t('habits.emptyCategory') : t('overview.emptyNoHabits')}</strong><p>${state.habits.length ? t('habits.emptyCategorySub') : t('overview.emptyNoHabitsSub')}</p></div>`;
    return;
  }
  list.innerHTML = habits.map((habit) => {
    const status = getOccurrenceStatus(state, habit.id, dayKey, dayKey);
    const done = status === 'completed';
    const isMicro = status === 'micro';
    const isRepaired = status === 'repaired';
    const isSkipped = status === 'skipped';
    const category = safeText(habit.category || 'lifestyle');
    const categoryText = safeText(t('category.' + (habit.category || 'lifestyle')) || habit.category || 'lifestyle');
    const microGoal = habit.microGoal ? safeText(habit.microGoal) : '';
    const dueToday = isScheduled(habit, today);
    const deadline = habit.deadline ? ` <i>·</i> ${t('overview.due', { time: safeText(formatDeadline(habit.deadline)) })}` : '';
    const reasonEntry = state.checkReasons?.[dayKey]?.[habit.id];
    const reasonKey = typeof reasonEntry === 'string' ? reasonEntry : reasonEntry?.reason || '';
    const reasonInfo = isSkipped && reasonKey ? getReasonInfo(reasonKey) : null;
    const reasonLabel = reasonInfo ? (t('autopsy.reason.' + reasonKey) || reasonInfo.label) : '';
    return `<article class="managed-habit ${done ? 'is-done' : ''}${isMicro ? ' is-micro' : ''}${isRepaired ? ' is-repaired' : ''}${isSkipped ? ' is-skipped' : ''}"><div class="habit-emoji" style="background:${categoryColors[category] || '#f2f1eb'}">${categoryIcons[category] || '✨'}</div><div class="managed-habit-info"><strong>${safeText(habit.name)}${isMicro ? `<span class="resilience-badge-pill micro-pill">${t('overview.microPill')}</span>` : ''}${isRepaired ? `<span class="resilience-badge-pill repaired-pill">${t('overview.repairedPill')}</span>` : ''}${reasonInfo ? `<button type="button" class="autopsy-badge-pill" data-open-autopsy="${safeText(habit.id)}" title="${safeText(reasonLabel)}">${reasonInfo.icon} ${safeText(reasonLabel)}</button>` : ''}</strong><span>${categoryText} <i>·</i> ${safeText(habit.goal || 'Daily')}${microGoal ? ` <small class="micro-goal-tag">⚡ ${microGoal}</small>` : ''} <i>·</i> ${safeText(scheduleLabel(habit))}${deadline}</span></div><div class="managed-habit-streak"><span>♨</span> ${currentStreak(habit.id)} ${t('habits.occurrences')}</div><button class="check-button" data-habit="${safeText(habit.id)}" aria-label="${done ? t('overview.undo') : t('overview.complete')} ${safeText(habit.name)}" aria-pressed="${done || isMicro || isRepaired}" ${dueToday ? '' : 'disabled title="Not scheduled for today"'}>${done ? '✓' : isMicro ? '⚡' : isRepaired ? '🔧' : ''}</button>${microGoal && dueToday && !done && !isMicro && !isRepaired ? `<button type="button" class="micro-check-btn" data-micro-habit="${safeText(habit.id)}" title="Complete 2-minute micro version (⚡ ${microGoal})" aria-label="Complete micro version of ${safeText(habit.name)}">⚡</button>` : ''}<button class="skip-button" data-skip-habit="${safeText(habit.id)}" aria-label="${isSkipped ? (isViLang() ? 'Bỏ ngày nghỉ cho' : 'Remove rest day for') : t('overview.skip')} ${safeText(habit.name)}" title="${isSkipped ? (isViLang() ? 'Đang nghỉ ngơi (bảo toàn chuỗi). Bấm để tiếp tục.' : 'Rest day active (preserves streak). Click to resume.') : (isViLang() ? 'Nghỉ ngơi có chủ đích hôm nay' : 'Take an intentional rest day')}" ${dueToday ? '' : 'disabled'}>${isSkipped ? t('overview.resting') : t('overview.skip')}</button>${resolveHabitReminder(habit, state.settings.reminderPreferences) ? `<button class="snooze-button" data-snooze-habit="${safeText(habit.id)}" aria-label="Snooze ${safeText(habit.name)} reminder">${t('overview.snooze')}</button>` : ''}<button class="edit-habit" data-edit-habit="${safeText(habit.id)}" aria-label="${t('habits.edit')} ${safeText(habit.name)}" title="${t('habits.edit')}">✎</button><button class="remove-habit" data-remove-habit="${safeText(habit.id)}" aria-label="${t('habits.delete')} ${safeText(habit.name)}" title="${t('habits.delete')}">×</button></article>`;
  }).join('');
}

function renderRoutineStacks() {
  const list = $('#routine-stack-list');
  if (!list) return;
  if (!state.routines.length) {
    list.innerHTML = `<div class="routine-stack-empty">${t('habits.noRoutines')}</div>`;
    return;
  }
  list.innerHTML = state.routines.map((routine) => {
    const isSequential = routine.isSequential !== false;
    const isActiveFlow = state.settings.activeChainRoutineId === routine.id;
    const chainTag = isSequential ? `<span style="display:inline-block;margin-left:6px;font-size:0.7rem;background:rgba(99,102,241,0.12);color:#4f46e5;font-weight:700;border-radius:999px;padding:1px 6px;">${t('habits.chainTag')}</span>` : '';
    const flowButton = isSequential
      ? (isActiveFlow
          ? `<button type="button" class="template-button" style="background:#6366f1;color:#fff;border-color:#6366f1;cursor:default;" disabled title="Active Flow">${t('habits.activeFlow')}</button>`
          : `<button type="button" class="template-button" data-activate-chain="${safeText(routine.id)}" title="${t('habits.setAsFlow')}">${t('habits.setAsFlow')}</button>`)
      : '';

    return `<article class="routine-stack-card">
      <span class="routine-stack-accent" style="background:${safeText(routine.accent || '#829570')}"></span>
      <div class="routine-stack-card-main">
        <strong>${safeText(routine.name)}${chainTag}</strong>
        <span>${t('habits.habitsCount', { count: routine.items.length })}${routine.description ? ` · ${safeText(routine.description)}` : ''}</span>
        <small>${routine.items.map((item) => safeText(item.name)).join(' · ')}</small>
      </div>
      ${flowButton}
      <button type="button" class="template-button routine-apply" data-apply-routine="${safeText(routine.id)}">Apply</button>
      <button type="button" class="edit-habit" data-edit-routine="${safeText(routine.id)}" aria-label="${t('habits.edit')} ${safeText(routine.name)}">✎</button>
      <button type="button" class="remove-habit" data-remove-routine="${safeText(routine.id)}" aria-label="${t('habits.delete')} ${safeText(routine.name)}">×</button>
    </article>`;
  }).join('');
}

function renderInsights() {
  const summary = $('#insight-summary');
  if (!summary) return;
  const weekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i));
  const weekKeys = week.map(dateKey);
  const period = calculateCompletionRate(state.habits, state.checks, weekKeys[0], Math.min(weekKeys[6], dayKey), dayKey);
  const completed = period.completed, possible = period.eligible;
  const percent = Math.round(period.rate * 100);
  const currentStreaks = state.habits.map((habit) => currentStreak(habit.id));
  const bestStreak = Math.max(0, ...state.habits.map((habit) => calculateBestStreak(habit, state.checks, dayKey)));
  const longestCurrent = Math.max(0, ...currentStreaks);
  summary.innerHTML = `
    <article class="insight-stat stat-active">
      <div class="stat-top">
        <span class="insight-stat-label">${t('insights.statActiveHabits')}</span>
        <span class="stat-badge green">${t('insights.badgeActive')}</span>
      </div>
      <div class="stat-main">
        <strong>${state.habits.length}</strong>
        <i class="insight-stat-art">✳</i>
      </div>
      <div class="stat-progress-bar"><div class="stat-progress-fill green" style="width:100%"></div></div>
      <span class="insight-stat-foot">${t('insights.footInWorkspace')}</span>
    </article>
    <article class="insight-stat stat-rate">
      <div class="stat-top">
        <span class="insight-stat-label">${t('insights.statCompletionRate')}</span>
        <span class="stat-badge ${percent >= 80 ? 'green' : percent >= 50 ? 'amber' : 'coral'}">${percent >= 80 ? t('insights.badgeStrong') : t('insights.badgeBuilding')}</span>
      </div>
      <div class="stat-main">
        <strong>${percent}<small>%</small></strong>
        <i class="insight-stat-art">✓</i>
      </div>
      <div class="stat-progress-bar"><div class="stat-progress-fill ${percent >= 80 ? 'green' : 'amber'}" style="width:${Math.max(6, percent)}%"></div></div>
      <span class="insight-stat-foot">${t('insights.footCheckinsCompleted', { completed, possible })}</span>
    </article>
    <article class="insight-stat stat-current">
      <div class="stat-top">
        <span class="insight-stat-label">${t('insights.statCurrentStreak')}</span>
        <span class="stat-badge coral">${t('insights.badgeMomentum')}</span>
      </div>
      <div class="stat-main">
        <strong>${longestCurrent}<small> ${t('overview.days')}</small></strong>
        <i class="insight-stat-art">♨</i>
      </div>
      <div class="stat-progress-bar"><div class="stat-progress-fill coral" style="width:${Math.min(100, Math.max(8, longestCurrent * 14))}%"></div></div>
      <span class="insight-stat-foot">${t('insights.footBestActiveStreak')}</span>
    </article>
    <article class="insight-stat stat-best">
      <div class="stat-top">
        <span class="insight-stat-label">${t('insights.statBestRecord')}</span>
        <span class="stat-badge purple">${t('insights.badgeRecord')}</span>
      </div>
      <div class="stat-main">
        <strong>${bestStreak}<small> ${t('overview.days')}</small></strong>
        <i class="insight-stat-art">↗</i>
      </div>
      <div class="stat-progress-bar"><div class="stat-progress-fill purple" style="width:${Math.min(100, Math.max(8, bestStreak * 10))}%"></div></div>
      <span class="insight-stat-foot">${t('insights.footPersonalBest')}</span>
    </article>
  `;
  const chart = $('#insight-chart');
  const maxHabits = Math.max(1, state.habits.length);
  chart.innerHTML = `
    <div class="chart-y-labels">
      <span>${maxHabits}</span>
      <span>${Math.ceil(maxHabits / 2)}</span>
      <span>0</span>
    </div>
    <div class="chart-bars-wrap">
      <div class="chart-gridlines">
        <div class="gridline"></div>
        <div class="gridline"></div>
        <div class="gridline"></div>
      </div>
      <div class="chart-bars">${week.map((date) => {
        const key = dateKey(date);
        const count = completionCount(date);
        const due = dueHabits(date).filter((habit) => getOccurrenceStatus(state, habit.id, key, dayKey) !== 'skipped').length;
        const height = due ? Math.max(6, Math.round((count / due) * 100)) : (count > 0 ? 100 : 6);
        const isToday = key === dayKey;
        const isPerfect = due > 0 && count >= due;
        const label = window.HabitualI18n ? window.HabitualI18n.formatDate(date, { weekday: 'short' }) : date.toLocaleDateString('en-US', { weekday: 'short' });
        const fullDate = window.HabitualI18n ? window.HabitualI18n.formatDate(date, { weekday: 'long', month: 'short', day: 'numeric' }) : date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
        const pct = due ? Math.round((count / due) * 100) : (count > 0 ? 100 : 0);
        return `
          <div class="chart-column ${isToday ? 'is-today' : ''} ${isPerfect ? 'is-perfect' : ''}">
            <div class="chart-tooltip">${fullDate}: <b>${count}/${due} ${t('common.done')}</b> (${pct}%)</div>
            <span class="chart-value" style="bottom:calc(${height}% + 18px)">${count}${isPerfect ? ' ✦' : ''}</span>
            <div class="chart-bar-track">
              <i style="height:${height}%" class="${isToday ? 'bar-today' : ''} ${isPerfect ? 'bar-perfect' : ''}"></i>
            </div>
            <small class="chart-day-label">${label}${isToday ? '<span class="today-dot"></span>' : ''}</small>
          </div>`;
      }).join('')}</div>
    </div>`;
  const categories = [...new Set(state.habits.map((habit) => habit.category || 'lifestyle'))];
  const categoryBreakdown = $('#category-breakdown');
  categoryBreakdown.innerHTML = categories.length ? categories.map((category) => {
    const categoryHabits = state.habits.filter((habit) => (habit.category || 'lifestyle') === category);
    const rate = calculateCompletionRate(categoryHabits, state.checks, weekKeys[0], Math.min(weekKeys[6], dayKey), dayKey);
    const count = rate.completed;
    const max = rate.eligible;
    const width = max ? Math.round((count / max) * 100) : 0;
    const catName = safeText(t('category.' + category) || category);
    return `
      <div class="category-row cat-${safeText(category)}">
        <span class="category-row-icon" style="background:${categoryColors[category] || '#f2f1eb'}">${categoryIcons[category] || '✨'}</span>
        <div class="category-row-main">
          <div class="category-row-head">
            <div class="category-row-title">
              <strong>${catName}</strong>
            </div>
            <div class="category-row-stats">
              <span class="category-ratio">${count} / ${max}</span>
              <span class="category-percent-pill ${width === 100 ? 'is-full' : ''}">${width}%</span>
            </div>
          </div>
          <div class="category-track"><i style="width:${width}%" class="fill-${safeText(category)}"></i></div>
        </div>
      </div>`;
  }).join('') : `<div class="insights-empty">${t('insights.addHabitCategory')}</div>`;
  const map = $('#consistency-map');
  const mapDays = getLastDays(28);
  const weekdayNames = isViLang() ? ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  map.innerHTML = `
    <div class="consistency-weekdays">
      ${weekdayNames.map((w) => `<span>${w}</span>`).join('')}
    </div>
    <div class="consistency-cells">
      ${mapDays.map((date) => {
        const key = dateKey(date), scheduled = dueHabits(date), count = scheduled.filter((habit) => getOccurrenceStatus(state, habit.id, key, dayKey) === 'completed').length;
        const skipped = scheduled.some((habit) => getOccurrenceStatus(state, habit.id, key, dayKey) === 'skipped');
        const due = scheduled.filter((habit) => getOccurrenceStatus(state, habit.id, key, dayKey) !== 'skipped').length;
        const level = due && count ? Math.min(4, Math.ceil(count / due * 4)) : 0;
        const label = window.HabitualI18n ? window.HabitualI18n.formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' }) : date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
        const missed = scheduled.some((habit) => getOccurrenceStatus(state, habit.id, key, dayKey) === 'missed');
        const isToday = key === dayKey;
        const statusText = skipped ? t('common.restDay') : missed ? t('common.missed') : count ? `${count}/${due} ${t('common.completed')}` : t('common.noCheckins');
        return `<i class="map-cell level-${level} ${skipped ? 'has-skipped' : ''} ${missed ? 'has-missed' : ''} ${isToday ? 'is-today' : ''}" data-date="${key}"><span class="cell-hover-tip">${label}: <b>${statusText}</b></span></i>`;
      }).join('')}
    </div>`;
  const activeDaysCount = calculateConsistency(state.habits, state.checks, dateKey(mapDays[0]), dateKey(mapDays.at(-1)), dayKey);
  $('#active-days').innerHTML = t('insights.activeDaysSummary', { count: activeDaysCount });
  renderGoals();
  renderWeeklyReview(weekKeys[0], weekKeys[6]);
  renderHabitAnalytics(weekKeys[0]);
  renderAutopsyInsights();
  renderResilienceBreakdown();
  renderCorrelationInsights();
  setupInsightSubnav(percent);
}

function switchInsightTab(tabName, scrollIntoView = false) {
  const validTabs = ['overview', 'performance', 'resilience', 'synergy', 'all'];
  const target = validTabs.includes(tabName) ? tabName : 'overview';
  
  const insightView = document.querySelector('.page-view[data-view="insights"]');
  if (insightView) {
    insightView.dataset.insightActive = target;
  }
  
  document.querySelectorAll('.insight-nav-tab').forEach((tab) => {
    const isCurrent = tab.dataset.insightTab === target;
    tab.classList.toggle('active', isCurrent);
    tab.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
  });

  document.querySelectorAll('.insight-tab-pane').forEach((pane) => {
    if (target === 'all') {
      pane.classList.add('active');
    } else {
      pane.classList.toggle('active', pane.dataset.insightPane === target);
    }
  });

  try {
    sessionStorage.setItem('habitual-insight-tab', target);
  } catch (e) {}

  if (scrollIntoView) {
    const subnav = $('#insight-subnav');
    if (subnav) {
      subnav.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
}

let insightSubnavInitialized = false;
function setupInsightSubnav(completionPercent = null) {
  const subnav = $('#insight-subnav');
  if (!subnav) return;

  if (completionPercent !== null) {
    const rateEl = $('#insight-subnav-rate');
    if (rateEl) {
      rateEl.textContent = `${completionPercent}% ${t('insights.completedRate')}`;
    }
  }

  if (!insightSubnavInitialized) {
    subnav.addEventListener('click', (event) => {
      const tabBtn = event.target.closest('.insight-nav-tab');
      if (!tabBtn) return;
      const tabName = tabBtn.dataset.insightTab;
      switchInsightTab(tabName, true);
    });

    subnav.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      const tabs = Array.from(subnav.querySelectorAll('.insight-nav-tab'));
      const currentIndex = tabs.findIndex((t) => t.classList.contains('active'));
      if (currentIndex === -1) return;
      let nextIndex = event.key === 'ArrowRight' ? currentIndex + 1 : currentIndex - 1;
      if (nextIndex < 0) nextIndex = tabs.length - 1;
      if (nextIndex >= tabs.length) nextIndex = 0;
      tabs[nextIndex].focus();
      switchInsightTab(tabs[nextIndex].dataset.insightTab, true);
    });

    insightSubnavInitialized = true;
  }

  const savedTab = sessionStorage.getItem('habitual-insight-tab') || 'overview';
  switchInsightTab(savedTab, false);
}

function renderGoals() {
  const element = $('#goals-list');
  if (!element) return;
  element.innerHTML = state.goals.length ? state.goals.map((goal) => {
    const contribution = calculateGoalContribution(goal,state.habits,state.checks,dayKey);
    const progress = calculateGoalProgress(goal,contribution);
    const linked = goal.linkedHabitIds.map((id) => state.habits.find((habit) => habit.id === id)?.name).filter(Boolean);
    const currentValue = Number(goal.currentValue)+contribution;
    const status = currentValue >= goal.targetValue && goal.targetValue > 0 ? 'completed' : 'active';
    goal.status = status;
    const statusLabel = status === 'completed' ? t('goals.completed') : t('goals.active');
    const linkedNote = contribution ? ` <small>${t('goals.fromLinkedHabits', { count: contribution })}</small>` : '';
    const habitsList = linked.length ? `${t('goals.habits')}: ${linked.map(safeText).join(', ')}` : t('goals.independentGoal');
    return `<article class="goal-progress-card"><div class="goal-progress-head"><div><span class="goal-status ${status}">${statusLabel}</span><h3>${safeText(goal.title)}</h3><p>${safeText(goal.description || 'A goal made up of small, steady steps.')}</p></div><div><button class="edit-habit" data-edit-goal="${safeText(goal.id)}" aria-label="${t('habits.edit')} ${safeText(goal.title)}">✎</button><button class="remove-habit" data-remove-goal="${safeText(goal.id)}" aria-label="${t('habits.delete')} ${safeText(goal.title)}">×</button></div></div><div class="goal-progress-copy"><span>${currentValue} / ${Number(goal.targetValue)} ${safeText(goal.unit)}${linkedNote}</span><b>${Math.round(progress)}%</b></div><div class="goal-track"><span style="width:${progress}%"></span></div><div class="goal-progress-foot"><span>${t('goals.targetDate')} ${safeText(goal.targetDate)}</span><span>${habitsList}</span></div></article>`;
  }).join('') : `<div class="insights-empty">${t('goals.emptyGoals')}</div>`;
  renderOverviewGoal();
}

function renderOverviewGoal() {
  const card = $('#overview-goal-card');
  if (!card) return;
  const goal = state.goals[0];
  if (!goal) {
    card.innerHTML = `<div class="goal-top"><span class="goal-icon">✦</span><span class="goal-tag">${t('goals.nextGoal')}</span></div><h3>${t('goals.giveProgressDirection')}</h3><button class="goal-create-link" id="overview-add-goal">${t('goals.createGoal')}</button>`;
    $('#overview-add-goal').addEventListener('click', () => { showPage('insights'); switchInsightTab('performance', true); openGoalDialog(); });
    return;
  }
  const contribution = calculateGoalContribution(goal,state.habits,state.checks,dayKey);
  const current = Number(goal.currentValue)+contribution;
  const progress = calculateGoalProgress(goal,contribution);
  const tagText = safeText(goal.status === 'completed' ? t('goals.completedGoal') : t('goals.activeGoal'));
  card.innerHTML = `<div class="goal-top"><span class="goal-icon">✦</span><span class="goal-tag">${tagText}</span><button class="goal-menu" id="overview-open-goals" aria-label="View all goals">···</button></div><h3>${safeText(goal.title)}</h3><div class="goal-progress-label"><span>${current} / ${Number(goal.targetValue)} ${safeText(goal.unit)}</span><b>${Math.round(progress)}%</b></div><div class="goal-track"><span style="width:${progress}%"></span></div><div class="goal-foot"><span>${t('goals.targetDate')} ${safeText(goal.targetDate)}</span><span>${t('goals.linkedHabitsCount', { count: goal.linkedHabitIds.length })}</span></div>`;
  $('#overview-open-goals').addEventListener('click', () => { showPage('insights'); switchInsightTab('performance', true); });
}

function renderWeeklyReview(weekStart, weekEnd) {
  const panel = $('#weekly-review');
  if (!panel) return;
  const end = weekEnd > dayKey ? dayKey : weekEnd;
  const current = calculateCompletionRate(state.habits, state.checks, weekStart, end, dayKey);
  const previousStartDate = new Date(`${weekStart}T12:00:00`); previousStartDate.setDate(previousStartDate.getDate() - 7);
  const previousStart = dateKey(previousStartDate), previousEndDate = new Date(`${end}T12:00:00`); previousEndDate.setDate(previousEndDate.getDate() - 7);
  const previous = calculateCompletionRate(state.habits, state.checks, previousStart, dateKey(previousEndDate), dayKey);
  const ranked = state.habits.map((habit) => ({ habit, ...calculateCompletionRate([habit], state.checks, weekStart, end, dayKey) })).filter((x) => x.eligible > 0).sort((a,b) => b.rate-a.rate);
  const best = ranked[0], weakest = ranked.at(-1);
  const activeDays = calculateConsistency(state.habits, state.checks, weekStart, end, dayKey);
  const delta = Math.round((current.rate - previous.rate) * 100);
  const statuses = weekKeysInRange(weekStart, end).map((key) => {
    const habits = dueHabits(new Date(`${key}T12:00:00`));
    const complete = habits.filter((h) => getOccurrenceStatus(state,h.id,key,dayKey)==='completed').length;
    const skipped = habits.filter((h) => getOccurrenceStatus(state,h.id,key,dayKey)==='skipped').length;
    const missed = habits.filter((h) => getOccurrenceStatus(state,h.id,key,dayKey)==='missed').length;
    const isToday = key === dayKey;
    const dayName = window.HabitualI18n ? window.HabitualI18n.formatDate(new Date(`${key}T12:00:00`), { weekday: 'short' }) : new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' });
    return `<div class="review-day ${isToday ? 'is-today' : ''}"><strong>${dayName}${isToday ? ' · ' + t('overview.today') : ''}</strong><span>${complete} ${t('common.done')}</span><small>${skipped} ${t('common.skipped')} · ${missed} ${t('common.missed')}</small></div>`;
  }).join('');
  panel.innerHTML = `<div class="review-summary">
    <div><strong>${Math.round(current.rate*100)}%</strong><span>${t('insights.statCompletionRate')}</span></div>
    <div><strong>${activeDays}</strong><span>${t('insights.consistentDays')}</span></div>
    <div><strong style="color:${delta > 0 ? '#3b6630' : delta < 0 ? '#b91c1c' : 'inherit'}">${delta > 0 ? '▲ +' : delta < 0 ? '▼ ' : ''}${delta}%</strong><span>${t('insights.vsPreviousWeek')}</span></div>
    <div><strong>${best ? safeText(best.habit.name) : '—'}</strong><span>${t('insights.strongestHabit')}</span></div>
    <div><strong>${weakest && weakest !== best ? safeText(weakest.habit.name) : '—'}</strong><span>${t('insights.gentleFocus')}</span></div>
  </div>
  <div class="review-days">${statuses || `<p>${t('insights.noOccurrencesWeek')}</p>`}</div>
  <div class="behavior-notes">${generateBehaviorInsights(ranked, weekStart, end)}</div>
  <button class="settings-save" id="weekly-reflect">${t('insights.reflectInJournal')}</button>`;
  $('#weekly-reflect').addEventListener('click', () => {
    const prompt = `Weekly review (${weekStart} – ${end})\nCompletion: ${Math.round(current.rate*100)}% (${current.completed}/${current.eligible})\nConsistency: ${activeDays} active days\nBest habit: ${best?.habit.name || 'Not enough data'}\nHabit to support: ${weakest?.habit.name || 'Not enough data'}\n\nWhat helped you show up this week? What small adjustment would make next week easier?`;
    state.journalDraft = { date: dayKey, note: prompt, mood: pendingMood };
    persist(); renderJournal(); showPage('journal'); $('#journal-note').focus();
  });
}

function weekKeysInRange(from, to) { return getScheduledOccurrences({ recurrence:{type:'daily'}, id:'_range' },from,to); }

function generateBehaviorInsights(ranked, from, to) {
  const facts = [];
  if (ranked.length && ranked[0].eligible >= 3) facts.push(`<p><strong>Strongest performance:</strong> ${safeText(ranked[0].habit.name)} at ${Math.round(ranked[0].rate*100)}% across ${ranked[0].eligible} due occurrences.</p>`);
  if (ranked.length > 1 && ranked.at(-1).eligible >= 3) facts.push(`<p><strong>Room to adjust:</strong> ${safeText(ranked.at(-1).habit.name)} had ${Math.round(ranked.at(-1).rate*100)}% completion. Consider making the next step smaller.</p>`);
  const currentPeriod = calculateCompletionRate(state.habits,state.checks,from,to,dayKey);
  const previousStartDate = new Date(`${from}T12:00:00`); previousStartDate.setDate(previousStartDate.getDate()-7);
  const previousEndDate = new Date(`${to}T12:00:00`); previousEndDate.setDate(previousEndDate.getDate()-7);
  const previousPeriod = calculateCompletionRate(state.habits,state.checks,dateKey(previousStartDate),dateKey(previousEndDate),dayKey);
  if (currentPeriod.eligible >= 3 && previousPeriod.eligible >= 3) {
    const change = Math.round((currentPeriod.rate-previousPeriod.rate)*100);
    if (change > 0) facts.push(`<p><strong>Improving:</strong> completion is up ${change} points compared with last week.</p>`);
    else if (change < 0) facts.push(`<p><strong>Consistency dipped:</strong> completion is down ${Math.abs(change)} points from last week.</p>`);
  }
  const weekdayRates = Array.from({length:7}, (_,day) => {
    let complete=0, eligible=0;
    for(const habit of state.habits) for(const key of getScheduledOccurrences(habit,from,to)) if(new Date(`${key}T00:00:00Z`).getUTCDay()===day && key<=dayKey){ const status=getOccurrenceStatus(state,habit.id,key,dayKey); if(status!=='skipped'){eligible++;if(status==='completed')complete++;}}
    return {day,rate:eligible?complete/eligible:0,eligible};
  }).filter(x=>x.eligible>=2).sort((a,b)=>b.rate-a.rate);
  if(weekdayRates.length>=2) facts.push(`<p><strong>Weekday pattern:</strong> ${new Date(Date.UTC(2026,0,weekdayRates[0].day+4)).toLocaleDateString('en-US',{weekday:'long'})} is strongest (${Math.round(weekdayRates[0].rate*100)}%); ${new Date(Date.UTC(2026,0,weekdayRates.at(-1).day+4)).toLocaleDateString('en-US',{weekday:'long'})} is lowest (${Math.round(weekdayRates.at(-1).rate*100)}%).</p>`);
  return facts.length ? `<div class="behavior-insights"><strong>Patterns from your check-ins</strong>${facts.join('')}</div>` : '<p class="insights-empty">Keep recording check-ins; there is not enough history for reliable patterns yet.</p>';
}

function renderHabitAnalytics(weekStart) {
  const panel = $('#habit-analytics');
  if (!panel) return;
  const from = state.habits.reduce((min,h)=>{const d=String(h.createdAt||'').slice(0,10);return d && d<min?d:min;},weekStart);
  panel.innerHTML = state.habits.length ? state.habits.map((habit) => {
    const rate = calculateCompletionRate([habit],state.checks,from,dayKey,dayKey);
    const weekEnd = dayKey;
    const thisWeek = calculateCompletionRate([habit],state.checks,weekStart,weekEnd,dayKey);
    const previousWeekDate = new Date(`${weekStart}T12:00:00`); previousWeekDate.setDate(previousWeekDate.getDate()-7);
    const previousWeekEnd = new Date(`${weekEnd}T12:00:00`); previousWeekEnd.setDate(previousWeekEnd.getDate()-7);
    const previousWeek = calculateCompletionRate([habit],state.checks,dateKey(previousWeekDate),dateKey(previousWeekEnd),dayKey);
    const monthStart = `${dayKey.slice(0,7)}-01`;
    const previousMonthDate = new Date(`${monthStart}T12:00:00`); previousMonthDate.setDate(0);
    const previousMonthStart = `${dateKey(previousMonthDate).slice(0,7)}-01`;
    const previousMonth = calculateCompletionRate([habit],state.checks,previousMonthStart,dateKey(previousMonthDate),dayKey);
    const thisMonth = calculateCompletionRate([habit],state.checks,monthStart,dayKey,dayKey);
    const best = calculateBestStreak(habit,state.checks,dayKey), current = currentStreak(habit.id);
    const weekdayStats = Array.from({length:7},(_,day)=>{let c=0,t=0;for(const date of getScheduledOccurrences(habit,from,dayKey))if(new Date(`${date}T00:00:00Z`).getUTCDay()===day){const status=getOccurrenceStatus(state,habit.id,date,dayKey);if(status!=='skipped'){t++;if(status==='completed')c++;}}return {day,rate:t?c/t:-1,total:t};}).filter(x=>x.total>=1);
    weekdayStats.sort((a,b)=>b.rate-a.rate);
    const label = (entry)=>entry?(window.HabitualI18n ? window.HabitualI18n.formatDate(new Date(Date.UTC(2026,0,entry.day+4)), { weekday: 'short' }) : new Date(Date.UTC(2026,0,entry.day+4)).toLocaleDateString('en-US',{weekday:'short'})):'—';
    const trend = (now, before) => {
      if (!now.eligible || !before.eligible) return `<span class="habit-trend-chip">${t('insights.tabBadgeNew')}</span>`;
      const diff = Math.round((now.rate - before.rate) * 100);
      if (diff > 0) return `<span class="habit-trend-chip up">↑ +${diff}%</span>`;
      if (diff < 0) return `<span class="habit-trend-chip down">↓ ${diff}%</span>`;
      return '<span class="habit-trend-chip">→ 0%</span>';
    };
    const category = safeText(habit.category || 'lifestyle');
    return `<article class="habit-analytics-row">
      <div class="habit-analytics-title">
        <span class="habit-analytics-icon" style="background:${categoryColors[category] || '#f2f1eb'}">${categoryIcons[category] || '✨'}</span>
        <div>
          <strong>${safeText(habit.name)}</strong>
          <small>${Math.round(rate.rate*100)}% ${t('insights.overall')} (${rate.completed}/${rate.eligible})</small>
        </div>
      </div>
      <div><span class="streak-pill-chip">♨ ${t('overview.streakCount', { count: current })}</span><small style="display:block;margin-top:4px;color:var(--muted)">${t('insights.recordStreak', { count: best })}</small></div>
      <div><span>${t('insights.weekTrend', { trend: trend(thisWeek,previousWeek) })}</span><small style="display:block;margin-top:4px;color:var(--muted)">${t('insights.monthTrend', { trend: trend(thisMonth,previousMonth) })}</small></div>
      <div><span style="font-weight:700;font-size:12px;color:var(--ink)">${t('insights.peakDay', { day: label(weekdayStats[0]) })}</span><small style="display:block;margin-top:4px;color:var(--muted)">${t('insights.lowestDay', { day: label(weekdayStats.at(-1)) })}</small></div>
    </article>`;
  }).join('') : `<div class="insights-empty">${t('insights.addHabitPerformance')}</div>`;
}

function renderAutopsyInsights() {
  const host = $('#autopsy-insights-card');
  if (!host) return;

  const analysis = analyzeAutopsy(state, { lookbackDays: 30, todayKey: dayKey });
  if (!state.habits.length) {
    host.innerHTML = `<p class="insights-empty">${t('autopsy.noObstacles')}</p>`;
    return;
  }

  const topObstacle = analysis.topReason;
  const primaryObstacleHtml = topObstacle
    ? `<strong>${topObstacle.icon} ${safeText(t('autopsy.reason.' + topObstacle.key) || topObstacle.label)}</strong><small>${t('autopsy.pctOfRestMissed', { pct: topObstacle.percentage })}</small>`
    : `<strong>${t('autopsy.clearRhythm')}</strong><small>${t('autopsy.noObstacles')}</small>`;

  let breakdownHtml = '';
  if (analysis.reasonBreakdown.length) {
    breakdownHtml = `
      <div class="autopsy-breakdown-list">
        ${analysis.reasonBreakdown.map((r) => `
          <div class="autopsy-breakdown-item">
            <div class="autopsy-breakdown-meta">
              <span class="autopsy-breakdown-label">${r.icon} ${safeText(t('autopsy.reason.' + r.key) || r.label)}</span>
              <span><b>${r.count}</b> <small style="color:var(--muted)">(${r.percentage}%)</small></span>
            </div>
            <div class="autopsy-breakdown-track">
              <div class="autopsy-breakdown-fill" style="width:${Math.max(4, r.percentage)}%"></div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  } else {
    breakdownHtml = `<p class="insights-empty" style="padding:10px 0">${t('autopsy.noSkips')}</p>`;
  }

  let recsHtml = '';
  if (analysis.recommendations.length) {
    recsHtml = `
      <div>
        <div class="autopsy-section-title" style="margin-bottom:10px">${t('autopsy.smartRecommendations')}</div>
        <div class="autopsy-recommendations">
          ${analysis.recommendations.map((rec) => `
            <article class="autopsy-rec-card">
              <div class="autopsy-rec-content">
                <span class="autopsy-rec-icon" aria-hidden="true">${rec.icon}</span>
                <div class="autopsy-rec-texts">
                  <strong>${safeText(rec.title)}</strong>
                  <p>${safeText(rec.description)}</p>
                </div>
              </div>
              <button type="button" class="autopsy-rec-btn" data-autopsy-action="${safeText(rec.type)}" data-habit="${safeText(rec.habitId)}" ${rec.dayToToggle !== undefined ? `data-day="${rec.dayToToggle}"` : ''}>
                ${safeText(rec.actionLabel)} <span>→</span>
              </button>
            </article>
          `).join('')}
        </div>
      </div>
    `;
  }

  const recentRecords = analysis.records.slice(0, 5);
  let logHtml = '';
  if (recentRecords.length) {
    logHtml = `
      <div>
        <div class="autopsy-section-title" style="margin-bottom:10px">${t('autopsy.recentLog')}</div>
        <div class="autopsy-records-table" style="display:flex;flex-direction:column;gap:6px">
          ${recentRecords.map((rec) => {
            const dateStr = window.HabitualI18n ? window.HabitualI18n.formatDate(new Date(`${rec.date}T12:00:00Z`), { weekday: 'short', month: 'short', day: 'numeric' }) : new Date(`${rec.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
            const reasonLbl = safeText(t('autopsy.reason.' + rec.reasonInfo.id) || rec.reasonInfo.label);
            return `
            <div class="autopsy-record-row" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:var(--surface-muted,#f8fafc);border-radius:10px;border:1px solid var(--border,#e2e8f0);font-size:13px">
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                <strong>${safeText(rec.habitName)}</strong>
                <span class="autopsy-badge-pill" style="margin:0">${rec.reasonInfo.icon} ${reasonLbl}</span>
                ${rec.reasonNote ? `<span style="color:var(--muted);font-style:italic">“${safeText(rec.reasonNote)}”</span>` : ''}
              </div>
              <span style="font-size:12px;color:var(--muted);white-space:nowrap">${dateStr}</span>
            </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  host.innerHTML = `
    <div class="autopsy-stat-cards">
      <div class="autopsy-mini-stat">
        <small>${t('autopsy.primaryObstacle')}</small>
        ${primaryObstacleHtml}
      </div>
      <div class="autopsy-mini-stat">
        <small>${t('autopsy.intentionalRest')}</small>
        <strong>☕ ${analysis.skippedCount}</strong>
        <small style="text-transform:none;letter-spacing:normal;color:var(--muted)">${t('autopsy.streaksPreserved')}</small>
      </div>
      <div class="autopsy-mini-stat">
        <small>${t('autopsy.unresolvedMisses')}</small>
        <strong>⚡ ${analysis.missedCount}</strong>
        <small style="text-transform:none;letter-spacing:normal;color:var(--muted)">${t('autopsy.last30Days')}</small>
      </div>
    </div>

    <div>
      <div class="autopsy-section-title" style="margin-bottom:10px">${t('autopsy.obstacleDist')}</div>
      ${breakdownHtml}
    </div>

    ${recsHtml}
    ${logHtml}
  `;
}

function renderResilienceBreakdown() {
  const host = $('#resilience-insights-card');
  if (!host) return;
  const metrics = calculateResilienceMetrics(state);
  const total = metrics.totalCompletions;
  const stdPct = total ? Math.round((metrics.standardCount / total) * 100) : (metrics.standardCount > 0 ? 100 : 0);
  const microPct = total ? Math.round((metrics.microCount / total) * 100) : 0;
  const repPct = total ? Math.max(0, 100 - stdPct - microPct) : 0;
  const circumference = Math.round(2 * Math.PI * 40 * 10) / 10;
  const strokeOffset = Math.round((circumference - (circumference * Math.min(100, Math.max(0, metrics.resilienceRatio))) / 100) * 10) / 10;

  const tagline = metrics.resilienceRatio >= 25 ? t('insights.resilienceTaglineHigh') : metrics.totalCompletions > 0 ? t('insights.resilienceTaglineMid') : t('insights.resilienceTaglineReady');

  host.innerHTML = `
    <div class="resilience-dashboard-card">
      <!-- Top Hero Banner: Score Ring & Shield Inventory -->
      <div class="resilience-hero-banner">
        <div class="resilience-hero-left">
          <div class="resilience-gauge-wrap">
            <svg class="resilience-gauge-svg" viewBox="0 0 100 100" aria-hidden="true">
              <defs>
                <linearGradient id="resilienceGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#22c55e" />
                  <stop offset="50%" stop-color="#3b82f6" />
                  <stop offset="100%" stop-color="#8b5cf6" />
                </linearGradient>
              </defs>
              <circle class="gauge-bg" cx="50" cy="50" r="40" />
              <circle class="gauge-fill" cx="50" cy="50" r="40" style="stroke-dasharray: ${circumference}; stroke-dashoffset: ${strokeOffset};" />
            </svg>
            <div class="gauge-center">
              <span class="gauge-value">${metrics.resilienceRatio}<sup>%</sup></span>
              <span class="gauge-sub">${t('insights.resilienceScore')}</span>
            </div>
          </div>
          <div class="resilience-hero-info">
            <div class="resilience-hero-tag">
              <span class="shield-pulse-dot"></span>
              <span>${t('insights.resilienceTag')}</span>
            </div>
            <h3>${tagline}</h3>
            <p>${t('insights.resilienceExplanation')}</p>
          </div>
        </div>

        <div class="resilience-shield-inventory">
          <div class="inventory-head">
            <span class="inventory-title">${t('insights.shieldsInventory')}</span>
            <span class="inventory-count">${t('insights.readyShieldsCount', { available: metrics.availableShields, max: metrics.maxShields })}</span>
          </div>
          <div class="shield-token-track">
            ${Array.from({ length: metrics.maxShields }, (_, i) => {
              const isFilled = i < metrics.availableShields;
              const titleStr = isFilled ? t('insights.shieldReady') : t('insights.shieldEmpty');
              const labelStr = isFilled ? t('insights.shieldLabelReady') : t('insights.shieldLabelEmpty');
              return `<div class="shield-token-pill ${isFilled ? 'is-active' : 'is-empty'}" title="${titleStr}">
                <span class="shield-icon">${isFilled ? '🛡️' : '⚪'}</span>
                <span class="shield-label">${labelStr}</span>
              </div>`;
            }).join('')}
          </div>
          <div class="inventory-hint">${t('insights.shieldHint')}</div>
        </div>
      </div>

      <!-- 3 Visual Metric Tiles -->
      <div class="resilience-stat-cards-grid">
        <div class="resilience-stat-box card-standard">
          <div class="stat-box-icon mint-glow">✓</div>
          <div class="stat-box-body">
            <div class="stat-box-top">
              <span class="stat-box-title">${t('insights.statBoxStandard')}</span>
              <span class="stat-box-pct mint">${stdPct}%</span>
            </div>
            <div class="stat-box-number">
              <strong>${metrics.standardCount}</strong>
              <small>${t('insights.statBoxCompletions')}</small>
            </div>
            <div class="stat-box-bar">
              <div class="bar-fill mint" style="width: ${Math.max(6, stdPct)}%"></div>
            </div>
            <span class="stat-box-desc">${t('insights.statBoxStandardDesc')}</span>
          </div>
        </div>

        <div class="resilience-stat-box card-micro">
          <div class="stat-box-icon amber-glow">⚡</div>
          <div class="stat-box-body">
            <div class="stat-box-top">
              <span class="stat-box-title">${t('insights.statBoxMicro')}</span>
              <span class="stat-box-pct amber">${microPct}%</span>
            </div>
            <div class="stat-box-number">
              <strong>${metrics.microCount}</strong>
              <small>${t('insights.statBoxMicroUnit')}</small>
            </div>
            <div class="stat-box-bar">
              <div class="bar-fill amber" style="width: ${Math.max(6, microPct)}%"></div>
            </div>
            <span class="stat-box-desc">${t('insights.statBoxMicroDesc')}</span>
          </div>
        </div>

        <div class="resilience-stat-box card-repaired">
          <div class="stat-box-icon indigo-glow">🔧</div>
          <div class="stat-box-body">
            <div class="stat-box-top">
              <span class="stat-box-title">${t('insights.statBoxRepaired')}</span>
              <span class="stat-box-pct indigo">${repPct}%</span>
            </div>
            <div class="stat-box-number">
              <strong>${metrics.repairedCount}</strong>
              <small>${t('insights.statBoxRepairedUnit')}</small>
            </div>
            <div class="stat-box-bar">
              <div class="bar-fill indigo" style="width: ${Math.max(6, repPct)}%"></div>
            </div>
            <span class="stat-box-desc">${t('insights.statBoxRepairedDesc')}</span>
          </div>
        </div>
      </div>

      <!-- Multi-segment Spectrum Track -->
      <div class="resilience-spectrum-panel">
        <div class="spectrum-header">
          <div class="spectrum-title-wrap">
            <span class="spectrum-dot"></span>
            <strong>${t('insights.spectrumTitle')}</strong>
          </div>
          <span class="spectrum-total">${t('insights.spectrumTotal', { count: metrics.totalCompletions })}</span>
        </div>

        <div class="spectrum-track-wrap">
          <div class="spectrum-track">
            ${total === 0 ? `<div class="spectrum-seg seg-empty" style="width:100%"><span>${t('insights.spectrumEmpty')}</span></div>` : `
              <div class="spectrum-seg seg-standard" style="width: ${stdPct}%" title="${t('insights.distStandard')}: ${metrics.standardCount} (${stdPct}%)">
                ${stdPct >= 18 ? `<span>${stdPct}% ${t('insights.distStandard')}</span>` : ''}
              </div>
              <div class="spectrum-seg seg-micro" style="width: ${microPct}%" title="${t('insights.distMicro')}: ${metrics.microCount} (${microPct}%)">
                ${microPct >= 18 ? `<span>${microPct}% ${t('insights.distMicro')}</span>` : ''}
              </div>
              <div class="spectrum-seg seg-repaired" style="width: ${repPct}%" title="${t('insights.distRepaired')}: ${metrics.repairedCount} (${repPct}%)">
                ${repPct >= 18 ? `<span>${repPct}% ${t('insights.distRepaired')}</span>` : ''}
              </div>
            `}
          </div>
        </div>

        <div class="spectrum-legend-chips">
          <div class="legend-chip chip-standard">
            <span class="chip-dot"></span>
            <span class="chip-label">${t('insights.legendStandard', { count: metrics.standardCount })}</span>
          </div>
          <div class="legend-chip chip-micro">
            <span class="chip-dot"></span>
            <span class="chip-label">${t('insights.legendMicro', { count: metrics.microCount })}</span>
          </div>
          <div class="legend-chip chip-repaired">
            <span class="chip-dot"></span>
            <span class="chip-label">${t('insights.legendRepaired', { count: metrics.repairedCount })}</span>
          </div>
          <div class="legend-chip chip-shielded">
            <span class="chip-dot"></span>
            <span class="chip-label">${t('insights.legendShields', { available: metrics.availableShields, max: metrics.maxShields })}</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderActiveChainFlow() {
  const container = $('#active-chain-container');
  if (!container) return;
  const chain = getActiveHabitChain(state, dayKey);
  if (!chain || !Array.isArray(chain.steps) || chain.steps.length === 0) {
    container.innerHTML = '';
    return;
  }

  const stepsHtml = chain.steps.map((step) => {
    const isDone = step.isDone;
    const isCurrent = step.isCurrent;
    const statusClass = isDone ? 'is-done' : isCurrent ? 'is-current' : 'is-waiting';
    const tagClass = isDone ? 'tag-done' : isCurrent ? 'tag-next' : 'tag-waiting';
    const tagText = isDone ? t('chain.done') : isCurrent ? t('chain.nextUp') : t('chain.waiting');
    const numDisplay = isDone ? '✓' : (step.stepIndex + 1);

    return `
      <div class="chain-step ${statusClass}" data-chain-habit="${safeText(step.habitId)}" title="${isDone ? 'Completed! Click to review' : isCurrent ? 'Next in flow! Click to complete' : 'Waiting on previous steps'}">
        <div class="chain-step-top">
          <span class="step-num-pill">${numDisplay}</span>
          <span class="step-status-tag ${tagClass}">${tagText}</span>
        </div>
        <div class="chain-step-body">
          <span class="chain-step-emoji">${step.emoji || '✨'}</span>
          <span class="chain-step-name">${safeText(step.name)}</span>
        </div>
        <div class="chain-step-cue" title="${safeText(step.cueText)}">
          ${safeText(step.cueText)}
        </div>
      </div>
    `;
  }).join('');

  const comboHtml = chain.isComplete ? `
    <div class="chain-combo-banner">
      <div class="chain-combo-text">
        <span style="font-size:1.4rem;">🎉</span>
        <div>
          <strong>${t('chain.comboTitle')}</strong>
          <div style="font-size:0.8rem;opacity:0.9;">${t('chain.comboDesc')}</div>
        </div>
      </div>
      <span class="chain-combo-badge">${t('chain.comboBadge')}</span>
    </div>
  ` : '';

  container.innerHTML = `
    <article class="active-chain-card">
      <div class="chain-card-header">
        <div class="chain-title-group">
          <span class="chain-badge">🔗 ${t('habits.chainTag')}</span>
          <span class="chain-routine-name">${safeText(chain.routineName || 'Daily Flow')}</span>
        </div>
        <span class="chain-progress-pill">${chain.completedSteps} of ${chain.totalSteps} completed (${chain.completionPercent}%)</span>
      </div>
      <div class="chain-progress-rail">
        <div class="chain-progress-bar" style="width: ${chain.completionPercent}%;"></div>
      </div>
      <div class="chain-steps-flow">
        ${stepsHtml}
      </div>
      ${comboHtml}
    </article>
  `;
}

function renderCorrelationInsights() {
  const container = $('#correlation-insights-card');
  if (!container) return;

  const analysis = analyzeHabitCorrelations(state, dayKey);

  if (analysis.totalAnalyzedDays < 2) {
    container.innerHTML = `
      <div class="empty-habits" style="padding:1.5rem;text-align:center;">
        <span style="font-size:2rem;display:block;margin-bottom:0.5rem;">📊</span>
        <strong>${t('insights.emptySynergyTitle')}</strong>
        <p>${t('insights.emptySynergyDesc')}</p>
      </div>
    `;
    return;
  }

  // Keystone Habit Hero Card
  let keystoneHtml = '';
  if (analysis.keystoneHabit) {
    const kh = analysis.keystoneHabit;
    const liftSign = kh.liftPercentage >= 0 ? '+' : '';
    keystoneHtml = `
      <article class="keystone-hero-card">
        <span class="keystone-badge-tag">👑 ${t('insights.keystoneFound')}</span>
        <div class="keystone-content-grid">
          <div class="keystone-avatar-box">
            ${kh.emoji || '⭐'}
          </div>
          <div class="keystone-details">
            <h3>${safeText(kh.name)}</h3>
            <div class="keystone-metric-row">
              <span class="keystone-lift-pill">⚡ ${t('insights.keystoneLift', { lift: `${liftSign}${kh.liftPercentage}` })}</span>
              <span style="font-size:0.82rem;font-weight:600;color:var(--text-secondary);">${t('insights.keystoneDays', { done: kh.completedDays, total: kh.totalScheduledDays })}</span>
            </div>
            <p class="keystone-explanation">
              ${t('insights.keystoneExpl', { name: safeText(kh.name), rateWhenDone: kh.liftRateWhenDone, rateWhenMissed: kh.liftRateWhenMissed })}
            </p>
          </div>
        </div>
      </article>
    `;
  } else {
    keystoneHtml = `
      <div class="empty-habits" style="padding:1rem;">
        <span>🌱</span>
        <p>${t('insights.emptySynergyDesc')}</p>
      </div>
    `;
  }

  // Pairwise Synergy Cards
  let synergiesHtml = '';
  if (analysis.topSynergies.length > 0) {
    const cards = analysis.topSynergies.slice(0, 4).map((syn) => {
      return `
        <div class="synergy-card">
          <div class="synergy-card-flow">
            <div class="synergy-node"><span>${syn.habitA.emoji || '✨'}</span><span>${safeText(syn.habitA.name)}</span></div>
            <span class="synergy-arrow">➔</span>
            <div class="synergy-node"><span>${syn.habitB.emoji || '✨'}</span><span>${safeText(syn.habitB.name)}</span></div>
          </div>
          <span class="synergy-boost-badge">${t('insights.synergyBoost', { boost: syn.synergyBoostPercent })}</span>
          <p class="synergy-description">
            ${t('insights.synergyTrigger', { trigger: safeText(syn.habitA.name), target: safeText(syn.habitB.name), prob: syn.probGivenA, boost: syn.synergyBoostPercent })}
          </p>
        </div>
      `;
    }).join('');

    synergiesHtml = `
      <div>
        <h3 style="font-size:1.05rem;font-weight:700;margin-bottom:0.75rem;color:var(--text-primary);">🔗 ${t('insights.synergiesTitle')}</h3>
        <div class="synergy-cards-grid">
          ${cards}
        </div>
      </div>
    `;
  }

  // Mood Resilience Matrix
  let moodHtml = '';
  const mc = analysis.moodCorrelations;
  if (mc.greatMoodDays > 0 || mc.goodMoodDays > 0 || mc.okayMoodDays > 0 || mc.lowMoodDays > 0) {
    const bulletproofList = analysis.bulletproofHabits.length > 0
      ? analysis.bulletproofHabits.map((h) => `<b>${h.emoji || '✨'} ${safeText(h.name)}</b> (${h.lowMoodRate}%)`).join(', ')
      : t('insights.bulletproofEmpty');

    moodHtml = `
      <article class="mood-correlation-card">
        <div>
          <h3 style="font-size:1.05rem;font-weight:700;margin-bottom:0.25rem;color:var(--text-primary);">🧠 ${t('insights.moodTitle')}</h3>
          <p style="font-size:0.82rem;color:var(--text-secondary);margin:0;">${isViLang() ? 'Cách tỷ lệ hoàn thành thói quen biến đổi theo tâm trạng nhật ký.' : 'How your habit execution shifts based on journal reflections.'}</p>
        </div>
        <div class="mood-rates-grid">
          <div class="mood-rate-box">
            <span class="mood-box-emoji">🤩</span>
            <span class="mood-box-title">${t('journal.moodGreat')}</span>
            <strong class="mood-box-val">${mc.rates.Great}%</strong>
            <small style="color:var(--muted);">${mc.greatMoodDays} ${t('overview.days')}</small>
          </div>
          <div class="mood-rate-box">
            <span class="mood-box-emoji">😊</span>
            <span class="mood-box-title">${t('journal.moodGood')}</span>
            <strong class="mood-box-val">${mc.rates.Good}%</strong>
            <small style="color:var(--muted);">${mc.goodMoodDays} ${t('overview.days')}</small>
          </div>
          <div class="mood-rate-box">
            <span class="mood-box-emoji">😐</span>
            <span class="mood-box-title">${t('journal.moodOkay')}</span>
            <strong class="mood-box-val">${mc.rates.Okay}%</strong>
            <small style="color:var(--muted);">${mc.okayMoodDays} ${t('overview.days')}</small>
          </div>
          <div class="mood-rate-box">
            <span class="mood-box-emoji">🌧️</span>
            <span class="mood-box-title">${t('journal.moodLow')}</span>
            <strong class="mood-box-val">${mc.rates.Low}%</strong>
            <small style="color:var(--muted);">${mc.lowMoodDays} ${t('overview.days')}</small>
          </div>
        </div>
        <div class="bulletproof-habits-callout">
          <span class="bulletproof-icon">🛡️</span>
          <div class="bulletproof-text">
            <h4>${t('insights.bulletproofTitle')}</h4>
            <p>${bulletproofList}</p>
          </div>
        </div>
      </article>
    `;
  }

  container.innerHTML = `
    <div class="correlation-section">
      ${keystoneHtml}
      ${synergiesHtml}
      ${moodHtml}
    </div>
  `;
}

function renderShieldWidget() {
  const container = $('#streak-shield-container');
  if (!container) return;
  const settings = getStreakInsuranceSettings(state);
  const available = settings.availableShields;
  const max = settings.maxShields;
  const tokens = [];
  for (let i = 0; i < max; i++) {
    const isFull = i < available;
    const tokenTitle = isFull ? t('shield.tokenAvailable') : t('shield.tokenUsed');
    tokens.push(`<span class="shield-token ${isFull ? 'is-available' : 'is-used'}" title="${tokenTitle}">${isFull ? '🛡️' : '⚪'}</span>`);
  }
  container.innerHTML = `
    <div class="streak-shield-widget" title="${t('shield.desc')}">
      <span class="shield-icon" aria-hidden="true">🛡️</span>
      <div class="shield-info">
        <strong>${t('shield.title')}</strong>
        <small>${t('shield.ready', { available, max })}</small>
      </div>
      <div class="shield-tokens-row">${tokens.join('')}</div>
    </div>
  `;
}

function renderHabitDebtAlert() {
  const container = $('#habit-debt-container');
  if (!container) return;
  const debts = getHabitDebts(state, dayKey);
  if (!debts.length) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `
    <div class="habit-debt-alert">
      <div class="debt-alert-main">
        <span class="debt-icon" aria-hidden="true">🚨</span>
        <div class="debt-alert-texts">
          <strong>${t('debt.alertTitle', { count: debts.length })}</strong>
          <p>${t('debt.alertDesc')}</p>
        </div>
      </div>
      <div class="debt-alert-actions">
        <button type="button" class="debt-open-btn" id="open-debt-dialog-btn" aria-label="${t('debt.repairBtn', { count: debts.length })}">
          <span class="debt-open-icon">⚡</span>
          <span>${t('debt.repairBtn', { count: debts.length })}</span>
        </button>
      </div>
    </div>
  `;
  $('#open-debt-dialog-btn')?.addEventListener('click', () => openDebtDialog());
}

const debtDialog = $('#habit-debt-dialog');
function openDebtDialog() {
  if (!debtDialog) return;
  const debts = getHabitDebts(state, dayKey);
  const listEl = $('#debt-items-list');
  const settings = getStreakInsuranceSettings(state.settings);
  if (!debts.length) {
    listEl.innerHTML = `<div class="empty-habits"><span>🛡️</span><strong>${t('debt.emptyTitle')}</strong><p>${t('debt.emptyDesc')}</p></div>`;
  } else {
    listEl.innerHTML = debts.map((debt) => {
      const habit = debt.habit;
      const canShield = settings.availableShields > 0;
      const category = safeText(habit.category || 'lifestyle');
      const dateFormatted = window.HabitualI18n ? window.HabitualI18n.formatDate(new Date(`${debt.date}T12:00:00Z`), { weekday: 'short', month: 'short', day: 'numeric' }) : new Date(`${debt.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      const microDesc = habit.microGoal ? safeText(habit.microGoal) : safeText(habit.goal || 'Complete habit');
      return `
        <article class="debt-item-card">
          <div class="debt-item-header">
            <div style="display:flex;align-items:center;gap:10px">
              <span class="habit-emoji" style="background:${categoryColors[category] || '#f2f1eb'}">${categoryIcons[category] || '✨'}</span>
              <div>
                <strong>${safeText(habit.name)}</strong>
                <small style="display:block;color:var(--muted)">${t('debt.missedOn', { date: dateFormatted })}</small>
              </div>
            </div>
            <span class="debt-timer-badge">⏳ ${t('debt.timeLeft', { hours: debt.hoursRemaining })}</span>
          </div>
          <div class="debt-item-body">
            <div class="debt-option-row">
              <div class="debt-option-texts">
                <strong>${t('debt.applyShieldTitle')}</strong>
                <p>${t('debt.applyShieldDesc', { count: settings.availableShields })}</p>
              </div>
              <button type="button" class="debt-action-btn shield-btn" data-debt-shield="${safeText(habit.id)}" data-debt-date="${safeText(debt.date)}" ${canShield ? '' : `disabled title="${t('shield.tokenUsed')}"`}>
                ${t('debt.useShieldBtn')}
              </button>
            </div>
            <div class="debt-option-row">
              <div class="debt-option-texts">
                <strong>${t('debt.challengeTitle')}</strong>
                <p>${t('debt.challengeDesc', { micro: microDesc })}</p>
              </div>
              <button type="button" class="debt-action-btn redeem-btn" data-debt-redeem="${safeText(habit.id)}" data-debt-date="${safeText(debt.date)}">
                ${t('debt.redeemNowBtn')}
              </button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }
  debtDialog.showModal();
}

const JOURNAL_PROMPTS = [
  { category: 'GRATITUDE & REFLECTION', categoryVi: 'BIẾT ƠN & SUY NGẪM', question: 'What’s one small thing you did for yourself today?', questionVi: 'Điều nhỏ bé nào bạn đã làm cho bản thân hôm nay?', hint: 'You don’t need the perfect words. Just start where you are.', hintVi: 'Không cần lời văn trau chuốt. Hãy cứ bắt đầu tự nhiên.' },
  { category: 'DAILY WINS', categoryVi: 'CHIẾN THẮNG TRONG NGÀY', question: 'What felt effortless or unexpectedly satisfying today?', questionVi: 'Điều gì hôm nay diễn ra nhẹ nhàng hoặc khiến bạn bất ngờ hài lòng?', hint: 'Even finishing a warm cup of tea or sending an email counts.', hintVi: 'Kể cả việc thưởng thức trọn vẹn tách trà ấm hay gửi xong một email.' },
  { category: 'MINDFULNESS', categoryVi: 'TỈNH THỨC', question: 'What sounds, sights, or sensations stood out to you today?', questionVi: 'Âm thanh, hình ảnh hay cảm xúc nào đọng lại sâu sắc nhất hôm nay?', hint: 'Anchoring in physical details brings peace to a busy mind.', hintVi: 'Neo mình vào những chi tiết thực tại mang lại sự an yên cho tâm trí.' },
  { category: 'GROWTH & RESILIENCE', categoryVi: 'TRƯỞNG THÀNH & KIÊN CƯỜNG', question: 'What challenged your patience or focus, and how did you meet it?', questionVi: 'Điều gì đã thử thách sự kiên nhẫn của bạn và bạn đã đón nhận nó thế nào?', hint: 'Notice your inner response without judging yourself.', hintVi: 'Lắng nghe phản ứng bên trong mà không hề phán xét bản thân.' },
  { category: 'RELATIONSHIPS', categoryVi: 'KẾT NỐI & TÌNH CẢM', question: 'Who made you smile or feel understood recently?', questionVi: 'Ai đã mang lại cho bạn nụ cười hay cảm giác được thấu hiểu gần đây?', hint: 'A moment of shared warmth is worth recording.', hintVi: 'Một khoảnh khắc sẻ chia ấm áp rất đáng để lưu giữ.' },
  { category: 'EVENING RESET', categoryVi: 'LẮNG ĐỌNG BUỔI TỐI', question: 'What is one thought or worry you can safely put down until tomorrow?', questionVi: 'Mối bận tâm nào bạn có thể yên tâm gác lại cho đến ngày mai?', hint: 'Give yourself permission to rest.', hintVi: 'Hãy cho phép bản thân được nghỉ ngơi trọn vẹn.' },
  { category: 'VALUES & DIRECTION', categoryVi: 'GIÁ TRỊ & HƯỚNG ĐI', question: 'Which habit today made you feel most connected to your true priorities?', questionVi: 'Thói quen nào hôm nay giúp bạn gắn kết nhất với mục tiêu thực sự?', hint: 'Rhythm is built one intentional choice at a time.', hintVi: 'Nhịp sống bền vững được dệt nên từ từng lựa chọn có chủ đích.' },
  { category: 'CURIOSITY', categoryVi: 'TÒ MÒ & KHÁM PHÁ', question: 'What is something new you learned or noticed about yourself this week?', questionVi: 'Điều mới mẻ nào bạn nhận ra về bản thân trong tuần này?', hint: 'Curiosity turns everyday routines into discoveries.', hintVi: 'Sự hiếu kỳ biến những thói quen bình dị thành những phát kiến thú vị.' }
];

let journalEditingDate = null;
let journalPromptIndex = 0;
let journalSearchQuery = '';
let journalMoodFilter = 'all';

function calculateJournalStreak() {
  if (!state.entries || !state.entries.length) return 0;
  const dates = new Set(state.entries.filter((e) => e && (e.note?.trim() || e.mood)).map((e) => e.date));
  let count = 0;
  const cursor = new Date();
  const todayStr = cursor.toISOString().slice(0, 10);
  if (!dates.has(todayStr)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (true) {
    const key = cursor.toISOString().slice(0, 10);
    if (dates.has(key)) {
      count++;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }
  return count;
}

function getJournalStats() {
  const total = (state.entries || []).length;
  const streak = calculateJournalStreak();
  const moodCounts = { Great: 0, Good: 0, Okay: 0, Low: 0 };
  let totalWords = 0;
  (state.entries || []).forEach((e) => {
    if (e.mood && moodCounts[e.mood] !== undefined) moodCounts[e.mood]++;
    if (e.note) totalWords += e.note.trim().split(/\s+/).filter(Boolean).length;
  });
  let topMood = t('journal.noMoodYet');
  let maxCount = 0;
  const moodLabels = {
    Great: `☀ ${t('journal.mood.great')}`,
    Good: `☺ ${t('journal.mood.good')}`,
    Okay: `◡ ${t('journal.mood.okay')}`,
    Low: `☁ ${t('journal.mood.low')}`
  };
  for (const [mood, count] of Object.entries(moodCounts)) {
    if (count > maxCount) {
      maxCount = count;
      topMood = moodLabels[mood];
    }
  }
  return { total, streak, topMood, totalWords };
}

function updateJournalCounters() {
  const note = $('#journal-note');
  if (!note) return;
  const val = note.value || '';
  const words = val.trim() ? val.trim().split(/\s+/).filter(Boolean).length : 0;
  const wordEl = $('#journal-word-count');
  if (wordEl) wordEl.textContent = t('journal.wordsCount', { count: words });
  const charEl = $('#journal-char-count');
  if (charEl) charEl.textContent = `${val.length}/1200`;
}

function updateSelectedMoodLabel(mood) {
  const moodLabel = $('#selected-mood');
  const moodDesc = $('#selected-mood-desc');
  if (moodLabel) moodLabel.textContent = mood ? t(`journal.mood.${mood.toLowerCase()}`) : t('journal.noMoodSelected');
  if (moodDesc) {
    const descMap = {
      Great: t('journal.moodDesc.great'),
      Good: t('journal.moodDesc.good'),
      Okay: t('journal.moodDesc.okay'),
      Low: t('journal.moodDesc.low')
    };
    moodDesc.textContent = mood ? (descMap[mood] || mood) : t('journal.noMoodSelected');
  }
  document.querySelectorAll('[data-mood]').forEach((button) => {
    button.classList.toggle('selected', button.dataset.mood === mood);
  });
}

function renderJournalTimeline() {
  const host = $('#journal-entries');
  if (!host) return;

  const query = (journalSearchQuery || '').trim().toLowerCase();
  const moodFilter = journalMoodFilter || 'all';

  let list = [...(state.entries || [])].sort((a, b) => b.date.localeCompare(a.date));

  if (moodFilter !== 'all') {
    list = list.filter((e) => e.mood === moodFilter);
  }

  if (query) {
    list = list.filter((e) => {
      const matchNote = (e.note || '').toLowerCase().includes(query);
      const matchMood = (e.mood || '').toLowerCase().includes(query);
      const matchDate = (e.date || '').includes(query);
      return matchNote || matchMood || matchDate;
    });
  }

  const countEl = $('#journal-count');
  if (countEl) {
    const total = (state.entries || []).length;
    if (list.length === total) {
      countEl.textContent = t('journal.reflectionsCount', { count: total });
    } else {
      countEl.textContent = t('journal.showingCount', { current: list.length, total });
    }
  }

  if (!list.length) {
    if (query || moodFilter !== 'all') {
      host.innerHTML = `
        <div class="journal-empty-state">
          <div class="empty-state-icon" aria-hidden="true">⌕</div>
          <strong>${t('journal.emptySearchTitle')}</strong>
          <p>${t('journal.emptySearchSub')}</p>
          <button type="button" class="empty-state-cta" id="clear-journal-filters">${t('journal.clearFilters')}</button>
        </div>
      `;
      $('#clear-journal-filters')?.addEventListener('click', () => {
        journalSearchQuery = '';
        journalMoodFilter = 'all';
        const searchInput = $('#journal-search-input');
        if (searchInput) searchInput.value = '';
        document.querySelectorAll('.mood-filter-tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.filterMood === 'all'));
        renderJournalTimeline();
      });
      return;
    }

    host.innerHTML = `
      <div class="journal-empty-state">
        <div class="empty-state-icon" aria-hidden="true">✍</div>
        <strong>${t('journal.emptyHomeTitle')}</strong>
        <p>${t('journal.emptyHomeSub')}</p>
        <button type="button" class="empty-state-cta" id="start-first-journal-entry">${t('journal.writeTodayReflection')} <span>→</span></button>
      </div>
    `;
    $('#start-first-journal-entry')?.addEventListener('click', () => {
      $('#journal-note')?.focus();
      $('#journal-compose-card')?.scrollIntoView({ behavior: 'smooth' });
    });
    return;
  }

  // Group by Month & Year
  const groups = new Map();
  const loc = isViLang() ? 'vi-VN' : 'en-US';
  list.forEach((entry) => {
    const d = new Date(`${entry.date}T12:00:00`);
    const groupKey = d.toLocaleDateString(loc, { month: 'long', year: 'numeric' });
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(entry);
  });

  const moodEmojis = { Great: '☀', Good: '☺', Okay: '◡', Low: '☁' };

  let html = '';
  groups.forEach((entriesInGroup, groupTitle) => {
    html += `
      <div class="timeline-month-group">
        <div class="timeline-month-label">${safeText(groupTitle)} · ${t('journal.reflectionsCount', { count: entriesInGroup.length })}</div>
        <div class="timeline-month-cards">
          ${entriesInGroup.map((entry) => {
            const dateObj = new Date(`${entry.date}T12:00:00`);
            const dayNum = dateObj.toLocaleDateString(loc, { day: '2-digit' });
            const monthShort = dateObj.toLocaleDateString(loc, { month: 'short' });
            const weekday = dateObj.toLocaleDateString(loc, { weekday: 'short' });
            const isToday = entry.date === dayKey;
            const words = (entry.note || '').trim().split(/\s+/).filter(Boolean).length;
            const readTime = Math.max(1, Math.ceil(words / 180));
            const emoji = moodEmojis[entry.mood] || '✦';

            return `
              <article class="journal-entry-card ${isToday ? 'is-today' : ''}" data-entry-date="${safeText(entry.date)}">
                <div class="entry-card-left">
                  <span class="entry-card-day">${dayNum}</span>
                  <span class="entry-card-month">${monthShort}</span>
                  <span class="entry-card-weekday">${weekday}</span>
                  ${isToday ? `<span class="entry-card-today-pill">${t('journal.todayPill')}</span>` : ''}
                </div>
                <div class="entry-card-right">
                  <div class="entry-card-head">
                    <div class="entry-card-pills">
                      ${entry.mood ? `<span class="entry-card-mood" data-mood="${safeText(entry.mood)}"><span aria-hidden="true">${emoji}</span> ${safeText(t(`journal.mood.${entry.mood.toLowerCase()}`))}</span>` : ''}
                      <span class="entry-card-reading">${t('journal.wordsCount', { count: words })} · ${t('journal.minRead', { readTime })}</span>
                    </div>
                    <div class="entry-card-actions">
                      <button type="button" class="card-action-btn" data-edit-entry="${safeText(entry.date)}" title="${t('journal.editReflection')}" aria-label="${t('journal.editReflection')}">✎</button>
                      <button type="button" class="card-action-btn" data-copy-entry="${safeText(entry.date)}" title="${t('journal.copyReflection')}" aria-label="${t('journal.copyReflection')}">📋</button>
                      <button type="button" class="card-action-btn is-delete" data-delete-entry="${safeText(entry.date)}" title="${t('journal.deleteReflection')}" aria-label="${t('journal.deleteReflection')}">🗑</button>
                    </div>
                  </div>
                  <p class="entry-card-note">${safeText(entry.note || t('journal.defaultNotePlaceholder'))}</p>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    `;
  });

  host.innerHTML = html;
}

function renderJournal() {
  const note = $('#journal-note');
  if (!note) return;

  const stats = getJournalStats();
  const streakEl = $('#journal-streak-count');
  if (streakEl) streakEl.textContent = stats.streak;
  const totalEl = $('#journal-total-count');
  if (totalEl) totalEl.textContent = stats.total;
  const topMoodEl = $('#journal-top-mood');
  if (topMoodEl) topMoodEl.textContent = stats.topMood;

  // Prompt assistant card
  const prompt = JOURNAL_PROMPTS[journalPromptIndex % JOURNAL_PROMPTS.length];
  const catEl = $('#prompt-category');
  if (catEl) catEl.textContent = isViLang() ? prompt.categoryVi : prompt.category;
  const qEl = $('#prompt-question');
  if (qEl) qEl.textContent = isViLang() ? prompt.questionVi : prompt.question;
  const hintEl = $('#prompt-hint');
  if (hintEl) hintEl.textContent = isViLang() ? prompt.hintVi : prompt.hint;

  // Compose mode (today vs past date)
  const isPastEdit = Boolean(journalEditingDate && journalEditingDate !== dayKey);
  const targetDateKey = isPastEdit ? journalEditingDate : dayKey;
  const targetEntry = state.entries.find((entry) => entry.date === targetDateKey);
  const draft = (!isPastEdit && state.journalDraft?.date === dayKey) ? state.journalDraft : null;

  pendingMood = isPastEdit ? (targetEntry?.mood ?? '') : (draft?.mood ?? targetEntry?.mood ?? '');
  note.value = isPastEdit ? (targetEntry?.note ?? '') : (draft?.note ?? targetEntry?.note ?? '');

  const dateHeading = $('#journal-date');
  const dateSub = $('#compose-date-sub');
  const dateIcon = $('#compose-date-icon');
  const statusBadge = $('#compose-status-badge');
  const cancelBtn = $('#compose-cancel-btn');
  const loc = isViLang() ? 'vi-VN' : 'en-US';

  if (isPastEdit) {
    const pastObj = new Date(`${journalEditingDate}T12:00:00`);
    if (dateHeading) dateHeading.textContent = pastObj.toLocaleDateString(loc, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    if (dateSub) dateSub.textContent = t('journal.editingPastSub');
    if (dateIcon) dateIcon.textContent = '✎';
    if (statusBadge) {
      statusBadge.textContent = t('journal.editingPastBadge');
      statusBadge.className = 'compose-status-badge is-editing-past';
    }
    if (cancelBtn) cancelBtn.hidden = false;
  } else {
    if (dateHeading) dateHeading.textContent = today.toLocaleDateString(loc, { weekday: 'long', month: 'long', day: 'numeric' });
    if (dateSub) dateSub.textContent = t('journal.dailyReflectionSub');
    const hour = new Date().getHours();
    if (dateIcon) dateIcon.textContent = hour >= 18 || hour < 5 ? '☾' : hour < 12 ? '☀' : '☼';
    if (statusBadge) {
      if (targetEntry) {
        statusBadge.textContent = t('journal.statusSaved');
        statusBadge.className = 'compose-status-badge is-saved';
      } else if (draft?.note || draft?.mood) {
        statusBadge.textContent = t('journal.statusDraft');
        statusBadge.className = 'compose-status-badge';
      } else {
        statusBadge.textContent = t('journal.statusReady');
        statusBadge.className = 'compose-status-badge';
      }
    }
    if (cancelBtn) cancelBtn.hidden = true;
  }

  updateSelectedMoodLabel(pendingMood);
  updateJournalCounters();
  renderJournalTimeline();
}

function showPage(pageName) {
  let cleanPage = pageName;
  let targetTab = null;
  if (pageName && pageName.includes('?')) {
    const parts = pageName.split('?');
    cleanPage = parts[0];
    const params = new URLSearchParams(parts[1]);
    targetTab = params.get('tab');
  }
  if (pageName && pageName.startsWith('insights-')) {
    cleanPage = 'insights';
    targetTab = pageName.replace('insights-', '');
  }

  const validPages = ['overview', 'habits', 'insights', 'journal', 'settings'];
  const page = validPages.includes(cleanPage) ? cleanPage : 'overview';
  document.querySelectorAll('.page-view').forEach((view) => view.classList.toggle('active', view.dataset.view === page));
  document.querySelectorAll('.nav-item[data-page]').forEach((link) => link.classList.toggle('active', link.dataset.page === page));
  const labels = { overview: t('nav.overview'), habits: t('nav.habits'), insights: t('nav.insights'), journal: t('nav.journal'), settings: t('nav.settings') };
  $('#page-breadcrumb').textContent = labels[page];
  document.title = `${labels[page]} · Habitual`;

  if (page === 'insights' && targetTab) {
    switchInsightTab(targetTab, true);
  }
}

function applySettingsSearch(query) {
  const trimmed = (query || '').trim().toLowerCase();
  const layout = $('#settings-layout');
  const panelsHost = $('#settings-panels');
  const empty = $('#settings-search-empty');
  const term = $('#settings-search-term');

  if (!trimmed) {
    layout?.classList.remove('is-searching');
    panelsHost?.classList.remove('is-searching');
    if (empty) empty.hidden = true;
    document.querySelectorAll('.setting-item').forEach((el) => el.classList.remove('search-hit'));
    document.querySelectorAll('[data-settings-panel]').forEach((panel) => panel.classList.remove('has-match'));
    return;
  }

  layout?.classList.add('is-searching');
  panelsHost?.classList.add('is-searching');
  if (term) term.textContent = query.trim();

  let totalHits = 0;
  document.querySelectorAll('[data-settings-panel]').forEach((panel) => {
    let panelHits = 0;
    panel.querySelectorAll('.setting-item').forEach((item) => {
      const keywords = (item.dataset.keywords || '').toLowerCase();
      const text = (item.textContent || '').toLowerCase();
      const match = keywords.includes(trimmed) || text.includes(trimmed);
      item.classList.toggle('search-hit', match);
      if (match) {
        panelHits++;
        totalHits++;
      }
    });
    panel.classList.toggle('has-match', panelHits > 0);
  });

  if (empty) empty.hidden = totalHits > 0;
}

function populateTimezones() {
  const datalist = $('#timezone-options');
  if (!datalist || datalist.children.length > 0) return;
  const popular = [
    'Asia/Saigon', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Asia/Seoul', 'Asia/Hong_Kong',
    'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'America/New_York', 'America/Chicago',
    'America/Denver', 'America/Los_Angeles', 'Australia/Sydney', 'UTC'
  ];
  try {
    if (typeof Intl?.supportedValuesOf === 'function') {
      const all = Intl.supportedValuesOf('timeZone');
      datalist.innerHTML = all.map((tz) => `<option value="${safeText(tz)}"></option>`).join('');
      return;
    }
  } catch {}
  datalist.innerHTML = popular.map((tz) => `<option value="${safeText(tz)}"></option>`).join('');
}

document.querySelectorAll('[data-settings-tab]').forEach((button) => {
  button.addEventListener('click', () => {
    const searchInput = $('#settings-search');
    if (searchInput && searchInput.value) {
      searchInput.value = '';
      applySettingsSearch('');
    }
    document.querySelectorAll('[data-settings-tab]').forEach((tab) => {
      const active = tab === button;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.setAttribute('tabindex', active ? '0' : '-1');
    });
    document.querySelectorAll('[data-settings-panel]').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.settingsPanel === button.dataset.settingsTab);
    });
  });
});

const profileMenuButton = $('#profile-menu-button');
const profilePopover = $('#profile-popover');
function closeProfileMenu(returnFocus = false) {
  profilePopover.hidden = true;
  profileMenuButton.setAttribute('aria-expanded', 'false');
  if (returnFocus) profileMenuButton.focus();
}
profileMenuButton.addEventListener('click', () => {
  const opening = profilePopover.hidden;
  profilePopover.hidden = !opening;
  profileMenuButton.setAttribute('aria-expanded', String(opening));
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.profile-menu-wrap')) closeProfileMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !profilePopover.hidden) closeProfileMenu(true);
  if (profilePopover.hidden || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  const items = [...profilePopover.querySelectorAll('[role="menuitem"]')];
  const currentIndex = items.indexOf(document.activeElement);
  const direction = event.key === 'ArrowDown' ? 1 : -1;
  const nextIndex = currentIndex < 0 ? (direction > 0 ? 0 : items.length - 1) : (currentIndex + direction + items.length) % items.length;
  items[nextIndex].focus();
  event.preventDefault();
});
profileMenuButton.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown') return;
  profilePopover.querySelector('[role="menuitem"]')?.focus();
});
$('#profile-settings').addEventListener('click', () => {
  closeProfileMenu();
  document.querySelector('[data-page="settings"]').click();
});
$('#profile-signout').addEventListener('click', async () => {
  closeProfileMenu();
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem('habitual-offline-session-v1');
  navigateToLogin();
});
$('#profile-new-workspace').addEventListener('click', () => {
  closeProfileMenu();
  $('#create-workspace').click();
});
$('#profile-export').addEventListener('click', () => {
  closeProfileMenu();
  $('#export-data').click();
});
$('#profile-theme').addEventListener('click', () => {
  window.HabitualDisplay?.set({ followSystem: false });
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  renderSettings();
  persist();
  flashSaveState('Theme saved');
  showToast(`${state.settings.theme === 'dark' ? 'Dark' : 'Light'} appearance saved for this workspace.`);
});

$('#save-workspace-name')?.addEventListener('click', () => {
  const name = $('#workspace-name-setting').value.trim();
  if (!name) {
    showToast('Enter a name for this workspace first.');
    $('#workspace-name-setting').focus();
    return;
  }
  const current = workspaceStore.workspaces.find((workspace) => workspace.id === workspaceStore.activeId);
  const duplicate = workspaceStore.workspaces.some((workspace) => workspace.id !== current.id && workspace.name.toLowerCase() === name.toLowerCase());
  if (duplicate) {
    showToast('A workspace with that name already exists.');
    return;
  }
  current.name = name;
  renderWorkspaceSelect();
  renderWorkspaceList();
  persist();
  flashSaveState('Workspace name updated');
  showToast('Workspace name updated.');
});

$('#workspace-name-setting')?.addEventListener('input', (event) => {
  const counter = $('#workspace-name-counter');
  if (counter) counter.textContent = `${event.target.value.length}/28`;
});

$('#settings-workspace-list')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-switch-workspace]');
  if (button) switchWorkspace(button.dataset.switchWorkspace);
});

$('#settings-new-workspace')?.addEventListener('click', () => {
  $('#create-workspace')?.click();
});

$('#settings-signout')?.addEventListener('click', () => {
  $('#profile-signout')?.click();
});

$('#profile-name-setting')?.addEventListener('input', () => {
  const rawName = $('#profile-name-setting').value.trim() || 'Mika';
  const name = capitalizeFirstLetter(rawName);
  if ($('#profile-preview-name')) $('#profile-preview-name').textContent = name;
  if ($('#profile-preview-initials')) $('#profile-preview-initials').textContent = getProfileInitials(name);
  updateOverviewGreeting(name);
});

$('#profile-email-setting')?.addEventListener('input', () => {
  if ($('#profile-preview-email')) $('#profile-preview-email').textContent = $('#profile-email-setting').value.trim() || 'Add an email address';
});

$('#profile-form')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const rawName = $('#profile-name-setting').value.trim();
  const email = $('#profile-email-setting').value.trim();
  if (!rawName) {
    showToast('Add your name before saving your profile.');
    $('#profile-name-setting').focus();
    return;
  }
  if (!$('#profile-email-setting').checkValidity()) {
    $('#profile-email-setting').reportValidity();
    return;
  }
  const name = capitalizeFirstLetter(rawName);
  workspaceStore.profile = { name, email };
  renderProfile();
  persist();
  flashSaveState('Profile saved');
  showToast('Your profile has been saved.');
});

// Appearance controls
document.querySelectorAll('input[name="theme-mode"]').forEach((input) => {
  input.addEventListener('change', (event) => {
    const mode = event.target.value;
    if (mode === 'system') {
      window.HabitualDisplay?.set({ followSystem: true });
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      state.settings.theme = prefersDark ? 'dark' : 'light';
    } else {
      window.HabitualDisplay?.set({ followSystem: false });
      state.settings.theme = mode;
    }
    applyTheme(state.settings.theme);
    persist();
    renderSettings();
    flashSaveState('Theme saved');
    showToast(`${mode === 'system' ? 'System theme' : mode === 'dark' ? 'Dark' : 'Light'} appearance saved for this workspace.`);
  });
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (event) => {
  const prefs = window.HabitualDisplay?.get();
  if (prefs?.followSystem) {
    state.settings.theme = event.matches ? 'dark' : 'light';
    applyTheme(state.settings.theme);
    persist();
    renderSettings();
  }
});

document.querySelectorAll('input[name="accent"]').forEach((input) => {
  input.addEventListener('change', (event) => {
    window.HabitualDisplay?.set({ accent: event.target.value });
    flashSaveState('Accent color updated');
  });
});

document.querySelectorAll('input[name="text-scale"]').forEach((input) => {
  input.addEventListener('change', (event) => {
    window.HabitualDisplay?.set({ textScale: event.target.value });
    flashSaveState('Text size updated');
  });
});

document.querySelectorAll('input[name="density"]').forEach((input) => {
  input.addEventListener('change', (event) => {
    window.HabitualDisplay?.set({ density: event.target.value });
    flashSaveState('Density updated');
  });
});

$('#reduce-motion')?.addEventListener('change', (event) => {
  window.HabitualDisplay?.set({ reduceMotion: event.target.checked });
  flashSaveState('Motion preference updated');
});

$('#reset-appearance')?.addEventListener('click', () => {
  window.HabitualDisplay?.reset('appearance');
  renderSettings();
  flashSaveState('Appearance restored');
  showToast('Appearance restored to defaults.');
});

// Display component controls
document.querySelectorAll('input[data-component]').forEach((input) => {
  input.addEventListener('change', (event) => {
    const key = event.target.dataset.component;
    const current = window.HabitualDisplay?.get() || { components: {} };
    current.components[key] = event.target.checked;
    window.HabitualDisplay?.set({ components: current.components });
    renderSettings();
    flashSaveState('Display updated');
  });
});

$('#reset-display')?.addEventListener('click', () => {
  window.HabitualDisplay?.reset('components');
  renderSettings();
  flashSaveState('Display reset');
  showToast('All display components are now visible.');
});

$('#start-page-setting')?.addEventListener('change', (event) => {
  state.settings.startPage = event.target.value;
  persist();
  flashSaveState('Start page saved');
  showToast('Your start page preference is saved.');
});

$('#enable-notifications')?.addEventListener('click', async () => {
  if (!('Notification' in window)) { showToast('This browser does not support notifications.'); return; }
  try {
    const permission = await Notification.requestPermission();
    renderSettings();
    if (permission === 'granted') { showToast('Browser notifications enabled on this device.'); runReminderScheduler(); }
    else showToast(permission === 'denied' ? 'Notifications are blocked in site settings.' : 'Notification permission was not granted.');
  } catch { reportClientEvent('notification_failure', 'permission'); showToast('Could not request notification permission.'); }
});

$('#reminders-enabled')?.addEventListener('change', (event) => {
  updateReminderPreferences('enabled', event.target.checked);
  flashSaveState('Reminders updated');
});
$('#missed-reminders')?.addEventListener('change', (event) => {
  updateReminderPreferences('missedHabits', event.target.checked);
  flashSaveState('Reminders updated');
});
$('#periodic-reminders-enabled')?.addEventListener('change', (event) => {
  periodicReminderConfig.enabled = event.target.checked;
  savePeriodicReminderConfig();
  renderSettings();
  flashSaveState('Reminders updated');
});
$('#periodic-reminder-interval')?.addEventListener('change', (event) => {
  periodicReminderConfig.intervalHours = Number(event.target.value) || 3;
  savePeriodicReminderConfig();
  flashSaveState('Reminders updated');
  showToast(t('toast.periodicIntervalUpdated'));
});
$('#reminder-sound')?.addEventListener('change', (event) => {
  updateReminderPreferences('soundEnabled', event.target.checked);
  flashSaveState('Reminders updated');
});
$('#quiet-hours-enabled')?.addEventListener('change', (event) => {
  updateReminderPreferences('quietHours', { ...state.settings.reminderPreferences.quietHours, enabled: event.target.checked });
  $('#quiet-hours-fields')?.classList.toggle('is-disabled', !event.target.checked);
  flashSaveState('Quiet hours updated');
});
$('#quiet-hours-start')?.addEventListener('change', (event) => {
  updateReminderPreferences('quietHours', { ...state.settings.reminderPreferences.quietHours, start: event.target.value });
  flashSaveState('Quiet hours updated');
});
$('#quiet-hours-end')?.addEventListener('change', (event) => {
  updateReminderPreferences('quietHours', { ...state.settings.reminderPreferences.quietHours, end: event.target.value });
  flashSaveState('Quiet hours updated');
});
$('#weekly-review-enabled')?.addEventListener('change', (event) => {
  updateReminderPreferences('weeklyReview', { ...state.settings.reminderPreferences.weeklyReview, enabled: event.target.checked });
  $('#weekly-review-fields')?.classList.toggle('is-disabled', !event.target.checked);
  flashSaveState('Weekly review updated');
});
$('#weekly-review-day')?.addEventListener('change', (event) => {
  updateReminderPreferences('weeklyReview', { ...state.settings.reminderPreferences.weeklyReview, day: Number(event.target.value) });
  flashSaveState('Weekly review updated');
});
$('#weekly-review-time')?.addEventListener('change', (event) => {
  updateReminderPreferences('weeklyReview', { ...state.settings.reminderPreferences.weeklyReview, time: event.target.value });
  flashSaveState('Weekly review updated');
});
$('#reminder-timezone')?.addEventListener('change', (event) => {
  if (!validTimezone(event.target.value)) { showToast('Enter a valid IANA time zone, such as Asia/Saigon.'); renderSettings(); return; }
  updateReminderPreferences('timezone', event.target.value);
  flashSaveState('Time zone updated');
});
$('#use-device-timezone')?.addEventListener('click', () => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  if ($('#reminder-timezone')) $('#reminder-timezone').value = tz;
  updateReminderPreferences('timezone', tz);
  flashSaveState('Time zone updated');
  showToast(`Time zone set to ${tz}.`);
});

$('#smart-reminder-suggestions')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-reminder-suggestion]');
  if (!button) return;
  const habit = state.habits.find((item) => item.id === button.dataset.reminderSuggestion);
  if (!habit || !window.confirm(`Set ${habit.name} reminder to ${button.dataset.reminderTime}?`)) return;
  habit.reminder = { ...(habit.reminder || {}), enabled: true, time: button.dataset.reminderTime, timezone: habit.reminder?.timezone || state.settings.reminderPreferences.timezone, days: habit.reminder?.days || [] };
  render(); persist(); showToast('Reminder time updated.');
  flashSaveState('Reminder time updated');
});

// Settings Search & keyboard shortcuts
populateTimezones();
$('#settings-search')?.addEventListener('input', (event) => {
  applySettingsSearch(event.target.value);
});

window.addEventListener('keydown', (event) => {
  if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    const search = $('#settings-search');
    const settingsActive = document.querySelector('.page-view[data-view="settings"]')?.classList.contains('active');
    if (search && settingsActive) {
      event.preventDefault();
      search.focus();
      search.select();
    }
  } else if (event.key === 'Escape' && document.activeElement === $('#settings-search')) {
    const search = $('#settings-search');
    search.value = '';
    applySettingsSearch('');
    search.blur();
  }
});

$('#export-data').addEventListener('click', () => {
  const backup = { format: 'habitual-backup', schemaVersion: 4, version: 4, exportedAt: new Date().toISOString(), workspaceStore };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'habitual-all-workspaces-backup.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('All workspaces backed up.');
});

$('#import-data').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('Backup files must be smaller than 10 MB.');
    const backup = JSON.parse(await file.text());
    const migrated = validateBackup(backup);
    const imported = backup?.workspace?.state;
    const importedStore = migrated?.workspaceStore;
    const isFullBackup = Boolean(migrated && importedStore);
    const isWorkspaceBackup = backup?.format === 'habitual-backup' && imported && Array.isArray(imported.habits) && imported.habits.length <= 200 && Array.isArray(imported.entries) && imported.entries.length <= 10000 && imported.checks && typeof imported.checks === 'object' && !Array.isArray(imported.checks) && imported.habits.every((habit) => habit && typeof habit.id === 'string' && typeof habit.name === 'string') && Object.values(imported.checks).every((checks) => checks && typeof checks === 'object' && !Array.isArray(checks) && Object.entries(checks).every(([id, status]) => imported.habits.some((habit) => habit.id === id) && [true, false, 'pending', 'completed', 'skipped', 'missed'].includes(status))) && imported.entries.every((entry) => entry && /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && typeof entry.note === 'string' && entry.note.length <= 10000);
    if (!isFullBackup && !isWorkspaceBackup) {
      throw new Error('This file is not a Habitual workspace backup.');
    }
    if (!window.confirm(isFullBackup ? 'Importing this backup will replace the workspaces in this browser and MongoDB. Continue?' : 'Importing this backup will replace the current workspace data. Continue?')) return;
    if (isFullBackup) {
      workspaceStore = importedStore;
      if (!workspaceStore.profile || typeof workspaceStore.profile !== 'object') workspaceStore.profile = { name: 'Mika', email: '' };
      workspaceStore.workspaces.forEach((workspace) => { workspace.state = normalizeState(workspace.state); });
      if (!workspaceStore.workspaces.some((workspace) => workspace.id === workspaceStore.activeId)) workspaceStore.activeId = workspaceStore.workspaces[0].id;
      state = workspaceStore.workspaces.find((workspace) => workspace.id === workspaceStore.activeId).state;
      renderWorkspaceSelect();
    } else {
      state = normalizeState(imported);
    }
    persist();
    render();
    showToast(isFullBackup ? 'All workspaces restored.' : 'Workspace backup restored.');
  } catch (error) {
    showToast(error.message || 'Could not read that backup file.');
  } finally {
    event.target.value = '';
  }
});

$('#clear-data').addEventListener('click', () => {
  if (!window.confirm('Clear all check-ins and journal entries in this workspace? Your habits will stay.')) return;
  Object.values(state.checks).forEach((dayChecks) => {
    Object.keys(dayChecks).forEach((habitId) => { dayChecks[habitId] = false; });
  });
  Object.entries(state.checks).forEach(([date, dayChecks]) => {
    Object.keys(dayChecks).forEach((habitId) => { (state.checkUpdates[date] ||= {})[habitId] = new Date().toISOString(); });
  });
  state.entries = [];
  delete state.journalDraft;
  state.checkReasons = {};
  normalizeState(state);
  render();
  showToast('Workspace history cleared.');
});

let pendingMood = '';
const initialPage = location.hash.slice(1) || state.settings.startPage || 'overview';
showPage(initialPage);
const searchFocus = new URLSearchParams(location.search).get('focus');
if (searchFocus === 'weekly-review') {
  switchInsightTab('performance');
  setTimeout(() => $('#weekly-review-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
} else if (searchFocus === 'autopsy') {
  switchInsightTab('resilience');
  setTimeout(() => $('#habit-autopsy-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
} else if (searchFocus === 'correlation' || searchFocus === 'keystone') {
  switchInsightTab('synergy');
  setTimeout(() => $('#correlation-insights-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
}
window.addEventListener('hashchange', () => showPage(location.hash.slice(1)));
function handleNotificationAction(action, habitId, date) {
  if (!habitId || !date || !state.habits.some((habit) => habit.id === habitId)) return;
  if (action === 'complete') { updateOccurrence(habitId, 'completed', date); showToast('Habit completed from your reminder.'); }
  else if (action === 'snooze') snoozeHabit(habitId, date);
  else if (action === 'skip') { updateOccurrence(habitId, 'skipped', date); showToast('Rest day saved.'); }
}
window.addEventListener('message', (event) => {
  if (event.origin !== location.origin || event.data?.type !== 'habitual-notification-action') return;
  handleNotificationAction(event.data.action, event.data.habitId, event.data.date);
});
navigator.serviceWorker?.addEventListener('message', (event) => {
  if (event.data?.type === 'habitual-notification-action') handleNotificationAction(event.data.action, event.data.habitId, event.data.date);
});
const quickActionParams = new URLSearchParams(location.search);
if (quickActionParams.has('quickAction')) {
  const action = quickActionParams.get('quickAction'), habitId = quickActionParams.get('habitId'), date = quickActionParams.get('date');
  if (action && habitId && date) handleNotificationAction(action, habitId, date);
  history.replaceState(null, '', `${location.pathname}${location.hash}`);
}
function runMasterReminderScheduler() {
  checkPeriodicHabitReminder();
  runReminderScheduler();
}
setInterval(runMasterReminderScheduler, 30_000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runMasterReminderScheduler(); });

$('#add-habit-page').addEventListener('click', () => $('#add-habit').click());
$('#habit-filter').addEventListener('change', renderManagement);
$('#recovery-message').addEventListener('click', (event) => {
  if (event.target.closest('[data-recovery-today]')) {
    showPage('overview');
    $('#habit-list').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#habit-list').querySelector('[data-habit]:not([aria-pressed="true"])')?.focus();
    return;
  }
  if (event.target.closest('[data-recovery-autopsy]')) {
    showPage('insights');
    switchInsightTab('resilience', true);
    setTimeout(() => $('#habit-autopsy-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    return;
  }
});
$('#overview-filter-button').addEventListener('click', () => {
  const menu = $('#overview-filter-menu');
  menu.hidden = !menu.hidden;
  $('#overview-filter-button').setAttribute('aria-expanded', String(!menu.hidden));
  if (!menu.hidden) $('#overview-category-filter').focus();
});
$('#overview-category-filter').addEventListener('change', (event) => {
  overviewFilters.category = event.target.value;
  renderHabits();
});
$('#overview-status-filter').addEventListener('change', (event) => {
  overviewFilters.status = event.target.value;
  renderHabits();
});
$('#overview-sort-filter').addEventListener('change', (event) => {
  overviewFilters.sort = event.target.value;
  renderHabits();
});
$('#overview-filter-reset').addEventListener('click', clearOverviewFilters);
document.addEventListener('click', (event) => {
  if (event.target.closest('.habit-filter-wrap')) return;
  $('#overview-filter-menu').hidden = true;
  $('#overview-filter-button').setAttribute('aria-expanded', 'false');
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || $('#overview-filter-menu').hidden) return;
  $('#overview-filter-menu').hidden = true;
  $('#overview-filter-button').setAttribute('aria-expanded', 'false');
  $('#overview-filter-button').focus();
});
habitList.addEventListener('click', (event) => {
  const snoozeButton = event.target.closest('[data-snooze-habit]');
  if (snoozeButton) { snoozeHabit(snoozeButton.dataset.snoozeHabit); return; }
  if (event.target.closest('[data-clear-overview-filters]')) clearOverviewFilters();
});
$('#managed-habits').addEventListener('click', (event) => {
  const snoozeButton = event.target.closest('[data-snooze-habit]');
  if (snoozeButton) { snoozeHabit(snoozeButton.dataset.snoozeHabit); return; }
  const autopsyButton = event.target.closest('[data-open-autopsy]');
  if (autopsyButton) {
    openAutopsyDialog(autopsyButton.dataset.openAutopsy, dayKey);
    return;
  }
  const skipButton = event.target.closest('[data-skip-habit]');
  if (skipButton) {
    const id = skipButton.dataset.skipHabit;
    const current = state.checks[dayKey]?.[id];
    if (current === 'skipped') {
      updateOccurrence(id, 'pending');
      showToast('Rest day removed.');
    } else {
      openAutopsyDialog(id, dayKey);
    }
    return;
  }
  const microButton = event.target.closest('[data-micro-habit]');
  if (microButton) {
    const id = microButton.dataset.microHabit;
    updateOccurrence(id, 'micro');
    showToast('⚡ 2-minute micro habit completed! Streak preserved.');
    return;
  }
  const checkButton = event.target.closest('[data-habit]');
  if (checkButton) {
    const habit = state.habits.find((item) => item.id === checkButton.dataset.habit);
    if (!habit) return;
    const currentStatus = state.checks[dayKey]?.[habit.id];
    const wasDone = ['completed', 'micro', 'repaired'].includes(currentStatus);
    updateOccurrence(habit.id, wasDone ? 'pending' : 'completed');
    showToast(wasDone ? 'Check-in removed.' : 'A small win, checked off. Nice work!');
    return;
  }
  const editButton = event.target.closest('[data-edit-habit]');
  if (editButton) {
    const habit = state.habits.find((item) => item.id === editButton.dataset.editHabit);
    if (habit) openHabitDialog(habit);
    return;
  }
  const removeButton = event.target.closest('[data-remove-habit]');
  if (!removeButton) return;
  const habit = state.habits.find((item) => item.id === removeButton.dataset.removeHabit);
  if (!habit || !window.confirm(`Remove “${habit.name}” from your habits?`)) return;
  state.habits = state.habits.filter((item) => item.id !== habit.id);
  state.goals.forEach((goal) => { goal.linkedHabitIds = goal.linkedHabitIds.filter((id) => id !== habit.id); });
  Object.values(state.checks).forEach((checks) => { delete checks[habit.id]; });
  Object.values(state.checkUpdates).forEach((updates) => { delete updates[habit.id]; });
  render();
  showToast('Habit removed from your routine.');
});

// Quick reflection starters
document.querySelectorAll('.starter-chip[data-starter]').forEach((chip) => {
  chip.addEventListener('click', () => {
    const note = $('#journal-note');
    if (!note) return;
    const starter = chip.dataset.starter || '';
    if (note.value.trim()) {
      note.value = `${note.value.trim()}\n\n${starter}`;
    } else {
      note.value = starter;
    }
    updateJournalCounters();
    if (!journalEditingDate || journalEditingDate === dayKey) {
      state.journalDraft = { date: dayKey, note: note.value, mood: pendingMood };
      persist();
    }
    note.focus();
    showToast('Starter added to your reflection.');
  });
});

// Prompt shuffle & use
$('#prompt-shuffle-btn')?.addEventListener('click', () => {
  journalPromptIndex = (journalPromptIndex + 1) % JOURNAL_PROMPTS.length;
  const prompt = JOURNAL_PROMPTS[journalPromptIndex];
  const catEl = $('#prompt-category');
  if (catEl) catEl.textContent = prompt.category;
  const qEl = $('#prompt-question');
  if (qEl) qEl.textContent = prompt.question;
  const hintEl = $('#prompt-hint');
  if (hintEl) hintEl.textContent = prompt.hint;
});

$('#prompt-use-btn')?.addEventListener('click', () => {
  const note = $('#journal-note');
  if (!note) return;
  const prompt = JOURNAL_PROMPTS[journalPromptIndex % JOURNAL_PROMPTS.length];
  const textToAdd = `💭 ${prompt.question}\n`;
  if (note.value.trim()) {
    note.value = `${note.value.trim()}\n\n${textToAdd}`;
  } else {
    note.value = textToAdd;
  }
  updateJournalCounters();
  if (!journalEditingDate || journalEditingDate === dayKey) {
    state.journalDraft = { date: dayKey, note: note.value, mood: pendingMood };
    persist();
  }
  note.focus();
  $('#journal-compose-card')?.scrollIntoView({ behavior: 'smooth' });
  showToast('Prompt added to your reflection.');
});

// Mood selector buttons
document.querySelectorAll('[data-mood]').forEach((button) => {
  button.addEventListener('click', () => {
    pendingMood = button.dataset.mood;
    if (!journalEditingDate || journalEditingDate === dayKey) {
      state.journalDraft = { date: dayKey, note: $('#journal-note').value, mood: pendingMood };
      persist();
    }
    updateSelectedMoodLabel(pendingMood);
  });
});

// Textarea input
$('#journal-note')?.addEventListener('input', (event) => {
  updateJournalCounters();
  if (!journalEditingDate || journalEditingDate === dayKey) {
    state.journalDraft = { date: dayKey, note: event.target.value, mood: pendingMood };
    persist();
  }
});

// Cancel past edit
$('#compose-cancel-btn')?.addEventListener('click', () => {
  journalEditingDate = null;
  renderJournal();
  showToast('Editing cancelled.');
});

// Save reflection
$('#save-entry')?.addEventListener('click', () => {
  const note = $('#journal-note').value.trim();
  if (!note && !pendingMood) {
    showToast('Write a note or choose how today feels first.');
    $('#journal-note').focus();
    return;
  }
  const targetDate = journalEditingDate || dayKey;
  const existing = state.entries.find((entry) => entry.date === targetDate);
  if (existing) {
    existing.note = note;
    existing.mood = pendingMood;
  } else {
    state.entries.push({ date: targetDate, note, mood: pendingMood });
  }
  if (!journalEditingDate || journalEditingDate === dayKey) {
    delete state.journalDraft;
  }
  journalEditingDate = null;
  render();
  showPage('journal');
  showToast(targetDate === dayKey ? t('toast.entrySaved') : t('toast.reflectionLoaded'));
});

// Search input
$('#journal-search-input')?.addEventListener('input', (event) => {
  journalSearchQuery = event.target.value;
  renderJournalTimeline();
});

// Mood filter tabs
document.querySelectorAll('.mood-filter-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    journalMoodFilter = tab.dataset.filterMood || 'all';
    document.querySelectorAll('.mood-filter-tab').forEach((t) => t.classList.toggle('active', t === tab));
    renderJournalTimeline();
  });
});

// Delegated timeline actions (edit, copy, delete)
$('#journal-entries')?.addEventListener('click', (event) => {
  const editBtn = event.target.closest('[data-edit-entry]');
  if (editBtn) {
    const dateKeyVal = editBtn.dataset.editEntry;
    journalEditingDate = dateKeyVal;
    renderJournal();
    $('#journal-note')?.focus();
    $('#journal-compose-card')?.scrollIntoView({ behavior: 'smooth' });
    showToast(t('toast.reflectionLoaded'));
    return;
  }

  const copyBtn = event.target.closest('[data-copy-entry]');
  if (copyBtn) {
    const dateKeyVal = copyBtn.dataset.copyEntry;
    const entry = state.entries.find((e) => e.date === dateKeyVal);
    if (entry?.note) {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(entry.note).then(() => {
          showToast(t('toast.reflectionCopied'));
        }).catch(() => {
          showToast(t('toast.copyFailed'));
        });
      } else {
        showToast(t('toast.clipboardInaccessible'));
      }
    }
    return;
  }

  const deleteBtn = event.target.closest('[data-delete-entry]');
  if (deleteBtn) {
    const dateKeyVal = deleteBtn.dataset.deleteEntry;
    if (window.confirm(t('journal.deleteConfirm'))) {
      state.entries = state.entries.filter((e) => e.date !== dateKeyVal);
      if (journalEditingDate === dateKeyVal) journalEditingDate = null;
      persist();
      render();
      showToast(t('toast.reflectionDeleted'));
    }
    return;
  }
});

function updateTopDates() {
  const loc = isViLang() ? 'vi-VN' : 'en-US';
  const formatter = new Intl.DateTimeFormat(loc, { weekday: 'long', month: 'long', day: 'numeric' });
  const prettyDate = formatter.format(today);
  const todayLabel = $('#today-label');
  if (todayLabel) todayLabel.textContent = prettyDate.toUpperCase();
  const topDate = $('#top-date');
  if (topDate) topDate.textContent = prettyDate;
}

function render() {
  updateTopDates();
  updateTopbarMenuInfo();
  renderHabits();
  renderProgress();
  renderManagement();
  renderInsights();
  renderJournal();
  renderSettings();
  renderRetention();
  updateOverviewGreeting();
  persist();
}

// Header Cover Dropdown Menus (Overview Date & Insights Range)
function setupHeaderDropdowns() {
  const dateButton = $('#date-button');
  const dateMenu = $('#date-dropdown-menu');
  const dateButtonText = $('#date-button-text');
  const todayLabel = $('#today-label');

  const insightsRangeButton = $('#insights-range-button');
  const insightsRangeMenu = $('#insights-range-menu');
  const insightsRangeText = $('#insights-range-text');

  function closeAllHeaderDropdowns() {
    if (dateMenu && !dateMenu.hidden) {
      dateMenu.hidden = true;
      dateButton?.setAttribute('aria-expanded', 'false');
      dateButton?.classList.remove('active');
    }
    if (insightsRangeMenu && !insightsRangeMenu.hidden) {
      insightsRangeMenu.hidden = true;
      insightsRangeButton?.setAttribute('aria-expanded', 'false');
      insightsRangeButton?.classList.remove('active');
    }
    document.querySelectorAll('.hero-cover-card.has-dropdown-open').forEach((card) => {
      card.classList.remove('has-dropdown-open');
    });
    document.querySelectorAll('.header-dropdown-wrap.is-open').forEach((wrap) => {
      wrap.classList.remove('is-open');
    });
  }

  // Date Dropdown toggle & selection
  if (dateButton && dateMenu) {
    dateButton.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = dateMenu.hidden;
      closeAllHeaderDropdowns();
      if (willOpen) {
        dateMenu.hidden = false;
        dateButton.setAttribute('aria-expanded', 'true');
        dateButton.classList.add('active');
        dateButton.closest('.header-dropdown-wrap')?.classList.add('is-open');
        dateButton.closest('.hero-cover-card')?.classList.add('has-dropdown-open');
      }
    });

    dateMenu.querySelectorAll('.header-dropdown-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const filter = item.dataset.dateFilter;
        dateMenu.querySelectorAll('.header-dropdown-item').forEach((btn) => {
          btn.classList.toggle('active', btn === item);
          btn.setAttribute('aria-selected', btn === item ? 'true' : 'false');
        });

        if (filter === 'yesterday') {
          if (dateButtonText) dateButtonText.textContent = t('overview.yesterday');
          if (todayLabel) todayLabel.textContent = (t('overview.yesterday') || 'Hôm qua').toUpperCase();
          showToast(t('toast.viewingYesterday'));
        } else if (filter === 'thisWeek') {
          if (dateButtonText) dateButtonText.textContent = t('overview.thisWeek');
          if (todayLabel) todayLabel.textContent = (t('overview.thisWeek') || 'Tuần này').toUpperCase();
          showToast(t('toast.viewingThisWeek'));
        } else {
          if (dateButtonText) dateButtonText.textContent = t('overview.today');
          if (todayLabel) todayLabel.textContent = (t('nav.today') || 'Hôm nay').toUpperCase();
          showToast(t('toast.viewingToday'));
        }
        closeAllHeaderDropdowns();
      });
    });
  }

  // Insights Range Dropdown toggle & selection
  if (insightsRangeButton && insightsRangeMenu) {
    insightsRangeButton.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = insightsRangeMenu.hidden;
      closeAllHeaderDropdowns();
      if (willOpen) {
        insightsRangeMenu.hidden = false;
        insightsRangeButton.setAttribute('aria-expanded', 'true');
        insightsRangeButton.classList.add('active');
        insightsRangeButton.closest('.header-dropdown-wrap')?.classList.add('is-open');
        insightsRangeButton.closest('.hero-cover-card')?.classList.add('has-dropdown-open');
      }
    });

    insightsRangeMenu.querySelectorAll('.header-dropdown-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const range = item.dataset.range;
        insightsRangeMenu.querySelectorAll('.header-dropdown-item').forEach((btn) => {
          btn.classList.toggle('active', btn === item);
          btn.setAttribute('aria-selected', btn === item ? 'true' : 'false');
        });

        let labelText = '';
        if (range === '30') {
          labelText = t('insights.last30Days');
        } else if (range === '90') {
          labelText = t('insights.last90Days');
        } else if (range === 'all') {
          labelText = t('insights.allTime');
        } else {
          labelText = t('insights.last7Days');
        }

        if (insightsRangeText) {
          insightsRangeText.textContent = labelText;
        }
        showToast(t('toast.rangeUpdated', { range: labelText }));
        closeAllHeaderDropdowns();
      });
    });
  }

  // Global dismiss listeners
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#date-dropdown-wrap') && !e.target.closest('#insights-range-wrap')) {
      closeAllHeaderDropdowns();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllHeaderDropdowns();
    }
  });
}

setupHeaderDropdowns();
$('#upgrade-button').addEventListener('click', () => showToast(t('toast.proComingSoon')));
$('.icon-button').addEventListener('click', () => showToast(t('toast.allCaughtUp')));

// Sidebar collapse & expand handlers
const appShellEl = document.querySelector('.app-shell') || document.body;
const sidebarToggleBtn = $('#sidebar-toggle-btn');
const sidebarCollapseBtn = $('#sidebar-collapse-btn');

function setSidebarCollapsed(collapsed, notify = false) {
  if (collapsed) {
    appShellEl.classList.add('sidebar-collapsed');
    try { localStorage.setItem('habitual_sidebar_collapsed', 'true'); } catch (e) {}
    sidebarToggleBtn?.setAttribute('aria-expanded', 'false');
    sidebarToggleBtn?.setAttribute('title', t('nav.toggleSidebar'));
    if (notify) showToast(t('toast.sidebarClosed'));
  } else {
    appShellEl.classList.remove('sidebar-collapsed');
    try { localStorage.setItem('habitual_sidebar_collapsed', 'false'); } catch (e) {}
    sidebarToggleBtn?.setAttribute('aria-expanded', 'true');
    sidebarToggleBtn?.setAttribute('title', t('nav.closeSidebar'));
    if (notify) showToast(t('toast.sidebarOpened'));
  }
}

// Restore saved sidebar collapsed preference
try {
  if (localStorage.getItem('habitual_sidebar_collapsed') === 'true') {
    setSidebarCollapsed(true, false);
  }
} catch (e) {}

sidebarToggleBtn?.addEventListener('click', () => {
  const isCollapsed = appShellEl.classList.contains('sidebar-collapsed');
  setSidebarCollapsed(!isCollapsed, true);
});

sidebarCollapseBtn?.addEventListener('click', () => {
  setSidebarCollapsed(true, true);
});

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && (event.key === 'b' || event.key === 'B')) {
    event.preventDefault();
    const isCollapsed = appShellEl.classList.contains('sidebar-collapsed');
    setSidebarCollapsed(!isCollapsed, true);
  }
});

// Dismiss Pro card handler
const dismissUpgradeCardBtn = $('#dismiss-upgrade-card');
const upgradeCardEl = $('#upgrade-card');
dismissUpgradeCardBtn?.addEventListener('click', (event) => {
  event.stopPropagation();
  if (upgradeCardEl) {
    upgradeCardEl.classList.add('dismissing');
    setTimeout(() => {
      if (window.HabitualDisplay) {
        window.HabitualDisplay.set({ components: { proCard: false } });
      } else {
        upgradeCardEl.style.display = 'none';
      }
      showToast(t('toast.proCardDismissed'));
    }, 250);
  }
});

habitList.addEventListener('click', (event) => {
  const autopsyBadge = event.target.closest('[data-open-autopsy]');
  if (autopsyBadge) {
    openAutopsyDialog(autopsyBadge.dataset.openAutopsy, dayKey);
    return;
  }
  const skipButton = event.target.closest('[data-skip-habit]');
  if (skipButton) {
    const id = skipButton.dataset.skipHabit;
    const current = state.checks[dayKey]?.[id];
    if (current === 'skipped') {
      updateOccurrence(id, 'pending');
      showToast(t('toast.restDayRemoved'));
    } else {
      openAutopsyDialog(id, dayKey);
    }
    return;
  }
  const microButton = event.target.closest('[data-micro-habit]');
  if (microButton) {
    const id = microButton.dataset.microHabit;
    updateOccurrence(id, 'micro');
    showToast(t('toast.microDone'));
    return;
  }
  const button = event.target.closest('[data-habit]');
  if (!button) return;
  const id = button.dataset.habit;
  const currentStatus = state.checks[dayKey]?.[id];
  const wasDone = ['completed', 'micro', 'repaired'].includes(currentStatus);
  updateOccurrence(id, wasDone ? 'pending' : 'completed');
  showToast(wasDone ? t('toast.checkinRemoved') : t('toast.checkinDone'));
});

const autopsyDialog = $('#autopsy-dialog');
let autopsyTargetHabitId = null;
let autopsyTargetDate = dayKey;
let selectedAutopsyReason = '';

function openAutopsyDialog(habitId, date = dayKey) {
  const habit = state.habits.find((h) => h.id === habitId);
  if (!habit) return;

  autopsyTargetHabitId = habitId;
  autopsyTargetDate = date;

  const existingReasonEntry = state.checkReasons?.[date]?.[habitId];
  selectedAutopsyReason = typeof existingReasonEntry === 'string' ? existingReasonEntry : existingReasonEntry?.reason || '';
  const existingNote = typeof existingReasonEntry === 'object' && existingReasonEntry?.note ? existingReasonEntry.note : '';

  const previewEl = $('#autopsy-target-preview');
  if (previewEl) {
    const category = safeText(habit.category || 'lifestyle');
    previewEl.innerHTML = `
      <span class="target-icon" style="background:${categoryColors[category] || '#f2f1eb'};border-radius:8px;padding:4px">${categoryIcons[category] || '✨'}</span>
      <div class="target-info">
        <strong>${safeText(habit.name)}</strong>
        <small>${currentStreak(habit.id)} ${t('overview.days')} ${t('habits.bestStreak')} · ${safeText(habit.goal || t('schedule.everyDay'))}</small>
      </div>
    `;
  }

  const elasticEl = $('#autopsy-elastic-container');
  if (elasticEl) {
    const microDesc = habit.microGoal || `${t('dialog.microGoalPlaceholder')}`;
    elasticEl.innerHTML = `
      <div class="autopsy-elastic-nudge">
        <div class="elastic-nudge-main">
          <span class="elastic-icon">⚡</span>
          <div class="elastic-nudge-texts">
            <strong>${t('autopsy.shortOnTime')}</strong>
            <p>${t('autopsy.shortOnTimeSub', { desc: microDesc })}</p>
          </div>
        </div>
        <button type="button" class="elastic-micro-cta-btn" data-autopsy-micro="${safeText(habit.id)}">
          ${t('autopsy.doMicro')}
        </button>
      </div>
    `;
  }

  const gridEl = $('#autopsy-reasons-grid');
  if (gridEl) {
    gridEl.innerHTML = Object.values(AUTOPSY_REASONS).map((reason) => {
      const reasonLabel = t(`autopsy.reason.${reason.id}`) || reason.label;
      const reasonDetail = t(`autopsy.reason.${reason.id}Detail`) || reason.detail;
      return `
        <button type="button" class="autopsy-reason-card ${selectedAutopsyReason === reason.id ? 'is-selected' : ''}" data-autopsy-reason="${safeText(reason.id)}">
          <span class="reason-emoji" aria-hidden="true">${reason.icon}</span>
          <div class="reason-texts">
            <strong>${safeText(reasonLabel)}</strong>
            <small>${safeText(reasonDetail)}</small>
          </div>
        </button>
      `;
    }).join('');
  }

  const noteInput = $('#autopsy-note');
  if (noteInput) noteInput.value = existingNote;

  if (typeof autopsyDialog?.showModal === 'function') autopsyDialog.showModal();
}

$('#autopsy-dialog-close')?.addEventListener('click', () => autopsyDialog.close());
autopsyDialog?.addEventListener('click', (event) => {
  if (event.target === autopsyDialog) autopsyDialog.close();
  const microBtn = event.target.closest('[data-autopsy-micro]');
  if (microBtn) {
    const id = microBtn.dataset.autopsyMicro;
    updateOccurrence(id, 'micro', autopsyTargetDate);
    autopsyDialog.close();
    showToast(t('toast.microDone'));
  }
});

$('#autopsy-reasons-grid')?.addEventListener('click', (event) => {
  const card = event.target.closest('[data-autopsy-reason]');
  if (!card) return;
  selectedAutopsyReason = card.dataset.autopsyReason;
  document.querySelectorAll('#autopsy-reasons-grid .autopsy-reason-card').forEach((el) => {
    el.classList.toggle('is-selected', el.dataset.autopsyReason === selectedAutopsyReason);
  });
});

$('#autopsy-quick-skip-btn')?.addEventListener('click', () => {
  if (autopsyTargetHabitId) {
    updateOccurrence(autopsyTargetHabitId, 'skipped', autopsyTargetDate);
    showToast(t('toast.restDaySaved'));
  }
  autopsyDialog.close();
});

$('#autopsy-save-btn')?.addEventListener('click', () => {
  if (autopsyTargetHabitId) {
    const reason = selectedAutopsyReason || 'other';
    const note = $('#autopsy-note')?.value.trim() || '';
    updateOccurrence(autopsyTargetHabitId, 'skipped', autopsyTargetDate, reason, note);
    const reasonInfo = getReasonInfo(reason);
    const reasonLabel = t(`autopsy.reason.${reason}`) || reasonInfo.label;
    showToast(t('toast.restDayNoted', { reason: reasonLabel }));
  }
  autopsyDialog.close();
});

$('#autopsy-insights-card')?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-autopsy-action]');
  if (!btn) return;
  const action = btn.dataset.autopsyAction;
  const habitId = btn.dataset.habit;
  const habit = state.habits.find((h) => h.id === habitId);
  if (!habit) return;

  if (action === 'reminder') {
    showPage('settings');
    document.querySelector('[data-settings-tab="reminders"]')?.click();
    showToast(t('toast.remindersForHabit', { name: habit.name }));
  } else if (action === 'micro_habit') {
    openHabitDialog(habit);
    showToast(t('toast.reduceGoalSuggestion', { name: habit.name }));
  } else if (action === 'schedule') {
    const dayToToggle = Number(btn.dataset.day);
    if (Number.isInteger(dayToToggle) && habit.schedule.includes(dayToToggle)) {
      habit.schedule = habit.schedule.filter((d) => d !== dayToToggle);
      habit.recurrence = { type: 'weekly', weekdays: [...habit.schedule] };
      persist();
      render();
      showToast(t('toast.scheduleUpdated', { name: habit.name }));
    }
  }
});

$('#add-habit').addEventListener('click', () => {
  openHabitDialog();
});

const routineTemplateDialog = $('#routine-template-dialog');
const routineStackDialog = $('#routine-stack-dialog');
function instantiateRoutineItems(items) {
  const createdAt = new Date().toISOString();
  for (const item of items) {
    const recurrence = structuredClone(item.recurrence);
    const schedule = Array.isArray(item.schedule) ? [...item.schedule] : recurrence.type === 'weekdays' ? [1, 2, 3, 4, 5] : recurrence.type === 'weekly' ? [...recurrence.weekdays] : [0, 1, 2, 3, 4, 5, 6];
    const id = `habit-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`}`;
    state.habits.push({ id, name: item.name, category: item.category, goal: item.goal, schedule, recurrence, deadline: item.deadline || '', createdAt, startDate: dateKey(new Date(createdAt)), emoji: item.emoji || categoryIcons[item.category], tint: item.tint || categoryColors[item.category], streak: 0 });
  }
}

function renderRoutineTemplates() {
  const grid = $('#routine-template-grid');
  if (!grid) return;
  grid.innerHTML = routineTemplates.map((template) => {
    const title = t(`template.${template.id}`) || template.title;
    const desc = t(`template.${template.id}Desc`) || template.description;
    return `
      <button type="button" class="routine-template-card${selectedRoutineTemplate === template.id ? ' selected' : ''}" data-routine-template="${template.id}" aria-pressed="${selectedRoutineTemplate === template.id}">
        <span class="routine-template-icon" aria-hidden="true">${template.icon}</span>
        <strong>${safeText(title)}</strong>
        <span class="routine-template-description">${safeText(desc)}</span>
        <span class="routine-template-preview">${template.habits.map((habit) => `<i>${categoryIcons[habit.category]} ${safeText(habit.name)}</i>`).join('')}</span>
      </button>
    `;
  }).join('');
  const selected = routineTemplates.find((template) => template.id === selectedRoutineTemplate);
  $('#routine-template-count').textContent = selected
    ? t('dialog.routineHabitsCount', { count: selected.habits.length })
    : t('dialog.chooseRoutinePrompt');
  $('#apply-routine-template').disabled = !selected;
}

$('#open-routine-templates').addEventListener('click', () => {
  selectedRoutineTemplate = '';
  renderRoutineTemplates();
  routineTemplateDialog.showModal();
});
$('#routine-template-grid').addEventListener('click', (event) => {
  const card = event.target.closest('[data-routine-template]');
  if (!card) return;
  selectedRoutineTemplate = card.dataset.routineTemplate;
  renderRoutineTemplates();
});
$('.routine-template-close').addEventListener('click', () => routineTemplateDialog.close());
$('#apply-routine-template').addEventListener('click', () => {
  const template = routineTemplates.find((item) => item.id === selectedRoutineTemplate);
  if (!template) return;
  instantiateRoutineItems(template.habits.map((item) => ({ ...item, emoji: categoryIcons[item.category], tint: categoryColors[item.category], schedule: item.recurrence.type === 'weekdays' ? [1,2,3,4,5] : [0,1,2,3,4,5,6] })));
  routineTemplateDialog.close();
  render();
  showPage('habits');
  const tTitle = t(`template.${template.id}`) || template.title;
  showToast(t('toast.templateAdded', { title: tTitle, count: template.habits.length }));
});

function openRoutineStackDialog(routine = null) {
  $('#routine-stack-form').reset();
  $('#routine-stack-id').value = routine?.id || '';
  $('#routine-stack-dialog-title').textContent = routine ? t('dialog.editRoutineStack') : t('dialog.saveRoutineStack');
  $('#save-routine-stack').innerHTML = `${routine ? t('dialog.saveChanges') : t('dialog.saveRoutineBtn')} <span>→</span>`;
  $('#routine-stack-name').value = routine?.name || '';
  $('#routine-stack-description').value = routine?.description || '';
  if ($('#routine-stack-sequential')) {
    $('#routine-stack-sequential').checked = routine?.isSequential !== false;
  }
  $('#routine-stack-habits-field').hidden = Boolean(routine);
  $('#routine-stack-edit-note').hidden = !routine;
  $('#routine-stack-habit-options').innerHTML = state.habits.length ? state.habits.map((habit) => `<label><input type="checkbox" name="routine-habit" value="${safeText(habit.id)}"><span>${safeText(habit.name)} <small>· ${safeText(habit.category)} · ${safeText(habit.goal)}</small></span></label>`).join('') : `<p>${t('habits.noHabitsForRoutine')}</p>`;
  routineStackDialog.showModal();
  $('#routine-stack-name').focus();
}

$('#create-routine-stack').addEventListener('click', () => openRoutineStackDialog());
$('.routine-stack-close').addEventListener('click', () => routineStackDialog.close());
$('#routine-stack-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = $('#routine-stack-name').value.trim();
  if (!name) return;
  const id = $('#routine-stack-id').value;
  const existing = state.routines.find((routine) => routine.id === id);
  const selectedHabits = [...document.querySelectorAll('input[name="routine-habit"]:checked')].map((input) => state.habits.find((habit) => habit.id === input.value)).filter(Boolean);
  if (!existing && !selectedHabits.length) {
    showToast(t('toast.chooseAtLeastOneHabit'));
    return;
  }
  const updatedAt = new Date().toISOString();
  const isSequential = $('#routine-stack-sequential') ? $('#routine-stack-sequential').checked : true;
  if (existing) {
    Object.assign(existing, { name, description: $('#routine-stack-description').value.trim(), isSequential, updatedAt });
  } else {
    const items = selectedHabits.map((habit) => ({ name: habit.name, category: habit.category, goal: habit.goal || 'Daily', emoji: habit.emoji || categoryIcons[habit.category], tint: habit.tint || categoryColors[habit.category], ...(habit.afterHabitId ? { afterHabitId: habit.afterHabitId } : {}), ...(habit.deadline ? { deadline: habit.deadline } : {}), schedule: [...habit.schedule], recurrence: structuredClone(habit.recurrence) }));
    state.routines.push({ id: `routine-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`}`, name, description: $('#routine-stack-description').value.trim(), accent: '#829570', items, isSequential, createdAt: updatedAt, updatedAt });
  }
  routineStackDialog.close();
  render();
  showToast(existing ? t('toast.routineStackUpdated') : t('toast.routineStackSaved'));
});

$('#routine-stack-list').addEventListener('click', (event) => {
  const activateButton = event.target.closest('[data-activate-chain]');
  if (activateButton) {
    state.settings.activeChainRoutineId = activateButton.dataset.activateChain;
    persist();
    render();
    showToast(t('toast.activeChainUpdated'));
    return;
  }
  const applyButton = event.target.closest('[data-apply-routine]');
  const editButton = event.target.closest('[data-edit-routine]');
  const removeButton = event.target.closest('[data-remove-routine]');
  if (applyButton) {
    const routine = state.routines.find((item) => item.id === applyButton.dataset.applyRoutine);
    if (!routine) return;
    instantiateRoutineItems(routine.items);
    render();
    showToast(t('toast.templateAdded', { title: routine.name, count: routine.items.length }));
  } else if (editButton) {
    const routine = state.routines.find((item) => item.id === editButton.dataset.editRoutine);
    if (routine) openRoutineStackDialog(routine);
  } else if (removeButton) {
    const routine = state.routines.find((item) => item.id === removeButton.dataset.removeRoutine);
    if (!routine || !window.confirm(t('dialog.deleteRoutineConfirm', { name: routine.name }))) return;
    state.routines = state.routines.filter((item) => item.id !== routine.id);
    render();
    showToast(t('toast.routineDeleted'));
  }
});

$('#active-chain-container')?.addEventListener('click', (event) => {
  const step = event.target.closest('[data-chain-habit]');
  if (!step) return;
  const habitId = step.dataset.chainHabit;
  const checkBtn = document.querySelector(`button.check-button[data-habit="${habitId}"]`);
  if (checkBtn) {
    checkBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
    checkBtn.click();
  }
});

function openHabitDialog(habit = null) {
  $('#habit-form').reset();
  $('#habit-id').value = habit?.id || '';
  $('#habit-dialog-title').textContent = habit ? t('dialog.editHabit') : t('dialog.createHabit');
  $('#submit-habit').innerHTML = `${habit ? t('dialog.saveChanges') : t('dialog.createHabitBtn')} <span>→</span>`;
  $('#habit-name').value = habit?.name || '';
  $('#habit-category').value = habit?.category || 'wellness';
  $('#habit-goal').value = habit?.goal || '';
  if ($('#habit-micro-goal')) $('#habit-micro-goal').value = habit?.microGoal || '';
  const afterSelect = $('#habit-after-habit');
  if (afterSelect) {
    const otherHabits = state.habits.filter((h) => !habit || h.id !== habit.id);
    afterSelect.innerHTML = `<option value="">${t('dialog.stackNone')}</option>` + otherHabits.map((h) => `<option value="${safeText(h.id)}">${safeText(h.emoji || '✨')} ${safeText(h.name)}</option>`).join('');
    afterSelect.value = habit?.afterHabitId || '';
  }
  $('#habit-deadline').value = habit?.deadline || '';
  $('#habit-reminder-mode').value = habit?.reminder ? (habit.reminder.enabled ? 'enabled' : 'disabled') : 'inherit';
  $('#habit-reminder-time').value = habit?.reminder?.time || habit?.deadline || '20:00';
  $('#habit-reminder-timezone').value = habit?.reminder?.timezone || state.settings.reminderPreferences.timezone;
  const reminderDays = habit?.reminder?.days?.length ? habit.reminder.days : [0,1,2,3,4,5,6];
  document.querySelectorAll('input[name="reminder-day"]').forEach((input) => { input.checked = reminderDays.includes(Number(input.value)); });
  $('#habit-reminder-options').hidden = !habit?.reminder?.enabled;
  const rule = habit?.recurrence || { type: 'daily' };
  const type = rule.type === 'interval' ? `interval-${rule.unit}` : rule.type;
  $('#recurrence-type').value = type;
  $('#recurrence-count').value = rule.timesPerWeek || rule.timesPerMonth || rule.interval || 3;
  $('#recurrence-day').value = rule.dayOfMonth || 1;
  const selectedDays = rule.type === 'weekdays' ? [1,2,3,4,5] : rule.weekdays || (rule.type === 'daily' ? [0,1,2,3,4,5,6] : []);
  document.querySelectorAll('input[name="schedule"]').forEach((input) => { input.checked = selectedDays.includes(Number(input.value)); });
  updateRecurrenceForm();
  dialog.showModal();
  $('#habit-name').focus();
}

document.querySelectorAll('.dialog-close').forEach((btn) => {
  btn.addEventListener('click', (event) => {
    const parentDialog = event.currentTarget.closest('dialog');
    if (parentDialog) parentDialog.close();
  });
});
$('#habit-close')?.addEventListener('click', () => dialog.close());
$('#habit-dialog .dialog-close')?.addEventListener('click', () => dialog.close());

$('#habit-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = $('#habit-name').value.trim();
  if (!name) return;
  const category = $('#habit-category').value;
  const goal = $('#habit-goal').value.trim();
  const microGoal = $('#habit-micro-goal')?.value.trim() || undefined;
  const afterHabitId = $('#habit-after-habit')?.value.trim() || undefined;
  const deadline = $('#habit-deadline').value;
  const mode = $('#recurrence-type').value;
  const selectedDays = [...document.querySelectorAll('input[name="schedule"]:checked')].map((input) => Number(input.value));
  if (mode === 'weekly' && !selectedDays.length) {
    showToast(t('toast.chooseAtLeastOneDay'));
    return;
  }
  const id = $('#habit-id').value;
  const existing = state.habits.find((habit) => habit.id === id);
  const createdAt = existing?.createdAt || new Date().toISOString();
  const startDate = existing?.startDate || dateKey(new Date(createdAt));
  const anchorDate = startDate;
  const count = Math.max(1, Math.min(31, Number($('#recurrence-count').value) || 1));
  const recurrence = mode === 'weekly' ? { type: 'weekly', weekdays: selectedDays } : mode === 'weekly_frequency' ? { type: mode, timesPerWeek: Math.min(7,count) } : mode.startsWith('interval-') ? { type: 'interval', unit: mode.slice('interval-'.length), interval: Math.min(365,count), anchorDate } : mode === 'monthly_day' ? { type: mode, dayOfMonth: Math.min(31, Math.max(1, Number($('#recurrence-day').value) || 1)) } : mode === 'monthly_frequency' ? { type: mode, timesPerMonth: count } : { type: mode };
  const schedule = recurrence.type === 'weekly' ? selectedDays : recurrence.type === 'weekdays' ? [1,2,3,4,5] : [0,1,2,3,4,5,6];
  const reminderMode = $('#habit-reminder-mode').value;
  const reminder = reminderMode === 'inherit' ? undefined : reminderMode === 'disabled' ? { enabled: false, time: existing?.reminder?.time || deadline || '20:00', timezone: existing?.reminder?.timezone || state.settings.reminderPreferences.timezone, days: existing?.reminder?.days || [] } : { enabled: true, time: $('#habit-reminder-time').value || deadline || '20:00', timezone: $('#habit-reminder-timezone').value || state.settings.reminderPreferences.timezone, days: [...document.querySelectorAll('input[name="reminder-day"]:checked')].map((input) => Number(input.value)) };
  if (reminder?.enabled && !validTimezone(reminder.timezone)) { showToast(t('toast.validTimezone')); $('#habit-reminder-timezone').focus(); return; }
  if (existing) {
    Object.assign(existing, { name, category, goal: goal || 'Daily', microGoal, ...(afterHabitId ? { afterHabitId } : {}), schedule, recurrence, deadline, createdAt, startDate, emoji: categoryIcons[category], tint: categoryColors[category], ...(reminder ? { reminder } : {}) });
    if (!microGoal) delete existing.microGoal;
    if (!afterHabitId) delete existing.afterHabitId;
    if (!reminder) delete existing.reminder;
  } else {
    state.habits.push({ id: `habit-${Date.now()}`, name, category, goal: goal || 'Daily', microGoal, ...(afterHabitId ? { afterHabitId } : {}), schedule, recurrence, deadline, createdAt, startDate, emoji: categoryIcons[category], tint: categoryColors[category], streak: 0, ...(reminder ? { reminder } : {}) });
  }
  dialog.close();
  render();
  showToast(existing ? t('toast.habitUpdated') : t('toast.habitReady'));
});

function updateRecurrenceForm() {
  const mode = $('#recurrence-type').value;
  $('#weekday-options').hidden = mode !== 'weekly';
  $('#recurrence-count-wrap').hidden = !['weekly_frequency','interval-day','interval-week','monthly_frequency'].includes(mode);
  $('#recurrence-day-wrap').hidden = mode !== 'monthly_day';
  $('#recurrence-count-wrap').firstChild.textContent = mode === 'weekly_frequency'
    ? t('dialog.timesPerWeek')
    : mode === 'monthly_frequency'
    ? t('dialog.timesPerMonth')
    : t('dialog.recurrenceInterval');
  $('#recurrence-count').max = mode === 'weekly_frequency' ? '7' : mode === 'interval-day' || mode === 'interval-week' ? '365' : '31';
}
$('#recurrence-type').addEventListener('change', updateRecurrenceForm);
$('#habit-reminder-mode').addEventListener('change', (event) => { $('#habit-reminder-options').hidden = event.target.value !== 'enabled'; });

function openGoalDialog(goal = null) {
  $('#goal-form').reset();
  $('#goal-id').value = goal?.id || '';
  $('#goal-dialog-title').textContent = goal ? t('dialog.editGoal') : t('dialog.createGoal');
  $('#goal-title').value = goal?.title || '';
  $('#goal-description').value = goal?.description || '';
  $('#goal-target').value = goal?.targetValue ?? '';
  $('#goal-current').value = goal?.currentValue ?? 0;
  $('#goal-unit').value = goal?.unit || '';
  $('#goal-start').value = goal?.startDate || dayKey;
  const defaultTarget = new Date(today.getFullYear(), today.getMonth() + 1, today.getDate());
  $('#goal-deadline').value = goal?.targetDate || dateKey(defaultTarget);
  $('#goal-habit-options').innerHTML = state.habits.length ? state.habits.map((habit) => `<label><input type="checkbox" name="goal-habit" value="${safeText(habit.id)}" ${goal?.linkedHabitIds?.includes(habit.id) ? 'checked' : ''}><span>${safeText(habit.name)}</span></label>`).join('') : `<p>${t('goals.noHabitsYet')}</p>`;
  $('#goal-dialog').showModal();
}

$('#add-goal').addEventListener('click', () => openGoalDialog());
$('.goal-close').addEventListener('click', () => $('#goal-dialog').close());
$('#goals-list').addEventListener('click', (event) => {
  const edit = event.target.closest('[data-edit-goal]');
  if (edit) { const goal = state.goals.find((item) => item.id === edit.dataset.editGoal); if (goal) openGoalDialog(goal); }
  const remove = event.target.closest('[data-remove-goal]');
  if (remove) {
    const goal = state.goals.find((item) => item.id === remove.dataset.removeGoal);
    if (goal && window.confirm(t('goals.deleteConfirm', { title: goal.title }))) {
      state.goals = state.goals.filter((item) => item.id !== goal.id);
      render();
      showToast(t('toast.goalRemoved'));
    }
  }
});
$('#goal-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const targetValue = Number($('#goal-target').value), currentValue = Number($('#goal-current').value);
  if (!Number.isFinite(targetValue) || targetValue < 0 || !Number.isFinite(currentValue) || currentValue < 0) return;
  const id = $('#goal-id').value;
  const existing = state.goals.find((item) => item.id === id);
  const goal = {
    id: existing?.id || `goal-${Date.now()}`, title: $('#goal-title').value.trim(), description: $('#goal-description').value.trim(),
    targetValue, currentValue, unit: $('#goal-unit').value.trim(), startDate: $('#goal-start').value, targetDate: $('#goal-deadline').value,
    status: currentValue >= targetValue && targetValue > 0 ? 'completed' : 'active',
    linkedHabitIds: [...document.querySelectorAll('input[name="goal-habit"]:checked')].map((input) => input.value),
  };
  if (existing) Object.assign(existing, goal); else state.goals.push(goal);
  $('#goal-dialog').close();
  render();
  showToast(existing ? t('toast.goalUpdated') : t('toast.goalAdded'));
});

dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});

$('#habit-debt-dialog')?.addEventListener('click', (event) => {
  if (event.target === debtDialog || event.target.closest('#debt-dialog-close')) {
    debtDialog.close();
    return;
  }
  const shieldBtn = event.target.closest('[data-debt-shield]');
  if (shieldBtn) {
    const habitId = shieldBtn.dataset.debtShield;
    const date = shieldBtn.dataset.debtDate;
    const res = applyInsuranceShield(state, habitId, date, dayKey);
    if (res.success) {
      persist();
      render();
      openDebtDialog();
      showToast(t('toast.shieldApplied'));
    } else {
      showToast(res.error || 'Could not apply shield.');
    }
    return;
  }
  const redeemBtn = event.target.closest('[data-debt-redeem]');
  if (redeemBtn) {
    const habitId = redeemBtn.dataset.debtRedeem;
    const date = redeemBtn.dataset.debtDate;
    const res = redeemHabitDebt(state, habitId, date, 'challenge', dayKey);
    if (res.success) {
      persist();
      render();
      openDebtDialog();
      showToast(t('toast.debtRedeemed'));
    } else {
      showToast(res.error || 'Could not redeem habit debt.');
    }
    return;
  }
});

// Wire up language switcher button in Topbar and Settings
const langSwitchBtn = $('#lang-switch-btn');
if (langSwitchBtn) {
  langSwitchBtn.addEventListener('click', () => {
    const nextLang = HabitualI18n.getLanguage() === 'vi' ? 'en' : 'vi';
    HabitualI18n.setLanguage(nextLang);
    showToast(t('toast.langSwitched'));
  });
}

document.querySelectorAll('input[name="app-language"]').forEach((radio) => {
  radio.addEventListener('change', (e) => {
    if (e.target.checked) {
      HabitualI18n.setLanguage(e.target.value);
      showToast(t('toast.langSwitched'));
    }
  });
});

window.addEventListener('habitual-language-change', () => {
  updateTopDates();
  render();
  updateOverviewGreeting();
  const activeView = document.querySelector('.page-view.active')?.dataset.view || 'overview';
  showPage(activeView);
});

renderWorkspaceSelect();
render();
setupPeriodicReminderListeners();
setTimeout(() => checkPeriodicHabitReminder(), 1500);
initializeMongoSync();
