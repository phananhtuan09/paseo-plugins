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

type ScopeSession = Pick<Session, "projectKey" | "project" | "workspace"> & {
  agent: Pick<Session["agent"], "ref" | "workspace">;
};

export type SessionScope = {
  projectKey: string | null;
  workspaceKey: string | null;
};

export type ScopeOption = { key: string; label: string; detail: string };

export function filterSessions<T extends ScopeSession>(
  sessions: T[],
  scope: SessionScope,
): T[] {
  return sessions.filter(
    (session) =>
      (scope.projectKey === null || session.projectKey === scope.projectKey) &&
      (scope.workspaceKey === null ||
        session.agent.workspace.key === scope.workspaceKey),
  );
}

export function scopeOptions(
  groups: readonly {
    key: string;
    title: string | null;
    items: readonly { hostId: string }[];
  }[],
  sessions: ScopeSession[],
  projectKey: string | null,
  hostLabel: (hostId: string) => string,
) {
  const projects = new Map<string, ScopeOption>();
  const workspaces = new Map<string, ScopeOption>();
  for (const group of groups) {
    const workspace = group.items[0];
    if (!workspace) continue;
    projects.set(group.key, {
      key: group.key,
      label: group.title || "Project chưa có tên",
      detail: hostLabel(workspace.hostId),
    });
  }
  for (const session of sessions) {
    const host = hostLabel(session.agent.ref.hostId);
    if (projectKey === null || projectKey === session.projectKey) {
      const key = session.agent.workspace.key;
      workspaces.set(key, {
        key,
        label: session.workspace,
        detail: session.project + " · " + host,
      });
    }
  }
  const sorted = (options: Map<string, ScopeOption>) =>
    [...options.values()].sort(
      (a, b) =>
        a.label.localeCompare(b.label) || a.detail.localeCompare(b.detail),
    );
  return { projects: sorted(projects), workspaces: sorted(workspaces) };
}
