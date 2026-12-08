import type { PluginClientContext } from "@getpaseo/plugin/client";

let current: PluginClientContext | null = null;

/** Timeline items and panels have no client handle of their own; keep the one Paseo gave the entry. */
export function setPluginClient(client: PluginClientContext | null): void {
  current = client;
}

export function getPluginClient(): PluginClientContext | null {
  return current;
}
