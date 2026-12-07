import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// Paseo reports every login of a provider family under the family id ("claude", "codex"),
// with the account email in the display name. This maps each configured provider id,
// including custom profiles such as "claude-2", to its family and signed-in email.
export const providerAccounts = defineRpc({
  name: "usage.accounts",
  input: z.object({}),
  output: z.object({
    accounts: z.record(z.string(), z.object({ family: z.string(), email: z.string().nullable() })),
  }),
});
