import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { useUi } from "./ui";

/** Chief's crown avatar, matching the mockup's accent tile. */
export function ChiefAvatar({ size = 40 }: { size?: number }) {
  const { theme } = useUi();
  return (
    <View
      accessibilityLabel="Chief"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size / 4),
        backgroundColor: theme.colors.accent,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name="Crown" size={Math.round(size * 0.55)} color={theme.colors.accentForeground} />
    </View>
  );
}
