#!/bin/sh
# Starts or stops the two isolated E2E daemons used by the paseo-bot suite.
# Run it from a normal terminal, not from the Paseo /sh runner (see project-runtime.md).
#   cli    : 127.0.0.1:6801, home /tmp/paseo-e2e-home, PASEO_CLI set (the path a desktop daemon gives plugins)
#   nocli  : 127.0.0.1:6803, home /tmp/paseo-e2e-nocli-home, PASEO_CLI unset (launcher copy) and no `paseo` on PATH
# Usage: e2e-daemons.sh start | stop   (run from the repository root)
set -eu

PASEO_BIN="$(command -v paseo)"
NODE_BIN="$(command -v node)"
CLAUDE_BIN="$(command -v claude || true)"
PLUGIN_DIR="$PWD/paseo-bot"
CLI_HOME=/tmp/paseo-e2e-home
NOCLI_HOME=/tmp/paseo-e2e-nocli-home
NOCLI_BIN=/tmp/paseo-e2e-nocli-bin

config() { # home port
  mkdir -p "$1"
  printf '{"version": 1, "pluginsEnabled": true, "daemon": {"listen": "127.0.0.1:%s", "relay": {"enabled": false}}, "features": {"webUi": {"enabled": true}}}\n' "$2" > "$1/config.json"
}

case "${1:-}" in
  start)
    [ -d "$PLUGIN_DIR" ] || { echo "run from the repository root"; exit 1; }
    config "$CLI_HOME" 6801
    config "$NOCLI_HOME" 6803
    # PATH for the no-CLI daemon holds node and the claude binary, never paseo.
    rm -rf "$NOCLI_BIN"; mkdir -p "$NOCLI_BIN"
    ln -s "$NODE_BIN" "$NOCLI_BIN/node"
    [ -n "$CLAUDE_BIN" ] && ln -s "$CLAUDE_BIN" "$NOCLI_BIN/claude"
    # The `paseo` launcher always sets PASEO_CLI to itself, so a daemon started through it can never lack it.
    # For the no-CLI daemon only, use a copy of the launcher that does not set PASEO_CLI.
    APP_PASEO="/Applications/Paseo.app/Contents/Resources/bin/paseo"
    [ -x "$APP_PASEO" ] || { echo "Paseo.app launcher not found at $APP_PASEO"; exit 1; }
    sed -e "s#^SCRIPT_PATH=\$0#SCRIPT_PATH=$APP_PASEO#" -e 's#PASEO_CLI="${SCRIPT_PATH}" ##' "$APP_PASEO" > "$NOCLI_BIN/launcher.sh"
    chmod +x "$NOCLI_BIN/launcher.sh"
    PASEO_CLI="$PASEO_BIN" "$PASEO_BIN" daemon start --home "$CLI_HOME"
    env -i HOME="$HOME" PATH="$NOCLI_BIN:/usr/bin:/bin" "$NOCLI_BIN/launcher.sh" daemon start --home "$NOCLI_HOME"
    "$PASEO_BIN" plugin install "$PLUGIN_DIR" --home "$CLI_HOME"
    "$PASEO_BIN" plugin install "$PLUGIN_DIR" --home "$NOCLI_HOME"
    "$PASEO_BIN" plugin ls --home "$CLI_HOME"
    "$PASEO_BIN" plugin ls --home "$NOCLI_HOME"
    ;;
  stop)
    "$PASEO_BIN" daemon stop --home "$CLI_HOME" || true
    "$PASEO_BIN" daemon stop --home "$NOCLI_HOME" || true
    rm -rf "$CLI_HOME" "$NOCLI_HOME" "$NOCLI_BIN"
    ;;
  *)
    echo "usage: $0 start|stop"; exit 1 ;;
esac
