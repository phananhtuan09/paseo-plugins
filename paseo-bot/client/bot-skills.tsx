import { useRpc } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSwitch, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { skillAvailable, skillDelete, skillImport, skillList, skillSave, type Skill } from "../shared/contracts";
import { Banner, UiModal, Body, Button, ConfirmModal, Field, IconButton, Input, Muted, Row, Skeleton, errorMessage } from "./ui";

const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;

function SkillEditor({ botId, skill, onDone }: { botId: string; skill: Skill | null; onDone: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const save = useRpc(skillSave);
  const [name, setName] = useState(skill?.name ?? "");
  const [description, setDescription] = useState(skill?.description ?? "");
  const [body, setBody] = useState(skill?.body ?? "");
  const mutation = useMutation({
    mutationFn: () => save({ botId, skill: { name, description, body }, previousName: skill?.name ?? null }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["paseo-bot", "skills", botId] });
      toast.show(`Skill ${name} saved`, { variant: "success" });
      onDone();
    },
  });
  const nameError = name && !NAME.test(name) ? "Use lowercase letters, digits and hyphens." : null;
  const dirty = !skill || name !== skill.name || description !== skill.description || body !== skill.body;
  const valid = NAME.test(name) && description.trim().length > 0;
  return (
    <UiModal title={skill ? `Edit ${skill.name}` : "New skill"} onClose={onDone}>
        <View style={{ gap: 4, marginHorizontal: -16 }}>
          <Field label="Name" hint="Lowercase letters, digits and hyphens." error={nameError}>
            <Input value={name} onChangeText={setName} placeholder="skill-name" testID="skill-name" label="Skill name" invalid={Boolean(nameError)} />
          </Field>
          <Field label="When to use it">
            <Input value={description} onChangeText={setDescription} placeholder="Describe when the bot should use this skill" testID="skill-description" label="Skill description" />
          </Field>
          <Field label="SKILL.md content">
            <Input value={body} onChangeText={setBody} multiline minHeight={200} mono placeholder="Instructions…" testID="skill-body" label="Skill instructions" />
          </Field>
        </View>
        {mutation.error ? <Banner tone="danger">{errorMessage(mutation.error)}</Banner> : null}
        <Row wrap>
          <Button label="Save skill" icon="Save" variant="primary" testID="skill-save" disabled={!valid || !dirty} pending={mutation.isPending} onPress={() => mutation.mutate()} />
          <Button label="Cancel" variant="ghost" onPress={onDone} />
        </Row>
    </UiModal>
  );
}

