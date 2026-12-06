/** Adds any missing default memory sections without touching what the owner or Chief wrote. */
export function mergeChiefMemory(content: string): string {
  const sections = ["## Owner preferences", "## Delegation rules", "## Bot notes"];
  const missing = sections.filter((section) => !content.includes(section));
  if (missing.length === 0) return content;
  const base = content.trim().length > 0 ? content.trimEnd() : "# Memory";
  return `${base}\n\n${missing.map((section) => `${section}\n`).join("\n")}`;
}
