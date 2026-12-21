import { it } from "node:test";
import assert from "node:assert/strict";
import { groupByProject, isBotSession, isBotWorkspace } from "./scope.ts";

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

it("groups by project key without mixing equally named projects on different hosts", () => {
  const groups = groupByProject(sessions);
  assert.deepEqual(
    groups.map((group) => [group.key, group.rows]),
    [
      [a.projectKey, [a, b]],
      [c.projectKey, [c]],
      [d.projectKey, [d]],
    ],
  );
  assert.equal(groups[0].label, groups[1].label);
  assert.notEqual(groups[0].hostId, groups[1].hostId);
});

it("excludes labeled and legacy Paseo Bot sessions without hiding ordinary workspaces", () => {
  const cwd = "/home/user/.paseo/paseo-bot/bots/chief/workspace";
  assert.ok(isBotWorkspace(cwd));
  assert.ok(isBotSession({ cwd, labels: {} }));
  assert.ok(isBotSession({ cwd: "/other", labels: { "paseo-bot": "chief" } }));
  assert.equal(isBotSession({ cwd: "/projects/workspace", labels: {} }), false);
  assert.equal(isBotWorkspace("/projects/paseo-plugins/paseo-bot"), false);
});
