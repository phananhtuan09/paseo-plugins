import { it } from "node:test";
import assert from "node:assert/strict";
import { filterSessions, isBotSession, isBotWorkspace, scopeOptions } from "./scope.ts";

function session(host: string, project: string, workspace: string, id: string) {
  return {
    projectKey: host + ":project:" + project,
    project,
    workspace,
    agent: {
      ref: {
        kind: "agent" as const,
        hostId: host,
        id,
        key: host + ":agent:" + id,
      },
      workspace: {
        kind: "workspace" as const,
        hostId: host,
        id: workspace,
        key: host + ":workspace:" + workspace,
      },
    },
  };
}

const a = session("local", "Checkout", "main", "a");
const b = session("local", "Checkout", "feature", "b");
const c = session("remote", "Checkout", "main", "c");
const d = session("local", "Docs", "docs", "d");
const sessions = [a, b, c, d];

function group(row: typeof a) {
  return { key: row.projectKey, title: row.project, items: [row.agent.workspace] };
}

it("filters by project and workspace keys without mixing equally named hosts", () => {
  assert.deepEqual(
    filterSessions(sessions, { projectKey: a.projectKey, workspaceKey: null }),
    [a, b],
  );
  assert.deepEqual(
    filterSessions(sessions, {
      projectKey: null,
      workspaceKey: a.agent.workspace.key,
    }),
    [a],
  );
  assert.deepEqual(
    filterSessions(sessions, {
      projectKey: a.projectKey,
      workspaceKey: c.agent.workspace.key,
    }),
    [],
  );
  assert.deepEqual(
    filterSessions(sessions, { projectKey: null, workspaceKey: null }),
    sessions,
  );
});

it("only offers workspaces from the selected project and deduplicates session options", () => {
  const options = scopeOptions(
    [a, c, d].map(group),
    [...sessions, session("local", "Checkout", "main", "e")],
    a.projectKey,
    (host) => host,
  );
  assert.equal(options.projects.length, 3);
  assert.deepEqual(
    options.workspaces.map((option) => option.key),
    [b.agent.workspace.key, a.agent.workspace.key],
  );
  assert.equal(
    options.projects.filter((option) => option.label === "Checkout").length,
    2,
  );
  assert.notEqual(options.projects[0].detail, options.projects[1].detail);
});

it("keeps a selected key valid when a project or workspace is renamed", () => {
  const renamed = { ...a, project: "Payments", workspace: "Main renamed" };
  const options = scopeOptions([group(renamed)], [renamed], a.projectKey, (host) => host);
  assert.equal(options.projects[0].label, "Payments");
  assert.equal(options.workspaces[0].label, "Main renamed");
  assert.deepEqual(
    filterSessions([renamed], {
      projectKey: a.projectKey,
      workspaceKey: a.agent.workspace.key,
    }),
    [renamed],
  );
});

it("lists projects by workspace presence without restricting unarchived sessions", () => {
  const groups = [group(a), group(d), { ...group(c), items: [] }];
  const rows = [a, b, c];
  const options = scopeOptions(groups, rows, null, (host) => host);
  assert.deepEqual(options.projects.map((p) => p.key), [a.projectKey, d.projectKey]);
  assert.deepEqual(filterSessions(rows, { projectKey: null, workspaceKey: null }), rows);
});

it("excludes labeled and legacy Paseo Bot sessions without hiding ordinary workspaces", () => {
  const cwd = "/home/user/.paseo/paseo-bot/bots/chief/workspace";
  assert.ok(isBotWorkspace(cwd));
  assert.ok(isBotSession({ cwd, labels: {} }));
  assert.ok(isBotSession({ cwd: "/other", labels: { "paseo-bot": "chief" } }));
  assert.equal(isBotSession({ cwd: "/projects/workspace", labels: {} }), false);
  assert.equal(isBotWorkspace("/projects/paseo-plugins/paseo-bot"), false);
});
