import type { Session } from "./session";

// Older bot sessions can lack the paseo-bot label.
export function isBotWorkspace(path: string) {
  return /(?:^|\/)paseo-bot\/bots\/[^/]+\/workspace(?:\/|$)/.test(
    path.replaceAll("\\", "/"),
  );
}

export function isBotSession(agent: {
  labels: Readonly<Record<string, string>>;
  cwd: string;
}) {
  return !!agent.labels["paseo-bot"] || isBotWorkspace(agent.cwd);
}

export type ProjectGroup<T> = {
  key: string;
  label: string;
  hostId: string;
  rows: T[];
};

// Groups by project key, so equally named projects on different hosts stay apart.
export function groupByProject<
  T extends { projectKey: string; project: string; agent: { ref: { hostId: string } } },
>(rows: readonly T[]): ProjectGroup<T>[] {
  const groups = new Map<string, ProjectGroup<T>>();
  for (const row of rows) {
    const group = groups.get(row.projectKey);
    if (group) group.rows.push(row);
    else
      groups.set(row.projectKey, {
        key: row.projectKey,
        label: row.project,
        hostId: row.agent.ref.hostId,
        rows: [row],
      });
  }
  return [...groups.values()];
}
