import type { HabitCategory, HabitRecurrence } from "./schema";

/** Client-safe shape of one reusable habit definition in a workspace routine. */
export interface RoutineStackItemContract {
  name: string;
  category: HabitCategory;
  goal: string;
  emoji: string;
  tint: string;
  deadline?: string;
  schedule: number[];
  recurrence: HabitRecurrence;
}

/** Stable, versioned routine data synchronized inside the owning workspace. */
export interface RoutineStackContract {
  id: string;
  name: string;
  description: string;
  accent: string;
  items: RoutineStackItemContract[];
  createdAt: string;
  updatedAt: string;
}

/** The persistence boundary used by the legacy browser surface. */
export interface WorkspaceRepository {
  loadLocal<T>(): T | null;
  saveLocal<T>(store: T): void;
  sync<T>(method: "GET" | "POST" | "PUT", store?: T): Promise<{ data?: T; [key: string]: unknown }>;
}
