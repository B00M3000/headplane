import { describe, expect, test } from "vitest";

import { HOST_STATES } from "~/routes/connectors/labels";
import { findTakeovers, layoutMap, ROW } from "~/routes/connectors/map-layout";
import {
  applyView,
  destinationName,
  formatView,
  parseView,
  SHOWN_DESTINATIONS,
} from "~/routes/connectors/map-view";
import { buildDestinations } from "~/server/connectors/status";
import type { Machine } from "~/types";

const NET = "10.0.0.0/24";
const EXIT = ["0.0.0.0/0", "::/0"];

function machine(id: string, routes: string[], overrides: Partial<Machine> = {}): Machine {
  return {
    id,
    givenName: `gw-${id}`,
    online: true,
    expiry: null,
    availableRoutes: routes,
    approvedRoutes: routes,
    subnetRoutes: [],
    ...overrides,
  } as Machine;
}

const build = (nodes: Machine[], reachable = true) =>
  buildDestinations(nodes, { reachable, now: 0, longestConnectedServes: true });
const namesOf = (nodes: Machine[]) =>
  Object.fromEntries(nodes.map((node) => [node.id, { name: node.givenName }]));
const view = (search = "") => parseView(new URLSearchParams(search));

describe("destinations", () => {
  test("hang a serving, a waiting and a no longer advertising machine off one route", () => {
    const nodes = [
      machine("1", [NET], { subnetRoutes: [NET] }),
      machine("2", [NET], { approvedRoutes: [] }),
      machine("3", [NET], { availableRoutes: [] }),
    ];
    const destinations = build(nodes);

    expect(destinations).toHaveLength(1);
    const { lines } = layoutMap(destinations);
    expect(new Set(lines.map((line) => line.from)).size).toBe(1);
    expect(lines.map((line) => [line.nodeId, HOST_STATES[line.state].label])).toEqual([
      ["1", "Serving"],
      ["2", "Needs approval"],
      ["3", "Not advertised"],
    ]);
    expect(destinationName(destinations[0], namesOf(nodes))).toBe(
      "10.0.0.0/24, served by gw-1, 1 needs approval, 1 unavailable",
    );
  });

  test("put every exit node under one destination, waiting ones included", () => {
    const destinations = build([
      machine("1", EXIT),
      machine("2", [NET, ...EXIT], { approvedRoutes: [NET], subnetRoutes: [NET] }),
      machine("3", EXIT),
    ]);

    expect(destinations.map(({ route }) => route)).toEqual([NET, "exit"]);
    expect(destinations[1].hosts.map((host) => host.state)).toEqual([
      "serving",
      "pending",
      "serving",
    ]);
  });

  test("don't call an offline machine serving while Headscale still lists it", () => {
    const nodes = [machine("1", [NET], { subnetRoutes: [NET], online: false })];
    const [destination] = build(nodes);

    expect(destination.status).toBe("down");
    expect(destinationName(destination, namesOf(nodes))).toBe(
      "10.0.0.0/24, not served, 1 unavailable",
    );
  });
});

describe("the map's layout", () => {
  // Machines sharing routes in several ways, so that places have to be fought for.
  const nodes = Array.from({ length: 20 }, (_, index) =>
    machine(
      String(index + 1),
      [`10.0.${index % 7}.0/24`, `10.1.${index % 3}.0/24`, ...(index % 4 === 0 ? EXIT : [])],
      { subnetRoutes: index < 7 ? [`10.0.${index}.0/24`] : [] },
    ),
  );

  test("doesn't depend on the order machines are listed in", () => {
    const expected = layoutMap(build(nodes));
    const shuffled = nodes
      .toSorted((a, b) => ((Number(a.id) * 7) % 20) - ((Number(b.id) * 7) % 20))
      .map((node) => ({ ...node, availableRoutes: node.availableRoutes.toReversed() }));

    expect(shuffled.map((node) => node.id)).not.toEqual(nodes.map((node) => node.id));
    expect(layoutMap(build(shuffled))).toEqual(expected);
    expect(layoutMap(build(nodes.toReversed()))).toEqual(expected);
  });

  test("keeps every place when a backup takes over", () => {
    const places = (all: Machine[]) => {
      const { destinations, machines } = layoutMap(build(all));
      return [destinations.map(({ y }) => y), machines.map(({ nodeId, y }) => [nodeId, y])];
    };
    const [first, ...rest] = nodes;

    expect(places([{ ...first, online: false }, ...rest])).toEqual(places(nodes));
  });

  test.for([
    ["more machines than destinations", nodes],
    [
      "more destinations than machines",
      [
        machine(
          "1",
          nodes.flatMap((n) => n.availableRoutes),
        ),
      ],
    ],
  ] as const)("fits without overlaps with %s", ([, all]) => {
    const { height, machines } = layoutMap(build([...all]));
    const places = machines.map(({ y }) => y);

    expect(places[0]).toBeGreaterThanOrEqual(ROW / 2);
    expect(places.at(-1)).toBeLessThanOrEqual(height - ROW / 2);
    for (const [index, y] of places.slice(1).entries()) {
      expect(y - places[index]).toBeGreaterThanOrEqual(ROW);
    }
  });
});

