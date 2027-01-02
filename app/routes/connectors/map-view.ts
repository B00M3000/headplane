// What the routes map and its table show, which the address holds completely.

import type { ConnectorRoute, HostState } from "~/server/connectors/status";

import { EXIT, HOST_STATES, isUnavailable, routeLabel } from "./labels";

// More destinations than this stay hidden until asked for.
export const SHOWN_DESTINATIONS = 25;

export const FILTERS = ["all", "subnets", "exit", "pending"] as const;
export type Filter = (typeof FILTERS)[number];

export interface MapView {
  filter: Filter;
  query: string;
  // A destination or a machine, never both.
  route: string | null;
  machine: string | null;
  isExpanded: boolean;
}

export function parseView(params: URLSearchParams): MapView {
  const route = params.get("route");
  return {
    filter: FILTERS.find((filter) => filter === params.get("show")) ?? "all",
    query: params.get("q") ?? "",
    route,
    machine: route ? null : params.get("machine"),
    isExpanded: params.get("all") === "1",
  };
}

export function formatView({ filter, query, route, machine, isExpanded }: MapView): string {
  const params = new URLSearchParams();
  if (filter !== "all") params.set("show", filter);
  if (query) params.set("q", query);
  if (route) params.set("route", route);
  else if (machine) params.set("machine", machine);
  if (isExpanded) params.set("all", "1");
  return params.toString();
}

type Names = Record<string, { name: string }>;

const isPending = ({ hosts }: ConnectorRoute) => hosts.some((host) => host.state === "pending");

const MATCHES: Record<Filter, (destination: ConnectorRoute) => boolean> = {
  all: () => true,
  subnets: ({ route }) => route !== EXIT,
  exit: ({ route }) => route === EXIT,
  pending: isPending,
};

export function applyView(destinations: ConnectorRoute[], names: Names, view: MapView) {
  const query = view.query.trim().toLowerCase();
  const found = destinations.filter(
    ({ route, hosts }) =>
      routeLabel(route).toLowerCase().includes(query) ||
      hosts.some(({ nodeId }) => names[nodeId].name.toLowerCase().includes(query)),
  );
  const matching = found.filter(MATCHES[view.filter]);

  const isSelected = ({ route, hosts }: ConnectorRoute) =>
    view.route ? route === view.route : hosts.some(({ nodeId }) => nodeId === view.machine);
  const selected = matching.filter(isSelected);
  // What's selected is always on the map, even past the limit.
  const shown = matching.filter(
    (destination, index) =>
      view.isExpanded || index < SHOWN_DESTINATIONS || isSelected(destination),
  );

  return {
    counts: {
      all: found.length,
      subnets: found.filter(MATCHES.subnets).length,
      // All exit nodes are one destination, so their count is of machines.
      exit: found.find(MATCHES.exit)?.hosts.length ?? 0,
      pending: found.filter(isPending).length,
    } satisfies Record<Filter, number>,
    total: matching.length,
    // Gone from the results, a selection no longer counts.
    hasSelection: selected.length > 0,
    shown,
    hidden: matching.filter((destination) => !shown.includes(destination)),
    rows: selected.length > 0 ? selected : shown,
  };
}

function listNames(names: string[]) {
  const listed = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  return new Intl.ListFormat("en").format(listed);
}

// Such as "10.0.0.0/24, served by gw-1, 1 standby".
export function destinationName({ route, hosts }: ConnectorRoute, names: Names): string {
  const count = (matches: (state: HostState) => boolean) =>
    hosts.filter((host) => matches(host.state)).length;
  const serving = hosts.filter((host) => host.state === "serving");
  const standby = count((state) => state === "standby");
  const pending = count((state) => state === "pending");
  const unavailable = count(isUnavailable);
  const isUnknown = hosts.some((host) => host.state === "unknown");

  return [
    routeLabel(route),
    isUnknown
      ? "state unknown"
      : serving.length > 0
        ? `served by ${listNames(serving.map((host) => names[host.nodeId].name))}`
        : "not served",
    standby > 0 && `${standby} standby`,
    pending > 0 && `${pending} ${pending === 1 ? "needs" : "need"} approval`,
    unavailable > 0 && `${unavailable} unavailable`,
  ]
    .filter(Boolean)
    .join(", ");
}

// A machine's lines by state, in the order the states are listed.
function byState<T extends { state: HostState }>(offers: T[]) {
  return (Object.keys(HOST_STATES) as HostState[])
    .map((state) => ({ state, offers: offers.filter((offer) => offer.state === state) }))
    .filter((group) => group.offers.length > 0);
}

// Such as "gw-1, serving 2 destinations, standby for 10.0.0.0/24".
export function machineName(name: string, offers: { route: string; state: HostState }[]): string {
  const phrases = byState(offers).map(({ state, offers: routes }) => {
    const label = HOST_STATES[state].label.toLowerCase();
    const what =
      routes.length === 1 ? routeLabel(routes[0].route) : `${routes.length} destinations`;
    if (state === "serving") return `serving ${what}`;
    return isUnavailable(state) ? `unavailable for ${what} (${label})` : `${label} for ${what}`;
  });
  return [name, ...phrases].join(", ");
}

// Such as "Serving 2 · Standby 1", or only the state when there's one line.
export function machineStates(offers: { state: HostState }[]): string {
  return byState(offers)
    .map(({ state, offers: { length } }) =>
      offers.length === 1 ? HOST_STATES[state].label : `${HOST_STATES[state].label} ${length}`,
    )
    .join(" · ");
}
