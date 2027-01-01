import type { ConnectorMachine } from "~/server/connectors/load";
import type { Connector } from "~/server/connectors/status";
import { lastSeenTime } from "~/utils/node-info";
import { formatTimeDelta } from "~/utils/time";

// A group's hosts in one line each. None of it is shown as current while
// Headscale can't be reached.
export function hostsOnline(hosts: ConnectorMachine[], reachable: boolean) {
  if (!reachable) return "Unknown";
  return `${hosts.filter((host) => host.online && !host.expired).length} of ${hosts.length}`;
}

export function hostVersions(hosts: ConnectorMachine[]) {
  const versions = new Set(hosts.flatMap((host) => host.version ?? []));
  if (versions.size === 0) return "Unknown";
  return [...versions].toSorted((a, b) => a.localeCompare(b, "en", { numeric: true })).join(", ");
}

export function hostsLastSeen(hosts: ConnectorMachine[], reachable: boolean) {
  if (!reachable) return "Unknown";
  if (hosts.some((host) => host.online)) return "Connected";

  const lastSeen = lastSeenTime(hosts);
  return lastSeen ? formatTimeDelta(lastSeen) : "Never";
}

// A connector's page is opened by one of its machines. When that one is about
// to lose the last route it shares, another machine leads to the same group.
// `saving` has the routes other machines are losing right now.
export function addressAfterRevoking(
  connector: Connector,
  nodeId: string,
  route: string,
  saving: { nodeId: string; route: string }[] = [],
) {
  const shared = connector.routes.flatMap((other) => {
    const isLosing = (id: string) =>
      saving.some((change) => change.nodeId === id && change.route === other.route);
    const approved = other.hosts
      .filter((host) => host.approved && !isLosing(host.nodeId))
      .map((host) => host.nodeId);
    if (!approved.includes(nodeId)) return [];
    return approved.filter((id) => id !== nodeId).map((id) => ({ id, route: other.route }));
  });

  if (shared.some((other) => other.route !== route)) return nodeId;
  return shared[0]?.id ?? nodeId;
}
