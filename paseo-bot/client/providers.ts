import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";

export interface ProviderOption {
  id: string;
  label: string;
  enabled: boolean;
  status: string;
  models: { id: string; label: string }[];
  modes: { id: string; label: string }[];
  defaultModeId: string | null;
}

export function useProviders() {
  const paseo = usePaseo();
  return useQuery({
    queryKey: ["paseo-bot", "providers"],
    queryFn: async (): Promise<ProviderOption[]> => {
      const snapshot = await paseo.providers.snapshot();
      return snapshot.entries.map((entry) => ({
        id: entry.provider,
        label: entry.label ?? entry.provider,
        enabled: entry.enabled,
        status: entry.status,
        models: (entry.models ?? []).map((m) => ({ id: m.id, label: m.label ?? m.id })),
        modes: (entry.modes ?? []).map((m) => ({ id: m.id, label: m.label ?? m.id })),
        defaultModeId: entry.defaultModeId ?? null,
      }));
    },
    refetchInterval: 15_000,
  });
}

export function providerIssue(providers: ProviderOption[] | undefined, providerId: string): string | null {
  if (!providers) return null;
  const entry = providers.find((p) => p.id === providerId);
  if (!entry) return `Provider "${providerId}" no longer exists.`;
  if (!entry.enabled) return `Provider "${providerId}" is disabled.`;
  if (entry.status !== "ready") return `Provider "${providerId}" is ${entry.status}.`;
  return null;
}

/** The mode a new bot starts in: the provider's Auto mode when it has one, else its default. */
export function defaultAutoMode(provider: ProviderOption | undefined): string | null {
  if (!provider) return null;
  const auto = provider.modes.find((m) => m.id === "auto") ?? provider.modes.find((m) => /^auto\b/i.test(m.label));
  return auto?.id ?? provider.defaultModeId;
}
