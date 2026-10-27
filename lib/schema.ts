import {
  type Db,
  type Document,
  type IndexDescription,
  ObjectId,
} from "mongodb";

export type HabitCategory = "wellness" | "mindfulness" | "learning" | "fitness" | "lifestyle";
export type HabitualPage = "overview" | "habits" | "insights" | "journal";
export type JournalMood = "Great" | "Good" | "Okay" | "Low" | "";
export type HabitRecurrence =
  | { type: "daily" }
  | { type: "weekdays" }
  | { type: "weekly"; weekdays: number[] }
  | { type: "weekly_frequency"; timesPerWeek: number }
  | { type: "interval"; interval: number; unit: "day" | "week"; anchorDate: string }
  | { type: "monthly_day"; dayOfMonth: number }
  | { type: "monthly_frequency"; timesPerMonth: number }
  | { type: "custom"; weekdays?: number[]; interval?: number; unit?: "day" | "week"; anchorDate?: string; timesPerWeek?: number; timesPerMonth?: number };
export interface HabitReminder { enabled: boolean; time: string; timezone: string; days: number[] }
export interface ReminderPreferences {
  enabled: boolean; timezone: string; soundEnabled: boolean; missedHabits: boolean;
  quietHours: { enabled: boolean; start: string; end: string };
  weeklyReview: { enabled: boolean; day: number; time: string };
}

