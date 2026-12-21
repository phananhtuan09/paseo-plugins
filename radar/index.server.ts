import type { PluginServerContext } from "@getpaseo/plugin/server";
import { registerOpenItems } from "./server/open-items.ts";

export default function contribute(server: PluginServerContext) {
  registerOpenItems(server);
  return () => {};
}
