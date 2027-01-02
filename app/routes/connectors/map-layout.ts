// Turns destinations into places and lines for the routes map. The server sends
// them sorted, and only which machine offers what decides the places, so nothing
// moves when a status changes.

import type { ConnectorRoute, HostState } from "~/server/connectors/status";

import { EXIT } from "./labels";

// The height of one item, which is also the smallest distance between two.
export const ROW = 48;

export interface MapLine {
  key: string;
  route: string;
  nodeId: string;
  state: HostState;
  from: number;
  to: number;
}

export interface MapLayout {
  height: number;
  destinations: Array<{ destination: ConnectorRoute; y: number }>;
  machines: Array<{ nodeId: string; lines: MapLine[]; y: number }>;
  lines: MapLine[];
}

function average(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

// Keeps the order and puts each item as close as possible to where it wants to
// be, without overlaps. Items that would overlap are centered as one block.
function spread(wanted: number[], height: number): number[] {
  const blocks: number[][] = [];
  for (const [index, y] of wanted.entries()) {
    let block = [y - index * ROW];
    while (blocks.length > 0 && average(blocks.at(-1)!) >= average(block)) {
      block = [...blocks.pop()!, ...block];
    }
    blocks.push(block);
  }

  const last = height - ROW / 2 - (wanted.length - 1) * ROW;
  return blocks
    .flatMap((block) => block.map(() => average(block)))
    .map((top, index) => Math.round(Math.min(Math.max(top, ROW / 2), last)) + index * ROW);
}

export function layoutMap(destinations: ConnectorRoute[]): MapLayout {
  const offers = new Map<string, number[]>();
  for (const [index, { hosts }] of destinations.entries()) {
    for (const { nodeId } of hosts) offers.set(nodeId, [...(offers.get(nodeId) ?? []), index]);
  }

  const height = Math.max(destinations.length, offers.size) * ROW;
  const top = (height - destinations.length * ROW) / 2;
  const destinationY = (index: number) => top + index * ROW + ROW / 2;

  // Each machine goes next to its destinations, which keeps lines from crossing.
  const ordered = [...offers]
    .map(([nodeId, indexes]) => ({ nodeId, wanted: average(indexes.map(destinationY)) }))
    .toSorted(
      (a, b) => a.wanted - b.wanted || a.nodeId.localeCompare(b.nodeId, "en", { numeric: true }),
    );
  const places = spread(
    ordered.map(({ wanted }) => wanted),
    height,
  );
  const machineY = new Map(ordered.map(({ nodeId }, index) => [nodeId, places[index]]));

  const lines = destinations.flatMap(({ route, hosts }, index) =>
    hosts.map(({ nodeId, state }) => ({
      key: `${route} ${nodeId}`,
      route,
      nodeId,
      state,
      from: destinationY(index),
      to: machineY.get(nodeId)!,
    })),
  );

  return {
    height,
    destinations: destinations.map((destination, index) => ({
      destination,
      y: destinationY(index),
    })),
    machines: ordered.map(({ nodeId }) => ({
      nodeId,
      lines: lines.filter((line) => line.nodeId === nodeId),
      y: machineY.get(nodeId)!,
    })),
    lines,
  };
}

export interface Takeover {
  route: string;
  oldId: string;
  newId: string;
}

// Compares who serves each subnet with who served it last. A route can be
// without a server for a moment in between, so that one is remembered.
export function findTakeovers(
  lastServers: ReadonlyMap<string, string>,
  destinations: ConnectorRoute[],
) {
  const servers = new Map(lastServers);
  const takeovers: Takeover[] = [];
  for (const { route, hosts } of destinations) {
    // Exit nodes serve side by side, so none takes over from another.
    const server = hosts.find((host) => host.state === "serving")?.nodeId;
    if (route === EXIT || !server) continue;

    const oldId = servers.get(route);
    if (oldId && oldId !== server) takeovers.push({ route, oldId, newId: server });
    servers.set(route, server);
  }

  return { servers, takeovers };
}
