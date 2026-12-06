// Small pieces the Paseo UI kit (`@getpaseo/plugin/client/ui`) does not provide.
import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Modal, TextInput as PaseoTextInput } from "@getpaseo/plugin/client/ui";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";

export interface Ui {
  theme: PluginTheme;
  compact: boolean;
}

export const UiContext = createContext<Ui | null>(null);

export function useUi(): Ui {
  const ui = useContext(UiContext);
  if (!ui) throw new Error("UiContext missing");
  return ui;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type Tone = "accent" | "success" | "warning" | "danger" | "muted";

export function toneColor(theme: PluginTheme, tone: Tone): string {
  if (tone === "accent") return theme.colors.accent;
  if (tone === "success") return theme.colors.statusSuccess;
  if (tone === "warning") return theme.colors.statusWarning;
  if (tone === "danger") return theme.colors.statusDanger;
  return theme.colors.foregroundMuted;
}

// ---- text

export function Title({ children }: { children: ReactNode }) {
  const { theme, compact } = useUi();
  return (
    <Text accessibilityRole="header" numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: compact ? 18 : 20, fontWeight: "600" }}>
      {children}
    </Text>
  );
}

export function Muted({ children, small, lines }: { children: ReactNode; small?: boolean; lines?: number }) {
  const { theme } = useUi();
  return (
    <Text numberOfLines={lines} style={{ color: theme.colors.foregroundMuted, fontSize: small ? 12 : 13, lineHeight: small ? 16 : 18 }}>
      {children}
    </Text>
  );
}

export function Body({ children, bold, lines }: { children: ReactNode; bold?: boolean; lines?: number }) {
  const { theme } = useUi();
  return (
    <Text numberOfLines={lines} style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: bold ? "600" : "400" }}>
      {children}
    </Text>
  );
}

// ---- feedback

export function Banner({ tone, children, testID }: { tone: "warning" | "danger" | "info"; children: ReactNode; testID?: string }) {
  const { theme } = useUi();
  const color = tone === "info" ? theme.colors.foregroundMuted : toneColor(theme, tone);
  const icon = tone === "danger" ? "CircleAlert" : tone === "warning" ? "TriangleAlert" : "Info";
  return (
    <View
      accessibilityRole="alert"
      testID={testID}
      style={{ flexDirection: "row", gap: 8, alignItems: "flex-start", borderColor: color, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: theme.colors.surface1 }}
    >
      <Icon name={icon} size={16} color={color} />
      <Text style={{ color: theme.colors.foreground, fontSize: 13, lineHeight: 18, flex: 1 }}>{children}</Text>
    </View>
  );
}

export function Spinner({ label }: { label?: string }) {
  const { theme } = useUi();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 }} accessibilityLabel={label ?? "Loading"}>
      <ActivityIndicator size="small" color={theme.colors.foregroundMuted} />
      {label ? <Muted>{label}</Muted> : null}
    </View>
  );
}

/** Placeholder rows shown while a list loads. */
export function Skeleton({ rows = 3, height = 56 }: { rows?: number; height?: number }) {
  const { theme } = useUi();
  return (
    <View style={{ gap: 8 }} accessibilityLabel="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={{ height, borderRadius: 10, backgroundColor: theme.colors.surface1, opacity: 1 - i * 0.25 }} />
      ))}
    </View>
  );
}

export function StatusDot({ tone, busy }: { tone: Tone; busy?: boolean }) {
  const { theme } = useUi();
  const color = toneColor(theme, tone);
  if (busy) return <ActivityIndicator size={12} color={color} accessibilityLabel="Running" />;
  return <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />;
}

