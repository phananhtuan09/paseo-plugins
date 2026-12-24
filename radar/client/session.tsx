import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import {
  type AgentRef,
  useAgent,
  usePaseo,
  useWorkspace,
} from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { readTimeline, type Timeline } from "./radar";
import { mergePeers, type Peer } from "./tree";

export interface Session {
  agent: PluginAgentSnapshot;
  workspace: string;
  project: string;
  projectKey: string;
  data?: Timeline;
  // Sessions that messaged this one, kept while the panel is open.
  peers: Peer[];
  loading: boolean;
  error: string;
}

interface Props {
  reference: AgentRef;
  online: boolean;
  publish: (key: string, session: Session | null) => void;
}

export function SessionWatcher({ reference, online, publish }: Props) {
  const agent = useAgent(reference);
  return agent ? (
    <SessionReader agent={agent} online={online} publish={publish} />
  ) : null;
}

function SessionReader({
  agent,
  online,
  publish,
}: Omit<Props, "reference"> & { agent: PluginAgentSnapshot }) {
  const paseo = usePaseo();
  const workspace = useWorkspace(agent.workspace);
  const active =
    agent.status === "running" ||
    agent.status === "initializing" ||
    agent.backgroundWork.count > 0;
  const query = useQuery({
    queryKey: [
      "radar",
      agent.ref.key,
      agent.status,
      agent.attentionReason,
      agent.backgroundWork.count,
    ],
    queryFn: () => readTimeline(paseo.agents.ref(agent.ref)),
    enabled: online,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    // Closed sessions do not change on their own; the snapshot watch above
    // revives polling (new query key) if the session ever leaves closed.
    refetchInterval: online && agent.status !== "closed"
      ? active || agent.attentionReason === "permission"
        ? 5000
        : 20000
      : false,
  });

  // Idle sessions may receive new messages without a visible status transition.
  const previousActivity = useRef(agent.lastActivityAt);
  const { refetch } = query;
  useEffect(() => {
    if (previousActivity.current === agent.lastActivityAt) return;
    previousActivity.current = agent.lastActivityAt;
    if (!online || active) return;
    const timer = setTimeout(() => void refetch({ cancelRefetch: false }), 300);
    return () => clearTimeout(timer);
  }, [agent.lastActivityAt, online, active, refetch]);

  // Snapshot changes for one agent do not refetch any other agent's history.
  // The interval also covers timeline changes that do not change the snapshot.
  const name = workspace?.title || workspace?.name || agent.cwd;
  const project =
    workspace?.projectDisplayName ||
    (workspace?.project
      ? workspace.projectRootPath || "Project chưa có tên"
      : workspace
        ? "Không có project"
        : "Chưa rõ project");
  const projectKey =
    workspace?.project?.key ??
    JSON.stringify([agent.ref.hostId, workspace ? "unassigned" : "unknown"]);
  const error = !online
    ? "Host mất kết nối."
    : query.isError
      ? "Không đọc được lịch sử phiên."
      : "";
  const data = error ? undefined : query.data;
  const loading = online && query.isPending;
  const peers = useRef<Peer[]>([]);
  useEffect(() => {
    if (data) peers.current = mergePeers(peers.current, data.entries, agent.ref.hostId);
    publish(agent.ref.key, {
      agent,
      workspace: name,
      project,
      projectKey,
      data,
      peers: peers.current,
      error,
      loading,
    });
  }, [agent, name, project, projectKey, data, error, loading, publish]);

  useEffect(() => () => publish(agent.ref.key, null), [agent.ref.key, publish]);
  return null;
}