describe("a backup taking over", () => {
  const pair = (first: Partial<Machine>, second: Partial<Machine>) =>
    build([machine("1", [NET], first), machine("2", [NET], second)]);
  const before = findTakeovers(new Map(), pair({ subnetRoutes: [NET] }, {}));
  const takeover = { route: NET, oldId: "1", newId: "2" };

  test("is only noticed when the serving machine changes", () => {
    expect(before.takeovers).toEqual([]);
    expect(findTakeovers(before.servers, pair({ subnetRoutes: [NET] }, {})).takeovers).toEqual([]);
    expect(
      findTakeovers(before.servers, pair({ online: false }, { subnetRoutes: [NET] })).takeovers,
    ).toEqual([takeover]);
  });

  test("is noticed after a moment without any server", () => {
    const between = findTakeovers(before.servers, pair({ online: false }, {}));
    expect(between.takeovers).toEqual([]);

    const after = findTakeovers(between.servers, pair({ online: false }, { subnetRoutes: [NET] }));
    expect(after.takeovers).toEqual([takeover]);
  });
});

describe("the map's view", () => {
  const nodes = [
    ...Array.from({ length: 29 }, (_, index) =>
      machine(String(index + 1), [`10.0.${index}.0/24`], { subnetRoutes: [`10.0.${index}.0/24`] }),
    ),
    machine("30", ["10.0.0.0/24", "10.0.28.0/24"], { approvedRoutes: ["10.0.0.0/24"] }),
    machine("31", EXIT),
    machine("32", EXIT),
  ];
  const destinations = build(nodes);
  const apply = (search: string) => applyView(destinations, namesOf(nodes), view(search));

  test("survives the trip through the address", () => {
    for (const search of ["", "show=pending&q=gw+1", "route=fd00%3A%3A%2F64", "machine=3&all=1"]) {
      expect(view(formatView(view(search)))).toEqual(view(search));
    }
    expect(view("show=nonsense")).toEqual(view());
  });

  test("counts what each filter would show for the same search", () => {
    expect(apply("").counts).toEqual({ all: 30, subnets: 29, exit: 2, pending: 1 });
    expect(apply("q=GW-30&show=exit").counts).toEqual({ all: 2, subnets: 2, exit: 0, pending: 1 });
    expect(apply("show=pending").rows.map(({ route }) => route)).toEqual(["10.0.28.0/24"]);
  });

  test("hides destinations past the limit until asked", () => {
    expect(apply("").shown).toHaveLength(SHOWN_DESTINATIONS);
    expect(apply("").hidden).toHaveLength(5);
    expect(apply("all=1").shown).toHaveLength(30);
  });

  test("shows a selected machine's destinations past the limit on both", () => {
    const { rows, shown } = apply("machine=30");

    expect(rows.map(({ route }) => route)).toEqual(["10.0.0.0/24", "10.0.28.0/24"]);
    expect(shown).toHaveLength(SHOWN_DESTINATIONS + 1);
  });

  test("ignores a selection the filter or search leaves out", () => {
    const { hasSelection, rows } = apply("route=exit&show=subnets");

    expect(hasSelection).toBe(false);
    expect(rows).toHaveLength(SHOWN_DESTINATIONS);
  });
});
