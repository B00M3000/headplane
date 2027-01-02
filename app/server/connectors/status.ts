// A connector is a group of machines offering the same subnet routes, or the
// pool of exit nodes. Nothing is stored: the groups and their status are worked
// out from the machines each time.

import type { Machine } from "~/types";
import { isNoExpiry } from "~/utils/node-info";

// Worst first, which is also the order the list shows them in.
export const STATUS_ORDER = ["down", "unknown", "degraded", "pending", "healthy"] as const;
export type ConnectorStatus = (typeof STATUS_ORDER)[number];

export type HostState =
  | "serving"
  | "standby"
  | "pending"
  | "offline"
  | "expired"
  | "not_advertised"
  | "unknown";

// Stands for both `0.0.0.0/0` and `::/0`, which are approved together.
export const EXIT_ROUTE = "exit";
export const EXIT_CONNECTOR_ID = "exit";

export interface RouteHost {
  nodeId: string;
  state: HostState;
  approved: boolean;
  // The machine serving the route, which may move here once it's approved.
  mayTakeOverFrom?: string;
}

export interface ConnectorRoute {
  // A subnet prefix, or `EXIT_ROUTE`.
  route: string;
  status: ConnectorStatus;
  hosts: RouteHost[];
}

export interface Connector {
  // `exit`, or the lowest ID among the machines of a subnet group.
  id: string;
  status: ConnectorStatus;
  routes: ConnectorRoute[];
  nodeIds: string[];
}

export interface ConnectorOptions {
  // False when Headscale can't be reached, which makes the machines stale.
  reachable: boolean;
  now: number;
  // See `Capabilities`.
  longestConnectedServes: boolean;
}

const EXIT_PREFIXES = new Set(["0.0.0.0/0", "::/0"]);

interface Offers {
  node: Machine;
  approved: Set<string>;
  advertised: Set<string>;
}

function offersOf(node: Machine): Offers {
  const keys = (routes: string[] | undefined) =>
    new Set((routes ?? []).map((route) => (EXIT_PREFIXES.has(route) ? EXIT_ROUTE : route)));

  return { node, approved: keys(node.approvedRoutes), advertised: keys(node.availableRoutes) };
}

function isExpired(node: Machine, now: number) {
  return !isNoExpiry(node.expiry) && new Date(node.expiry!).getTime() < now;
}

function isServed(node: Machine, route: string) {
  // Clients pick an exit node themselves, so every usable one is serving.
  return route === EXIT_ROUTE || (node.subnetRoutes ?? []).includes(route);
}

// A host is available when it advertises the route, is approved for it, is
// online and its key is current. Being listed as serving isn't enough: from
// 0.30, Headscale leaves a route on its last machine after it goes offline.
function hostState(
  { node, approved, advertised }: Offers,
  route: string,
  { reachable, now }: ConnectorOptions,
): HostState {
  if (!reachable || typeof node.online !== "boolean") return "unknown";
  if (!approved.has(route)) return "pending";
  if (!advertised.has(route)) return "not_advertised";
  if (isExpired(node, now)) return "expired";
  if (!node.online) return "offline";
  return isServed(node, route) ? "serving" : "standby";
}

// Which machine serves each subnet that approving another one can move. Exit
// nodes serve side by side, so none of them takes over from another.
function movableRoutes(offers: Offers[], options: ConnectorOptions): Map<string, string> {
  const servers = new Map<string, string>();
  if (!options.longestConnectedServes) return servers;

  for (const offer of offers) {
    for (const route of offer.approved) {
      if (route === EXIT_ROUTE || hostState(offer, route, options) !== "serving") continue;
      servers.set(route, offer.node.id);
    }
  }
  return servers;
}

function routeStatus(hosts: RouteHost[]): ConnectorStatus {
  if (hosts.some((host) => host.state === "unknown")) return "unknown";

  const approved = hosts.filter((host) => host.approved);
  if (approved.length === 0) return "pending";
  if (!approved.some((host) => host.state === "serving")) return "down";

  const isBackedUp = approved.every((host) => host.state === "serving" || host.state === "standby");
  if (!isBackedUp) return "degraded";
  return approved.length < hosts.length ? "pending" : "healthy";
}

function worstStatus(statuses: ConnectorStatus[]): ConnectorStatus {
  return STATUS_ORDER.find((status) => statuses.includes(status)) ?? "unknown";
}

function compareIds(a: string, b: string) {
  return a.localeCompare(b, "en", { numeric: true });
}

function compareRoutes(a: string, b: string) {
  if (a === EXIT_ROUTE || b === EXIT_ROUTE) return a === EXIT_ROUTE ? 1 : -1;
  return a.localeCompare(b, "en", { numeric: true });
}