export interface WorkspaceDocument {
  _id?: ObjectId;
  userId: string;
  legacyId: string;
  name: string;
  normalizedName: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface HabitDocument {
  _id?: ObjectId;
  userId: string;
  workspaceId: ObjectId;
  legacyId: string;
  name: string;
  category: HabitCategory;
  goal: string;
  microGoal?: string;
  afterHabitId?: string;
  emoji: string;
  tint: string;
  deadline?: string;
  startDate?: string;
  schedule: number[];
  recurrence?: HabitRecurrence;
  reminder?: HabitReminder;
  archived: boolean;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface RoutineStackItem {
  name: string;
  category: HabitCategory;
  goal: string;
  microGoal?: string;
  afterHabitId?: string;
  emoji: string;
  tint: string;
  deadline?: string;
  schedule: number[];
  recurrence: HabitRecurrence;
}

export interface RoutineStackDocument {
  _id?: ObjectId;
  userId: string;
  workspaceId: ObjectId;
  legacyId: string;
  name: string;
  description: string;
  accent: string;
  isSequential?: boolean;
  items: RoutineStackItem[];
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface HabitCompletionDocument {
  _id?: ObjectId;
  userId: string;
  workspaceId: ObjectId;
  habitId: ObjectId;
  date: string;
  completed: boolean;
  status?: "completed" | "skipped" | "missed" | "pending" | "micro" | "repaired";
  reason?: string;
  reasonNote?: string;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface GoalDocument {
  _id?: ObjectId;
  userId: string;
  workspaceId: ObjectId;
  legacyId: string;
  title: string;
  description: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  startDate: string;
  targetDate: string;
  status: "active" | "completed";
  linkedHabitIds: string[];
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface JournalEntryDocument {
  _id?: ObjectId;
  userId: string;
  workspaceId: ObjectId;
  date: string;
  note: string;
  mood: JournalMood;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface WorkspaceSettingsDocument {
  _id?: ObjectId;
  userId: string;
  workspaceId: ObjectId;
  theme: "light" | "dark";
  startPage: HabitualPage;
  reminderPreferences?: ReminderPreferences;
  journalDraft?: { date: string; note: string; mood: JournalMood };
  streakInsurance?: {
    shieldsBanked: number;
    maxShields?: number;
    autoApply?: boolean;
    lastEarnedDate?: string;
  };
  activeChainRoutineId?: string;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

export interface UserProfileDocument {
  _id?: ObjectId;
  userId: string;
  name: string;
  email: string;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

const dateString = { bsonType: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" };
const timestampFields = {
  createdAt: { bsonType: "date" },
  updatedAt: { bsonType: "date" },
  version: { bsonType: ["int", "long"], minimum: 1 },
};

type CollectionSchema = {
  name: string;
  validator: Document;
  indexes: IndexDescription[];
};

const schemas: CollectionSchema[] = [
  {
    name: "users",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["email", "normalizedEmail", "name", "passwordHash", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          email: { bsonType: "string", minLength: 3, maxLength: 254 },
          normalizedEmail: { bsonType: "string", minLength: 3, maxLength: 254 },
          name: { bsonType: "string", minLength: 1, maxLength: 80 },
          passwordHash: { bsonType: "string", pattern: "^scrypt\\$" },
          createdAt: { bsonType: "date" },
          updatedAt: { bsonType: "date" },
          version: { bsonType: ["int", "long"], minimum: 1 },
        },
      },
    },
    indexes: [
      { key: { normalizedEmail: 1 }, name: "users_normalized_email_unique", unique: true },
    ],
  },
  {
    name: "authRateLimits",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["key", "count", "expiresAt"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          key: { bsonType: "string", minLength: 1, maxLength: 64 },
          count: { bsonType: ["int", "long"], minimum: 1 },
          expiresAt: { bsonType: "date" },
        },
      },
    },
    indexes: [
      { key: { key: 1 }, name: "auth_rate_limit_key_unique", unique: true },
      { key: { expiresAt: 1 }, name: "auth_rate_limit_expiry", expireAfterSeconds: 0 },
    ],
  },
  {
    name: "workspaces",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["userId", "legacyId", "name", "normalizedName", "active", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          userId: { bsonType: "string", minLength: 1, maxLength: 128 },
          legacyId: { bsonType: "string", minLength: 1, maxLength: 128 },
          name: { bsonType: "string", minLength: 1, maxLength: 64 },
          normalizedName: { bsonType: "string", minLength: 1, maxLength: 64 },
          active: { bsonType: "bool" },
          ...timestampFields,
        },
      },
    },
    indexes: [
      { key: { userId: 1, normalizedName: 1 }, name: "workspace_user_name_unique", unique: true },
      { key: { userId: 1, legacyId: 1 }, name: "workspace_user_legacy_unique", unique: true },
      { key: { userId: 1, updatedAt: -1 }, name: "workspace_user_updated" },
    ],
  },
  {
    name: "habits",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["userId", "workspaceId", "legacyId", "name", "category", "goal", "emoji", "tint", "schedule", "archived", "sortOrder", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          userId: { bsonType: "string", minLength: 1, maxLength: 128 },
          workspaceId: { bsonType: "objectId" },
          legacyId: { bsonType: "string", minLength: 1, maxLength: 128 },
          name: { bsonType: "string", minLength: 1, maxLength: 80 },
          category: { enum: ["wellness", "mindfulness", "learning", "fitness", "lifestyle"] },
          goal: { bsonType: "string", maxLength: 120 },
          microGoal: { bsonType: "string", maxLength: 120 },
          afterHabitId: { bsonType: "string", maxLength: 128 },
          emoji: { bsonType: "string", maxLength: 16 },
          tint: { bsonType: "string", pattern: "^#[0-9a-fA-F]{6}$" },
          deadline: { bsonType: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
          startDate: dateString,
          schedule: { bsonType: "array", uniqueItems: true, items: { bsonType: ["int", "long"], minimum: 0, maximum: 6 } },
          recurrence: { bsonType: "object" },
          reminder: {
            bsonType: "object", required: ["enabled", "time", "timezone", "days"], additionalProperties: false,
            properties: { enabled: { bsonType: "bool" }, time: { bsonType: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, timezone: { bsonType: "string", minLength: 1, maxLength: 100 }, days: { bsonType: "array", uniqueItems: true, items: { bsonType: ["int", "long"], minimum: 0, maximum: 6 } } },
          },
          archived: { bsonType: "bool" },
          sortOrder: { bsonType: ["int", "long", "double"] },
          ...timestampFields,
        },
      },
    },
    indexes: [
      { key: { userId: 1, workspaceId: 1, legacyId: 1 }, name: "habit_user_workspace_legacy_unique", unique: true },
      { key: { workspaceId: 1, archived: 1, sortOrder: 1 }, name: "habits_workspace_order" },
      { key: { workspaceId: 1, category: 1 }, name: "habits_workspace_category" },
    ],
  },
  {
    name: "routineStacks",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["userId", "workspaceId", "legacyId", "name", "description", "accent", "items", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          userId: { bsonType: "string", minLength: 1, maxLength: 128 },
          workspaceId: { bsonType: "objectId" },
          legacyId: { bsonType: "string", minLength: 1, maxLength: 128 },
          name: { bsonType: "string", minLength: 1, maxLength: 60 },
          description: { bsonType: "string", maxLength: 240 },
          accent: { bsonType: "string", pattern: "^#[0-9a-fA-F]{6}$" },
          isSequential: { bsonType: "bool" },
          items: {
            bsonType: "array", minItems: 1, maxItems: 30,
            items: {
              bsonType: "object", required: ["name", "category", "goal", "emoji", "tint", "schedule", "recurrence"], additionalProperties: false,
              properties: {
                name: { bsonType: "string", minLength: 1, maxLength: 80 },
                category: { enum: ["wellness", "mindfulness", "learning", "fitness", "lifestyle"] },
                goal: { bsonType: "string", maxLength: 120 },
                microGoal: { bsonType: "string", maxLength: 120 },
                afterHabitId: { bsonType: "string", maxLength: 128 },
                emoji: { bsonType: "string", maxLength: 16 },
                tint: { bsonType: "string", pattern: "^#[0-9a-fA-F]{6}$" },
                deadline: { bsonType: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" },
                schedule: { bsonType: "array", uniqueItems: true, items: { bsonType: ["int", "long"], minimum: 0, maximum: 6 } },
                recurrence: { bsonType: "object" },
              },
            },
          },
          ...timestampFields,
        },
      },
    },
    indexes: [
      { key: { userId: 1, workspaceId: 1, legacyId: 1 }, name: "routine_user_workspace_legacy_unique", unique: true },
      { key: { userId: 1, workspaceId: 1, updatedAt: -1 }, name: "routines_workspace_updated" },
    ],
  },
  {
    name: "habitCompletions",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["userId", "workspaceId", "habitId", "date", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          userId: { bsonType: "string", minLength: 1, maxLength: 128 },
          workspaceId: { bsonType: "objectId" },
          habitId: { bsonType: "objectId" },
          date: dateString,
          completed: { bsonType: "bool" },
          status: { enum: ["pending", "completed", "skipped", "missed", "micro", "repaired"] },
          reason: { bsonType: "string", maxLength: 64 },
          reasonNote: { bsonType: "string", maxLength: 200 },
          ...timestampFields,
        },
      },
    },
    indexes: [
      { key: { userId: 1, workspaceId: 1, habitId: 1, date: 1 }, name: "completion_user_habit_day_unique", unique: true },
      { key: { workspaceId: 1, date: -1 }, name: "completions_workspace_day" },
      { key: { habitId: 1, date: -1 }, name: "completions_habit_day" },
    ],
  },
  {
    name: "goals",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["userId", "workspaceId", "legacyId", "title", "description", "targetValue", "currentValue", "unit", "startDate", "targetDate", "status", "linkedHabitIds", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" }, userId: { bsonType: "string", minLength: 1, maxLength: 128 }, workspaceId: { bsonType: "objectId" },
          legacyId: { bsonType: "string", minLength: 1, maxLength: 128 }, title: { bsonType: "string", minLength: 1, maxLength: 100 }, description: { bsonType: "string", maxLength: 1000 },
          targetValue: { bsonType: ["int", "long", "double"], minimum: 0 }, currentValue: { bsonType: ["int", "long", "double"], minimum: 0 }, unit: { bsonType: "string", maxLength: 32 },
          startDate: dateString, targetDate: dateString, status: { enum: ["active", "completed"] }, linkedHabitIds: { bsonType: "array", uniqueItems: true, items: { bsonType: "string", maxLength: 128 } }, ...timestampFields,
        },
      },
    },
    indexes: [
      { key: { userId: 1, workspaceId: 1, legacyId: 1 }, name: "goal_user_workspace_legacy_unique", unique: true },
      { key: { userId: 1, workspaceId: 1, status: 1, targetDate: 1 }, name: "goals_user_workspace_status" },
    ],
  },
  {
    name: "journalEntries",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["userId", "workspaceId", "date", "note", "mood", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          userId: { bsonType: "string", minLength: 1, maxLength: 128 },
          workspaceId: { bsonType: "objectId" },
          date: dateString,
          note: { bsonType: "string", maxLength: 10000 },
          mood: { enum: ["Great", "Good", "Okay", "Low", ""] },
          ...timestampFields,
        },
      },
    },
    indexes: [
      { key: { userId: 1, workspaceId: 1, date: 1 }, name: "journal_user_workspace_day_unique", unique: true },
      { key: { workspaceId: 1, createdAt: -1 }, name: "journal_workspace_recent" },
    ],
  },
  {
    name: "workspaceSettings",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["userId", "workspaceId", "theme", "startPage", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          userId: { bsonType: "string", minLength: 1, maxLength: 128 },
          workspaceId: { bsonType: "objectId" },
          theme: { enum: ["light", "dark"] },
          startPage: { enum: ["overview", "habits", "insights", "journal"] },
          reminderPreferences: {
            bsonType: "object", required: ["enabled", "timezone", "soundEnabled", "missedHabits", "quietHours", "weeklyReview"], additionalProperties: false,
            properties: {
              enabled: { bsonType: "bool" }, timezone: { bsonType: "string", minLength: 1, maxLength: 100 }, soundEnabled: { bsonType: "bool" }, missedHabits: { bsonType: "bool" },
              quietHours: { bsonType: "object", required: ["enabled", "start", "end"], additionalProperties: false, properties: { enabled: { bsonType: "bool" }, start: { bsonType: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, end: { bsonType: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" } } },
              weeklyReview: { bsonType: "object", required: ["enabled", "day", "time"], additionalProperties: false, properties: { enabled: { bsonType: "bool" }, day: { bsonType: ["int", "long"], minimum: 0, maximum: 6 }, time: { bsonType: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" } } },
            },
          },
          journalDraft: {
            bsonType: "object",
            required: ["date", "note", "mood"],
            additionalProperties: false,
            properties: { date: dateString, note: { bsonType: "string", maxLength: 10000 }, mood: { enum: ["Great", "Good", "Okay", "Low", ""] } },
          },
          streakInsurance: {
            bsonType: "object",
            required: ["shieldsBanked"],
            additionalProperties: false,
            properties: {
              shieldsBanked: { bsonType: ["int", "long"], minimum: 0, maximum: 50 },
              maxShields: { bsonType: ["int", "long"], minimum: 1, maximum: 10 },
              autoApply: { bsonType: "bool" },
              lastEarnedDate: dateString,
            },
          },
          activeChainRoutineId: { bsonType: "string", maxLength: 128 },
          ...timestampFields,
        },
      },
    },
    indexes: [
      { key: { userId: 1, workspaceId: 1 }, name: "settings_user_workspace_unique", unique: true },
    ],
  },
  {
    name: "userProfiles",
    validator: {
      $jsonSchema: {
        bsonType: "object",
        required: ["userId", "name", "email", "createdAt", "updatedAt", "version"],
        additionalProperties: false,
        properties: {
          _id: { bsonType: "objectId" },
          userId: { bsonType: "string", minLength: 1, maxLength: 128 },
          name: { bsonType: "string", minLength: 1, maxLength: 80 },
          email: { bsonType: "string", maxLength: 254, pattern: "^(|[^\\s@]+@[^\\s@]+\\.[^\\s@]+)$" },
          ...timestampFields,
        },
      },
    },
    indexes: [
      { key: { userId: 1 }, name: "profile_user_unique", unique: true },
    ],
  },
];

const obsoleteIndexes: Record<string, string[]> = {
  workspaces: ["workspace_owner_name_unique", "workspace_owner_legacy_unique", "workspace_owner_updated"],
  userProfiles: ["profile_owner_unique"],
};

async function applyDatabaseSchema(database: Db): Promise<string[]> {
  const existingCollections = new Set(
    (await database.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name),
  );
  const ready: string[] = [];

  for (const schema of schemas) {
    if (existingCollections.has(schema.name)) {
      await database.command({
        collMod: schema.name,
        validator: schema.validator,
        validationLevel: "strict",
        validationAction: "error",
      });
    } else {
      await database.createCollection(schema.name, {
        validator: schema.validator,
        validationLevel: "strict",
        validationAction: "error",
      });
    }

    const collection = database.collection(schema.name);
    const existingIndexes = new Set((await collection.listIndexes().toArray()).map((index) => index.name));
    for (const indexName of obsoleteIndexes[schema.name] ?? []) {
      if (existingIndexes.has(indexName)) await collection.dropIndex(indexName);
    }
    await collection.createIndexes(schema.indexes);
    ready.push(schema.name);
  }

  return ready;
}

const globalSchemaCache = globalThis as typeof globalThis & {
  databaseSchemaPromises?: Map<string, Promise<string[]>>;
};

export async function ensureDatabaseSchema(database: Db): Promise<string[]> {
  const cache = globalSchemaCache.databaseSchemaPromises ??= new Map();
  const cacheKey = database.databaseName;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const setup = applyDatabaseSchema(database);
  cache.set(cacheKey, setup);
  try {
    return await setup;
  } catch (error) {
    cache.delete(cacheKey);
    throw error;
  }
}
