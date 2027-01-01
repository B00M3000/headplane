import type { AgentManager } from "~/server/hp-agent";
import type { HostInfo } from "~/types";
import log from "~/utils/log";

import type { HeadscaleClient } from "./api";
import { hostDetailsResource, type LiveStore } from "./live-store";

// What the agent reported about each machine, completed with what Headscale
// 0.30 only tells API clients. The agent's own values win.
export async function lookupHostInfo(
  nodeKeys: string[],
  agents: AgentManager,
  liveStore: LiveStore,
  api: HeadscaleClient,
): Promise<Record<string, HostInfo>> {
  const [stats, details] = await Promise.all([
    agents.lookup(nodeKeys),
    liveStore
      .get(hostDetailsResource, api)
      .then((snap) => snap.data)
      // A proxy may forward only /api/v1. Show what the agent has.
      .catch((error): Record<string, HostInfo> => {
        log.warn("api", "Couldn't read host details from Headscale: %o", error);
        return {};
      }),
  ]);

  const result = { ...stats };
  for (const nodeKey of nodeKeys) {
    const detail = details[nodeKey];
    if (!detail) continue;

    const own = stats[nodeKey];
    result[nodeKey] = {
      ...detail,
      ...own,
      NetInfo: own?.NetInfo || detail.NetInfo ? { ...detail.NetInfo, ...own?.NetInfo } : undefined,
    };
  }

  return result;
}
