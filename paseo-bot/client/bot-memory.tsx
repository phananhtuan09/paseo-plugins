import { useRpc } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { CHIEF_ID, memoryGet, memorySave, serviceCardGet, serviceCardSave } from "../shared/contracts";
import { Badge, Banner, Button, Input, Muted, Row, Skeleton, errorMessage, useUi } from "./ui";

const kb = (bytes: number) => Math.round(bytes / 102.4) / 10;

export function BotMemory({ botId }: { botId: string }) {
  const { theme } = useUi();
  const toast = useToast();
  const read = useRpc(memoryGet);
  const save = useRpc(memorySave);
  const memory = useQuery({ queryKey: ["paseo-bot", "memory", botId], queryFn: () => read({ botId }), staleTime: 0, gcTime: 0 });
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState<string>("");
  const [baseRevision, setBaseRevision] = useState<string>("");
  const [conflict, setConflict] = useState(false);

  // Load the file into the draft once; later server changes must not overwrite typing.
  useEffect(() => {
    // Cached data from an earlier visit may be stale; seed only from a fetch made after mounting.
    if (memory.data && draft === null && memory.isFetchedAfterMount) {
      setDraft(memory.data.content);
      setSaved(memory.data.content);
      setBaseRevision(memory.data.revision);
    }
  }, [memory.data, memory.isFetchedAfterMount, draft]);

  const submit = useMutation({
    mutationFn: () => save({ botId, content: draft ?? "", baseRevision }),
    onSuccess: (result) => {
      if (result.status === "conflict") {
        setConflict(true);
        return;
      }
      setConflict(false);
      setSaved(draft ?? "");
      setBaseRevision(result.revision);
      toast.show("Memory saved", { variant: "success" });
    },
  });

  const reload = useMutation({
    mutationFn: () => memory.refetch(),
    onSuccess: (fresh) => {
      if (fresh.data) {
        setDraft(fresh.data.content);
        setSaved(fresh.data.content);
        setBaseRevision(fresh.data.revision);
      }
      setConflict(false);
    },
  });

  if (draft === null) {
    return memory.error ? <Banner tone="danger">{errorMessage(memory.error)}</Banner> : <Skeleton rows={1} height={320} />;
  }

  const info = memory.data;
  const maxLines = info?.maxLines ?? 200;
  const maxBytes = info?.maxBytes ?? 24 * 1024;
  const lines = draft.split("\n").length;
  const bytes = new TextEncoder().encode(draft).length;
  const over = lines > maxLines || bytes > maxBytes;
  const dirty = draft !== saved;

  return (
    <View style={{ gap: 20 }}>
      <SettingsSection title="MEMORY.md" info={<Muted small>The bot's long-term memory. New chats load the first {maxLines} lines or {kb(maxBytes)} KB.</Muted>}>
        <SettingsCard>
          <View style={{ padding: 12, gap: 10 }}>
            {conflict ? (
              <Banner tone="danger" testID="memory-conflict">
                The file changed while you were editing, so your text was not saved. Reload to see the latest version (your draft will be replaced).
              </Banner>
            ) : null}
            {over ? (
              <Banner tone="warning">Over the load limit. Content past {maxLines} lines or {kb(maxBytes)} KB is not loaded into new chats.</Banner>
            ) : null}
            <Input value={draft} onChangeText={setDraft} multiline minHeight={360} mono testID="memory-editor" label="Memory file" />
            <Row wrap gap={10}>
              <Text testID="memory-counter" style={{ fontSize: 12, fontVariant: ["tabular-nums"], color: over ? theme.colors.statusWarning : theme.colors.foregroundMuted }}>
                {lines} / {maxLines} lines · {kb(bytes)} / {kb(maxBytes)} KB
              </Text>
              {dirty ? <Badge label="Unsaved changes" tone="warning" icon="CircleDot" testID="memory-dirty" /> : null}
              <View style={{ flex: 1 }} />
              <Button label="Reload from file" icon="RotateCcw" variant="ghost" testID="memory-reload" pending={reload.isPending} onPress={() => reload.mutate()} />
              <Button label="Save memory" icon="Save" variant="primary" testID="memory-save" disabled={!dirty} pending={submit.isPending} onPress={() => submit.mutate()} />
            </Row>
            {submit.error ? <Banner tone="danger">{errorMessage(submit.error)}</Banner> : null}
          </View>
        </SettingsCard>
      </SettingsSection>
      {botId === CHIEF_ID ? null : <ServiceCard botId={botId} />}
    </View>
  );
}

/** `memory/service-card.md`: what the bot can do, which Chief reads before assigning work. */
function ServiceCard({ botId }: { botId: string }) {
  const read = useRpc(serviceCardGet);
  const save = useRpc(serviceCardSave);
  const card = useQuery({ queryKey: ["paseo-bot", "service-card", botId], queryFn: () => read({ botId }), staleTime: 0, gcTime: 0 });
  const [draft, setDraft] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [revision, setRevision] = useState("");
  const [conflict, setConflict] = useState(false);

  useEffect(() => {
    if (card.data && draft === null && card.isFetchedAfterMount) {
      setDraft(card.data.content);
      setSaved(card.data.content);
      setRevision(card.data.revision);
    }
  }, [card.data, card.isFetchedAfterMount, draft]);

  const submit = useMutation({
    mutationFn: () => save({ botId, content: draft ?? "", baseRevision: revision }),
    onSuccess: (result) => {
      if (result.status === "conflict") {
        setConflict(true);
        return;
      }
      setConflict(false);
      setSaved(draft ?? "");
      setRevision(result.revision);
    },
  });
  const reload = useMutation({
    mutationFn: () => card.refetch(),
    onSuccess: (fresh) => {
      if (fresh.data) {
        setDraft(fresh.data.content);
        setSaved(fresh.data.content);
        setRevision(fresh.data.revision);
      }
      setConflict(false);
    },
  });

  if (draft === null) {
    return card.error ? <Banner tone="danger">{errorMessage(card.error)}</Banner> : <Skeleton rows={1} height={200} />;
  }

  return (
    <SettingsSection
      title="Service card"
      info={<Muted small>memory/service-card.md. Chief reads this to choose a bot. The bot keeps it current; you can edit it here.</Muted>}
    >
      <SettingsCard>
        <View style={{ padding: 12, gap: 10 }}>
          {conflict ? <Banner tone="danger">The card changed while you were editing. Reload to see the latest version.</Banner> : null}
          <Input
            value={draft}
            onChangeText={setDraft}
            multiline
            minHeight={180}
            mono
            testID="service-card-editor"
            label="Service card"
            placeholder={"What this bot can do\nInputs it needs\nRequired checks\nWorking repos or folders"}
          />
          <Row wrap gap={10}>
            {draft !== saved ? <Badge label="Unsaved changes" tone="warning" icon="CircleDot" /> : <Muted small>Saved. Chief reads this card.</Muted>}
            <View style={{ flex: 1 }} />
            <Button label="Reload" icon="RotateCcw" variant="ghost" pending={reload.isPending} onPress={() => reload.mutate()} />
            <Button label="Save card" icon="Save" variant="primary" disabled={draft === saved} pending={submit.isPending} onPress={() => submit.mutate()} />
          </Row>
          {submit.error ? <Banner tone="danger">{errorMessage(submit.error)}</Banner> : null}
        </View>
      </SettingsCard>
    </SettingsSection>
  );
}
