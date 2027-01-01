import type { ConnectorMachine } from "~/server/connectors/load";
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

  const latest = Math.max(...hosts.map((host) => new Date(host.lastSeen).getTime()));
  return formatTimeDelta(new Date(latest));
}
