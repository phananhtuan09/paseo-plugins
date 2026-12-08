# usage-pill

Composer pills showing the agent provider's plan usage (session/weekly %) and the agent's context-window use.
For OMP agents, the usage pill reads quota from the `omp usage --json` CLI on the daemon machine.
For Claude and Codex, including custom provider profiles such as a second Claude account (`"extends": "claude"` with its own `CLAUDE_CONFIG_DIR`), the usage pill shows the quota of the account that the agent's provider is signed in to.
It reads that account's email from `<CLAUDE_CONFIG_DIR or ~>/.claude.json` or `<CODEX_HOME or ~/.codex>/auth.json` on the daemon machine.
For OpenCode Go agents, the usage pill reads the rolling 5-hour, weekly and monthly allowance from Paseo's built-in `opencode-go-usage-source`, using the daemon machine's OpenCode login.

## Prerequisites

- The Paseo daemon runs on this machine and the `paseo` CLI is on `PATH`.
- Node.js and npm are installed.
- The daemon version satisfies `requirements.paseo` in `paseo-plugin.json` (`>=0.11.0`); check it with `paseo daemon status --json`.
  0.11.0 is the first Paseo build whose built-in plugin list includes `opencode-go-usage-source`; older daemons are refused at install time so the OpenCode Go pill cannot silently stay missing.
- Plugins are enabled on the daemon: the root `"pluginsEnabled": true` field in `<daemon home>/config.json`.
  If it is false or missing, ask the human before enabling it, because plugins are trusted, unsandboxed code.
  After enabling, run `paseo reload --json` and require `pluginsEnabled` in `appliedPaths`.
- Optional: the `omp` CLI on the daemon's `PATH` for OMP quota.
- For OpenCode Go: a Paseo build that ships the built-in `opencode-go-usage-source` (verified on 0.19.2), and the
  `opencode` CLI on the daemon's `PATH`, signed in with an active Go plan. `opencode auth list` must show
  `OpenCode Go` or `OpenCode Console`.

## Install

Run from this directory:

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"
paseo plugin ls
```

The plugin must show `running` with no error.
Paseo loads the plugin from this directory, so keep the source in place after installing.
If `usage-pill` is already installed from another directory, run `paseo plugin remove usage-pill` first.

## Update

After editing the source:

```bash
npm install
npm run typecheck
paseo plugin reload usage-pill
```

Do not restart the daemon to load source changes; a restart kills running agents.

## Verify

Open an agent in the Paseo app and confirm the composer track bar shows the usage pill (for example `Claude 12%/40%`) and the `Ctx N%` pill after the agent's first turn.
For an OpenCode Go agent (`opencode` provider, model `opencode-go/<model>`), the usage pill shows `OpenCode Go N%` and its tooltip lists the 5-hour, weekly and monthly allowance with reset times.
Hover a pill to see the per-window details and reset times.

Automated runtime E2E lives in `e2e/` and runs against an isolated E2E daemon, never your own; follow `.claude/skills/runtime-e2e-test/references/project-runtime.md` at the repository root.

## Troubleshoot

- `paseo plugin ls` shows the status and load error.
- `paseo plugin logs usage-pill` shows recent plugin output, including `[usage-pill]` errors.
- No `OpenCode Go` pill on an OpenCode Go agent:
  - `opencode auth list` must show an active `OpenCode Go` or `OpenCode Console` login; run `opencode auth login` to add one.
  - `paseo plugin ls` must show the built-in `opencode-go-usage-source` as `running`; `paseo plugin logs opencode-go-usage-source`
    reports credential and HTTP failures (`401` expired/invalid key, `403` no Go entitlement).
  - The agent model must be `opencode-go/<model>`; other `opencode` models have no Go allowance.
- A `requires Paseo >=x.y.z` install error means the daemon is older than `requirements.paseo`; update Paseo first.

## Remove

```bash
paseo plugin remove usage-pill
```

Removing a local plugin keeps its source directory.
