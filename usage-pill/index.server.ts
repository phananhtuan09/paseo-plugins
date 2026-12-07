import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readProviderAccounts } from "./server/accounts";
import { readOmpUsage } from "./server/omp-usage";
import { providerAccounts } from "./shared/accounts";
import { ompUsage } from "./shared/omp-usage";

export default function contribute(server: PluginServerContext) {
  server.handle(ompUsage, readOmpUsage);
  server.handle(providerAccounts, readProviderAccounts);
  return () => {};
}
