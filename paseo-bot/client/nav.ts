import type { PluginOpenScreenInput } from "@getpaseo/plugin/client";

let opener: ((input: PluginOpenScreenInput) => void) | null = null;

export function setOpenScreen(fn: ((input: PluginOpenScreenInput) => void) | null): void {
  opener = fn;
}

export function openBotScreen(botId: string): void {
  opener?.({ screenId: "bot", params: { botId } });
}

export function openBotsScreen(): void {
  opener?.({ screenId: "bots" });
}