export function BotSkills({ botId }: { botId: string }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const list = useRpc(skillList);
  const available = useRpc(skillAvailable);
  const importSkillRpc = useRpc(skillImport);
  const del = useRpc(skillDelete);
  const skills = useQuery({ queryKey: ["paseo-bot", "skills", botId], queryFn: () => list({ botId }) });
  const machine = useQuery({ queryKey: ["paseo-bot", "skills-available"], queryFn: () => available({}) });
  const [editing, setEditing] = useState<Skill | "new" | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["paseo-bot", "skills", botId] });
  const remove = useMutation({
    mutationFn: (name: string) => del({ botId, name }),
    onSuccess: (_result, name) => {
      setDeleting(null);
      void refresh();
      toast.show(`Skill ${name} deleted`, { variant: "success" });
    },
  });
  const importPicked = useMutation({
    mutationFn: async () => {
      let count = 0;
      for (const item of machine.data?.skills ?? []) {
        if (!picked[`${item.source}/${item.name}`]) continue;
        await importSkillRpc({ botId, source: item.source, name: item.name });
        count++;
      }
      return count;
    },
    onSuccess: (count) => {
      setPicked({});
      void refresh();
      toast.show(`Copied ${count} skill${count === 1 ? "" : "s"}`, { variant: "success" });
    },
  });

  const own = skills.data?.skills ?? [];
  const ownNames = new Set(own.map((s) => s.name));
  const pickedCount = Object.values(picked).filter(Boolean).length;
  const query = search.trim().toLowerCase();
  const machineSkills = (machine.data?.skills ?? []).filter(
    (s) => !query || s.name.includes(query) || s.description.toLowerCase().includes(query),
  );

  return (
    <View style={{ gap: 20 }}>
      <SettingsSection
        title="Bot skills"
        info={<Muted small>Added on top of the provider's global skills. Changes apply to new chats.</Muted>}
        trailing={<Button label="New skill" icon="Plus" variant="primary" testID="skill-new" onPress={() => setEditing("new")} />}
      >
        {skills.isLoading ? (
          <Skeleton rows={2} />
        ) : (
          <SettingsCard>
            {own.length === 0 ? (
              <View style={{ padding: 16 }}>
                <Muted>This bot has no skills yet. Create one or copy one from this machine below.</Muted>
              </View>
            ) : null}
            {own.map((skill, i) => (
              <View key={skill.name}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 16, paddingRight: 8, paddingVertical: 8 }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Body bold lines={1}>
                      {skill.name}
                    </Body>
                    <Muted small lines={2}>
                      {skill.description}
                    </Muted>
                  </View>
                  <IconButton icon="Pencil" label={`Edit ${skill.name}`} testID={`skill-edit-${skill.name}`} onPress={() => setEditing(skill)} />
                  <IconButton icon="Trash2" tone="danger" label={`Delete ${skill.name}`} testID={`skill-delete-${skill.name}`} onPress={() => setDeleting(skill.name)} />
                </View>
              </View>
            ))}
          </SettingsCard>
        )}
      </SettingsSection>

      <SettingsSection title="Copy from this machine" info={<Muted small>Selected skills are copied into the bot. Each copy is independent of the original.</Muted>}>
        {machine.isLoading ? <Skeleton rows={3} height={48} /> : null}
        {machine.error ? <Banner tone="danger">{errorMessage(machine.error)}</Banner> : null}
        {(machine.data?.skills ?? []).length > 6 ? (
          <Input value={search} onChangeText={setSearch} placeholder="Search skills" testID="skill-search" label="Search machine skills" />
        ) : null}
        {machine.data && machine.data.skills.length === 0 ? <Muted>No skills found in ~/.claude/skills or ~/.agents/skills.</Muted> : null}
        {machineSkills.length > 0 ? (
          <SettingsCard>
            {machineSkills.map((item) => {
              const key = `${item.source}/${item.name}`;
              return (
                <SettingsSwitch
                  key={key}
                  label={item.name}
                  hint={`${ownNames.has(item.name) ? "Replaces the bot's copy. " : ""}${(item.description.length > 160 ? `${item.description.slice(0, 159)}…` : item.description)}`}
                  value={picked[key] ?? false}
                  onValueChange={(value) => setPicked((prev) => ({ ...prev, [key]: value }))}
                  testID={`skill-pick-${item.name}`}
                />
              );
            })}
          </SettingsCard>
        ) : machine.data && query ? (
          <Muted>No skill matches "{search}".</Muted>
        ) : null}
        {importPicked.error ? <Banner tone="danger">{errorMessage(importPicked.error)}</Banner> : null}
        <View style={{ alignSelf: "flex-start" }}>
          <Button
            label={pickedCount > 0 ? `Copy ${pickedCount} selected` : "Copy selected"}
            icon="Copy"
            variant="primary"
            testID="skill-import"
            disabled={pickedCount === 0}
            pending={importPicked.isPending}
            onPress={() => importPicked.mutate()}
          />
        </View>
      </SettingsSection>

      {editing ? (
        <SkillEditor key={editing === "new" ? "new" : editing.name} botId={botId} skill={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
      ) : null}
      <ConfirmModal
        open={deleting !== null}
        title={`Delete skill ${deleting ?? ""}?`}
        message="The bot's copy is removed. New chats will no longer have this skill."
        confirmLabel="Delete skill"
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </View>
  );
}
