import { describe, expect, test } from "vitest";

import { buildConnectors, buildDestinations, findConnector } from "~/server/connectors/status";
import { capabilitiesFor } from "~/server/headscale/api/capabilities";
import { parseServerVersion } from "~/server/headscale/api/server-version";
import type { Machine } from "~/types";

const NOW = Date.parse("2026-06-01T00:00:00Z");
const EXIT = ["0.0.0.0/0", "::/0"];

// A machine that advertises and is approved for `routes`. `served` is what
// Headscale lists as its primary routes.
function machine(
  id: string,
  routes: string[],
  { served = [] as string[], ...overrides }: Partial<Machine> & { served?: string[] } = {},
): Machine {
  return {
    id,
    givenName: `host-${id}`,
    online: true,
    expiry: null,
    availableRoutes: routes,
    approvedRoutes: routes,
    subnetRoutes: served,
    ...overrides,
  } as Machine;
}

const build = (nodes: Machine[], reachable = true) =>
  buildConnectors(nodes, { reachable, now: NOW, longestConnectedServes: true });

const statusOf = (nodes: Machine[]) => build(nodes).map((connector) => connector.status);

const NET = "10.0.0.0/24";
const primary = machine("1", [NET], { served: [NET] });
const backup = machine("2", [NET]);

describe("connector status", () => {
  test("is healthy while one machine serves and every backup is available", () => {
    expect(statusOf([primary, backup])).toEqual(["healthy"]);
  });

  test.for([
    ["offline", { online: false }],
    ["expired", { expiry: "2026-01-01T00:00:00Z" }],
    ["no longer advertising", { availableRoutes: [] }],
  ] as const)("is degraded when an approved backup is %s", ([, change]) => {
    expect(statusOf([primary, { ...backup, ...change } as Machine])).toEqual(["degraded"]);
  });

  test("is down when the offline machine still holds the served route", () => {
    // Headscale 0.30 keeps the route on its last machine.
    const [connector] = build([machine("1", [NET], { served: [NET], online: false })]);

    expect(connector.status).toBe("down");
    expect(connector.routes[0].hosts[0].state).toBe("offline");
  });

  test("is down when no available machine is serving", () => {
    expect(statusOf([backup])).toEqual(["down"]);
  });

  test("is pending until an advertised route is approved", () => {
    expect(statusOf([machine("1", [NET], { approvedRoutes: [] })])).toEqual(["pending"]);
  });

  test("is pending while a grouped machine waits for approval on a served route", () => {
    const other = "10.0.1.0/24";
    const first = machine("1", [NET, other], { served: [NET, other] });
    const second = machine("2", [NET, other], { approvedRoutes: [NET] });

    expect(statusOf([first, second])).toEqual(["pending"]);
    // A problem with the approved machines matters more.
    expect(statusOf([{ ...first, online: false }, second])).toEqual(["down"]);
  });

  test("is unknown when Headscale can't be reached", () => {
    const [connector] = build([primary, backup], false);

    expect(connector.status).toBe("unknown");
    expect(connector.routes[0].hosts.map((host) => host.state)).toEqual(["unknown", "unknown"]);
  });

  test("is the worst status of the connector's routes", () => {
    const other = "10.0.1.0/24";
    const router = machine("1", [NET, other], { served: [NET] });

    expect(statusOf([router])).toEqual(["down"]);
  });

  test("treats every usable exit node as serving, with no standby", () => {
    const [pool] = build([machine("1", EXIT), machine("2", EXIT)]);

    expect(pool.status).toBe("healthy");
    expect(pool.routes[0].hosts.map((host) => host.state)).toEqual(["serving", "serving"]);
    expect(statusOf([machine("1", EXIT), machine("2", EXIT, { online: false })])).toEqual([
      "degraded",
    ]);
  });
});

describe("approving a machine for a route another one serves", () => {
  const waiting = machine("2", [NET], { approvedRoutes: [] });

  // What the map and the waiting machine's own page say it may take over from.
  function takesOverFrom(nodes: Machine[], { reachable = true, version = "v0.30.0" } = {}) {
    const { longestConnectedServes } = capabilitiesFor(parseServerVersion(version));
    const options = { reachable, now: NOW, longestConnectedServes };
    const hostIn = (routes: ReturnType<typeof buildDestinations>) =>
      routes.flatMap((route) => route.hosts).find((host) => host.nodeId === "2")?.mayTakeOverFrom;

    return {
      map: hostIn(buildDestinations(nodes, options)),
      page: hostIn(findConnector(buildConnectors(nodes, options), "2")!.routes),
    };
  }

  const nobody = { map: undefined, page: undefined };

  test("may move the route, also when the machines aren't in one connector", () => {
    expect(takesOverFrom([primary, waiting])).toEqual({ map: "1", page: "1" });
  });

  test("may move the route within a connector", () => {
    const other = "10.0.1.0/24";
    const first = machine("1", [NET, other], { served: [NET, other] });
    const second = machine("2", [NET, other], { approvedRoutes: [other] });

    expect(takesOverFrom([first, second])).toEqual({ map: "1", page: "1" });
  });

  test.for(["v0.27.0", "v0.28.0", "v0.29.9"])("keeps the route in place on %s", (version) => {
    expect(takesOverFrom([primary, waiting], { version })).toEqual(nobody);
  });

  test("has nothing to take over while no machine serves the route", () => {
    // Headscale 0.30 still lists the offline machine as serving.
    expect(takesOverFrom([{ ...primary, online: false }, waiting])).toEqual(nobody);
    expect(takesOverFrom([waiting])).toEqual(nobody);
  });

  test("doesn't take over an exit node, which serve side by side", () => {
    expect(takesOverFrom([machine("1", EXIT), machine("2", EXIT, { approvedRoutes: [] })])).toEqual(
      nobody,
    );
  });

  test("can't take over while offline, since reconnecting makes it the newest", () => {
    expect(takesOverFrom([primary, { ...waiting, online: false }])).toEqual(nobody);
  });

  test("is over once the machine is approved", () => {
    expect(takesOverFrom([primary, backup])).toEqual(nobody);
  });

  test("isn't known while Headscale can't be reached", () => {
    expect(takesOverFrom([primary, waiting], { reachable: false })).toEqual(nobody);
  });
});

describe("connector grouping", () => {
  test("joins machines linked through any shared approved route", () => {
    const connectors = build([
      machine("1", ["10.1.0.0/24"]),
      machine("2", ["10.2.0.0/24"]),
      machine("3", ["10.1.0.0/24", "10.2.0.0/24"]),
      machine("4", ["10.4.0.0/24"]),
    ]);

    expect(connectors.map((c) => c.nodeIds)).toEqual([["1", "2", "3"], ["4"]]);
    // Any member leads to its group, so a link keeps working.
    expect(findConnector(connectors, "3")?.id).toBe("1");
  });

  test("keeps exit nodes apart from the subnets they also route", () => {
    const connectors = build([machine("1", [NET, ...EXIT], { served: [NET] }), machine("2", EXIT)]);

    expect(connectors.map((c) => [c.id, c.nodeIds])).toEqual([
      ["1", ["1"]],
      ["exit", ["1", "2"]],
    ]);
  });

  test("shows a waiting machine on its own, not inside a healthy group", () => {
    const waiting = machine("2", [NET], { approvedRoutes: [] });

    expect(build([primary, waiting]).map((c) => [c.id, c.status])).toEqual([
      ["2", "pending"],
      ["1", "healthy"],
    ]);
  });

  test("leaves out machines that offer no routes", () => {
    expect(build([machine("1", [])])).toEqual([]);
  });
});