export function Badge({
  label,
  tone,
  icon,
  testID,
  solid,
}: {
  label: string;
  tone: Tone;
  icon?: string;
  testID?: string;
  /** Filled background, for the Chief "Lead" badge. */
  solid?: boolean;
}) {
  const { theme } = useUi();
  const color = toneColor(theme, tone);
  return (
    <View
      testID={testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderWidth: 1,
        borderColor: color,
        backgroundColor: solid ? color : "transparent",
      }}
    >
      {icon ? <Icon name={icon} size={12} color={solid ? theme.colors.accentForeground : color} /> : null}
      <Text style={{ color: solid ? theme.colors.accentForeground : color, fontSize: 11, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

// ---- buttons

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  icon?: string;
  disabled?: boolean;
  pending?: boolean;
  testID?: string;
}

export function Button({ label, onPress, variant = "secondary", icon, disabled, pending, testID }: ButtonProps) {
  const { theme, compact } = useUi();
  const off = Boolean(disabled || pending);
  const bg = variant === "primary" ? theme.colors.accent : variant === "secondary" ? theme.colors.surface2 : "transparent";
  const fg =
    variant === "primary" ? theme.colors.accentForeground : variant === "danger" ? theme.colors.statusDanger : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: Boolean(pending) }}
      testID={testID}
      disabled={off}
      onPress={onPress}
      // Visually compact like Paseo's own buttons; the touch target stays 40px on phones.
      hitSlop={compact ? { top: 4, bottom: 4 } : undefined}
      style={({ pressed }) => ({
        height: 32,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        backgroundColor: bg,
        borderColor: variant === "danger" ? theme.colors.statusDanger : variant === "ghost" ? "transparent" : theme.colors.border,
        borderWidth: 1,
        borderRadius: 6,
        paddingHorizontal: 10,
        opacity: off ? 0.5 : pressed ? 0.8 : 1,
      })}
    >
      {pending ? <ActivityIndicator size={14} color={fg} /> : icon ? <Icon name={icon} size={14} color={fg} /> : null}
      <Text style={{ color: fg, fontSize: 13, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  tone,
  disabled,
  pending,
  testID,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  tone?: Tone;
  disabled?: boolean;
  pending?: boolean;
  testID?: string;
}) {
  const { theme } = useUi();
  const color = tone ? toneColor(theme, tone) : theme.colors.foregroundMuted;
  const off = Boolean(disabled || pending);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: Boolean(pending) }}
      testID={testID}
      disabled={off}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
        width: 40,
        height: 40,
        borderRadius: 8,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: pressed || hovered ? theme.colors.surface2 : "transparent",
        opacity: off ? 0.4 : 1,
      })}
    >
      {pending ? <ActivityIndicator size="small" color={color} /> : <Icon name={icon} size={18} color={color} />}
    </Pressable>
  );
}

// ---- selection

