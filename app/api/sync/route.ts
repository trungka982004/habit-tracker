import { NextResponse } from "next/server";
import { ObjectId, type Db, type Document } from "mongodb";
import { getDatabase } from "@/lib/mongodb";
import { apiError, getCurrentUser } from "@/lib/auth";
import { shouldApplyCompletion, userScopedFilter } from "@/lib/sync-conflicts";
import { readJsonBody } from "@/lib/http";
import { ensureDatabaseSchema, type GoalDocument, type HabitCategory, type HabitCompletionDocument, type HabitDocument, type HabitRecurrence, type JournalEntryDocument, type JournalMood, type RoutineStackDocument, type RoutineStackItem, type UserProfileDocument, type WorkspaceDocument, type WorkspaceSettingsDocument } from "@/lib/schema";
import { isValidRecurrence, normalizeRecurrence } from "@/lib/habit-engine.js";
import { validateReminderPreferences, validTime, validTimezone } from "@/lib/reminders.js";
import { logSafeEvent } from "@/lib/observability";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const categories = new Set<HabitCategory>(["wellness", "mindfulness", "learning", "fitness", "lifestyle"]);
const pages = new Set(["overview", "habits", "insights", "journal"]);
const moods = new Set<JournalMood>(["Great", "Good", "Okay", "Low", ""]);
const validDays = [0, 1, 2, 3, 4, 5, 6];
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const isDateKey = (value: unknown): value is string => {
  if (typeof value !== "string" || !datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

type NormalizedHabit = {
  id: string;
  createdAt: string;
  name: string;
  category: HabitCategory;
  goal: string;
  emoji: string;
  tint: string;
  deadline?: string;
  startDate?: string;
  schedule: number[];
  recurrence: HabitRecurrence;
  reminder?: { enabled: boolean; time: string; timezone: string; days: number[] };
  microGoal?: string;
  afterHabitId?: string;
};
type NormalizedRoutine = { id: string; name: string; description: string; accent: string; items: RoutineStackItem[]; isSequential?: boolean; createdAt: string; updatedAt: string };
type NormalizedGoal = { id: string; title: string; description: string; targetValue: number; currentValue: number; unit: string; startDate: string; targetDate: string; status: "active" | "completed"; linkedHabitIds: string[] };
type NormalizedEntry = { date: string; note: string; mood: JournalMood };
type NormalizedProfile = { name: string; email: string };
type NormalizedReason = { reason: string; note?: string };
type NormalizedState = {
  habits: NormalizedHabit[];
  routines: NormalizedRoutine[];
  routinesProvided?: boolean;
  checks: Record<string, Record<string, "pending" | "completed" | "skipped" | "missed" | "micro" | "repaired">>;
  checkUpdates: Record<string, Record<string, string>>;
  checkReasons?: Record<string, Record<string, NormalizedReason>>;
  entries: NormalizedEntry[];
  goals: NormalizedGoal[];
  settings: {
    theme: "light" | "dark";
    startPage: "overview" | "habits" | "insights" | "journal";
    reminderPreferences: { enabled: boolean; timezone: string; soundEnabled: boolean; missedHabits: boolean; quietHours: { enabled: boolean; start: string; end: string }; weeklyReview: { enabled: boolean; day: number; time: string } };
    streakInsurance?: { shieldsBanked: number; maxShields?: number; autoApply?: boolean; lastEarnedDate?: string };
    activeChainRoutineId?: string;
  };
  journalDraft?: NormalizedEntry;
};
type NormalizedWorkspace = { id: string; name: string; state: NormalizedState };
type WorkspaceStore = { activeId: string; workspaces: NormalizedWorkspace[]; profile: NormalizedProfile };

function parseStore(value: unknown): WorkspaceStore | null {
  if (!isRecord(value) || Object.keys(value).some((key) => !["activeId", "workspaces", "profile"].includes(key)) || !Array.isArray(value.workspaces) || value.workspaces.length < 1 || value.workspaces.length > 30) return null;
  if (value.profile !== undefined && !isRecord(value.profile)) return null;
  const rawProfile = isRecord(value.profile) ? value.profile : {};
  if (Object.keys(rawProfile).some((key) => !["name", "email"].includes(key))) return null;
  const profileName = typeof rawProfile.name === "string" && rawProfile.name.trim() && rawProfile.name.trim() !== "Alex Morgan" ? rawProfile.name.trim() : "Mika";
  const profileEmail = typeof rawProfile.email === "string" ? rawProfile.email.trim() : "";
  if (profileName.length > 80 || profileEmail.length > 254 || (profileEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profileEmail))) return null;
  const workspaces: NormalizedWorkspace[] = [];
  const workspaceIds = new Set<string>();

  for (const rawWorkspace of value.workspaces) {
    if (!isRecord(rawWorkspace) || Object.keys(rawWorkspace).some((key) => !["id", "name", "state"].includes(key)) || typeof rawWorkspace.id !== "string" || !rawWorkspace.id || rawWorkspace.id.length > 128 || workspaceIds.has(rawWorkspace.id)) return null;
    if (typeof rawWorkspace.name !== "string" || !rawWorkspace.name.trim() || rawWorkspace.name.trim().length > 64 || !isRecord(rawWorkspace.state)) return null;
    workspaceIds.add(rawWorkspace.id);
    const rawState = rawWorkspace.state;
    if (Object.keys(rawState).some((key) => !["habits", "routines", "checks", "checkUpdates", "checkReasons", "entries", "goals", "settings", "journalDraft"].includes(key)) || !Array.isArray(rawState.habits) || rawState.habits.length > 200 || !Array.isArray(rawState.entries) || rawState.entries.length > 10000 || (rawState.goals !== undefined && (!Array.isArray(rawState.goals) || rawState.goals.length > 200)) || (rawState.routines !== undefined && (!Array.isArray(rawState.routines) || rawState.routines.length > 100))) return null;

    const habits: NormalizedHabit[] = [];
    const habitIds = new Set<string>();
    for (const [habitIndex, rawHabit] of rawState.habits.entries()) {
      if (!isRecord(rawHabit) || Object.keys(rawHabit).some((key) => !["id", "createdAt", "startDate", "name", "category", "goal", "microGoal", "emoji", "tint", "deadline", "schedule", "recurrence", "streak", "reminder", "afterHabitId"].includes(key)) || typeof rawHabit.id !== "string" || !rawHabit.id || rawHabit.id.length > 128 || habitIds.has(rawHabit.id)) return null;
      if (typeof rawHabit.name !== "string" || !rawHabit.name.trim() || rawHabit.name.trim().length > 80) return null;
      if (typeof rawHabit.category !== "string" || !categories.has(rawHabit.category as HabitCategory)) return null;
      if (typeof rawHabit.goal !== "string" || rawHabit.goal.length > 120 || typeof rawHabit.emoji !== "string" || rawHabit.emoji.length > 16) return null;
      if (rawHabit.microGoal !== undefined && (typeof rawHabit.microGoal !== "string" || rawHabit.microGoal.length > 120)) return null;
      if (rawHabit.afterHabitId !== undefined && (typeof rawHabit.afterHabitId !== "string" || rawHabit.afterHabitId.length > 128)) return null;
      if (typeof rawHabit.tint !== "string" || !/^#[0-9a-fA-F]{6}$/.test(rawHabit.tint)) return null;
      if (rawHabit.schedule !== undefined && !Array.isArray(rawHabit.schedule)) return null;
      const schedule = Array.isArray(rawHabit.schedule) ? rawHabit.schedule : validDays;
      if (!schedule.every((day) => Number.isInteger(day) && validDays.includes(day)) || new Set(schedule).size !== schedule.length) return null;
      if (rawHabit.recurrence !== undefined && !isValidRecurrence(rawHabit.recurrence)) return null;
      const recurrence = normalizeRecurrence(rawHabit.recurrence, schedule);
      if (!isValidRecurrence(recurrence)) return null;
      if (rawHabit.createdAt !== undefined && (typeof rawHabit.createdAt !== "string" || !Number.isFinite(Date.parse(rawHabit.createdAt)))) return null;
      const createdAt = typeof rawHabit.createdAt === "string" && Number.isFinite(Date.parse(rawHabit.createdAt))
        ? rawHabit.createdAt
        : new Date(Date.now() - rawState.habits.length + habitIndex).toISOString();
      const startDate = rawHabit.startDate === undefined ? createdAt.slice(0, 10) : rawHabit.startDate;
      if (!isDateKey(startDate)) return null;
      if (rawHabit.deadline !== undefined && rawHabit.deadline !== "" && (typeof rawHabit.deadline !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(rawHabit.deadline))) return null;
      let reminder: NormalizedHabit["reminder"];
      if (rawHabit.reminder !== undefined) {
        const config = rawHabit.reminder;
        if (!isRecord(config) || Object.keys(config).some((key) => !["enabled", "time", "timezone", "days"].includes(key)) || typeof config.enabled !== "boolean" || !validTime(config.time) || !validTimezone(config.timezone) || !Array.isArray(config.days) || config.days.length > 7 || !config.days.every((day) => Number.isInteger(day) && validDays.includes(day)) || new Set(config.days).size !== config.days.length) return null;
        reminder = { enabled: config.enabled, time: config.time as string, timezone: config.timezone as string, days: config.days as number[] };
      }
      habitIds.add(rawHabit.id);
      habits.push({ id: rawHabit.id, createdAt, startDate, name: rawHabit.name.trim(), category: rawHabit.category as HabitCategory, goal: rawHabit.goal, ...(typeof rawHabit.microGoal === "string" && rawHabit.microGoal.trim() ? { microGoal: rawHabit.microGoal.trim() } : {}), ...(typeof rawHabit.afterHabitId === "string" && rawHabit.afterHabitId.trim() ? { afterHabitId: rawHabit.afterHabitId.trim() } : {}), emoji: rawHabit.emoji, tint: rawHabit.tint, ...(typeof rawHabit.deadline === "string" && rawHabit.deadline ? { deadline: rawHabit.deadline } : {}), schedule: schedule as number[], recurrence: recurrence as HabitRecurrence, ...(reminder ? { reminder } : {}) });
    }

    const routines: NormalizedRoutine[] = [];
    const routineIds = new Set<string>();
    for (const [routineIndex, rawRoutine] of (rawState.routines ?? []).entries()) {
      if (!isRecord(rawRoutine) || Object.keys(rawRoutine).some((key) => !["id", "name", "description", "accent", "items", "createdAt", "updatedAt", "isSequential"].includes(key)) || typeof rawRoutine.id !== "string" || !rawRoutine.id || rawRoutine.id.length > 128 || routineIds.has(rawRoutine.id) || typeof rawRoutine.name !== "string" || !rawRoutine.name.trim() || rawRoutine.name.trim().length > 60 || typeof rawRoutine.description !== "string" || rawRoutine.description.length > 240 || typeof rawRoutine.accent !== "string" || !/^#[0-9a-fA-F]{6}$/.test(rawRoutine.accent) || !Array.isArray(rawRoutine.items) || rawRoutine.items.length < 1 || rawRoutine.items.length > 30) return null;
      if (rawRoutine.isSequential !== undefined && typeof rawRoutine.isSequential !== "boolean") return null;
      const createdAt = typeof rawRoutine.createdAt === "string" && Number.isFinite(Date.parse(rawRoutine.createdAt)) ? rawRoutine.createdAt : new Date(Date.now() - (rawState.routines?.length ?? 0) + routineIndex).toISOString();
      const updatedAt = typeof rawRoutine.updatedAt === "string" && Number.isFinite(Date.parse(rawRoutine.updatedAt)) ? rawRoutine.updatedAt : createdAt;
      const items: RoutineStackItem[] = [];
      for (const rawItem of rawRoutine.items) {
        if (!isRecord(rawItem) || Object.keys(rawItem).some((key) => !["name", "category", "goal", "microGoal", "emoji", "tint", "deadline", "schedule", "recurrence", "afterHabitId"].includes(key)) || typeof rawItem.name !== "string" || !rawItem.name.trim() || rawItem.name.trim().length > 80 || typeof rawItem.category !== "string" || !categories.has(rawItem.category as HabitCategory) || typeof rawItem.goal !== "string" || rawItem.goal.length > 120 || typeof rawItem.emoji !== "string" || rawItem.emoji.length > 16 || typeof rawItem.tint !== "string" || !/^#[0-9a-fA-F]{6}$/.test(rawItem.tint) || !Array.isArray(rawItem.schedule) || !rawItem.schedule.every((day) => Number.isInteger(day) && validDays.includes(day)) || new Set(rawItem.schedule).size !== rawItem.schedule.length || rawItem.recurrence === undefined || !isValidRecurrence(rawItem.recurrence)) return null;
        if (rawItem.microGoal !== undefined && (typeof rawItem.microGoal !== "string" || rawItem.microGoal.length > 120)) return null;
        if (rawItem.afterHabitId !== undefined && (typeof rawItem.afterHabitId !== "string" || rawItem.afterHabitId.length > 128)) return null;
        if (rawItem.deadline !== undefined && (typeof rawItem.deadline !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(rawItem.deadline))) return null;
        items.push({ name: rawItem.name.trim(), category: rawItem.category as HabitCategory, goal: rawItem.goal, ...(typeof rawItem.microGoal === "string" && rawItem.microGoal.trim() ? { microGoal: rawItem.microGoal.trim() } : {}), ...(typeof rawItem.afterHabitId === "string" && rawItem.afterHabitId.trim() ? { afterHabitId: rawItem.afterHabitId.trim() } : {}), emoji: rawItem.emoji, tint: rawItem.tint, ...(typeof rawItem.deadline === "string" ? { deadline: rawItem.deadline } : {}), schedule: rawItem.schedule as number[], recurrence: normalizeRecurrence(rawItem.recurrence, rawItem.schedule as number[]) });
      }
      routineIds.add(rawRoutine.id);
      routines.push({ id: rawRoutine.id, name: rawRoutine.name.trim(), description: rawRoutine.description, accent: rawRoutine.accent, items, ...(rawRoutine.isSequential !== undefined ? { isSequential: Boolean(rawRoutine.isSequential) } : {}), createdAt, updatedAt });
    }

    const checks: Record<string, Record<string, "pending" | "completed" | "skipped" | "missed" | "micro" | "repaired">> = {};
    const checkUpdates: Record<string, Record<string, string>> = {};
    if (rawState.checks !== undefined && !isRecord(rawState.checks)) return null;
    for (const [date, rawChecks] of Object.entries(rawState.checks ?? {})) {
      if (!isDateKey(date) || !isRecord(rawChecks)) return null;
      const dayChecks: Record<string, "pending" | "completed" | "skipped" | "missed" | "micro" | "repaired"> = {};
      for (const [habitId, checked] of Object.entries(rawChecks)) {
        if (!habitIds.has(habitId) || (typeof checked !== "boolean" && !["pending", "completed", "skipped", "missed", "micro", "repaired"].includes(String(checked)))) return null;
        if (checked === "missed" && date > new Date().toISOString().slice(0, 10)) return null;
        dayChecks[habitId] = checked === true ? "completed" : checked === false ? "pending" : checked as "pending" | "completed" | "skipped" | "missed" | "micro" | "repaired";
      }
      checks[date] = dayChecks;
    }
    if (rawState.checkUpdates !== undefined && !isRecord(rawState.checkUpdates)) return null;
    for (const [date, rawUpdates] of Object.entries(rawState.checkUpdates ?? {})) {
      if (!isDateKey(date) || !isRecord(rawUpdates)) return null;
      const dayUpdates: Record<string, string> = {};
      for (const [habitId, updatedAt] of Object.entries(rawUpdates)) {
        if (!habitIds.has(habitId) || typeof updatedAt !== "string" || !Number.isFinite(Date.parse(updatedAt))) return null;
        dayUpdates[habitId] = updatedAt;
      }
      checkUpdates[date] = dayUpdates;
    }

    const checkReasons: Record<string, Record<string, NormalizedReason>> = {};
    if (rawState.checkReasons !== undefined) {
      if (!isRecord(rawState.checkReasons)) return null;
      for (const [date, rawReasons] of Object.entries(rawState.checkReasons)) {
        if (!isDateKey(date) || !isRecord(rawReasons)) return null;
        const dayReasons: Record<string, NormalizedReason> = {};
        for (const [habitId, reasonVal] of Object.entries(rawReasons)) {
          if (!habitIds.has(habitId)) return null;
          if (typeof reasonVal === "string" && reasonVal.length <= 64) {
            dayReasons[habitId] = { reason: reasonVal };
          } else if (isRecord(reasonVal) && typeof reasonVal.reason === "string" && reasonVal.reason.length <= 64) {
            const note = typeof reasonVal.note === "string" && reasonVal.note.length <= 200 ? reasonVal.note : undefined;
            dayReasons[habitId] = { reason: reasonVal.reason, ...(note ? { note } : {}) };
          } else {
            return null;
          }
        }
        checkReasons[date] = dayReasons;
      }
    }

    const entries: NormalizedEntry[] = [];
    const entryDates = new Set<string>();
    for (const rawEntry of rawState.entries) {
      if (!isRecord(rawEntry) || Object.keys(rawEntry).some((key) => !["date", "note", "mood"].includes(key)) || !isDateKey(rawEntry.date) || entryDates.has(rawEntry.date)) return null;
      if (typeof rawEntry.note !== "string" || rawEntry.note.length > 10000) return null;
      if (rawEntry.mood !== undefined && (typeof rawEntry.mood !== "string" || !moods.has(rawEntry.mood as JournalMood))) return null;
      const mood = typeof rawEntry.mood === "string" && moods.has(rawEntry.mood as JournalMood) ? rawEntry.mood as JournalMood : "";
      entryDates.add(rawEntry.date);
      entries.push({ date: rawEntry.date, note: rawEntry.note, mood });
    }

    const goals: NormalizedGoal[] = [];
    const goalIds = new Set<string>();
    for (const rawGoal of (rawState.goals ?? [])) {
      if (!isRecord(rawGoal) || Object.keys(rawGoal).some((key) => !["id", "title", "description", "targetValue", "currentValue", "unit", "startDate", "targetDate", "status", "linkedHabitIds"].includes(key)) || typeof rawGoal.id !== "string" || !rawGoal.id || rawGoal.id.length > 128 || goalIds.has(rawGoal.id) || typeof rawGoal.title !== "string" || !rawGoal.title.trim() || rawGoal.title.length > 100 || typeof rawGoal.description !== "string" || rawGoal.description.length > 1000 || typeof rawGoal.targetValue !== "number" || !Number.isFinite(rawGoal.targetValue) || rawGoal.targetValue < 0 || typeof rawGoal.currentValue !== "number" || !Number.isFinite(rawGoal.currentValue) || rawGoal.currentValue < 0 || typeof rawGoal.unit !== "string" || rawGoal.unit.length > 32 || !isDateKey(rawGoal.startDate) || !isDateKey(rawGoal.targetDate) || (rawGoal.status !== "active" && rawGoal.status !== "completed") || !Array.isArray(rawGoal.linkedHabitIds) || !rawGoal.linkedHabitIds.every((id) => typeof id === "string" && habitIds.has(id))) return null;
      goalIds.add(rawGoal.id);
      goals.push({ id: rawGoal.id, title: rawGoal.title.trim(), description: rawGoal.description, targetValue: rawGoal.targetValue, currentValue: rawGoal.currentValue, unit: rawGoal.unit, startDate: rawGoal.startDate as string, targetDate: rawGoal.targetDate as string, status: rawGoal.status, linkedHabitIds: [...new Set(rawGoal.linkedHabitIds as string[])] });
    }

    if (rawState.settings !== undefined && !isRecord(rawState.settings)) return null;
    const settings = isRecord(rawState.settings) ? rawState.settings : {};
    if (Object.keys(settings).some((key) => !["theme", "startPage", "reminderPreferences", "streakInsurance", "activeChainRoutineId"].includes(key))) return null;
    if (settings.theme !== undefined && settings.theme !== "light" && settings.theme !== "dark") return null;
    if (settings.startPage !== undefined && (typeof settings.startPage !== "string" || !pages.has(settings.startPage))) return null;
    const theme = settings.theme === "dark" ? "dark" : "light";
    const startPage = typeof settings.startPage === "string" && pages.has(settings.startPage) ? settings.startPage as NormalizedState["settings"]["startPage"] : "overview";
    const reminderPreferences = settings.reminderPreferences === undefined ? validateReminderPreferences({}) : validateReminderPreferences(settings.reminderPreferences);
    if (!reminderPreferences) return null;
    let streakInsurance: NormalizedState["settings"]["streakInsurance"];
    if (settings.streakInsurance !== undefined) {
      const si = settings.streakInsurance;
      if (!isRecord(si) || typeof si.shieldsBanked !== "number" || !Number.isInteger(si.shieldsBanked) || si.shieldsBanked < 0 || si.shieldsBanked > 50) return null;
      if (si.maxShields !== undefined && (typeof si.maxShields !== "number" || !Number.isInteger(si.maxShields) || si.maxShields < 1 || si.maxShields > 10)) return null;
      if (si.autoApply !== undefined && typeof si.autoApply !== "boolean") return null;
      if (si.lastEarnedDate !== undefined && (!isDateKey(si.lastEarnedDate))) return null;
      streakInsurance = {
        shieldsBanked: si.shieldsBanked,
        ...(typeof si.maxShields === "number" ? { maxShields: si.maxShields } : {}),
        ...(typeof si.autoApply === "boolean" ? { autoApply: si.autoApply } : {}),
        ...(typeof si.lastEarnedDate === "string" ? { lastEarnedDate: si.lastEarnedDate } : {}),
      };
    }
    if (settings.activeChainRoutineId !== undefined && (typeof settings.activeChainRoutineId !== "string" || settings.activeChainRoutineId.length > 128)) return null;
    const activeChainRoutineId = typeof settings.activeChainRoutineId === "string" && settings.activeChainRoutineId.trim() ? settings.activeChainRoutineId.trim() : undefined;
    let journalDraft: NormalizedEntry | undefined;
    if (rawState.journalDraft !== undefined && (!isRecord(rawState.journalDraft) || Object.keys(rawState.journalDraft).some((key) => !["date", "note", "mood"].includes(key)))) return null;
    if (isRecord(rawState.journalDraft) && (!isDateKey(rawState.journalDraft.date) || typeof rawState.journalDraft.note !== "string" || rawState.journalDraft.note.length > 10000 || (rawState.journalDraft.mood !== undefined && (typeof rawState.journalDraft.mood !== "string" || !moods.has(rawState.journalDraft.mood as JournalMood))))) return null;
    if (isRecord(rawState.journalDraft)) {
      const mood = typeof rawState.journalDraft.mood === "string" && moods.has(rawState.journalDraft.mood as JournalMood) ? rawState.journalDraft.mood as JournalMood : "";
      journalDraft = { date: rawState.journalDraft.date as string, note: rawState.journalDraft.note as string, mood };
    }
    workspaces.push({ id: rawWorkspace.id, name: rawWorkspace.name.trim(), state: { habits, routines, routinesProvided: rawState.routines !== undefined, checks, checkUpdates, checkReasons, entries, goals, settings: { theme, startPage, reminderPreferences, ...(streakInsurance ? { streakInsurance } : {}), ...(activeChainRoutineId ? { activeChainRoutineId } : {}) }, ...(journalDraft ? { journalDraft } : {}) } });
  }

  const activeId = typeof value.activeId === "string" && workspaceIds.has(value.activeId) ? value.activeId : workspaces[0].id;
  return { activeId, workspaces, profile: { name: profileName, email: profileEmail } };
}

async function saveStore(database: Db, store: WorkspaceStore, userId: string): Promise<void> {
  const session = database.client.startSession();
  const now = new Date();
  try {
    await session.withTransaction(async () => {
      const workspaceCollection = database.collection<WorkspaceDocument>("workspaces");
      const incomingWorkspaceIds = store.workspaces.map((workspace) => workspace.id);
      const oldWorkspaces = await workspaceCollection.find(userScopedFilter(userId), { session }).toArray();
      const removedIds = oldWorkspaces.filter((workspace) => !incomingWorkspaceIds.includes(workspace.legacyId)).map((workspace) => workspace._id).filter((id): id is ObjectId => id instanceof ObjectId);

      if (removedIds.length) {
        await database.collection("habits").deleteMany({ userId, workspaceId: { $in: removedIds } }, { session });
        await database.collection("habitCompletions").deleteMany({ userId, workspaceId: { $in: removedIds } }, { session });
        await database.collection("journalEntries").deleteMany({ userId, workspaceId: { $in: removedIds } }, { session });
        await database.collection("goals").deleteMany({ userId, workspaceId: { $in: removedIds } }, { session });
        await database.collection("routineStacks").deleteMany({ userId, workspaceId: { $in: removedIds } }, { session });
        await database.collection("workspaceSettings").deleteMany({ userId, workspaceId: { $in: removedIds } }, { session });
        await workspaceCollection.deleteMany({ userId, _id: { $in: removedIds } }, { session });
      }

      for (const workspace of store.workspaces) {
        const prior = oldWorkspaces.find((item) => item.legacyId === workspace.id);
        const workspaceId = prior?._id instanceof ObjectId ? prior._id : new ObjectId();
        await workspaceCollection.updateOne(
          { userId, legacyId: workspace.id },
          {
            $set: { name: workspace.name, normalizedName: workspace.name.toLocaleLowerCase(), active: workspace.id === store.activeId, updatedAt: now },
            $inc: { version: 1 },
            $setOnInsert: { _id: workspaceId, userId, legacyId: workspace.id, createdAt: now },
          },
          { upsert: true, session },
        );

        const habitCollection = database.collection<HabitDocument>("habits");
        const previousHabits = await habitCollection.find(userScopedFilter(userId, { workspaceId }), { session }).toArray();
        const previousByLegacyId = new Map(previousHabits.map((habit) => [habit.legacyId, habit]));
        const habitIds = new Map<string, ObjectId>();
        const habitDocuments = workspace.state.habits.map((habit, index): HabitDocument => {
          const existing = previousByLegacyId.get(habit.id);
          const id = existing?._id instanceof ObjectId ? existing._id : new ObjectId();
          habitIds.set(habit.id, id);
          return { _id: id, userId, workspaceId, legacyId: habit.id, name: habit.name, category: habit.category, goal: habit.goal, ...(habit.microGoal ? { microGoal: habit.microGoal } : {}), ...(habit.afterHabitId ? { afterHabitId: habit.afterHabitId } : {}), emoji: habit.emoji, tint: habit.tint, ...(habit.deadline ? { deadline: habit.deadline } : {}), startDate: habit.startDate, schedule: habit.schedule, recurrence: habit.recurrence, ...(habit.reminder ? { reminder: habit.reminder } : {}), archived: false, sortOrder: index, createdAt: existing?.createdAt ?? new Date(habit.createdAt), updatedAt: now, version: (existing?.version || 0) + 1 };
        });

        const keptLegacyIds = new Set(workspace.state.habits.map(({ id }) => id));
        const removedHabitIds = previousHabits.filter((habit) => !keptLegacyIds.has(habit.legacyId)).map((habit) => habit._id).filter((id): id is ObjectId => id instanceof ObjectId);
        if (removedHabitIds.length) await database.collection("habitCompletions").deleteMany({ userId, workspaceId, habitId: { $in: removedHabitIds } }, { session });
        await habitCollection.deleteMany(userScopedFilter(userId, { workspaceId, legacyId: { $nin: [...keptLegacyIds] } }), { session });
        for (const habit of habitDocuments) await habitCollection.replaceOne(
          userScopedFilter(userId, { workspaceId, legacyId: habit.legacyId }), habit, { upsert: true, session },
        );

        if (workspace.state.routinesProvided !== false) {
          const routineCollection = database.collection<RoutineStackDocument>("routineStacks");
          const previousRoutines = await routineCollection.find(userScopedFilter(userId, { workspaceId }), { session }).toArray();
          const retainedRoutineIds = new Set(workspace.state.routines.map((routine) => routine.id));
          await routineCollection.deleteMany(userScopedFilter(userId, { workspaceId, legacyId: { $nin: [...retainedRoutineIds] } }), { session });
          for (const routine of workspace.state.routines) {
            const existing = previousRoutines.find((item) => item.legacyId === routine.id);
            await routineCollection.replaceOne(userScopedFilter(userId, { workspaceId, legacyId: routine.id }), {
              userId, workspaceId, legacyId: routine.id, name: routine.name, description: routine.description, accent: routine.accent, items: routine.items, ...(routine.isSequential !== undefined ? { isSequential: routine.isSequential } : {}),
              createdAt: existing?.createdAt ?? new Date(routine.createdAt), updatedAt: new Date(routine.updatedAt), version: (existing?.version ?? 0) + 1,
            }, { upsert: true, session });
          }
        }

        const completions: Document[] = [];
        for (const [date, dayChecks] of Object.entries(workspace.state.checks)) {
          for (const [legacyHabitId, completed] of Object.entries(dayChecks)) {
            const habitId = habitIds.get(legacyHabitId);
            if (habitId) {
              const reasonObj = workspace.state.checkReasons?.[date]?.[legacyHabitId];
              completions.push({
                userId, workspaceId, habitId, date, completed: completed === "completed", status: completed,
                ...(reasonObj?.reason ? { reason: reasonObj.reason } : {}),
                ...(reasonObj?.note ? { reasonNote: reasonObj.note } : {}),
                createdAt: now,
                updatedAt: new Date(workspace.state.checkUpdates[date]?.[legacyHabitId] || now.toISOString()),
                version: 1
              });
            }
          }
        }
        for (const completion of completions) {
          const { userId: completionUserId, workspaceId: completionWorkspaceId, habitId, date, completed, status, reason, reasonNote, updatedAt } = completion;
          const completionCollection = database.collection<HabitCompletionDocument>("habitCompletions");
          const completionFilter = userScopedFilter(completionUserId, { workspaceId: completionWorkspaceId, habitId, date });
          const current = await completionCollection.findOne(completionFilter, { session });
          if (!shouldApplyCompletion(current ? { completed: current.status ? current.status === "completed" : current.completed, status: current.status, reason: current.reason, reasonNote: current.reasonNote, updatedAt: current.updatedAt } : null, { completed, status, reason, reasonNote, updatedAt })) continue;
          await completionCollection.updateOne(
            completionFilter,
            {
              $set: {
                completed, status, updatedAt,
                ...(reason !== undefined ? { reason } : {}),
                ...(reasonNote !== undefined ? { reasonNote } : {}),
              },
              $inc: { version: 1 },
              $setOnInsert: { userId: completionUserId, workspaceId: completionWorkspaceId, habitId, date, createdAt: now }
            },
            { upsert: true, session },
          );
        }

        const journalCollection = database.collection("journalEntries");
        const previousEntries = await journalCollection.find(userScopedFilter(userId, { workspaceId }), { session }).toArray();
        if (!workspace.state.entries.length && previousEntries.length) await journalCollection.deleteMany({ userId, workspaceId }, { session });
        for (const entry of workspace.state.entries) {
          await journalCollection.updateOne(
            { userId, workspaceId, date: entry.date },
            { $set: { note: entry.note, mood: entry.mood, updatedAt: now }, $inc: { version: 1 }, $setOnInsert: { userId, workspaceId, date: entry.date, createdAt: now } },
            { upsert: true, session },
          );
        }

        const goalCollection = database.collection<GoalDocument>("goals");
        const previousGoals = await goalCollection.find(userScopedFilter(userId, { workspaceId }), { session }).toArray();
        const retainedGoals = new Set(workspace.state.goals.map((goal) => goal.id));
        await goalCollection.deleteMany(userScopedFilter(userId, { workspaceId, legacyId: { $nin: [...retainedGoals] } }), { session });
        for (const goal of workspace.state.goals) {
          const existing = previousGoals.find((item) => item.legacyId === goal.id);
          await goalCollection.replaceOne(userScopedFilter(userId, { workspaceId, legacyId: goal.id }), {
            userId, workspaceId, legacyId: goal.id, title: goal.title, description: goal.description,
            targetValue: goal.targetValue, currentValue: goal.currentValue, unit: goal.unit, startDate: goal.startDate, targetDate: goal.targetDate,
            status: goal.status, linkedHabitIds: goal.linkedHabitIds, createdAt: existing?.createdAt ?? now, updatedAt: now, version: (existing?.version ?? 0) + 1,
          }, { upsert: true, session });
        }

        const existingSettings = await database.collection("workspaceSettings").findOne({ userId, workspaceId }, { session });
        const settingsDocument: Document = {
          userId, workspaceId,
          theme: workspace.state.settings.theme,
          startPage: workspace.state.settings.startPage,
          reminderPreferences: workspace.state.settings.reminderPreferences,
          ...(workspace.state.settings.streakInsurance ? { streakInsurance: workspace.state.settings.streakInsurance } : {}),
          ...(workspace.state.settings.activeChainRoutineId ? { activeChainRoutineId: workspace.state.settings.activeChainRoutineId } : {}),
          createdAt: existingSettings?.createdAt ?? now,
          updatedAt: now,
          version: (existingSettings?.version || 0) + 1,
          ...(workspace.state.journalDraft ? { journalDraft: workspace.state.journalDraft } : {}),
        };
        await database.collection("workspaceSettings").replaceOne({ userId, workspaceId }, settingsDocument, { upsert: true, session });
      }

      const profileCollection = database.collection<UserProfileDocument>("userProfiles");
      await profileCollection.updateOne(
        { userId },
        {
          $set: { name: store.profile.name, email: store.profile.email, updatedAt: now },
          $inc: { version: 1 },
          $setOnInsert: { userId, createdAt: now },
        },
        { upsert: true, session },
      );
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
  } finally {
    await session.endSession();
  }
}

async function readStore(database: Db, userId: string): Promise<WorkspaceStore | null> {
  const workspaces = await database.collection<WorkspaceDocument>("workspaces").find(userScopedFilter(userId)).sort({ createdAt: 1 }).toArray();
  if (!workspaces.length) return null;
  const profile = await database.collection<UserProfileDocument>("userProfiles").findOne({ userId });
  const workspaceIds = workspaces.map((workspace) => workspace._id).filter((id): id is ObjectId => id instanceof ObjectId);
  const [habits, completions, entries, goals, routines, settings] = await Promise.all([
    database.collection<HabitDocument>("habits").find(userScopedFilter(userId, { workspaceId: { $in: workspaceIds } })).sort({ sortOrder: 1 }).toArray(),
    database.collection<HabitCompletionDocument>("habitCompletions").find(userScopedFilter(userId, { workspaceId: { $in: workspaceIds } })).toArray(),
    database.collection<JournalEntryDocument>("journalEntries").find(userScopedFilter(userId, { workspaceId: { $in: workspaceIds } })).sort({ date: -1 }).toArray(),
    database.collection<GoalDocument>("goals").find(userScopedFilter(userId, { workspaceId: { $in: workspaceIds } })).toArray(),
    database.collection<RoutineStackDocument>("routineStacks").find(userScopedFilter(userId, { workspaceId: { $in: workspaceIds } })).sort({ createdAt: 1 }).toArray(),
    database.collection<WorkspaceSettingsDocument>("workspaceSettings").find(userScopedFilter(userId, { workspaceId: { $in: workspaceIds } })).toArray(),
  ]);
  const settingsByWorkspace = new Map(settings.map((item) => [String(item.workspaceId), item]));

  return {
    activeId: workspaces.find((workspace) => workspace.active)?.legacyId ?? workspaces[0].legacyId,
    profile: { name: (profile?.name && profile.name !== "Alex Morgan") ? profile.name : "Mika", email: profile?.email ?? "" },
    workspaces: workspaces.map((workspace) => {
      const workspaceId = workspace._id;
      const workspaceHabits = habits.filter((habit) => habit.workspaceId.equals(workspaceId));
      const workspaceRoutines = routines.filter((routine) => routine.workspaceId.equals(workspaceId));
      const habitIdByObjectId = new Map(workspaceHabits.map((habit) => [habit._id?.toHexString(), habit.legacyId]));
      const checks: Record<string, Record<string, "pending" | "completed" | "skipped" | "missed" | "micro" | "repaired">> = {};
      const checkUpdates: Record<string, Record<string, string>> = {};
      const checkReasons: Record<string, Record<string, NormalizedReason>> = {};
      completions.filter((completion) => completion.workspaceId.equals(workspaceId)).forEach((completion) => {
        const habitLegacyId = habitIdByObjectId.get(completion.habitId.toHexString());
        if (habitLegacyId) {
          (checks[completion.date] ??= {})[habitLegacyId] = completion.status ?? (completion.completed ? "completed" : "pending");
          (checkUpdates[completion.date] ??= {})[habitLegacyId] = completion.updatedAt.toISOString();
          if (completion.reason) {
            (checkReasons[completion.date] ??= {})[habitLegacyId] = {
              reason: completion.reason,
              ...(completion.reasonNote ? { note: completion.reasonNote } : {}),
            };
          }
        }
      });
      const workspaceSettings = settingsByWorkspace.get(String(workspaceId));
      const journalDraft = workspaceSettings?.journalDraft;
      const startPage = typeof workspaceSettings?.startPage === "string" && pages.has(workspaceSettings.startPage)
        ? workspaceSettings.startPage as NormalizedState["settings"]["startPage"]
        : "overview";

      return {
        id: workspace.legacyId,
        name: workspace.name,
        state: {
          habits: workspaceHabits.map((habit) => ({ id: habit.legacyId, createdAt: habit.createdAt.toISOString(), ...(habit.startDate ? { startDate: habit.startDate } : {}), name: habit.name, category: habit.category, goal: habit.goal, ...(habit.microGoal ? { microGoal: habit.microGoal } : {}), ...(habit.afterHabitId ? { afterHabitId: habit.afterHabitId } : {}), emoji: habit.emoji, tint: habit.tint, ...(habit.deadline ? { deadline: habit.deadline } : {}), schedule: habit.schedule, recurrence: habit.recurrence ?? normalizeRecurrence(null, habit.schedule), ...(habit.reminder ? { reminder: habit.reminder } : {}), streak: 0 })),
          routines: workspaceRoutines.map((routine) => ({ id: routine.legacyId, name: routine.name, description: routine.description, accent: routine.accent, items: routine.items, ...(routine.isSequential !== undefined ? { isSequential: routine.isSequential } : {}), createdAt: routine.createdAt.toISOString(), updatedAt: routine.updatedAt.toISOString() })),
          checks,
          checkUpdates,
          checkReasons,
          entries: entries.filter((entry) => entry.workspaceId.equals(workspaceId)).map((entry) => ({ date: entry.date, note: entry.note, mood: entry.mood })),
          goals: goals.filter((goal) => goal.workspaceId.equals(workspaceId)).map(({ legacyId, title, description, targetValue, currentValue, unit, startDate, targetDate, status, linkedHabitIds }) => ({ id: legacyId, title, description, targetValue, currentValue, unit, startDate, targetDate, status, linkedHabitIds })),
          settings: { theme: workspaceSettings?.theme === "dark" ? "dark" : "light", startPage, reminderPreferences: validateReminderPreferences(workspaceSettings?.reminderPreferences) ?? validateReminderPreferences({})!, ...(workspaceSettings?.streakInsurance ? { streakInsurance: workspaceSettings.streakInsurance } : {}), ...(workspaceSettings?.activeChainRoutineId ? { activeChainRoutineId: workspaceSettings.activeChainRoutineId } : {}) },
          ...(isRecord(journalDraft) ? { journalDraft } : {}),
        },
      };
    }),
  };
}

async function getReadyDatabase(): Promise<Db> {
  const database = await getDatabase();
  await ensureDatabaseSchema(database);
  return database;
}

export async function GET() {
  let user;
  try { user = await getCurrentUser(); } catch { logSafeEvent("api.authentication_failed", "session"); return apiError("DATABASE_ERROR", "Authentication could not be verified.", 503); }
  if (!user) return apiError("UNAUTHORIZED", "Sign in to sync your workspace.", 401);
  try {
    const database = await getReadyDatabase();
    const data = await readStore(database, user.id);
    return NextResponse.json({ data });
  } catch {
    logSafeEvent("api.sync_load_failed", "database");
    return apiError("DATABASE_ERROR", "Workspace data could not be loaded.", 503);
  }
}

export async function POST(request: Request) {
  let user;
  try { user = await getCurrentUser(); } catch { logSafeEvent("api.authentication_failed", "session"); return apiError("DATABASE_ERROR", "Authentication could not be verified.", 503); }
  if (!user) return apiError("UNAUTHORIZED", "Sign in to sync your workspace.", 401);
  const parsed = await readJsonBody(request, 2_000_000);
  if ("error" in parsed) return apiError("VALIDATION_ERROR", parsed.error === "BODY_TOO_LARGE" ? "Sync payload is too large." : "Request body must be valid JSON.", parsed.error === "BODY_TOO_LARGE" ? 413 : 400);
  const store = parseStore(parsed.value);
  if (!store) return apiError("VALIDATION_ERROR", "The browser backup format is invalid.", 400);
  try {
    const database = await getReadyDatabase();
    if (await database.collection("workspaces").countDocuments({ userId: user.id })) {
      return apiError("CONFLICT", "Your account already has app data. Fetch it before migrating this browser.", 409);
    }
    await saveStore(database, store, user.id);
    return NextResponse.json({ saved: true, workspaceCount: store.workspaces.length }, { status: 201 });
  } catch {
    logSafeEvent("api.sync_failed", "database");
    return apiError("DATABASE_ERROR", "Your browser data could not be synced.", 503);
  }
}

export async function PUT(request: Request) {
  let user;
  try { user = await getCurrentUser(); } catch { logSafeEvent("api.authentication_failed", "session"); return apiError("DATABASE_ERROR", "Authentication could not be verified.", 503); }
  if (!user) return apiError("UNAUTHORIZED", "Sign in to sync your workspace.", 401);
  const parsed = await readJsonBody(request, 2_000_000);
  if ("error" in parsed) return apiError("VALIDATION_ERROR", parsed.error === "BODY_TOO_LARGE" ? "Sync payload is too large." : "Request body must be valid JSON.", parsed.error === "BODY_TOO_LARGE" ? 413 : 400);
  const store = parseStore(parsed.value);
  if (!store) return apiError("VALIDATION_ERROR", "The Habitual data format is invalid.", 400);
  try {
    const database = await getReadyDatabase();
    await saveStore(database, store, user.id);
    return NextResponse.json({ saved: true, workspaceCount: store.workspaces.length });
  } catch {
    logSafeEvent("api.sync_failed", "database");
    return apiError("DATABASE_ERROR", "Workspace data could not be saved.", 503);
  }
}
