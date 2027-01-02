import type { RouterContextProvider } from "react-router";

import {
  agentsContext,
  authContext,
  headscaleContext,
  headscaleLiveStoreContext,
  requestApiContext,
} from "~/server/context";
import { lookupHostInfo } from "~/server/headscale/host-info";
import { nodesResource } from "~/server/headscale/live-store";
import { Capabilities } from "~/server/web/roles";
import { isNoExpiry } from "~/utils/node-info";

import { buildConnectors, buildDestinations, type Connector } from "./status";

// What the pages show about a machine that hosts a connector.
export interface ConnectorMachine {
  id: string;
  name: string;
  ipAddresses: string[];
  online: boolean;
  expired: boolean;
  // Empty for a machine that never connected.
  lastSeen: string | null;
  // Only known from the agent, or from Headscale 0.30 and newer.
  version?: string;
}

export async function loadConnectors(request: Request, context: Readonly<RouterContextProvider>) {
  const auth = context.get(authContext);
  const agentsFeature = context.get(agentsContext);
  const headscale = context.get(headscaleContext);
  const liveStore = context.get(headscaleLiveStoreContext);

  const principal = await auth.requireCapability(request, Capabilities.read_machines);
  const { api } = await context.get(requestApiContext)(request);
  const [{ data: nodes }, reachable] = await Promise.all([
    liveStore.get(nodesResource, api),
    headscale.health(),
  ]);

  const options = {
    reachable,
    now: Date.now(),
    longestConnectedServes: headscale.capabilities.longestConnectedServes,
  };
  const connectors: Connector[] = buildConnectors(nodes, options);

  const hostIds = new Set(connectors.flatMap((connector) => connector.nodeIds));
  const hosts = nodes.filter((node) => hostIds.has(node.id));
  const agents = agentsFeature.state === "enabled" ? agentsFeature.value : undefined;
  const hostInfo = await lookupHostInfo(
    hosts.map((node) => node.nodeKey),
    agents,
    liveStore,
    api,
  ).catch(() => undefined);

  const machines: Record<string, ConnectorMachine> = Object.fromEntries(
    hosts.map((node) => [
      node.id,
      {
        id: node.id,
        name: node.givenName,
        ipAddresses: node.ipAddresses,
        online: node.online,
        expired: !isNoExpiry(node.expiry) && new Date(node.expiry!).getTime() < Date.now(),
        lastSeen: node.lastSeen,
        version: hostInfo?.[node.nodeKey]?.IPNVersion?.split("-")[0],
      },
    ]),
  );

  return {
    connectors,
    destinations: buildDestinations(nodes, options),
    machines,
    reachable,
    writable: auth.can(principal, Capabilities.write_machines),
  };
}
