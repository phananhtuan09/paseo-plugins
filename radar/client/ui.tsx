import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon, Markdown } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, Text, View } from "react-native";
import { previewText, stripRemoteImages } from "./radar";

export type Theme = PluginWorkspacePanelProps["theme"];
export type Colors = Theme["colors"];

// Touch screens need taller targets than a pointer does.
export const TARGET = Platform.OS === "web" ? 32 : 44;

// Type scale: 16 titles, 14 row titles and reading body, 13 row text, 12 meta.
export const metaStyle = (c: Colors) => ({
  color: c.foregroundMuted,
  fontSize: 12,
  lineHeight: 16,
});
export const bodyStyle = (c: Colors) => ({ color: c.foreground, fontSize: 13, lineHeight: 19 });

export const hoverOf = (state: { pressed: boolean }) =>
  state.pressed || !!(state as { hovered?: boolean }).hovered;

// Adds transparency to a theme color; unknown formats fall back to null.
export function tint(color: string, alpha: number) {
  const hex = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex;
    const value = Number.parseInt(full, 16);
    return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
  }
  const rgb = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
  return null;
}

export function clock(at: string) {
  const date = new Date(at);
  return Number.isNaN(date.getTime())
    ? ""
    : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function relativeTime(at: string) {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return "";
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return "vừa xong";
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} giờ`;
  return `${Math.round(hours / 24)} ngày`;
}

export function Button({
  theme,
  children,
  onPress,
  variant = "secondary",
  disabled = false,
  label,
  icon,
}: {
  theme: Theme;
  children: ReactNode;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
  label?: string;
  icon?: string;
}) {
  const c = theme.colors;
  const color =
    variant === "primary"
      ? c.accentForeground
      : variant === "ghost"
        ? c.foregroundMuted
        : c.foreground;
  return (
    <Pressable
      role="button"
      aria-label={label}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={(state) => ({
        minHeight: TARGET,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: variant === "ghost" ? 8 : 12,
        borderRadius: 6,
        backgroundColor:
          variant === "primary"
            ? c.accent
            : variant === "secondary" || hoverOf(state)
              ? c.surface2
              : "transparent",
        opacity: disabled ? 0.45 : hoverOf(state) && variant !== "ghost" ? 0.85 : 1,
      })}
    >
      {!!icon && <Icon name={icon} size={14} color={color} />}
      <Text
        numberOfLines={1}
        style={{ flexShrink: 0, fontSize: 13, fontWeight: variant === "primary" ? "600" : "500", color }}
      >
        {children}
      </Text>
    </Pressable>
  );
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled?.()
      .then((value) => active && setReduced(value))
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener?.("reduceMotionChanged", setReduced);
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);
  return reduced;
}

export function Spinner({
  color,
  size = 14,
  background = false,
}: {
  color: string;
  size?: number;
  // Work left running after the turn: slower spokes instead of the arc.
  background?: boolean;
}) {
  const reduced = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.timing(value, {
        toValue: 1,
        duration: background ? 2800 : 1400,
        easing: Easing.linear,
        useNativeDriver: false,
      }),
    );
    loop.start();
    return () => {
      loop.stop();
      value.setValue(0);
    };
  }, [background, reduced, value]);
  const rotate = value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <Animated.View style={{ width: size, height: size, transform: [{ rotate }] }}>
      {background ? (
        // The spokes fade around the circle so the rotation is visible.
        Array.from({ length: 8 }, (_, index) => (
          <View
            key={index}
            style={{
              position: "absolute",
              left: (size - 1.5) / 2,
              width: 1.5,
              height: size,
              opacity: 0.3 + index * 0.1,
              transform: [{ rotate: `${index * 45}deg` }],
            }}
          >
            <View style={{ height: size * 0.3, borderRadius: 1, backgroundColor: color }} />
          </View>
        ))
      ) : (
        <Icon name="LoaderCircle" size={size} color={color} />
      )}
    </Animated.View>
  );
}

// A message bubble: the agent speaks on the left, the user on the right.
export function Bubble({
  theme,
  label,
  text,
  mine = false,
}: {
  theme: Theme;
  label: string;
  text: string;
  mine?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const c = theme.colors;
  const long = text.length > 200 || text.split("\n", 5).length > 4;
  return (
    <View style={{ gap: 4, alignItems: mine ? "flex-end" : "flex-start" }}>
      <Text role="heading" aria-level={3} style={{ ...metaStyle(c), fontWeight: "600" }}>
        {label}
      </Text>
      <View
        style={{
          maxWidth: "94%",
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: 16,
          borderTopLeftRadius: mine ? 16 : 4,
          borderTopRightRadius: mine ? 4 : 16,
          backgroundColor: (mine && tint(c.accent, 0.3)) || c.surface2,
        }}
      >
        {long && !expanded ? (
          <Text
            selectable
            numberOfLines={4}
            style={{ color: c.foreground, fontSize: 14, lineHeight: 21 }}
          >
            {previewText(text).slice(0, 400).trimEnd()}
          </Text>
        ) : (
          <Markdown>{stripRemoteImages(text)}</Markdown>
        )}
        {long && (
          <Pressable
            role="button"
            aria-label={`${expanded ? "Thu gọn" : "Xem thêm"} · ${label}`}
            aria-expanded={expanded}
            onPress={() => setExpanded(!expanded)}
            style={{ alignSelf: "flex-start", minHeight: TARGET, justifyContent: "center" }}
          >
            <Text
              style={{ fontSize: 13, fontWeight: "600", color: mine ? c.foreground : c.statusSuccess }}
            >
              {expanded ? "Thu gọn" : "Xem thêm"}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
