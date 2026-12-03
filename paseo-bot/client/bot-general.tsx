import { useRpc } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import {
  avatarSet,
  botArchive,
  botCreate,
  botDelete,
  botRestore,
  botUpdate,
  protocolGet,
  type Avatar,
  type Bot,
} from "../shared/contracts";
import { BotAvatar, randomSeed } from "./avatar";
import { openBotScreen, openBotsScreen } from "./nav";
import { defaultAutoMode, providerIssue, useProviders } from "./providers";
import { Badge, Banner, Button, Collapsible, ConfirmModal, Field, Input, Muted, Row, Spinner, errorMessage, useUi } from "./ui";
import { canPickImage, pickAvatarPng } from "./web";

const sameAvatar = (a: Avatar, b: Avatar) => a.kind === b.kind && a.seed === b.seed && (a.url ?? "") === (b.url ?? "");

export function BotGeneral({ bot }: { bot: Bot | null }) {
  const { theme } = useUi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const providers = useProviders();
  const create = useRpc(botCreate);
  const update = useRpc(botUpdate);
  const archive = useRpc(botArchive);
  const restore = useRpc(botRestore);
  const remove = useRpc(botDelete);
  const setAvatar = useRpc(avatarSet);
  const getProtocol = useRpc(protocolGet);
  const protocol = useQuery({ queryKey: ["paseo-bot", "protocol"], queryFn: () => getProtocol({}) });

  const [name, setName] = useState(bot?.name ?? "");
  const [soul, setSoul] = useState(bot?.soul ?? "");
  const [provider, setProvider] = useState(bot?.provider ?? "");
  const [model, setModel] = useState(bot?.model ?? "");
  const [modeId, setModeId] = useState<string | null>(bot?.modeId ?? null);
  const [avatar, setAvatarState] = useState<Avatar>(bot?.avatar ?? { kind: "pixel", seed: randomSeed() });
  const [showUrl, setShowUrl] = useState(bot?.avatar.kind === "url");
  const [url, setUrl] = useState(bot?.avatar.kind === "url" ? (bot.avatar.url ?? "") : "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const enabledProviders = (providers.data ?? []).filter((p) => p.enabled);
  const selected = providers.data?.find((p) => p.id === provider);

  // A new bot starts on the first enabled provider, in its Auto mode.
  useEffect(() => {
    if (bot || provider || enabledProviders.length === 0) return;
    pickProvider(enabledProviders[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot, provider, enabledProviders.length]);

  function pickProvider(id: string) {
    const next = providers.data?.find((p) => p.id === id);
    setProvider(id);
    setModel(next?.models[0]?.id ?? "");
    setModeId(defaultAutoMode(next));
  }

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["paseo-bot"] });
  const input = { name, soul, provider, model, modeId, avatar };
  const dirty =
    !bot ||
    name !== bot.name ||
    soul !== bot.soul ||
    provider !== bot.provider ||
    model !== bot.model ||
    modeId !== bot.modeId ||
    !sameAvatar(avatar, bot.avatar);
  const nameError = !name.trim() ? "Name is required" : null;

  const save = useMutation({
    mutationFn: async () => {
      if (nameError) throw new Error(nameError);
      if (!provider) throw new Error("Choose a provider");
      return bot ? update({ botId: bot.id, ...input }) : create(input);
    },
    onSuccess: (saved) => {
      void invalidate();
      toast.show(bot ? "Saved. Changes apply to new chats." : `${saved.name} created`, { variant: "success" });
      if (!bot) openBotScreen(saved.id);
    },
  });
  const upload = useMutation({
    mutationFn: async () => {
      if (!bot) return null;
      const png = await pickAvatarPng();
      return png ? setAvatar({ botId: bot.id, pngBase64: png }) : null;
    },
    onSuccess: (saved) => {
      if (!saved) return;
      setAvatarState(saved.avatar);
      void invalidate();
      toast.show("Avatar updated", { variant: "success" });
    },
  });
  const archiveMutation = useMutation({
    mutationFn: () => (bot?.archivedAt ? restore({ botId: bot.id }) : archive({ botId: (bot as Bot).id })),
    onSuccess: () => {
      void invalidate();
      toast.show(bot?.archivedAt ? "Bot restored" : "Bot archived. Its routines are paused.", { variant: "success" });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: () => remove({ botId: (bot as Bot).id }),
    onSuccess: () => {
      setConfirmDelete(false);
      openBotsScreen();
      toast.show("Bot deleted", { variant: "success" });
      void invalidate();
    },
  });

  const issue = bot ? providerIssue(providers.data, bot.provider) : null;
  const archived = Boolean(bot?.archivedAt);

  const saveBar = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 10,
        padding: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: dirty && bot ? theme.colors.statusWarning : theme.colors.border,
        backgroundColor: theme.colors.surface1,
      }}
    >
      <View style={{ flex: 1, minWidth: 160, alignItems: "flex-start" }}>
        {bot ? (
          dirty ? (
            <Badge label="Unsaved changes" tone="warning" icon="CircleDot" testID="bot-dirty" />
          ) : (
            <Muted small>All changes saved. Changes apply to new chats.</Muted>
          )
        ) : (
          <Muted small>Avatar upload, memory, skills and routines are available after creating the bot.</Muted>
        )}
      </View>
      <Button
        label={bot ? "Save changes" : "Create bot"}
        icon={bot ? "Save" : "Plus"}
        variant="primary"
        testID="bot-save"
        disabled={!dirty || Boolean(nameError) || !provider}
        pending={save.isPending}
        onPress={() => save.mutate()}
      />
    </View>
  );

  return (
    <View style={{ gap: 20 }}>
      {archived ? <Banner tone="warning">This bot is archived. Its routines are paused and New chat is hidden until you restore it.</Banner> : null}
      {issue ? <Banner tone="warning">{issue} New chat is disabled and routine runs will be recorded as errors.</Banner> : null}

      <SettingsSection title="Identity">
        <SettingsCard>
          <SettingsRow label="Avatar" hint={canPickImage ? "Pixel art, an uploaded image or an image URL." : "Pixel art or an image URL."}>
            <Row wrap>
              <BotAvatar botId={bot?.id ?? null} avatar={avatar} size={48} />
              <Button label="Reroll" icon="Dices" testID="avatar-reroll" onPress={() => setAvatarState({ kind: "pixel", seed: randomSeed() })} />
              {canPickImage ? (
                <Button label="Upload" icon="Upload" testID="avatar-upload" disabled={!bot} pending={upload.isPending} onPress={() => upload.mutate()} />
              ) : null}
            </Row>
          </SettingsRow>
          <View style={{ paddingHorizontal: 16, paddingTop: showUrl ? 12 : 0, paddingBottom: 12, gap: 8 }}>
            {upload.error ? <Banner tone="danger">{errorMessage(upload.error)}</Banner> : null}
            {showUrl ? (
              <Row wrap>
                <View style={{ flex: 1, minWidth: 200 }}>
                  <Input value={url} onChangeText={setUrl} placeholder="https://example.com/avatar.png" testID="avatar-url" label="Image URL" invalid={url.length > 0 && !/^https?:\/\//.test(url)} />
                </View>
                <Button
                  label="Use URL"
                  testID="avatar-use-url"
                  disabled={!/^https?:\/\//.test(url)}
                  onPress={() => setAvatarState({ kind: "url", seed: avatar.seed, url })}
                />
              </Row>
            ) : (
              <View style={{ alignSelf: "flex-start" }}>
                <Button label="Use image URL" icon="Link" variant="ghost" testID="avatar-show-url" onPress={() => setShowUrl(true)} />
              </View>
            )}
          </View>
          <SettingsInput label="Name" initialValue={name} onChangeText={setName} placeholder="Bot name" error={bot ? nameError : null} testID="bot-name" />
          <Field label="SOUL" hint="The bot's role and working style. Loaded into every new chat.">
            <Input value={soul} onChangeText={setSoul} multiline minHeight={120} placeholder="Who is this bot and how does it work?" testID="bot-soul" label="SOUL" />
          </Field>
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Runtime">
        <SettingsCard>
          {providers.isLoading ? (
            <View style={{ paddingHorizontal: 16 }}>
              <Spinner label="Loading providers…" />
            </View>
          ) : null}
          {providers.error ? (
            <View style={{ padding: 16 }}>
              <Banner tone="danger">{errorMessage(providers.error)}</Banner>
            </View>
          ) : null}
          {enabledProviders.length > 0 ? (
            <SettingsSelect
              label="Provider"
              testID="bot-provider"
              value={provider}
              onValueChange={pickProvider}
              options={[
                ...(provider && !enabledProviders.some((p) => p.id === provider) ? [{ value: provider, label: `${provider} (unavailable)` }] : []),
                ...enabledProviders.map((p) => ({ value: p.id, label: p.label })),
              ]}
            />
          ) : null}
          {selected && selected.models.length > 0 ? (
            <SettingsSelect
              label="Model"
              testID="bot-model"
              value={model}
              onValueChange={setModel}
              options={selected.models.map((m) => ({ value: m.id, label: m.label }))}
            />
          ) : null}
          {selected && selected.modes.length > 0 ? (
            <SettingsSelect
              label="Approval mode"
              hint="Auto lets routines run unattended."
              testID="bot-mode"
              value={modeId ?? ""}
              onValueChange={(value) => setModeId(value || null)}
              options={selected.modes.map((m) => ({ value: m.id, label: m.label }))}
            />
          ) : null}
        </SettingsCard>
      </SettingsSection>

      {saveBar}
      {save.error ? <Banner tone="danger">{errorMessage(save.error)}</Banner> : null}

      <SettingsSection title="Work protocol">
        <SettingsCard>
          <Collapsible title="Shared protocol loaded into every chat (read-only)" testID="protocol-toggle">
            {protocol.isLoading ? <Spinner /> : null}
            <Text selectable style={{ color: theme.colors.foreground, fontFamily: "monospace", fontSize: 12, lineHeight: 18 }} testID="protocol-text">
              {protocol.data?.text ?? ""}
            </Text>
          </Collapsible>
        </SettingsCard>
      </SettingsSection>

      {bot ? (
        <SettingsSection title="Danger zone">
          <SettingsCard>
            <SettingsAction
              label={archived ? "Restore bot" : "Archive bot"}
              hint={archived ? "Turns routines and New chat back on." : "Pauses routines and hides New chat. Chats and memory are kept."}
              actionLabel={archived ? "Restore" : "Archive"}
              disabled={archiveMutation.isPending}
              onPress={() => archiveMutation.mutate()}
              testID="bot-archive"
            />
            <SettingsAction
              label="Delete bot"
              hint={archived ? "Removes memory, skills, routines and avatar. Past chats stay in Paseo." : "Archive the bot first to delete it."}
              actionLabel="Delete"
              disabled={!archived}
              onPress={() => setConfirmDelete(true)}
              testID="bot-delete"
              error={archiveMutation.error ? errorMessage(archiveMutation.error) : null}
            />
          </SettingsCard>
        </SettingsSection>
      ) : null}

      {bot ? (
        <ConfirmModal
          open={confirmDelete}
          title={`Delete ${bot.name}?`}
          message="This removes the bot's memory, skills, routines and avatar. Past chats stay in Paseo. This cannot be undone."
          confirmLabel="Delete bot"
          pending={deleteMutation.isPending}
          error={deleteMutation.error}
          onConfirm={() => deleteMutation.mutate()}
          onClose={() => setConfirmDelete(false)}
        />
      ) : null}
    </View>
  );
}
