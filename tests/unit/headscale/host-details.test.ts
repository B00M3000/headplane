import { describe, expect, test, vi } from "vitest";

import { capabilitiesFor } from "~/server/headscale/api/capabilities";
import { makeApiKeyApi } from "~/server/headscale/api/resources/api-keys";
import { makeNodeApi } from "~/server/headscale/api/resources/nodes";
import { parseServerVersion } from "~/server/headscale/api/server-version";
import type { Transport, TransportRequest } from "~/server/headscale/api/transport";

function transportReplying(reply: (request: TransportRequest) => unknown) {
  const request = vi.fn(async (options: TransportRequest) => reply(options));
  return { request, transport: { request } as unknown as Transport };
}

const capabilities = capabilitiesFor(parseServerVersion("0.30.0"));

describe("host details from Headscale 0.30", () => {
  test("reads every page of machines", async () => {
    const { transport } = transportReplying(({ path, query }) => {
      if (path !== "headscale/v0/nodes") return { devices: [] };
      return query?.pageToken === "next"
        ? { nodes: [{ nodeKey: "b", os: "linux" }], nextPageToken: "" }
        : { nodes: [{ nodeKey: "a", os: "linux" }], nextPageToken: "next" };
    });

    const details = await makeNodeApi(transport, capabilities, "key").hostDetails!();

    expect(Object.keys(details)).toEqual(["a", "b"]);
  });

  test("leaves NAT values that v2 can't vouch for unset", async () => {
    const { transport } = transportReplying(({ path }) =>
      path === "headscale/v0/nodes"
        ? { nodes: [{ nodeKey: "a", lastSeen: "2027-01-01T00:00:00Z" }] }
        : {
            devices: [
              {
                nodeKey: "a",
                clientConnectivity: {
                  mappingVariesByDestIP: false,
                  clientSupports: { udp: true, ipv6: false, hairPinning: null },
                },
              },
            ],
          },
    );

    const details = await makeNodeApi(transport, capabilities, "key").hostDetails!();

    expect(details.a.NetInfo).toEqual({ WorkingUDP: true });
    expect(details.a).not.toHaveProperty("lastSeen");
  });
});

describe("a machine that never reported anything", () => {
  test("has no host details", async () => {
    const { transport } = transportReplying(({ path }) =>
      path === "headscale/v0/nodes"
        ? { nodes: [{ nodeKey: "a", os: "", clientVersion: "" }] }
        : { devices: [] },
    );

    expect(await makeNodeApi(transport, capabilities, "key").hostDetails!()).toEqual({});
  });
});

describe("API key checks", () => {
  test("ask Headscale once per key until the answer is stale", async () => {
    vi.useFakeTimers();
    const { request, transport } = transportReplying(() => ({ apiKeys: [] }));
    const verified = new Map<string, number>();
    const verify = (key: string) => makeApiKeyApi(transport, capabilities, key, verified).verify();

    await verify("one");
    await verify("one");
    await verify("two");
    expect(request).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(30_000);
    await verify("one");
    expect(request).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  test("don't remember a refused key", async () => {
    const { request, transport } = transportReplying(() => {
      throw new Error("Unauthorized");
    });
    const api = makeApiKeyApi(transport, capabilities, "key", new Map());

    await expect(api.verify()).rejects.toThrow("Unauthorized");
    await expect(api.verify()).rejects.toThrow("Unauthorized");
    expect(request).toHaveBeenCalledTimes(2);
  });
});
