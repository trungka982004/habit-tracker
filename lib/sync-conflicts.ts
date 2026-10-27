export interface CompletionState { completed: boolean; status?: "pending" | "completed" | "skipped" | "missed"; reason?: string; reasonNote?: string; updatedAt: Date }

/** Same habit/date is last-write-wins; on identical timestamps, completion wins deterministically. */
export function shouldApplyCompletion(current: CompletionState | null, incoming: CompletionState): boolean {
  if (!current) return true;
  const currentTime = current.updatedAt.getTime();
  const incomingTime = incoming.updatedAt.getTime();
  const priority = (state: CompletionState) => state.status === "skipped" ? 2 : state.status === "completed" || state.completed ? 3 : state.status === "missed" ? 1 : 0;
  return incomingTime > currentTime || (incomingTime === currentTime && priority(incoming) > priority(current));
}

/** Always apply the authenticated identity after caller-supplied query fields. */
export function userScopedFilter(userId: string, criteria: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...criteria, userId };
}
