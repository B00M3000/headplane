import { describe, expect, test } from "vitest";

import { addressAfterRevoking, hostsLastSeen } from "~/routes/connectors/summary";
import type { ConnectorMachine } from "~/server/connectors/load";
import { buildConnectors, findConnector } from "~/server/connectors/status";
import type { Machine } from "~/types";

describe("turning off a route on the machine a connector's page is opened by", () => {
  const [A, B] = ["10.1.0.0/24", "10.2.0.0/24"];
  const machine = (id: string, routes: string[], approved = routes) =>
    ({
      id,
      givenName: `host-${id}`,
      online: true,
      expiry: null,
      availableRoutes: routes,
      approvedRoutes: approved,
      subnetRoutes: [],
    }) as unknown as Machine;
  const build = (nodes: Machine[]) =>
    buildConnectors(nodes, { reachable: true, now: 0, longestConnectedServes: true });

  // The group shown once `route` is no longer approved on the machine in the address.
  function groupAfter(nodes: Machine[], id: string, route: string) {
    const address = addressAfterRevoking(findConnector(build(nodes), id)!, id, route);
    const after = nodes.map((node) =>
      node.id === id
        ? { ...node, approvedRoutes: node.approvedRoutes.filter((other) => other !== route) }
        : node,
    );
    return findConnector(build(after), address)?.nodeIds;
  }

  test.for(["1", "2"])("keeps showing the rest of the group (machine %s)", (id) => {
    const nodes = [machine("1", [A]), machine("2", [A]), machine("3", [A])];

    expect(groupAfter(nodes, id, A)).toEqual(["1", "2", "3"].filter((other) => other !== id));
  });

  test("stays with the machine while another route still ties it to the group", () => {
    const nodes = [machine("1", [A, B]), machine("2", [A]), machine("3", [B])];

    expect(groupAfter(nodes, "1", A)).toEqual(["1", "3"]);
  });

  test("doesn't follow a machine that is only waiting for approval", () => {
    const nodes = [machine("1", [A, B]), machine("2", [A, B], [A]), machine("3", [A])];

    expect(groupAfter(nodes, "1", A)).toEqual(["2", "3"]);
  });

  test("skips a machine that is losing the route too", () => {
    const nodes = [machine("1", [A]), machine("2", [A]), machine("3", [A])];
    const connector = findConnector(build(nodes), "1")!;

    expect(addressAfterRevoking(connector, "2", A, [{ nodeId: "1", route: A }])).toBe("3");
  });

  test("stays on a machine that has the connector to itself", () => {
    expect(groupAfter([machine("1", [A]), machine("2", [B])], "1", A)).toEqual(["1"]);
  });
});

describe("when a connector was last seen", () => {
  const host = (lastSeen: unknown) => ({ online: false, lastSeen }) as ConnectorMachine;
  const hourAgo = new Date(Date.now() - 3_600_000).toISOString();

  // Headscale leaves the time out, sends null, or sends Go's zero time.
  test.for([undefined, null, "0001-01-01T00:00:00Z"])("is never without a time (%s)", (none) => {
    expect(hostsLastSeen([host(none), host(none)], true)).toBe("Never");
    expect(hostsLastSeen([host(none), host(hourAgo)], true)).toBe("1 hour ago");
  });
});
