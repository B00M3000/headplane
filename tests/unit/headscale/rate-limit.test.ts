import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { onTestFinished, describe, expect, test } from "vitest";

import { headscaleErrorMessage } from "~/server/headscale/api/error-client";
import { createTransport } from "~/server/headscale/api/transport";

// A real limit takes ten seconds to clear, so stand in for Headscale's answer.
async function limitedServer(refusals: number, retryAfter: string) {
  let requests = 0;
  const server = createServer((_, res) => {
    const limited = ++requests <= refusals;
    res.writeHead(limited ? 429 : 200, limited ? { "Retry-After": retryAfter } : {});
    res.end(limited ? '{"message":"Too Many Requests"}' : '{"ok":true}');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const { port } = server.address() as AddressInfo;
  const transport = await createTransport({ url: `http://127.0.0.1:${port}` });
  onTestFinished(async () => {
    await transport.dispose();
    server.close();
  });

  const send = () => transport.request({ method: "POST", path: "v1/user", apiKey: "key" });
  return { send, requests: () => requests };
}

describe("a rate limited request", () => {
  test("is sent again after Retry-After", async () => {
    const { send, requests } = await limitedServer(1, "0");

    expect(await send()).toEqual({ ok: true });
    expect(requests()).toBe(2);
  });

  test.for<[string, string, number]>([
    ["keeps being refused", "0", 3],
    ["would have to wait too long", "60", 1],
  ])("is given up on when it %s", async ([, retryAfter, attempts]) => {
    const { send, requests } = await limitedServer(Number.POSITIVE_INFINITY, retryAfter);

    const error = await send().catch((error: unknown) => error);

    expect(headscaleErrorMessage(error)).toMatch(/too many requests/);
    expect(requests()).toBe(attempts);
  });
});
