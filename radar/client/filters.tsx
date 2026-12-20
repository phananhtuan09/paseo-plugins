import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { ScopeOption } from "./scope";

type Theme = PluginWorkspacePanelProps["theme"];
export function ScopePicker({
  theme,
  label,
  allLabel,
  options,
  value,
  expanded,
  onToggle,
  onSelect,
}: {
  theme: Theme;
  label: string;
  allLabel: string;
  options: ScopeOption[];
  value: string | null;
  expanded: boolean;
  onToggle: () => void;
  onSelect: (value: string | null) => void;
}) {
  const c = theme.colors;
  const selected = options.find((option) => option.key === value);
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 11, color: c.foregroundMuted }}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={{
          minHeight: 34,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 9,
          paddingVertical: 6,
          borderWidth: 1,
          borderColor: value !== null ? c.accent : c.border,
          borderRadius: 6,
          backgroundColor: c.surface1,
        }}
      >
        <Text
          numberOfLines={1}
          style={{ flex: 1, fontSize: 12, color: c.foreground }}
        >
          {selected?.label ??
            (value === null ? allLabel : "Không còn khả dụng")}
        </Text>
        <Icon
          name={expanded ? "ChevronUp" : "ChevronDown"}
          size={14}
          color={c.foregroundMuted}
        />
      </Pressable>
      {expanded && (
        <ScrollView
          nestedScrollEnabled
          style={{
            maxHeight: 208,
            borderWidth: 1,
            borderColor: c.border,
            borderRadius: 6,
            backgroundColor: c.surface1,
          }}
        >
          {[{ key: null, label: allLabel, detail: "" }, ...options].map(
            (option) => (
              <Pressable
                key={option.key ?? "all"}
                accessibilityRole="button"
                accessibilityState={{ selected: option.key === value }}
                onPress={() => onSelect(option.key)}
                style={{
                  minHeight: 34,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 7,
                  padding: 8,
                  backgroundColor:
                    option.key === value ? c.surface2 : c.surface1,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 12, color: c.foreground }}>
                    {option.label}
                  </Text>
                  {!!option.detail && (
                    <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>
                      {option.detail}
                    </Text>
                  )}
                </View>
                {option.key === value && (
                  <Icon name="Check" size={14} color={c.accent} />
                )}
              </Pressable>
            ),
          )}
        </ScrollView>
      )}
    </View>
  );
}
