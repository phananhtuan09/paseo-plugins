import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { Image, View } from "react-native";
import type { Avatar as AvatarData } from "../shared/contracts";
import { avatarGet } from "../shared/contracts";
import { useUi } from "./ui";

const GRID = 5;

function seeded(seed: number) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/** A left-right symmetric 5x5 pattern; the same seed always gives the same pattern. */
export function pixelCells(seed: number): boolean[][] {
  const next = seeded(seed);
  const rows: boolean[][] = [];
  for (let y = 0; y < GRID; y++) {
    const half = [next() > 0.5, next() > 0.5, next() > 0.5];
    rows.push([half[0], half[1], half[2], half[1], half[0]]);
  }
  return rows;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

export function BotAvatar({ botId, avatar, size = 40 }: { botId: string | null; avatar: AvatarData; size?: number }) {
  const { theme } = useUi();
  const getAvatar = useRpc(avatarGet);
  const upload = useQuery({
    queryKey: ["paseo-bot", "avatar", botId, avatar.kind],
    queryFn: () => getAvatar({ botId: botId as string }),
    enabled: avatar.kind === "upload" && botId !== null,
  });

  if (avatar.kind === "url" && avatar.url) {
    return <Image accessibilityLabel="Bot avatar" source={{ uri: avatar.url }} style={{ width: size, height: size, borderRadius: 8 }} />;
  }
  if (avatar.kind === "upload" && upload.data?.dataUri) {
    return (
      <Image
        accessibilityLabel="Bot avatar"
        source={{ uri: upload.data.dataUri }}
        style={{ width: size, height: size, borderRadius: 8 }}
      />
    );
  }
  const cells = pixelCells(avatar.seed);
  const hue = avatar.seed % 3;
  const color = [theme.colors.accent, theme.colors.statusSuccess, theme.colors.statusWarning][hue];
  const cell = size / (GRID + 1);
  return (
    <View
      accessibilityLabel="Bot avatar"
      testID="bot-avatar-pixel"
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        backgroundColor: theme.colors.surface2,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {cells.map((row, y) => (
        <View key={y} style={{ flexDirection: "row" }}>
          {row.map((on, x) => (
            <View key={x} style={{ width: cell, height: cell, backgroundColor: on ? color : "transparent" }} />
          ))}
        </View>
      ))}
    </View>
  );
}
