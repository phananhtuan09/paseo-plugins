export interface TaskFocus {
  taskId: string | null;
  token: number;
}

const focused = new Map<string, TaskFocus>();
const listeners = new Set<() => void>();

/** The task a Chief chat's panel should reveal; a new token retargets an open panel. */
export function focusTask(agentId: string, taskId: string | null): void {
  focused.set(agentId, { taskId, token: Date.now() + Math.random() });
  for (const listener of listeners) listener();
}

export function taskFocusFor(agentId: string): TaskFocus | undefined {
  return focused.get(agentId);
}

export function subscribeTaskFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
