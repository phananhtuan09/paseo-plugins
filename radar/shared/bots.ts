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
