import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { botList, CHIEF_ID } from "../shared/contracts";
import { BotAvatar } from "./avatar";
import { ChiefAvatar } from "./chief";
import { BotGeneral } from "./bot-general";
import { BotMemory } from "./bot-memory";
import { BotRoutines } from "./bot-routines";
import { BotSkills } from "./bot-skills";
import { openBotsScreen } from "./nav";
import { Badge, Banner, IconButton, Muted, Skeleton, Tabs, Title, UiContext, errorMessage } from "./ui";

type TabId = "general" | "memory" | "skills" | "routines";

export function BotScreen({ theme, layout, params, navigation }: PluginScreenProps) {
  const ui = useMemo(() => ({ theme, compact: layout.compact }), [theme, layout.compact]);
  const botId = params.botId ?? "new";
  const isNew = botId === "new";
  const list = useRpc(botList);
  const bots = useQuery({ queryKey: ["paseo-bot", "bots"], queryFn: () => list({}) });
  const bot = bots.data?.bots.find((b) => b.id === botId) ?? null;
  const [tab, setTab] = useState<TabId>("general");

  const tabs: { id: TabId; label: string }[] = isNew
    ? [{ id: "general", label: "General" }]
    : [
        { id: "general", label: "General" },
        { id: "memory", label: "Memory" },
        { id: "skills", label: "Skills" },
        { id: "routines", label: "Routines" },
      ];

  let content;
  if (!isNew && !bot) {
    content = bots.error ? (
      <Banner tone="danger">{errorMessage(bots.error)}</Banner>
    ) : bots.isLoading ? (
      <Skeleton rows={4} />
    ) : (
      <Banner tone="warning">This bot no longer exists.</Banner>
    );
  } else if (tab === "general") {
    content = <BotGeneral key={bot?.id ?? "new"} bot={bot} />;
  } else if (!bot) {
    content = null;
  } else if (tab === "memory") {
    content = <BotMemory botId={bot.id} />;
  } else if (tab === "skills") {
    content = <BotSkills botId={bot.id} />;
  } else {
    content = (
      <BotRoutines
        botId={bot.id}
        archived={Boolean(bot.archivedAt)}
        onOpenAgent={navigation ? (agentId) => navigation.openAgent({ agentId }) : undefined}
      />
    );
  }

  return (
    <UiContext.Provider value={ui}>
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
        contentContainerStyle={{ padding: layout.compact ? 16 : 24, gap: 16, maxWidth: 880, width: "100%", alignSelf: "center" }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          {layout.compact ? null : <IconButton icon="ArrowLeft" label="Back to bots" onPress={openBotsScreen} testID="back-to-bots" />}
          {bot?.id === CHIEF_ID ? <ChiefAvatar size={36} /> : bot ? <BotAvatar botId={bot.id} avatar={bot.avatar} size={36} /> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Title>{isNew ? "New bot" : (bot?.name ?? "Bot")}</Title>
            {bot ? (
              <Muted small lines={1}>
                {bot.provider}
                {bot.model ? ` · ${bot.model}` : ""}
              </Muted>
            ) : null}
          </View>
          {bot?.id === CHIEF_ID ? <Badge label="Chief" tone="accent" icon="Crown" solid /> : null}
          {bot?.archivedAt ? <Badge label="Archived" tone="muted" icon="Archive" /> : null}
        </View>
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
        {content}
      </ScrollView>
    </UiContext.Provider>
  );
}
