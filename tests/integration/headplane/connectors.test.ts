import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { loader as connectorsLoader } from "~/routes/connectors/overview";
import { machineAction } from "~/routes/machines/machine-actions";

import { createTailnet, type Tailnet } from "../../harness/tailnet";
import { statusOf, type TestApp } from "../../support/app";

describe("connectors on a real tailnet", () => {
  let tailnet: Tailnet;
  let app: TestApp;
  let owner: string;

  beforeAll(async () => {
    tailnet = await createTailnet();
    app = await tailnet.headplane();
    owner = (await app.signIn("owner")).cookie;
    await tailnet.user("alice@");
  });

  afterAll(async () => {
    await tailnet?.dispose();
  });

  async function rows() {
    const result = await app.call(connectorsLoader, "/connectors", { as: owner });
    return (result as Awaited<ReturnType<typeof connectorsLoader>>).rows;
  }

  // The list is read from a snapshot that's polled, so changes take a moment.
  function waitForRows(expected: object[]) {
    return vi.waitFor(async () => expect(await rows()).toMatchObject(expected), {
      timeout: 60_000,
      interval: 500,
    });
  }

  test("a pair of subnet routers goes from pending to healthy, degraded and down", async () => {
    const route = "10.20.0.0/24";
    const first = await tailnet.node({ name: "router-a", user: "alice@", routes: [route] });
    const second = await tailnet.node({ name: "router-b", user: "alice@", routes: [route] });

    await waitForRows([
      { id: first.id, status: "pending" },
      { id: second.id, status: "pending" },
    ]);

    for (const node of [first, second]) {
      const approved = await app.call(machineAction, `/machines/${node.id}`, {
        as: owner,
        form: { intent: "update_routes", node_id: node.id, routes: route, enabled: "true" },
      });
      expect(statusOf(approved)).toBe(200);
    }

    await waitForRows([{ id: first.id, status: "healthy", online: "2 of 2" }]);

    await first.down();
    await waitForRows([{ id: first.id, status: "degraded", online: "1 of 2" }]);

    // From 0.30, Headscale still lists the route as served by the last machine.
    await second.down();
    await waitForRows([{ id: first.id, status: "down", online: "0 of 2" }]);
  });
});
