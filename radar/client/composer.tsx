import { TextInput } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import { blockedReason, title, type Row } from "./rows";
import { Button, metaStyle, type Theme, tint } from "./ui";

// The version is null when the session was working as the message was started.
export type Draft = { key: string; version: string | null; text: string };

export const versionOf = (row: Row) =>
  row.signal.state === "running" ? null : (row.data?.details.version ?? null);

// The session moved on after the user started answering it.
export const isStale = (row: Row, draft: Draft) =>
  draft.version !== null && !!row.data && versionOf(row) !== draft.version;

export interface ComposerProps {
  theme: Theme;
  row: Row;
  draft?: Draft;
  sending: boolean;
  sendLabel: string;
  leaveLabel: string;
  leave: () => void;
  setText: (text: string) => void;
  keepDraft: () => void;
  send: () => void;
}

export function Composer(props: ComposerProps) {
  const { theme, row, draft, sending } = props;
  const [focused, setFocused] = useState(false);
  const [height, setHeight] = useState(0);
  const c = theme.colors;
  const meta = metaStyle(c);
  const canSend = row.signal.canSend;
  const stale = !!draft && isStale(row, draft);
  const ready = canSend && !stale && !sending && !!draft?.text.trim();
  return (
    <View style={{ gap: 8 }}>
      <TextInput
        multiline
        autoFocus
        value={draft?.text ?? ""}
        editable={!sending}
        aria-label={`Tin nhắn gửi đến ${title(row)}`}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={props.setText}
        onContentSizeChange={(event) =>
          setHeight(Math.ceil(event.nativeEvent.contentSize.height))
        }
        onKeyPress={(event) => {
          const native = event.nativeEvent as {
            key: string;
            ctrlKey?: boolean;
            metaKey?: boolean;
          };
          if (native.key === "Enter" && (native.ctrlKey || native.metaKey)) {
            (event as { preventDefault?: () => void }).preventDefault?.();
            if (ready) props.send();
          }
        }}
        placeholder="Nhắn cho agent… (Ctrl+Enter để gửi)"
        placeholderTextColor={c.foregroundMuted}
        style={{
          color: c.foreground,
          fontSize: 14,
          lineHeight: 20,
          height: Math.min(180, Math.max(60, height + 2)),
          padding: 10,
          borderWidth: 1,
          borderColor: focused ? c.statusSuccess : (tint(c.foreground, 0.4) ?? c.border),
          borderRadius: 8,
          backgroundColor: c.surface2,
          textAlignVertical: "top",
        }}
      />
      {!canSend || stale ? (
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <Text role="alert" style={{ ...meta, flexShrink: 1, color: c.statusWarning }}>
            {canSend
              ? "Phiên vừa có hoạt động mới. Xem lại phiên trước khi gửi."
              : blockedReason(row)}
          </Text>
          {canSend && (
            <Button theme={theme} onPress={props.keepDraft}>
              Đã xem, giữ nháp
            </Button>
          )}
        </View>
      ) : (
        row.agent.status === "running" && (
          <Text style={meta}>Phiên đang chạy. Tin sẽ chờ tới khi xong lượt hiện tại.</Text>
        )
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Button theme={theme} variant="ghost" disabled={sending} onPress={props.leave}>
          {props.leaveLabel}
        </Button>
        <View style={{ flex: 1 }} />
        <Button
          theme={theme}
          variant="primary"
          label={`Gửi đến ${title(row)} (Ctrl+Enter)`}
          disabled={!ready}
          onPress={props.send}
        >
          {sending ? "Đang gửi…" : props.sendLabel}
        </Button>
      </View>
    </View>
  );
}