// Splits machines into the groups that share an approved subnet route.
function subnetGroups(offers: Offers[]): Offers[][] {
  const groups: Array<{ routes: Set<string>; members: Offers[] }> = [];
  for (const offer of offers) {
    const routes = [...offer.approved].filter((route) => route !== EXIT_ROUTE);
    if (routes.length === 0) continue;

    const merged = { routes: new Set(routes), members: [offer] };
    for (let i = groups.length - 1; i >= 0; i--) {
      if (!routes.some((route) => groups[i].routes.has(route))) continue;

      const [group] = groups.splice(i, 1);
      for (const route of group.routes) merged.routes.add(route);
      merged.members.unshift(...group.members);
    }

    groups.push(merged);
  }

  return groups.map((group) => group.members);
}

function buildRoutes(
  members: Array<{ offer: Offers; routes: Iterable<string> }>,
  options: ConnectorOptions,
  movable: Map<string, string>,
): ConnectorRoute[] {
  const hostsByRoute = new Map<string, RouteHost[]>();
  for (const { offer, routes } of members) {
    for (const route of routes) {
      const hosts = hostsByRoute.get(route) ?? [];
      const state = hostState(offer, route, options);
      // An offline machine comes back as the newest, which can't take over.
      const canTakeOver = state === "pending" && offer.node.online;
      hosts.push({
        nodeId: offer.node.id,
        state,
        approved: offer.approved.has(route),
        mayTakeOverFrom: canTakeOver ? movable.get(route) : undefined,
      });
      hostsByRoute.set(route, hosts);
    }
  }

  return [...hostsByRoute]
    .toSorted(([a], [b]) => compareRoutes(a, b))
    .map(([route, hosts]) => ({
      route,
      status: routeStatus(hosts),
      hosts: hosts.toSorted((a, b) => compareIds(a.nodeId, b.nodeId)),
    }));
}

function buildConnector(
  id: string,
  members: Array<{ offer: Offers; routes: string[] }>,
  options: ConnectorOptions,
  movable: Map<string, string>,
): Connector {
  const routes = buildRoutes(members, options, movable);

  return {
    id,
    status: worstStatus(routes.map((route) => route.status)),
    routes,
    nodeIds: members.map(({ offer }) => offer.node.id).toSorted(compareIds),
  };
}

export function buildConnectors(nodes: Machine[], options: ConnectorOptions): Connector[] {
  const offers = nodes.map(offersOf).toSorted((a, b) => compareIds(a.node.id, b.node.id));
  // From all machines, since the serving one can be in another connector.
  const movable = movableRoutes(offers, options);
  // Advertised routes a machine is still waiting to have approved.
  const waiting = (offer: Offers) =>
    [...offer.advertised].filter((route) => !offer.approved.has(route));
  const approvedSubnets = (offer: Offers) =>
    [...offer.approved].filter((route) => route !== EXIT_ROUTE);

  const connectors: Connector[] = [];
  const grouped = new Set<Offers>();
  for (const group of subnetGroups(offers)) {
    const members = group.map((offer) => {
      grouped.add(offer);
      return { offer, routes: [...approvedSubnets(offer), ...waiting(offer)] };
    });
    const [id] = group.map((offer) => offer.node.id).toSorted(compareIds);
    connectors.push(buildConnector(id, members, options, movable));
  }

  const exits = offers.filter((offer) => offer.approved.has(EXIT_ROUTE));
  if (exits.length > 0) {
    const members = exits.map((offer) => ({ offer, routes: [EXIT_ROUTE] }));
    connectors.push(buildConnector(EXIT_CONNECTOR_ID, members, options, movable));
  }

  // A machine without a subnet group gets its own row for what's waiting.
  for (const offer of offers) {
    const routes = waiting(offer);
    if (grouped.has(offer) || routes.length === 0) continue;

    connectors.push(buildConnector(offer.node.id, [{ offer, routes }], options, movable));
  }

  return connectors.toSorted(
    (a, b) =>
      STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || compareIds(a.id, b.id),
  );
}

// Every route once, with all the machines that advertise it or are approved for
// it. Unlike a connector, a machine still waiting for approval is included.
export function buildDestinations(nodes: Machine[], options: ConnectorOptions): ConnectorRoute[] {
  const offers = nodes.map(offersOf);
  const members = offers.map((offer) => ({
    offer,
    routes: new Set([...offer.approved, ...offer.advertised]),
  }));
  return buildRoutes(members, options, movableRoutes(offers, options));
}

// Any machine of a group leads to it, so links survive the group changing.
export function findConnector(connectors: Connector[], id: string): Connector | undefined {
  return (
    connectors.find((connector) => connector.id === id) ??
    connectors.find(
      (connector) => connector.id !== EXIT_CONNECTOR_ID && connector.nodeIds.includes(id),
    )
  );
}
