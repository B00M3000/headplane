import { describe, expect, test, vi } from "vitest";

import { capabilitiesFor } from "~/server/headscale/api/capabilities";
import { makeApiKeyApi } from "~/server/headscale/api/resources/api-keys";
import { makeNodeApi } from "~/server/headscale/api/resources/nodes";
import { parseServerVersion } from "~/server/headscale/api/server-version";
import type { Transport, TransportRequest } from "~/server/headscale/api/transport";
import log from "~/utils/log";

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

describe("a failing v2 API", () => {
  test("leaves the version and OS from v0", async () => {
    const { transport } = transportReplying(({ path }) => {
      if (path !== "headscale/v0/nodes") throw new Error("v2 is down");
      return { nodes: [{ nodeKey: "a", os: "linux", clientVersion: "1.90.0" }] };
    });

    const details = await makeNodeApi(transport, capabilities, "key").hostDetails!();

    expect(details.a).toMatchObject({ OS: "linux", IPNVersion: "1.90.0" });
  });
});

test("a v2 API that keeps failing is warned about once, until it works again", async () => {
  const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
  let isDown = false;
  const { transport } = transportReplying(({ path }) => {
    if (path === "headscale/v0/nodes") return { nodes: [] };
    if (isDown) throw new Error("v2 is down");
    return { devices: [] };
  });
  const poll = () => makeNodeApi(transport, capabilities, "key").hostDetails!();

  await poll();
  isDown = true;
  await poll();
  await poll();
  expect(warn).toHaveBeenCalledTimes(1);

  isDown = false;
  await poll();
  isDown = true;
  await poll();
  expect(warn).toHaveBeenCalledTimes(2);
  warn.mockRestore();
});

describe("API key checks", () => {
  test("share a request in flight, and ask again once it has answered", async () => {
    const { request, transport } = transportReplying(() => ({ apiKeys: [] }));
    const pending = new Map<string, Promise<void>>();
    const verify = (key: string) => makeApiKeyApi(transport, capabilities, key, pending).verify();

    await Promise.all([verify("one"), verify("one"), verify("two")]);
    expect(request).toHaveBeenCalledTimes(2);

    await verify("one");
    expect(request).toHaveBeenCalledTimes(3);
  });

  test("refuse a key Headscale stops accepting right after accepting it", async () => {
    let revoked = false;
    const { transport } = transportReplying(() => {
      if (revoked) throw new Error("Unauthorized");
      return { apiKeys: [] };
    });
    const api = makeApiKeyApi(transport, capabilities, "key", new Map());

    await api.verify();
    revoked = true;

    await expect(api.verify()).rejects.toThrow("Unauthorized");
  });
});
