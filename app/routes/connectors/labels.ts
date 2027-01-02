import type { Connector, ConnectorRoute, HostState, RouteHost } from "~/server/connectors/status";

// `EXIT_ROUTE` and `EXIT_CONNECTOR_ID` on the server, which this file can't
// import without pulling server code into the browser.
export const EXIT = "exit";

export const HEALTHY_MEANING =
  "Healthy means a machine is connected to Headscale, not that the application behind it answers.";

export const HOST_STATES: Record<
  HostState,
  { label: string; variant: "neutral" | "ok" | "warn" | "bad" }
> = {
  serving: { label: "Serving", variant: "ok" },
  standby: { label: "Standby", variant: "neutral" },
  pending: { label: "Needs approval", variant: "warn" },
  offline: { label: "Offline", variant: "bad" },
  expired: { label: "Key expired", variant: "bad" },
  not_advertised: { label: "Not advertised", variant: "bad" },
  unknown: { label: "Unknown", variant: "neutral" },
};

// The machine was approved for the route but can't serve it.
export function isUnavailable(state: HostState) {
  return state === "offline" || state === "expired" || state === "not_advertised";
}

export function routeLabel(route: string) {
  return route === EXIT ? "Internet" : route;
}

// Warns someone who only wants a backup, before they approve it.
export function takeoverNote(
  { mayTakeOverFrom }: RouteHost,
  names: Record<string, { name: string }>,
) {
  return mayTakeOverFrom ? `May take over from ${names[mayTakeOverFrom].name}` : undefined;
}

export function connectorName(connector: Connector, names: Record<string, { name: string }>) {
  if (connector.id === EXIT) return "Exit nodes";

  const hosts = connector.nodeIds.map((id) => names[id].name);
  return hosts.length > 2
    ? `${hosts.slice(0, 2).join(", ")} +${hosts.length - 2}`
    : hosts.join(", ");
}

export function connectorRole(all: ConnectorRoute[]) {
  // A waiting offer isn't a role yet, unless it's all there is.
  const approved = all.filter(({ hosts }) => hosts.some((host) => host.approved));
  const routes = approved.length > 0 ? approved : all;
  const hasExit = routes.some(({ route }) => route === EXIT);
  const hasSubnet = routes.some(({ route }) => route !== EXIT);
  if (hasExit && hasSubnet) return "Subnet router, exit node";
  return hasExit ? "Exit node" : "Subnet router";
}