/** A segmented control for 2–4 mutually exclusive options. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  testIDPrefix,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  testIDPrefix?: string;
}) {
  const { theme } = useUi();
  return (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: "row", alignSelf: "flex-start", backgroundColor: theme.colors.surface1, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 8, padding: 2 }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option.label}
            testID={testIDPrefix ? `${testIDPrefix}-${option.value}` : undefined}
            onPress={() => onChange(option.value)}
            style={{ minHeight: 40, paddingHorizontal: 14, justifyContent: "center", borderRadius: 6, backgroundColor: active ? theme.colors.surface2 : "transparent" }}
          >
            <Text style={{ color: active ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: 13, fontWeight: active ? "600" : "500" }}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Underlined tabs, like Paseo's own tab strips. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  const { theme } = useUi();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tab.label}
            testID={`tab-${tab.id}`}
            onPress={() => onChange(tab.id)}
            style={{ minHeight: 40, paddingHorizontal: 12, justifyContent: "center", borderBottomWidth: 2, borderBottomColor: active ? theme.colors.accent : "transparent", marginBottom: -1 }}
          >
            <Text style={{ color: active ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: 14, fontWeight: active ? "600" : "500" }}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID?: string }) {
  const { theme } = useUi();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      testID={testID}
      onPress={onPress}
      style={{
        minHeight: 36,
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 12,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: selected ? theme.colors.surface2 : "transparent",
      }}
    >
      {selected ? <Icon name="Check" size={14} color={theme.colors.accent} /> : null}
      <Text style={{ color: selected ? theme.colors.foreground : theme.colors.foregroundMuted, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

// ---- inputs

interface InputProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  multiline?: boolean;
  minHeight?: number;
  testID?: string;
  mono?: boolean;
  invalid?: boolean;
  label?: string;
}

/** A controlled text field; the kit's SettingsInput is single-line and uncontrolled. */
export function Input({ value, onChangeText, placeholder, multiline, minHeight, testID, mono, invalid, label }: InputProps) {
  const { theme } = useUi();
  return (
    <PaseoTextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={theme.colors.foregroundMuted}
      multiline={multiline}
      testID={testID}
      accessibilityLabel={label ?? placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      style={{
        color: theme.colors.foreground,
        backgroundColor: theme.colors.surface0,
        borderColor: invalid ? theme.colors.statusDanger : theme.colors.border,
        borderWidth: 1,
        borderRadius: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        fontSize: 14,
        lineHeight: 20,
        minHeight: multiline ? (minHeight ?? 100) : 40,
        textAlignVertical: multiline ? "top" : "center",
        fontFamily: mono ? "monospace" : undefined,
      }}
    />
  );
}

/** A labelled block inside a SettingsCard for content that is not a one-line row (text areas, lists). */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  const { theme } = useUi();
  return (
    <View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 6 }}>
      <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "500" }}>{label}</Text>
      {hint ? <Muted small>{hint}</Muted> : null}
      {children}
      {error ? <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{error}</Text> : null}
    </View>
  );
}

export function Row({ children, wrap, gap = 8 }: { children: ReactNode; wrap?: boolean; gap?: number }) {
  return <View style={{ flexDirection: "row", alignItems: "center", gap, flexWrap: wrap ? "wrap" : "nowrap" }}>{children}</View>;
}

/** A header row that shows or hides its content; collapsed by default. */
export function Collapsible({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  const { theme } = useUi();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
        testID={testID}
        onPress={() => setOpen(!open)}
        style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16 }}
      >
        <Icon name={open ? "ChevronDown" : "ChevronRight"} size={16} color={theme.colors.foregroundMuted} />
        <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "500", flex: 1 }}>{title}</Text>
      </Pressable>
      {open ? <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>{children}</View> : null}
    </View>
  );
}

// ---- dialogs

/**
 * The kit's Modal, with this plugin's UiContext passed through. On compact layouts Paseo renders
 * the modal as a sheet outside this component tree, so the context must be provided again.
 */
export function UiModal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ui = useUi();
  return (
    <Modal title={title} open onOpenChange={(next) => (next ? undefined : onClose())}>
      <Modal.Content>
        <UiContext.Provider value={ui}>
          <View style={{ gap: 16 }}>{children}</View>
        </UiContext.Provider>
      </Modal.Content>
    </Modal>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel,
  onConfirm,
  onClose,
  pending,
  error,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  pending?: boolean;
  error?: unknown;
}) {
  if (!open) return null;
  return (
    <UiModal title={title} onClose={onClose}>
      <Muted>{message}</Muted>
      {error ? <Banner tone="danger">{errorMessage(error)}</Banner> : null}
      <Row wrap>
        <Button label={confirmLabel} variant="danger" icon="Trash2" pending={pending} onPress={onConfirm} testID="confirm-action" />
        <Button label="Cancel" variant="ghost" onPress={onClose} testID="confirm-cancel" />
      </Row>
    </UiModal>
  );
}

// ---- time

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const units: [number, string][] = [
    [86_400_000, "d"],
    [3_600_000, "h"],
    [60_000, "m"],
  ];
  for (const [ms, unit] of units) {
    if (abs >= ms) {
      const n = Math.round(abs / ms);
      return diff < 0 ? `${n}${unit} ago` : `in ${n}${unit}`;
    }
  }
  return diff < 0 ? "just now" : "in <1m";
}

export function absoluteTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
